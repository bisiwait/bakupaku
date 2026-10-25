# Supabase Storage の `parking-signs` バケットへ、画像を1枚アップロードして公開URLを取れるか確かめる。
# スクレイピング本体（scrape_gmaps_parkings.py）に組み込む前の、疎通確認用。
#
# 使い方（リポジトリのルートで）:
#   pip install supabase requests python-dotenv
#   python scripts/test_upload_single.py

from __future__ import annotations

import os
import sys
import uuid
from pathlib import Path

import requests
from dotenv import load_dotenv

SAMPLE_IMAGE_URL = "https://images.unsplash.com/photo-1506521781263-d8422e82f27a?w=800"
BUCKET = "parking-signs"
ROOT = Path(__file__).resolve().parents[1]


def load_env() -> str | None:
    """ルートの .env.local を優先し、無ければ .env を読む。読んだファイル名を返す。"""
    for name in (".env.local", ".env"):
        path = ROOT / name
        if path.exists():
            load_dotenv(path)
            return name
    return None


def main() -> int:
    loaded = load_env()
    url = (os.environ.get("NEXT_PUBLIC_SUPABASE_URL") or "").strip()
    key = (os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or "").strip()
    if not url or not key:
        source = loaded or ".env.local / .env（どちらも見つかりません）"
        print(
            "エラー: NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY を設定してください。"
            f"（読み込み元: {source}）",
            file=sys.stderr,
        )
        return 1
    print(f"環境変数を {loaded} から読み込みました。")

    try:
        from supabase import create_client
    except ImportError:
        print("エラー: supabase が入っていません。`pip install supabase requests python-dotenv` を実行してください。", file=sys.stderr)
        return 1

    client = create_client(url, key)

    # 1. サンプル画像をダウンロードする。
    print(f"サンプル画像を取得します: {SAMPLE_IMAGE_URL}")
    try:
        response = requests.get(SAMPLE_IMAGE_URL, headers={"User-Agent": "Mozilla/5.0 (bakupaku-upload-test)"}, timeout=15)
        response.raise_for_status()
    except Exception as error:
        print(f"エラー: 画像をダウンロードできませんでした: {error}", file=sys.stderr)
        return 1
    image = response.content
    print(f"  -> {len(image):,} バイト取得")

    # 2. バケットが無ければ、公開バケットとして作る。
    try:
        client.storage.get_bucket(BUCKET)
        print(f"バケット `{BUCKET}` を確認しました。")
    except Exception:
        print(f"バケット `{BUCKET}` が無いため、公開バケットとして作成します。")
        try:
            client.storage.create_bucket(
                BUCKET,
                options={
                    "public": True,
                    "file_size_limit": 5 * 1024 * 1024,
                    "allowed_mime_types": ["image/jpeg", "image/png", "image/webp", "image/gif"],
                },
            )
        except Exception as error:
            print(f"エラー: バケットを作成できませんでした: {error}", file=sys.stderr)
            return 1

    # 3. アップロードする（同じパスなら上書き）。
    path = f"scraped/test_{uuid.uuid4()}.jpg"
    try:
        client.storage.from_(BUCKET).upload(
            path=path,
            file=image,
            file_options={"content-type": "image/jpeg", "upsert": "true"},
        )
    except Exception as error:
        print(f"エラー: アップロードに失敗しました: {error}", file=sys.stderr)
        return 1
    print(f"アップロード成功: {BUCKET}/{path}")

    # 4. 公開URLを取り、実際に読めるかも確かめる。
    public_url = client.storage.from_(BUCKET).get_public_url(path)
    if isinstance(public_url, str):
        public_url = public_url.rstrip("?")
    print(f"公開URL: {public_url}")
    try:
        check = requests.get(public_url, timeout=15)
        print(f"公開URLの確認: HTTP {check.status_code} / {check.headers.get('content-type', '?')} / {len(check.content):,} バイト")
        if check.status_code != 200:
            print("警告: 公開URLから読めません。バケットが public になっているか確認してください。", file=sys.stderr)
            return 1
    except Exception as error:
        print(f"警告: 公開URLを確認できませんでした: {error}", file=sys.stderr)
        return 1

    print("疎通確認に成功しました。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
