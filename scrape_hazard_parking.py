"""コインパーキングの備考テキストから地雷（最大料金の罠）を抽出し、無料で座標を付ける。

有償APIは使わない。ジオコーディングは OpenStreetMap Nominatim（geopy）のみ。
入力はモック、保存済みHTML、公開ページ、夜の巡回JSON（--from-scraped）のいずれか。
Times / Repark など許可のないポータルの専用スクレイパーは含まない。
"""

from __future__ import annotations

import argparse
import json
import random
import re
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Iterable
from urllib.parse import urljoin, urlparse

from bs4 import BeautifulSoup, Tag
import httpx
from geopy.geocoders import Nominatim

ROOT = Path(__file__).resolve().parent
DEFAULT_OUTPUT = ROOT / "hazard_parkings.json"
DEFAULT_SCRAPED = ROOT / "data" / "scraped-gmaps-parkings.json"
NOMINATIM_USER_AGENT = "bakupaku-hazard/1.0 (https://bakupaku.vercel.app; contact via site)"
NOMINATIM_SLEEP_SEC = 1.1
PAGE_SLEEP_MIN = 1.5
PAGE_SLEEP_MAX = 2.0
DEFAULT_MAX_PAGES = 30

# 備考テキストの地雷判定。いずれか1つでも当たれば hazard。
HAZARD_RULES: tuple[tuple[str, str, re.Pattern[str]], ...] = (
    (
        "no_repeat",
        "繰り返しなし",
        re.compile(
            r"1回限り|一度限り|繰り返し.{0,8}(なし|無効|適用外)|24時間以降.{0,12}通常|"
            r"再入庫|最初の.{0,6}[1１一]回"
        ),
    ),
    (
        "bay_limited",
        "特定車室限定",
        re.compile(r"\d+番.{0,12}のみ|一部(車室|スペース)のみ|特定車室限定|番車室|指定車室|屋根付.{0,12}のみ"),
    ),
    (
        "specific_day",
        "特定日・繁忙期除外",
        re.compile(
            r"特定日|特別日|年末年始|繁忙期|平日のみ|平日に限|"
            r"土日祝.{0,20}(対象外|適用外|除く|なし)|"
            r"イベント.{0,12}(除外|適用外|異なる)"
        ),
    ),
    (
        "night_only",
        "夜間限定の誤認",
        re.compile(r"夜間のみ|夜間.{0,8}(のみ|限定).{0,12}最大|2[0-3]:00[〜~－-][0-9]:00のみ適用"),
    ),
    (
        "midnight_reset",
        "当日24時リセット",
        re.compile(r"24\s*時(?!間)|２４\s*時(?!間)|日付をまた|翌日分|翌日[0０]"),
    ),
)

FLAG_LABELS = {key: label for key, label, _pattern in HAZARD_RULES}
HIGH_FLAGS = {"no_repeat"}

CARD_SELECTORS = (
    "[data-name][data-address]",
    "[data-parking]",
    ".parking-card",
    ".parking-item",
    "article.parking",
    "li.parking",
    "[itemtype*='ParkingFacility']",
    "[itemtype*='Parking']",
)
NAME_SELECTORS = ".parking-name, .name, .title, h2, h3, [itemprop='name']"
ADDRESS_SELECTORS = ".parking-address, .address, [itemprop='address']"
NOTES_SELECTORS = (
    ".parking-notes, .notes, .remark, .remarks, .fee-note, .tokki, "
    ".caution, [itemprop='description']"
)
NEXT_TEXTS = {"次へ", "次のページ", "次へ ›", "次へ»", "Next", "next", ">", "»"}


@dataclass
class ParkingRow:
    name: str
    address: str
    notes: str
    source_url: str | None = None
    photo_url: str | None = None
    lat: float | None = None
    lng: float | None = None
    flags: list[str] = field(default_factory=list)
    severity: str = "MEDIUM"

    def as_geojson_feature(self) -> dict[str, object]:
        geometry: dict[str, object] | None = None
        if self.lat is not None and self.lng is not None:
            geometry = {"type": "Point", "coordinates": [self.lng, self.lat]}
        reasons = [FLAG_LABELS.get(flag, flag) for flag in self.flags]
        return {
            "type": "Feature",
            "geometry": geometry,
            "properties": {
                "name": self.name,
                "address": self.address,
                "notes": self.notes,
                "source_url": self.source_url,
                "photo_url": self.photo_url,
                "hazard": True,
                "severity": self.severity,
                "hazard_flags": self.flags,
                "reasons": reasons,
                "lat": self.lat,
                "lng": self.lng,
            },
        }


def clean_address(value: str) -> str:
    text = value.replace("\ue108", "").replace("〒", " ")
    text = re.sub(r"^\s*\d{3}-?\d{4}\s*", "", text.strip())
    return re.sub(r"\s+", " ", text).strip()


def first_photo(item: dict[str, Any]) -> str | None:
    url = item.get("photo_url")
    if isinstance(url, str) and url.startswith("https://") and len(url) <= 2000:
        return url
    reviews = item.get("low_reviews")
    if not isinstance(reviews, list):
        return None
    for review in reviews:
        if not isinstance(review, dict):
            continue
        photos = review.get("photo_urls")
        if not isinstance(photos, list):
            continue
        for photo in photos:
            if isinstance(photo, str) and photo.startswith("https://") and len(photo) <= 2000:
                return photo
    return None


def scraped_notes(item: dict[str, Any]) -> str:
    parts: list[str] = []
    for key in ("quoted_text_candidate", "raw_review"):
        value = item.get(key)
        if isinstance(value, str) and value.strip():
            parts.append(value.strip())
    reviews = item.get("low_reviews")
    if isinstance(reviews, list):
        for review in reviews:
            if not isinstance(review, dict):
                continue
            text = review.get("review_text") or review.get("text") or review.get("body")
            if isinstance(text, str) and text.strip():
                parts.append(text.strip())
    unique: list[str] = []
    seen: set[str] = set()
    for part in parts:
        if part not in seen:
            seen.add(part)
            unique.append(part)
    return "\n".join(unique)[:4000]


def load_scraped_listings(path: Path) -> list[ParkingRow]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, list):
        raise SystemExit(f"{path} はJSON配列である必要があります。")
    rows: list[ParkingRow] = []
    for item in payload:
        if not isinstance(item, dict):
            continue
        name = str(item.get("name") or "").strip()
        address = clean_address(str(item.get("address") or ""))
        notes = scraped_notes(item)
        lat = item.get("lat")
        lng = item.get("lng")
        if not name or not address or not notes:
            continue
        if not isinstance(lat, (int, float)) or not isinstance(lng, (int, float)):
            continue
        rows.append(
            ParkingRow(
                name=name,
                address=address,
                notes=notes,
                source_url=str(item.get("gmaps_url") or "") or None,
                photo_url=first_photo(item),
                lat=float(lat),
                lng=float(lng),
            )
        )
    return rows


def mock_listings() -> list[ParkingRow]:
    """ポータル接続前の見本。地雷とそうでないものを混ぜて、絞り込みが動くことを確認する。"""
    return [
        ParkingRow(
            name="見本 駅前第1",
            address="東京都千代田区丸の内1-9-1",
            notes="最大料金は入庫後24時間につき1回限り。出庫後の再入庫は通常料金。",
        ),
        ParkingRow(
            name="見本 商店街口",
            address="大阪府大阪市北区梅田3-1-1",
            notes="全日 20分200円。最大料金1,200円。繰り返し適用あり。",
        ),
        ParkingRow(
            name="見本 球場前",
            address="広島県広島市南区皆実町2丁目",
            notes="特定日・イベント開催日は最大料金の適用外。時間料金のみ。",
        ),
        ParkingRow(
            name="見本 屋根付き",
            address="愛知県名古屋市中村区名駅1-1-4",
            notes="最大料金は1〜6番車室のみ。7番以降は一部スペースのみ通常料金。",
        ),
        ParkingRow(
            name="見本 深夜帯",
            address="福岡県福岡市博多区博多駅中央街1-1",
            notes="最大料金は夜間のみ。20:00〜8:00のみ適用。",
        ),
        ParkingRow(
            name="見本 繁忙期",
            address="北海道札幌市中央区北4条西5丁目",
            notes="年末年始および繁忙期は料金が異なります。",
        ),
        ParkingRow(
            name="見本 通常",
            address="京都府京都市下京区烏丸通塩小路下る東塩小路町",
            notes="平日最大1,000円。土日も同じ最大料金を繰り返して適用。",
        ),
    ]


def detect_hazard_flags(text: str) -> list[str]:
    folded = text.replace(" ", "").replace("　", "")
    flags: list[str] = []
    for key, _label, pattern in HAZARD_RULES:
        if pattern.search(text) or pattern.search(folded):
            flags.append(key)
    return flags


def severity_for(flags: list[str]) -> str:
    if any(flag in HIGH_FLAGS for flag in flags) or len(flags) >= 2:
        return "HIGH"
    return "MEDIUM"


def filter_hazards(rows: Iterable[ParkingRow]) -> list[ParkingRow]:
    kept: list[ParkingRow] = []
    for row in rows:
        flags = detect_hazard_flags(row.notes)
        if not flags:
            continue
        row.flags = flags
        row.severity = severity_for(flags)
        kept.append(row)
    return kept


def _first_text(node: Tag, selector: str) -> str:
    child = node.select_one(selector)
    if child is None:
        return ""
    return child.get_text(" ", strip=True)


def _labeled_field(text: str, labels: tuple[str, ...]) -> str:
    for label in labels:
        match = re.search(rf"{re.escape(label)}\s*[:：]\s*(.+)", text)
        if match:
            return match.group(1).strip()
    return ""


def _row_from_card(node: Tag, source_url: str | None) -> ParkingRow | None:
    name = (node.get("data-name") or node.get("data-parking") or "").strip()
    address = (node.get("data-address") or "").strip()
    notes = (node.get("data-notes") or "").strip()
    if not name:
        name = _first_text(node, NAME_SELECTORS)
    if not address:
        address = _first_text(node, ADDRESS_SELECTORS)
    if not notes:
        notes = _first_text(node, NOTES_SELECTORS)
    blob = node.get_text("\n", strip=True)
    if not name:
        name = _labeled_field(blob, ("駐車場名", "施設名", "名称"))
    if not address:
        address = _labeled_field(blob, ("住所", "所在地"))
    if not notes:
        notes = _labeled_field(blob, ("料金備考", "備考", "特記", "注意", "料金"))
    if not notes:
        notes = blob
    if not name or not address:
        return None
    return ParkingRow(name=name, address=address, notes=notes, source_url=source_url)


def parse_listings_html(html: str, source_url: str | None = None) -> list[ParkingRow]:
    """一覧HTMLから駐車場名・住所・料金備考を読む。"""
    soup = BeautifulSoup(html, "html.parser")
    rows: list[ParkingRow] = []
    seen: set[tuple[str, str]] = set()

    def add(row: ParkingRow | None) -> None:
        if row is None:
            return
        key = (row.name, row.address)
        if key in seen:
            return
        seen.add(key)
        rows.append(row)

    for selector in CARD_SELECTORS:
        for node in soup.select(selector):
            add(_row_from_card(node, source_url))

    for tr in soup.select("table tr"):
        cells = [td.get_text(" ", strip=True) for td in tr.find_all(["td", "th"])]
        if len(cells) < 3 or cells[0] in {"駐車場名", "名称", "name"}:
            continue
        add(ParkingRow(name=cells[0], address=cells[1], notes=cells[2], source_url=source_url))

    return rows


def _is_http(source: str) -> bool:
    return urlparse(source).scheme in {"http", "https"}


def find_next_page(soup: BeautifulSoup, current: str) -> str | None:
    candidates: list[str] = []
    for node in soup.select('a[rel="next"], link[rel="next"]'):
        href = (node.get("href") or "").strip()
        if href:
            candidates.append(href)
    for node in soup.select("a.next, a.pagination-next, .pagination a, nav a"):
        href = (node.get("href") or "").strip()
        text = node.get_text(" ", strip=True)
        aria = (node.get("aria-label") or "").strip()
        if href and (text in NEXT_TEXTS or "次" in text or "next" in text.lower() or "次" in aria):
            candidates.append(href)
    for node in soup.find_all("a"):
        href = (node.get("href") or "").strip()
        text = node.get_text(" ", strip=True)
        if href and text in NEXT_TEXTS:
            candidates.append(href)

    for href in candidates:
        if href.startswith("#") or href.lower().startswith("javascript:"):
            continue
        if _is_http(current):
            nxt = urljoin(current, href)
            if urlparse(nxt).netloc != urlparse(current).netloc:
                continue
            if nxt.rstrip("/") == current.rstrip("/"):
                continue
            return nxt
        parent = Path(current).resolve().parent
        nxt_path = (parent / href).resolve()
        if nxt_path.exists() and str(nxt_path) != str(Path(current).resolve()):
            return str(nxt_path)
    return None


def page_delay() -> float:
    return random.uniform(PAGE_SLEEP_MIN, PAGE_SLEEP_MAX)


def fetch_html(client: httpx.Client, url: str) -> str:
    response = client.get(url)
    response.raise_for_status()
    return response.text


def scrape_paginated(start: str, max_pages: int) -> list[ParkingRow]:
    """一覧の「次へ」を追い、ページ間は 1.5〜2.0 秒空ける。"""
    rows: list[ParkingRow] = []
    seen_pages: set[str] = set()
    current = start
    is_url = _is_http(start)
    headers = {"User-Agent": NOMINATIM_USER_AGENT, "Accept-Language": "ja,en;q=0.8"}
    client = httpx.Client(headers=headers, follow_redirects=True, timeout=30.0) if is_url else None
    try:
        for index in range(max_pages):
            if not current or current in seen_pages:
                break
            if index > 0:
                delay = page_delay()
                print(f"  次ページまで {delay:.1f} 秒待機します。", flush=True)
                time.sleep(delay)
            seen_pages.add(current)
            print(f"ページ {index + 1}: {current}", flush=True)
            if is_url:
                assert client is not None
                html = fetch_html(client, current)
            else:
                html = Path(current).read_text(encoding="utf-8")
            page_rows = parse_listings_html(html, source_url=current)
            print(f"  {len(page_rows)} 件取得", flush=True)
            rows.extend(page_rows)
            soup = BeautifulSoup(html, "html.parser")
            current = find_next_page(soup, current) or ""
        if current and current not in seen_pages:
            print(f"最大ページ数 {max_pages} に達したため停止します。", flush=True)
    finally:
        if client is not None:
            client.close()
    return rows


def address_queries(address: str) -> list[str]:
    """Nominatim が番地表記で落ちることがあるので、丁目までの候補も試す。"""
    queries = [f"{address}, Japan", address]
    chome = re.sub(r"(\d+)-\d+(?:-\d+)?$", r"\1丁目", address)
    if chome != address:
        queries.append(f"{chome}, Japan")
    unique: list[str] = []
    seen: set[str] = set()
    for query in queries:
        if query not in seen:
            seen.add(query)
            unique.append(query)
    return unique


def geocode_rows(rows: list[ParkingRow]) -> None:
    geolocator = Nominatim(user_agent=NOMINATIM_USER_AGENT, timeout=15)
    first = True
    for row in rows:
        location = None
        for query in address_queries(row.address):
            if not first:
                time.sleep(NOMINATIM_SLEEP_SEC)
            first = False
            location = geolocator.geocode(query, language="ja", country_codes="jp")
            if location is not None:
                break
        if location is None:
            print(f"  座標なし: {row.name} / {row.address}", flush=True)
            continue
        row.lat = float(location.latitude)
        row.lng = float(location.longitude)
        print(f"  {row.name}: {row.lat:.6f}, {row.lng:.6f} [{row.severity}]", flush=True)


def write_geojson(rows: list[ParkingRow], path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "type": "FeatureCollection",
        "features": [row.as_geojson_feature() for row in rows],
    }
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def load_rows(args: argparse.Namespace) -> list[ParkingRow]:
    if args.from_scraped is not None:
        path = Path(args.from_scraped).resolve()
        if not path.exists():
            raise SystemExit(f"巡回JSONが見つかりません: {path}")
        print(f"夜の巡回JSONを読みます: {path}", flush=True)
        rows = load_scraped_listings(path)
        if not rows:
            raise SystemExit("巡回JSONから駐車場名・住所・備考を読めませんでした。")
        return rows
    if args.url:
        print(f"Web一覧を巡回します: {args.url}", flush=True)
        rows = scrape_paginated(args.url, args.max_pages)
        if not rows:
            raise SystemExit("ページから駐車場名・住所・備考を読めませんでした。")
        return rows
    if args.file:
        path = Path(args.file).resolve()
        if not path.exists():
            raise SystemExit(f"HTMLファイルが見つかりません: {path}")
        print(f"保存済みHTMLを読みます: {path}", flush=True)
        rows = scrape_paginated(str(path), args.max_pages)
        if not rows:
            raise SystemExit("HTMLから駐車場名・住所・備考を読めませんでした。")
        return rows
    print("モック一覧を使います。", flush=True)
    return mock_listings()


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="備考テキストから地雷パーキングを抽出し、Nominatimで座標を付ける")
    parser.add_argument("--url", help="駐車場一覧ページのURL（任意。未指定ならモック）")
    parser.add_argument("--file", "--html", dest="file", help="保存済みの一覧HTML（任意）")
    parser.add_argument(
        "--from-scraped",
        nargs="?",
        const=str(DEFAULT_SCRAPED),
        help=f"夜の巡回JSONから抽出（省略時: {DEFAULT_SCRAPED}）",
    )
    parser.add_argument("--max-pages", type=int, default=DEFAULT_MAX_PAGES, help="ページネーションの上限")
    parser.add_argument("--no-geocode", action="store_true", help="Nominatimへ投げずにJSONだけ書く")
    parser.add_argument(
        "--output",
        type=Path,
        default=DEFAULT_OUTPUT,
        help=f"出力先 GeoJSON（既定: {DEFAULT_OUTPUT}）",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    listings = load_rows(args)
    hazards = filter_hazards(listings)
    print(f"取得 {len(listings)} 件 → 地雷 {len(hazards)} 件", flush=True)
    if not hazards:
        print("地雷候補がありません。", flush=True)
        write_geojson([], args.output)
        return 0
    missing = [row for row in hazards if row.lat is None or row.lng is None]
    if args.no_geocode:
        print("ジオコードを省略します。", flush=True)
    elif not missing:
        print("巡回データに座標があるため Nominatim は使いません。", flush=True)
    else:
        print(f"Nominatim で座標を取得します（{len(missing)} 件、1件あたり1.1秒以上）。", flush=True)
        geocode_rows(missing)
    write_geojson(hazards, args.output)
    print(f"保存: {args.output}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
