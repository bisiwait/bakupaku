-- 看板画像から料金・注記を読み取った日時。
-- 管理画面の「保存済みの看板画像から料金・注記を読み直す」で、まだ読んでいない画像だけを対象にするために使う。
-- 画像を差し替えたときは NULL に戻し、読み直しの対象に戻す。
-- Supabase の SQL Editor で実行してください（何度実行しても安全です）。

ALTER TABLE public.parkings
  ADD COLUMN IF NOT EXISTS signboard_read_at TIMESTAMPTZ;

COMMENT ON COLUMN public.parkings.signboard_read_at IS
  '看板画像から料金・注記を読み取った日時。画像を差し替えたら NULL に戻す';
