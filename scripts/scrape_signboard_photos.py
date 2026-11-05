"""登録済みパーキングごとに Google マップの写真を巡回し、いちばん新しい看板の写真を保存する。

流れ（1か所ずつ）:
  1. 名前と住所で Google マップを検索し、DB の緯度経度から250m以内の地点だけを同じ場所とみなす。
  2. 写真ギャラリーを開き、写真を1枚ずつ開いて「投稿された月」を読む（先頭から最大 MAX_PHOTOS 枚）。
  3. 新しい順に並べ、Gemini 3.5 Flash-Lite で「料金が読める看板か」を判定する（考える量は最小。管理画面の注記読み取りは Flash のまま）。
     すでに看板画像がある地点は、保存済みより新しい投稿月の写真があるときだけ判定する（看板の更新に備える）。
  4. その写真を Supabase Storage（parking-signboards）に保存し、投稿月などを parkings に書く。
     すでに保存済みの画像より新しくないときは差し替えない。
  5. 保存直後に Gemini 2.5 Flash で看板 OCR し、料金・注記・被害額を parkings に反映する。

投稿日時は Google が月単位でしか出さないため、月の1日として保存し、元の表記（例: 2021年3月）も残す。
使い方は --help を見てください。書き込まずに試すときは --dry-run。
"""

from __future__ import annotations

import argparse
import json
import math
import os
import random
import re
import subprocess
import sys
import time
import uuid
import shutil
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parent.parent
JST = timezone(timedelta(hours=9))
BUCKET = "parking-signboards"
MAX_IMAGE_BYTES = 4 * 1024 * 1024
MATCH_RADIUS_M = 250
# 料金表の板面が画像に占める割合がこれ未満なら、全景写真などとみなして保存しない。
MIN_BOARD_AREA_PERCENT = 10
# 巡回の判定だけ安いモデル。GEMINI_MODEL（管理画面の Flash）は見ない。
# 2.5 Flash-Lite は新規プロジェクトだと 404 になるため 3.5 Flash-Lite を使う。
DEFAULT_SIGNBOARD_MODEL = "gemini-3.5-flash-lite"
DEFAULT_SIGNBOARD_THINKING = 0
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)
CHROMIUM_ARGS = [
    "--no-sandbox",
    "--disable-setuid-sandbox",
    "--disable-dev-shm-usage",
    "--disable-blink-features=AutomationControlled",
]
EXTENSIONS = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif"}


# ---------------------------------------------------------------- 純粋な関数（自己検証あり）

def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    radius = 6_371_000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    d_phi = p2 - p1
    d_lambda = math.radians(lng2 - lng1)
    a = math.sin(d_phi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(d_lambda / 2) ** 2
    return 2 * radius * math.asin(math.sqrt(a))


def coords_from_url(url: str) -> tuple[float, float] | None:
    """マップのURLから緯度経度を取り出す。地点そのものの座標（!3d!4d）を優先する。"""
    pinned = re.search(r"!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)", url)
    if pinned:
        return float(pinned.group(1)), float(pinned.group(2))
    centered = re.search(r"@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)", url)
    if centered:
        return float(centered.group(1)), float(centered.group(2))
    return None


def parse_posted(label: str, today: date | None = None) -> date | None:
    """「2021年3月」「3 か月前」などから、おおよその投稿日（月の1日 or 概算）を返す。読めなければ None。"""
    today = today or datetime.now(JST).date()
    text = re.sub(r"\s+", "", label)
    absolute = re.search(r"(\d{4})年(\d{1,2})月", text)
    if absolute:
        year, month = int(absolute.group(1)), int(absolute.group(2))
        if 1 <= month <= 12 and 2000 <= year <= today.year + 1:
            return date(year, month, 1)
        return None
    if "今日" in text or "きょう" in text:
        return today
    if "昨日" in text:
        return today - timedelta(days=1)
    if "先週" in text:
        return today - timedelta(weeks=1)
    if "先月" in text:
        return today - timedelta(days=30)
    relative = re.search(r"(\d+)(日|週間|か月|ヶ月|ヵ月|カ月|年)前", text)
    if relative:
        amount = int(relative.group(1))
        unit = relative.group(2)
        days = {"日": 1, "週間": 7, "年": 365}.get(unit, 30)
        return today - timedelta(days=amount * days)
    return None


def signboard_gemini_model() -> str:
    return os.environ.get("SIGNBOARD_GEMINI_MODEL") or DEFAULT_SIGNBOARD_MODEL


def signboard_thinking_budget() -> int:
    raw = (os.environ.get("SIGNBOARD_THINKING_BUDGET") or str(DEFAULT_SIGNBOARD_THINKING)).strip()
    try:
        return max(0, int(raw))
    except ValueError:
        return DEFAULT_SIGNBOARD_THINKING


def signboard_thinking_config(model: str):
    """Flash-Lite は level のみ、budget と level の同時指定は API が 400 で拒否する。"""
    from google.genai import types

    if "flash-lite" in model.lower():
        return types.ThinkingConfig(thinking_level="minimal")
    return types.ThinkingConfig(thinking_budget=signboard_thinking_budget())


def month_label(posted: date | None, label: str) -> str:
    return label.strip()[:30] if label.strip() else (f"{posted.year}年{posted.month}月" if posted else "")


class CreditsDepleted(Exception):
    """Gemini の前払い残高が尽きた。この夜の巡回を止める。"""


def photos_to_judge(
    candidates: list[dict],
    *,
    has_image: bool,
    saved_posted: date | None,
    replace_undated: bool,
    max_judge: int,
) -> tuple[str | None, list[dict]]:
    """Gemini に渡す写真を選ぶ。画像ありで、より新しい投稿が無ければ判定しない。"""
    ranked = newest_first(candidates)
    if not has_image:
        return None, ranked[:max_judge]
    if saved_posted is None and not replace_undated:
        return "kept_manual", []
    if saved_posted is not None:
        ranked = [item for item in ranked if item.get("posted") and item["posted"] > saved_posted]
        if not ranked:
            return "not_newer", []
    return None, ranked[:max_judge]


def newest_first(candidates: list[dict]) -> list[dict]:
    """投稿日の新しい順に並べる。日付が読めなかったものは最後。同じ日付は元の並び順を保つ。"""
    return sorted(candidates, key=lambda item: (item["posted"] is None, -(item["posted"].toordinal() if item["posted"] else 0), item["index"]))


def high_res(style: str) -> str | None:
    if "/a/" in style or "/a-/" in style:
        return None
    matched = re.search(r'url\(\s*["\']?(https://[^"\')\s]+)', style)
    if not matched:
        return None
    url = matched.group(1)
    if "googleusercontent.com" not in url and "ggpht.com" not in url:
        return None
    return re.sub(r"=w\d+(?:-h\d+)?.*", "=s1600", url)


def self_check() -> list[str]:
    errors: list[str] = []
    today = date(2026, 10, 26)
    if parse_posted("2021年3月", today) != date(2021, 3, 1):
        errors.append("absolute month")
    if parse_posted("2026年8月", today) != date(2026, 8, 1):
        errors.append("recent month")
    if parse_posted("3 週間前", today) != today - timedelta(weeks=3):
        errors.append("weeks ago")
    if parse_posted("2 か月前", today) != today - timedelta(days=60):
        errors.append("months ago")
    if parse_posted("昨日", today) != today - timedelta(days=1):
        errors.append("yesterday")
    if parse_posted("撮影日: abc", today) is not None:
        errors.append("garbage accepted")
    if parse_posted("1999年1月", today) is not None:
        errors.append("too old accepted")
    ordered = newest_first(
        [
            {"index": 0, "posted": date(2021, 3, 1)},
            {"index": 1, "posted": None},
            {"index": 2, "posted": date(2026, 8, 1)},
            {"index": 3, "posted": date(2026, 8, 1)},
        ]
    )
    if [item["index"] for item in ordered] != [2, 3, 0, 1]:
        errors.append(f"order: {[item['index'] for item in ordered]}")
    near = haversine_m(35.7006651, 139.753183, 35.7007, 139.7532)
    far = haversine_m(35.7006651, 139.753183, 35.71, 139.76)
    if not (near < 20 and far > 900):
        errors.append(f"haversine {near:.1f} {far:.1f}")
    if coords_from_url("https://www.google.co.jp/maps/place/x/@35.1,139.1,17z/data=!3d35.2!4d139.2") != (35.2, 139.2):
        errors.append("pinned coords")
    if coords_from_url("https://www.google.co.jp/maps/search/x/@35.1,139.1,17z") != (35.1, 139.1):
        errors.append("center coords")
    if high_res('background-image: url("https://lh3.googleusercontent.com/p/abc=w203-h325-k-no")') != "https://lh3.googleusercontent.com/p/abc=s1600":
        errors.append("high_res")
    if high_res('url("https://lh3.googleusercontent.com/a/xyz=w100")') is not None:
        errors.append("avatar accepted")
    photos = [
        {"index": 0, "posted": date(2026, 8, 1)},
        {"index": 1, "posted": date(2026, 10, 1)},
        {"index": 2, "posted": None},
    ]
    skip_reason, judged = photos_to_judge(
        photos, has_image=True, saved_posted=date(2026, 9, 1), replace_undated=False, max_judge=5
    )
    if skip_reason is not None or [item["index"] for item in judged] != [1]:
        errors.append("judge only newer than saved")
    skip_reason, judged = photos_to_judge(
        photos, has_image=True, saved_posted=date(2026, 10, 1), replace_undated=False, max_judge=5
    )
    if skip_reason != "not_newer" or judged:
        errors.append("skip when no newer photo")
    skip_reason, judged = photos_to_judge(
        photos, has_image=False, saved_posted=None, replace_undated=False, max_judge=2
    )
    if skip_reason is not None or [item["index"] for item in judged] != [1, 0]:
        errors.append("no image still judges newest")
    skip_reason, judged = photos_to_judge(
        photos, has_image=True, saved_posted=None, replace_undated=False, max_judge=5
    )
    if skip_reason != "kept_manual" or judged:
        errors.append("keep undated manual image")
    previous_model = os.environ.pop("SIGNBOARD_GEMINI_MODEL", None)
    previous_global = os.environ.get("GEMINI_MODEL")
    os.environ["GEMINI_MODEL"] = "gemini-2.5-flash"
    if signboard_gemini_model() != DEFAULT_SIGNBOARD_MODEL:
        errors.append("crawl model should ignore GEMINI_MODEL")
    if signboard_thinking_budget() != 0:
        errors.append("crawl thinking should default to 0")
    lite_cfg = signboard_thinking_config("gemini-3.5-flash-lite")
    if getattr(lite_cfg, "thinking_budget", None) is not None:
        errors.append("flash-lite must not set thinking_budget")
    level = getattr(lite_cfg, "thinking_level", None)
    level_name = str(getattr(level, "name", level or "")).upper()
    if level_name != "MINIMAL":
        errors.append("flash-lite thinking_level")
    pro_cfg = signboard_thinking_config("gemini-2.5-flash")
    if getattr(pro_cfg, "thinking_level", None) is not None:
        errors.append("non-lite must not set thinking_level")
    if previous_model is None:
        os.environ.pop("SIGNBOARD_GEMINI_MODEL", None)
    else:
        os.environ["SIGNBOARD_GEMINI_MODEL"] = previous_model
    if previous_global is None:
        os.environ.pop("GEMINI_MODEL", None)
    else:
        os.environ["GEMINI_MODEL"] = previous_global
    return errors


# ---------------------------------------------------------------- 外部サービス

def load_env() -> None:
    try:
        from dotenv import load_dotenv
    except ImportError:
        return
    for name in (".env.local", ".env"):
        path = ROOT / name
        if path.exists():
            load_dotenv(path)
            return


def init_clients(dry_run: bool):
    import requests  # noqa: F401  (入っていなければここで分かるように)
    from google import genai
    from supabase import create_client

    url = (os.environ.get("NEXT_PUBLIC_SUPABASE_URL") or "").strip()
    key = (os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or "").strip()
    gemini_key = (os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY") or "").strip()
    if not url or not key:
        raise SystemExit("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が必要です。")
    if not gemini_key:
        raise SystemExit("GEMINI_API_KEY が必要です。")
    return create_client(url, key), genai.Client(api_key=gemini_key)


def judge_sign(gemini, data: bytes, mime: str, db=None) -> tuple[dict | None, bool]:
    """Gemini に、料金が読める看板かを判定させる。(結果, API失敗か)。"""
    from google.genai import types

    model = signboard_gemini_model()
    prompt = (
        "この画像は、コインパーキングの料金表の看板が写っていて、料金（円）の数字が読めますか。"
        "料金表の文字が画像の主役として読めるものだけを true にしてください。"
        "駐車場の全景、自転車・車・建物・道路だけの写真、看板の一部しか写っていない写真、看板の文字が小さくて読めない写真は false です。"
        "cap_yen と unit_price_yen は、画像に実際に書かれている数字だけを答え、推測はしないでください。"
        "board_area_percent には、料金表の看板の板面が画像全体に占める面積の割合（0〜100の整数）を答えてください。"
        "料金表の板面が見当たらない、または小さな点にしか見えないときは 0 にしてください。"
        "price_text には、板面に書かれている料金の文字を、見えるとおりに（最大3か所）そのまま書き写し、読めないときは空の配列にしてください。"
        "次のJSONだけを返してください。"
        '{"is_price_sign": true/false, "confidence": 0〜1の数, "board_area_percent": 0〜100の整数, "price_text": ["板面の料金の文字"], '
        '"cap_yen": 最大料金の整数かnull, "unit_price_yen": 時間料金の整数かnull}'
    )
    try:
        response = gemini.models.generate_content(
            model=model,
            contents=[types.Part.from_bytes(data=data, mime_type=mime), prompt],
            config=types.GenerateContentConfig(
                temperature=0,
                max_output_tokens=1024 + signboard_thinking_budget(),
                thinking_config=signboard_thinking_config(model),
                response_mime_type="application/json",
            ),
        )
        from gemini_usage import record_gemini_usage

        record_gemini_usage(
            db,
            source="signboard_crawl",
            model=model,
            usage=getattr(response, "usage_metadata", None),
        )
        parsed = json.loads((response.text or "").strip())
    except Exception as error:
        message = str(error)
        if re.search(r"404|NOT_FOUND|no longer available to new", message, re.I):
            print(
                "    ! この Gemini モデルは使えません（新規キーでは 2.5 Flash-Lite が 404 になることがあります）。"
                " SIGNBOARD_GEMINI_MODEL=gemini-3.5-flash-lite を確認してください。",
                flush=True,
            )
            return None, True
        if re.search(r"402|RESOURCE_EXHAUSTED|credits? are depleted|prepay", message, re.I):
            raise CreditsDepleted(message) from error
        print(f"    ! 判定に失敗: {message[:120]}", flush=True)
        return None, True
    if not isinstance(parsed, dict) or parsed.get("is_price_sign") is not True:
        return None, False
    try:
        confidence = float(parsed.get("confidence") or 0)
    except (TypeError, ValueError):
        confidence = 0.0
    if confidence < 0.6 or (parsed.get("cap_yen") is None and parsed.get("unit_price_yen") is None):
        return None, False
    # 看板の文字を書き写せていることを必須にする。全景写真に対して料金をでっち上げる誤判定を防ぐ。
    texts = parsed.get("price_text")
    transcribed = [t for t in texts if isinstance(t, str) and re.search(r"\d", t)] if isinstance(texts, list) else []
    if not transcribed:
        return None, False
    try:
        area = float(parsed.get("board_area_percent") or 0)
    except (TypeError, ValueError):
        area = 0.0
    if area < MIN_BOARD_AREA_PERCENT:
        return None, False
    return parsed, False


def npx_tsx_argv(script: Path, *args: str) -> list[str]:
    """Windows では npx が .cmd のため cmd /c 経由で呼ぶ。"""
    base = ["npx", "tsx", str(script), *args]
    if sys.platform == "win32":
        return ["cmd", "/c", *base]
    npx = shutil.which("npx")
    if npx:
        return [npx, "tsx", str(script), *args]
    return base


def run_signboard_ocr(parking_id: str) -> dict[str, object]:
    """保存直後に看板 OCR（Gemini Flash）を走らせる。失敗しても巡回は saved のまま。"""
    script = ROOT / "scripts" / "signboard-ocr-one.ts"
    try:
        proc = subprocess.run(
            npx_tsx_argv(script, parking_id),
            cwd=str(ROOT),
            capture_output=True,
            text=True,
            timeout=120,
            env=os.environ.copy(),
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired) as error:
        return {"outcome": "read_failed", "message": str(error)[:200]}

    combined = f"{proc.stdout or ''}\n{proc.stderr or ''}"
    if re.search(r"402|RESOURCE_EXHAUSTED|credits? are depleted|prepay|GEMINI_CREDITS_DEPLETED", combined, re.I):
        raise CreditsDepleted(combined[:300])

    lines = [line.strip() for line in (proc.stdout or "").splitlines() if line.strip()]
    for line in reversed(lines):
        try:
            parsed = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(parsed, dict) and "outcome" in parsed:
            return parsed
    detail = (proc.stderr or proc.stdout or "").strip().splitlines()
    return {"outcome": "read_failed", "message": detail[0][:200] if detail else f"exit {proc.returncode}"}


def download(url: str) -> tuple[bytes, str] | None:
    import requests

    try:
        response = requests.get(url, headers={"User-Agent": USER_AGENT}, timeout=20)
    except Exception as error:
        print(f"    ! 写真を取得できませんでした: {str(error)[:100]}", flush=True)
        return None
    mime = (response.headers.get("Content-Type") or "").split(";")[0].strip().lower()
    if response.status_code != 200 or mime not in EXTENSIONS:
        print(f"    ! 写真として使えない応答です (HTTP {response.status_code}, {mime})", flush=True)
        return None
    if not response.content or len(response.content) > MAX_IMAGE_BYTES:
        print(f"    ! 写真のサイズが範囲外です ({len(response.content):,} バイト)", flush=True)
        return None
    return response.content, mime


def ensure_bucket(db) -> None:
    try:
        db.storage.get_bucket(BUCKET)
    except Exception:
        try:
            db.storage.create_bucket(
                BUCKET,
                options={"public": True, "file_size_limit": MAX_IMAGE_BYTES, "allowed_mime_types": sorted(EXTENSIONS)},
            )
        except Exception as error:
            if "already exists" not in str(error).lower():
                raise


# ---------------------------------------------------------------- 巡回

def find_place(page, row: dict) -> str | None:
    """名前と住所で検索し、DB の位置から250m以内でいちばん近い地点のURLを返す。"""
    name = str(row["name"])
    address = re.sub(r"^[^\d〒]*", "", str(row.get("address") or "")).strip()
    query = f"{name} {address}".strip()
    lat, lng = float(row["latitude"]), float(row["longitude"])
    page.goto(f"https://www.google.co.jp/maps/search/{quote(query)}?hl=ja", wait_until="domcontentloaded", timeout=45_000)
    # 候補が1件なら地点ページへ自動で移動し、複数なら一覧が出る。どちらかになるまで待つ。
    for _ in range(12):
        page.wait_for_timeout(1000)
        if "/sorry/" in page.url:
            raise RuntimeError("blocked")
        if "/maps/place/" in page.url or page.locator('a[href*="/maps/place/"]').count() > 0:
            break
    page.wait_for_timeout(800)

    if "/maps/place/" in page.url:
        found = coords_from_url(page.url)
        if found and haversine_m(lat, lng, *found) <= MATCH_RADIUS_M:
            return page.url
        return None

    best: tuple[float, str] | None = None
    for href in page.eval_on_selector_all(
        'a[href*="/maps/place/"]', "els => els.slice(0, 10).map(e => e.href)"
    ):
        found = coords_from_url(href)
        if not found:
            continue
        distance = haversine_m(lat, lng, *found)
        if distance <= MATCH_RADIUS_M and (best is None or distance < best[0]):
            best = (distance, href)
    return best[1] if best else None


def collect_candidates(page, max_photos: int) -> list[dict]:
    """ギャラリーを開き、写真を順に開いて投稿月を読む。"""
    opener = None
    for button in page.locator('button[aria-label^="写真"]').all():
        label = button.get_attribute("aria-label") or ""
        if "追加" not in label:
            opener = button
            break
    if opener is None:
        return []
    hero_url = ""
    try:
        hero_url = high_res(f'url("{opener.locator("img").first.get_attribute("src") or ""}")') or ""
    except Exception:
        pass
    opener.click()
    try:
        page.wait_for_selector("a[data-photo-index]", timeout=7_000)
    except Exception:
        # 写真が1枚しかない地点は、一覧ではなく写真ビューアがそのまま開く。
        try:
            body = page.inner_text("body")
        except Exception:
            return []
        matched = re.search(r"(写真|動画)\s*[・·\-‐–—−]\s*([^\n]{2,24})", body)
        if hero_url and matched and matched.group(1) == "写真":
            label = matched.group(2).strip()
            return [{"index": 0, "url": hero_url, "label": label, "posted": parse_posted(label)}]
        return []
    page.wait_for_timeout(800)

    items = page.locator("a[data-photo-index]")
    total = min(items.count(), max_photos)
    candidates: list[dict] = []
    for index in range(total):
        item = items.nth(index)
        style = ""
        try:
            thumb = item.locator('[style*="background-image"]').first
            style = thumb.get_attribute("style") or ""
        except Exception:
            pass
        url = high_res(style)
        if not url:
            continue
        try:
            item.click()
            page.wait_for_timeout(1000)
            body = page.inner_text("body")
        except Exception:
            continue
        matched = re.search(r"(写真|動画)\s*[・·\-‐–—−]\s*([^\n]{2,24})", body)
        if not matched or matched.group(1) == "動画":
            continue
        label = matched.group(2).strip()
        candidates.append({"index": index, "url": url, "label": label, "posted": parse_posted(label)})
    return candidates


def process(db, gemini, page, row: dict, args) -> str:
    place_url = find_place(page, row)
    if not place_url:
        return "unmatched"
    if page.url != place_url:
        page.goto(place_url, wait_until="domcontentloaded", timeout=45_000)
        page.wait_for_timeout(3000)

    candidates = collect_candidates(page, args.max_photos)
    if not candidates:
        return "no_photos"

    saved_raw = row.get("signboard_posted_at")
    saved_posted: date | None = None
    if saved_raw:
        try:
            saved_posted = date.fromisoformat(str(saved_raw)[:10])
        except ValueError:
            saved_posted = None
    skip_reason, to_judge = photos_to_judge(
        candidates,
        has_image=bool(row.get("signboard_image_path")),
        saved_posted=saved_posted,
        replace_undated=args.replace_undated,
        max_judge=args.max_judge,
    )
    if skip_reason:
        return skip_reason

    chosen = None
    chosen_data: tuple[bytes, str] | None = None
    judge_attempts = 0
    api_failures = 0
    for candidate in to_judge:
        downloaded = download(candidate["url"])
        if not downloaded:
            continue
        judge_attempts += 1
        parsed, api_failed = judge_sign(gemini, *downloaded, db=db)
        if api_failed:
            api_failures += 1
        if parsed:
            chosen, chosen_data = candidate, downloaded
            break
    if chosen is None or chosen_data is None:
        if judge_attempts > 0 and api_failures == judge_attempts:
            return "judge_failed"
        return "no_sign"

    posted: date | None = chosen["posted"]

    label = month_label(posted, chosen["label"])
    if args.dry_run:
        print(f"    (dry-run) 保存する予定: 投稿 {label} / 候補 {len(candidates)} 枚中", flush=True)
        return "dry_run"

    data, mime = chosen_data
    ensure_bucket(db)
    path = f"{row['id']}/{int(time.time() * 1000)}-{uuid.uuid4().hex[:6]}.{EXTENSIONS[mime]}"
    db.storage.from_(BUCKET).upload(path=path, file=data, file_options={"content-type": mime, "cache-control": "31536000"})
    previous = row.get("signboard_image_path")
    fields = {
        "signboard_image_path": path,
        "signboard_posted_at": posted.isoformat() if posted else None,
        "signboard_posted_label": label or None,
        "signboard_source_url": chosen["url"],
    }
    try:
        try:
            # 画像を差し替えたので、料金・注記を読み取り済みの印を外し、管理画面の「読み直し」の対象に戻す。
            db.table("parkings").update({**fields, "signboard_read_at": None}).eq("id", row["id"]).execute()
        except Exception as error:
            if "signboard_read_at" not in str(error):
                raise
            # add_signboard_read_at.sql がまだ未実行なら、その列を除いて保存する。
            db.table("parkings").update(fields).eq("id", row["id"]).execute()
    except Exception:
        db.storage.from_(BUCKET).remove([path])
        raise
    if previous and previous != path:
        try:
            db.storage.from_(BUCKET).remove([previous])
        except Exception:
            pass
    print(f"    保存: 投稿 {label}（候補 {len(candidates)} 枚中）", flush=True)
    try:
        ocr = run_signboard_ocr(str(row["id"]))
        outcome = str(ocr.get("outcome") or "read_failed")
        message = str(ocr.get("message") or "")
        if outcome == "saved":
            damage = ocr.get("estimated_damage")
            extra = f" 被害額 {damage} 円" if isinstance(damage, (int, float)) and damage else ""
            print(f"    OCR: {message}{extra}", flush=True)
            return "ocr_saved"
        print(f"    OCR ({outcome}): {message[:160]}", flush=True)
    except CreditsDepleted:
        raise
    except Exception as error:
        print(f"    ! OCR に失敗: {str(error)[:160]}", flush=True)
    return "saved"


OUTCOME_LABEL = {
    "saved": "保存した（OCR未完了）",
    "ocr_saved": "保存してOCR更新",
    "dry_run": "（試行）保存対象あり",
    "judge_failed": "Gemini判定がAPIエラーで全件失敗",
    "not_newer": "いまの画像より新しくない",
    "kept_manual": "手動で入れた画像を残した",
    "no_sign": "看板の写真が見つからない",
    "no_photos": "写真がない",
    "unmatched": "同じ地点を特定できない",
    "error": "エラー",
}


def run(args) -> int:
    load_env()
    db, gemini = init_clients(args.dry_run)
    def build(columns: str, ordered: bool):
        query = db.table("parkings").select(columns).neq("is_active", False)
        if args.no_signboard_image:
            query = query.is_("signboard_image_path", "null")
        if args.id:
            return query.eq("id", args.id)
        if ordered:
            query = query.order("signboard_checked_at", desc=False, nullsfirst=True)
        return query.limit(args.batch)

    full = "id, name, address, latitude, longitude, signboard_image_path, signboard_posted_at, signboard_checked_at"
    try:
        rows = build(full, True).execute().data or []
    except Exception as error:
        if not args.dry_run:
            raise SystemExit(
                f"対象を読めませんでした。supabase/migrations/add_signboard_posted_at.sql を実行済みか確認してください: {error}"
            )
        # 試行だけなら、列が無くても動かせる（何も書き込まないため）。
        print("注意: 投稿月などの列がまだ無いため、最小の列で試行します（保存はしません）。", flush=True)
        rows = build("id, name, address, latitude, longitude", False).execute().data or []
    print(
        f"対象 {len(rows)} 件（1回の上限 {args.batch}、写真は先頭 {args.max_photos} 枚まで確認、"
        f"判定 {signboard_gemini_model()} 考える{signboard_thinking_budget()}）",
        flush=True,
    )
    if not rows:
        return 0

    from playwright.sync_api import sync_playwright

    counts: dict[str, int] = {}
    with sync_playwright() as playwright:
        def open_browser():
            launch = {"headless": not args.headed, "args": CHROMIUM_ARGS}
            channel = os.environ.get("PLAYWRIGHT_CHANNEL", "").strip()
            if channel:
                launch["channel"] = channel
            browser = playwright.chromium.launch(**launch)
            context = browser.new_context(locale="ja-JP", viewport={"width": 1280, "height": 900}, user_agent=USER_AGENT)
            return browser, context.new_page()

        browser, page = open_browser()
        try:
            for number, row in enumerate(rows, 1):
                print(f"[{number}/{len(rows)}] {row['name']}", flush=True)
                try:
                    outcome = process(db, gemini, page, row, args)
                except CreditsDepleted:
                    print("  ! Gemini のクレジットが切れたため、今夜の巡回を止めます。未判定の地点は次回に回します。", flush=True)
                    break
                except RuntimeError as error:
                    if str(error) == "blocked":
                        print("  ! Google から一時的に制限されました。今回の巡回を止めます。", flush=True)
                        break
                    outcome = "error"
                    print(f"  ! {error}", flush=True)
                except Exception as error:
                    outcome = "error"
                    message = str(error)
                    print(f"  ! {message[:200]}", flush=True)
                    if "closed" in message or "detached" in message:
                        try:
                            browser.close()
                        except Exception:
                            pass
                        browser, page = open_browser()
                counts[outcome] = counts.get(outcome, 0) + 1
                print(f"  → {OUTCOME_LABEL.get(outcome, outcome)}", flush=True)
                # 巡回した記録。写真が無い・特定できない地点も、次の巡回は別の地点から始める。
                if not args.dry_run and outcome != "error":
                    try:
                        db.table("parkings").update({"signboard_checked_at": datetime.now(timezone.utc).isoformat()}).eq(
                            "id", row["id"]
                        ).execute()
                    except Exception as error:
                        print(f"  ! 巡回日時を書けませんでした: {str(error)[:100]}", flush=True)
                time.sleep(random.uniform(2.0, 4.0))
        finally:
            browser.close()

    summary = "、".join(f"{OUTCOME_LABEL.get(key, key)} {value} 件" for key, value in counts.items())
    print(f"\n完了: {summary}", flush=True)
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="登録済みパーキングの最新の看板写真を、Google マップから取り込む。")
    parser.add_argument("--batch", type=int, default=int(os.environ.get("SIGNBOARD_BATCH", "15")), help="1回で巡回する件数（既定15）")
    parser.add_argument("--max-photos", type=int, default=int(os.environ.get("SIGNBOARD_MAX_PHOTOS", "12")), help="1地点で投稿月を読む写真の枚数（既定12）")
    parser.add_argument("--max-judge", type=int, default=5, help="新しい順に、看板かどうかを判定する枚数の上限（既定5）。画像ありのときは、保存済みより新しい投稿月の写真だけを判定する")
    parser.add_argument("--id", help="この駐車場IDだけを処理する")
    parser.add_argument(
        "--no-signboard-image",
        action="store_true",
        help="看板画像が未登録の駐車場だけを巡回する（根拠不明の埋め込み向け）",
    )
    parser.add_argument("--dry-run", action="store_true", help="保存せず、結果だけを表示する")
    parser.add_argument("--replace-undated", action="store_true", help="投稿月の無い既存画像（手動追加分）も、巡回で見つけた写真で置き換える")
    parser.add_argument("--headed", action="store_true", help="ブラウザを表示して動かす")
    parser.add_argument("--check", action="store_true", help="日付の読み取りなどの自己検証だけを行う")
    args = parser.parse_args()

    if args.check:
        errors = self_check()
        if errors:
            print("自己検証に失敗しました:\n" + "\n".join(errors), file=sys.stderr)
            return 1
        print("自己検証に成功しました。")
        return 0
    return run(args)


if __name__ == "__main__":
    sys.exit(main())
