-- 削除・変更申請に「対応メモ」を足す。
-- 却下の理由や、訂正した内容、返信した日などを管理画面から残すための列（公開側からは読めない）。
-- Supabase の SQL Editor で実行してください（何度実行しても安全です）。

ALTER TABLE public.removal_requests
  ADD COLUMN IF NOT EXISTS admin_note TEXT
  CHECK (admin_note IS NULL OR char_length(admin_note) <= 2000);

COMMENT ON COLUMN public.removal_requests.admin_note IS
  '管理者の対応メモ（却下の理由、訂正の内容、返信日など）。公開側には出さない';
