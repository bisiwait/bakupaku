-- 料金・注記・被害額試算の根拠（看板画像 OCR / 巡回テキスト / 手入力 など）。
-- Supabase SQL Editor で実行（何度実行しても安全）。

ALTER TABLE public.parkings
  ADD COLUMN IF NOT EXISTS sign_data_source TEXT,
  ADD COLUMN IF NOT EXISTS sign_data_source_at TIMESTAMPTZ;

COMMENT ON COLUMN public.parkings.sign_data_source IS
  'signboard_image=看板画像OCR, scraped_review=地図クチコミ等, hazard_text=地雷抽出, admin_manual=管理入力, text_recalc=注記テキストのみ再試算';

COMMENT ON COLUMN public.parkings.sign_data_source_at IS
  'sign_data_source を最後に設定した日時';
