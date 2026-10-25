-- 管理画面から登録する看板画像。
-- Supabase の SQL Editor でそのまま実行できます（何度実行しても安全です）。

-- 1. 画像のパス（バケット parking-signboards 内のオブジェクトパス）
ALTER TABLE public.parkings
    ADD COLUMN IF NOT EXISTS signboard_image_path TEXT;

COMMENT ON COLUMN public.parkings.signboard_image_path IS
    'parking-signboards バケット内のオブジェクトパス（{parking_id}/{timestamp}.{ext}）。';

-- 2. 公開バケット（看板の控え。個人情報は含めない前提）。
--    書き込みはサーバー（service role）だけが行うため、書き込み用のポリシーは作りません。
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'parking-signboards',
    'parking-signboards',
    true,
    4194304,
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO NOTHING;
