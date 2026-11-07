"""hazard_parkings.json を Supabase の public.hazard_parkings へ Upsert する。

有償APIは使わない。認証は service role（無料枠の REST）のみ。
unique_key = MD5(名前|住所) で差分更新する。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_INPUT = ROOT / "hazard_parkings.json"
TABLE = "hazard_parkings"
PARKINGS_TABLE = "parkings"
BATCH_SIZE = 100


def estimate_damage_from_text(notes: str, traps: list[str]) -> int:
    """注記と罠種別から想定差額を試算する（TypeScript の simulate と同じロジック）。"""
    if not notes.strip() or not traps:
        return 0
    payload = json.dumps({"text": notes, "trapTypes": traps}, ensure_ascii=False)
    try:
        proc = subprocess.run(
            ["npx", "tsx", str(ROOT / "scripts" / "compute-damage-cli.ts")],
            input=payload,
            capture_output=True,
            text=True,
            cwd=str(ROOT),
            timeout=90,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired) as error:
        print(f"  ! 被害額試算を呼べませんでした: {error}", flush=True)
        return 0
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout or "").strip().splitlines()
        print(f"  ! 被害額試算に失敗: {detail[0] if detail else proc.returncode}", flush=True)
        return 0
    try:
        parsed = json.loads(proc.stdout or "{}")
    except json.JSONDecodeError:
        return 0
    damage = parsed.get("damage")
    return int(damage) if isinstance(damage, (int, float)) and damage > 0 else 0


FLAG_LABELS = {
    "no_repeat": "繰り返しなし",
    "bay_limited": "特定車室限定",
    "specific_day": "特定日・繁忙期除外",
    "night_only": "夜間限定の誤認",
    "midnight_reset": "当日24時リセット",
}

FLAG_TO_TRAP = {
    "no_repeat": "NO_REPEAT_CAP",
    "bay_limited": "BAY_LIMITED_CAP",
    "specific_day": "SPECIFIC_DAY_EXCLUDED",
    "night_only": "SPECIFIC_DAY_EXCLUDED",
    "midnight_reset": "RESET_AT_MIDNIGHT",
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


def write_admin_log(
    client: Any,
    *,
    total_found: int,
    new_added: int,
    status: str,
    error_message: str | None = None,
) -> None:
    """管理画面の巡回ステータスに、地雷抽出の実行結果を残す。失敗しても本体は止めない。"""
    try:
        client.table("scrape_logs").insert(
            {
                "target_area": "(地雷抽出)",
                "total_found": int(total_found),
                "new_added": int(new_added),
                "status": status,
                "error_message": (error_message or None) and error_message[:500],
            }
        ).execute()
    except Exception as error:  # noqa: BLE001
        print(f"管理ログを書けませんでした: {error}", flush=True)


def upsert_batches(client: Any, rows: list[dict[str, Any]], table: str, on_conflict: str) -> None:
    for index in range(0, len(rows), BATCH_SIZE):
        chunk = rows[index : index + BATCH_SIZE]
        client.table(table).upsert(chunk, on_conflict=on_conflict).execute()
        print(f"  {table} Upsert {index + 1}–{index + len(chunk)} / {len(rows)}", flush=True)


def stable_parking_id(name: str, lat: float, lng: float) -> str:
    payload = f"bakupaku:{name}:{lat:.5f}:{lng:.5f}".encode("utf-8")
    digest = hashlib.sha256(payload).hexdigest()
    return f"{digest[:8]}-{digest[8:12]}-4{digest[13:16]}-8{digest[17:20]}-{digest[20:32]}"


def normalize_name(name: str) -> str:
    return "".join(name.split())


def distance_meters(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    to_rad = math.radians
    d_lat = to_rad(lat1 - lat2)
    d_lng = to_rad(lng1 - lng2)
    a = math.sin(d_lat / 2) ** 2 + math.cos(to_rad(lat1)) * math.cos(to_rad(lat2)) * math.sin(d_lng / 2) ** 2
    return 2 * 6_371_000 * math.asin(min(1.0, math.sqrt(a)))


def fetch_existing_parkings(client: Any) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    start = 0
    page = 1000
    columns = "id,name,latitude,longitude,sign_data_source,signboard_image_path,photo_url"
    while True:
        try:
            response = (
                client.table(PARKINGS_TABLE)
                .select(columns)
                .order("id")
                .range(start, start + page - 1)
                .execute()
            )
        except Exception:
            response = (
                client.table(PARKINGS_TABLE)
                .select("id,name,latitude,longitude")
                .order("id")
                .range(start, start + page - 1)
                .execute()
            )
        chunk = response.data or []
        rows.extend(chunk)
        if len(chunk) < page:
            break
        start += page
    return rows


def match_parking_id(
    existing: list[dict[str, Any]],
    name: str,
    lat: float,
    lng: float,
    reserved: set[str],
) -> str:
    own = stable_parking_id(name, lat, lng)
    if any(row.get("id") == own for row in existing):
        return own
    key = normalize_name(name)
    for row in existing:
        row_id = str(row.get("id") or "")
        if row_id in reserved:
            continue
        if normalize_name(str(row.get("name") or "")) == key:
            return row_id
    nearest_id = ""
    nearest_m = 9.0
    for row in existing:
        row_id = str(row.get("id") or "")
        if row_id in reserved:
            continue
        try:
            meters = distance_meters(lat, lng, float(row["latitude"]), float(row["longitude"]))
        except (KeyError, TypeError, ValueError):
            continue
        if meters <= 8 and meters < nearest_m:
            nearest_m = meters
            nearest_id = row_id
    return nearest_id or own


def trap_types_of(props: dict[str, Any]) -> list[str]:
    flags = props.get("hazard_flags") or []
    traps: list[str] = []
    for flag in flags:
        trap = FLAG_TO_TRAP.get(str(flag))
        if trap and trap not in traps:
            traps.append(trap)
    return traps


def danger_level_of(traps: list[str], severity: str) -> int:
    if severity == "HIGH" or len(traps) >= 3:
        return 3
    if "RESET_AT_MIDNIGHT" in traps and "SPECIFIC_DAY_EXCLUDED" in traps:
        return 3
    if len(traps) >= 2:
        return 2
    if traps and traps[0] in {"SPECIFIC_DAY_EXCLUDED", "NO_REPEAT_CAP"}:
        return 2
    return 1 if traps else 2


def is_image_backed(row: dict[str, Any]) -> bool:
    if row.get("signboard_image_path"):
        return True
    return str(row.get("sign_data_source") or "").strip() == "signboard_image"


def feature_to_parking(feature: dict[str, Any], existing: list[dict[str, Any]], reserved: set[str]) -> dict[str, Any] | None:
    props = feature.get("properties") or {}
    name = str(props.get("name") or "").strip()[:80]
    address = str(props.get("address") or "").strip()[:160] or None
    notes = str(props.get("notes") or props.get("evidence_text") or "").strip()
    point = coords_of(feature)
    traps = trap_types_of(props)
    if not name or point is None or not traps or not notes:
        return None
    lat, lng = point
    parking_id = match_parking_id(existing, name, lat, lng, reserved)
    reserved.add(parking_id)
    now = datetime.now(timezone.utc).isoformat()
    labels = reasons_of(props)
    condition = f"読み取った条件: {'、'.join(labels)}。" if labels else ""
    summary = f"{condition}{notes[:180]}看板の原文と照合してください。"[:500]
    if len(summary) < 10:
        summary = "看板の例外条件を転記した地雷候補です。原文と照合してください。"
    photo = props.get("photo_url")
    photo_url = photo if isinstance(photo, str) and photo.startswith("https://") else None
    damage = estimate_damage_from_text(notes, traps)
    payload: dict[str, Any] = {
        "id": parking_id,
        "name": name,
        "address": address,
        "latitude": lat,
        "longitude": lng,
        "danger_level": danger_level_of(traps, severity_of(props)),
        "trap_types": traps,
        "summary_warning": summary,
        "quoted_text": notes[:400],
        "estimated_damage": damage,
        "sign_data_source": "hazard_text",
        "sign_data_source_at": now,
    }
    if photo_url:
        payload["photo_url"] = photo_url
    return payload


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="地雷パーキング GeoJSON を Supabase へ Upsert する")
    parser.add_argument("--input", type=Path, default=DEFAULT_INPUT, help="hazard_parkings.json のパス")
    parser.add_argument("--dry-run", action="store_true", help="送信せず件数だけ出す")
    parser.add_argument("--also-parkings", action="store_true", help="公開用 parkings テーブルにも Upsert する")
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

    if args.dry_run:
        print("dry-run のため送信しません。", flush=True)
        return 0

    url = (os.environ.get("SUPABASE_URL") or os.environ.get("NEXT_PUBLIC_SUPABASE_URL") or "").strip()
    key = (os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or "").strip()
    if not url or not key:
        raise SystemExit("環境変数 SUPABASE_URL（または NEXT_PUBLIC_SUPABASE_URL）と SUPABASE_SERVICE_ROLE_KEY が必要です。")

    from supabase import create_client

    client = create_client(url, key)
    if not rows:
        print("Upsert する行がありません。", flush=True)
        write_admin_log(client, total_found=len(features), new_added=0, status="success", error_message="抽出0件")
        return 0

    try:
        existing = fetch_existing_keys(client)
        incoming = {row["unique_key"] for row in rows}
        added = len(incoming - existing)
        updated = len(incoming & existing)
        print(f"既存キー: {len(existing)} 件 → 追加見込み {added} / 更新見込み {updated}", flush=True)
        upsert_batches(client, rows, TABLE, "unique_key")
        print(f"完了: hazard_parkings 追加 {added} 件, 更新 {updated} 件", flush=True)

        published = 0
        if args.also_parkings:
            current = fetch_existing_parkings(client)
            reserved: set[str] = set()
            parking_rows: list[dict[str, Any]] = []
            photo_patches: list[dict[str, Any]] = []
            skipped_protected = 0
            for feature in features:
                parking = feature_to_parking(feature, current, reserved)
                if parking is None:
                    continue
                prev = next((row for row in current if row.get("id") == parking["id"]), None)
                if prev and is_image_backed(prev):
                    photo = parking.get("photo_url")
                    if photo and not prev.get("photo_url"):
                        photo_patches.append({"id": parking["id"], "photo_url": photo})
                    else:
                        skipped_protected += 1
                    continue
                parking_rows.append(parking)
            print(
                f"公開 parkings へ 全文 {len(parking_rows)} 件 / 看板OCR済みスキップ {skipped_protected} / 写真のみ {len(photo_patches)} 件",
                flush=True,
            )
            if parking_rows:
                upsert_batches(client, parking_rows, PARKINGS_TABLE, "id")
                print(f"完了: parkings 全文 {len(parking_rows)} 件", flush=True)
            if photo_patches:
                upsert_batches(client, photo_patches, PARKINGS_TABLE, "id")
                print(f"完了: parkings 写真のみ {len(photo_patches)} 件", flush=True)
            published = len(parking_rows) + len(photo_patches)
        write_admin_log(
            client,
            total_found=len(features),
            new_added=added,
            status="success",
            error_message=f"更新{updated} / 公開{published}",
        )
    except Exception as error:
        write_admin_log(
            client,
            total_found=len(features),
            new_added=0,
            status="error",
            error_message=f"{type(error).__name__}: {error}",
        )
        raise
    return 0


if __name__ == "__main__":
    sys.exit(main())
