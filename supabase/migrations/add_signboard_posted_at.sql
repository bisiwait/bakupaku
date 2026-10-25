-- 看板写真の投稿月などを残す列。Google マップの巡回（scripts/scrape_signboard_photos.py）が書き込みます。
-- Supabase の SQL Editor でそのまま実行できます（何度実行しても安全です）。
-- 先に add_signboard_image.sql を実行しておいてください。

ALTER TABLE public.parkings
    ADD COLUMN IF NOT EXISTS signboard_posted_at DATE,
    ADD COLUMN IF NOT EXISTS signboard_posted_label TEXT,
    ADD COLUMN IF NOT EXISTS signboard_source_url TEXT,
    ADD COLUMN IF NOT EXISTS signboard_checked_at TIMESTAMPTZ;

COMMENT ON COLUMN public.parkings.signboard_posted_at IS
    '看板写真が投稿された月の1日。Google マップは月単位でしか出さないため、日は常に1日。不明なら NULL。';
COMMENT ON COLUMN public.parkings.signboard_posted_label IS
    'Google マップの元の表記（例: 2021年3月）。';
COMMENT ON COLUMN public.parkings.signboard_source_url IS
    '取り込み元の写真URL（Google）。保存済みの画像そのものは signboard_image_path を使う。';
COMMENT ON COLUMN public.parkings.signboard_checked_at IS
    '看板写真の巡回を最後に行った日時。古い順に巡回するために使う。';
