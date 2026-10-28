"""hazard_parkings.json を Supabase の public.hazard_parkings へ Upsert する。

有償APIは使わない。認証は service role（無料枠の REST）のみ。
unique_key = MD5(名前|住所) で差分更新する。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_INPUT = ROOT / "hazard_parkings.json"
TABLE = "hazard_parkings"
BATCH_SIZE = 100

FLAG_LABELS = {
    "no_repeat": "繰り返しなし",
    "bay_limited": "特定車室限定",
    "specific_day": "特定日・繁忙期除外",
    "night_only": "夜間限定の誤認",
}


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


def unique_key(name: str, address: str) -> str:
    payload = f"{name.strip()}|{address.strip()}".encode("utf-8")
    return hashlib.md5(payload).hexdigest()


def location_ewkt(lng: float, lat: float) -> str:
    return f"SRID=4326;POINT({lng} {lat})"


def coords_of(feature: dict[str, Any]) -> tuple[float, float] | None:
    geometry = feature.get("geometry") or {}
    if geometry.get("type") == "Point":
        coords = geometry.get("coordinates") or []
        if len(coords) >= 2 and coords[0] is not None and coords[1] is not None:
            return float(coords[1]), float(coords[0])
    props = feature.get("properties") or {}
    lat, lng = props.get("lat"), props.get("lng")
    if isinstance(lat, (int, float)) and isinstance(lng, (int, float)):
        return float(lat), float(lng)
    return None


def reasons_of(props: dict[str, Any]) -> list[str]:
    reasons = props.get("reasons")
    if isinstance(reasons, list) and reasons:
        return [str(item) for item in reasons if str(item).strip()]
    flags = props.get("hazard_flags") or []
    labels = [FLAG_LABELS.get(str(flag), str(flag)) for flag in flags]
    return [label for label in labels if label]


def severity_of(props: dict[str, Any]) -> str:
    value = str(props.get("severity") or "").upper()
    return "HIGH" if value == "HIGH" else "MEDIUM"


def feature_to_row(feature: dict[str, Any]) -> dict[str, Any] | None:
    props = feature.get("properties") or {}
    name = str(props.get("name") or "").strip()
    address = str(props.get("address") or "").strip()
    notes = str(props.get("notes") or props.get("evidence_text") or "").strip()
    point = coords_of(feature)
    reasons = reasons_of(props)
    if not name or not address or point is None or not reasons or not notes:
        return None
    lat, lng = point
    now = datetime.now(timezone.utc).isoformat()
    return {
        "unique_key": unique_key(name, address),
        "name": name,
        "address": address,
        "location": location_ewkt(lng, lat),
        "latitude": lat,
        "longitude": lng,
        "severity": severity_of(props),
        "hazard_reasons": reasons,
        "evidence_text": notes,
        "raw_pricing": notes,
        "updated_at": now,
    }


def load_features(path: Path) -> list[dict[str, Any]]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if payload.get("type") == "FeatureCollection":
        return list(payload.get("features") or [])
    if isinstance(payload, list):
        return payload
    raise SystemExit("hazard_parkings.json は FeatureCollection か配列である必要があります。")


def fetch_existing_keys(client: Any) -> set[str]:
    keys: set[str] = set()
    start = 0
    page = 1000
    while True:
        response = (
            client.table(TABLE)
            .select("unique_key")
            .range(start, start + page - 1)
            .execute()
        )
        rows = response.data or []
        keys.update(str(row["unique_key"]) for row in rows if row.get("unique_key"))
        if len(rows) < page:
            break
        start += page
    return keys


def upsert_batches(client: Any, rows: list[dict[str, Any]]) -> None:
    for index in range(0, len(rows), BATCH_SIZE):
        chunk = rows[index : index + BATCH_SIZE]
        client.table(TABLE).upsert(chunk, on_conflict="unique_key").execute()
        print(f"  Upsert {index + 1}–{index + len(chunk)} / {len(rows)}", flush=True)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="地雷パーキング GeoJSON を Supabase へ Upsert する")
    parser.add_argument("--input", type=Path, default=DEFAULT_INPUT, help="hazard_parkings.json のパス")
    parser.add_argument("--dry-run", action="store_true", help="送信せず件数だけ出す")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    load_env()
    args = parse_args(argv)
    if not args.input.exists():
        raise SystemExit(f"JSON が見つかりません: {args.input}")

    features = load_features(args.input)
    rows: list[dict[str, Any]] = []
    skipped = 0
    for feature in features:
        row = feature_to_row(feature)
        if row is None:
            skipped += 1
            continue
        rows.append(row)

    print(f"読み込み: {len(features)} 件", flush=True)
    print(f"送信対象: {len(rows)} 件 / スキップ: {skipped} 件（名前・住所・座標・根拠のいずれか不足）", flush=True)

    if not rows:
        print("Upsert する行がありません。", flush=True)
        return 0

    if args.dry_run:
        print("dry-run のため送信しません。", flush=True)
        return 0

    url = (os.environ.get("SUPABASE_URL") or os.environ.get("NEXT_PUBLIC_SUPABASE_URL") or "").strip()
    key = (os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or "").strip()
    if not url or not key:
        raise SystemExit("環境変数 SUPABASE_URL（または NEXT_PUBLIC_SUPABASE_URL）と SUPABASE_SERVICE_ROLE_KEY が必要です。")

    from supabase import create_client

    client = create_client(url, key)
    existing = fetch_existing_keys(client)
    incoming = {row["unique_key"] for row in rows}
    added = len(incoming - existing)
    updated = len(incoming & existing)
    print(f"既存キー: {len(existing)} 件 → 追加見込み {added} / 更新見込み {updated}", flush=True)
    upsert_batches(client, rows)
    print(f"完了: 追加 {added} 件, 更新 {updated} 件", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
