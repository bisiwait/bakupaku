-- バクパク 被害報告
-- Supabase の SQL Editor で、このファイルをそのまま実行する。
-- 地図の駐車場マスタは更新しない。受付は pending、公開できる SELECT は approved だけ。
-- INSERT は pending のみ。投稿者が自分の報告を approved にして公開できないようにしている。

CREATE TABLE IF NOT EXISTS public.parking_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    parking_name TEXT NOT NULL,
    address TEXT,
    lat DOUBLE PRECISION,
    lng DOUBLE PRECISION,
    photo_url TEXT,
    damage_amount INTEGER DEFAULT 0,
    trap_type TEXT,
    comment TEXT,
    status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    metadata JSONB DEFAULT '{}'::jsonb
);

COMMENT ON TABLE public.parking_reports IS '現地からの看板写真と請求額の受付。承認前は地図に出ない。';
COMMENT ON COLUMN public.parking_reports.photo_url IS 'parking-reports バケット内のオブジェクトパス。外部URLは入れない。';
COMMENT ON COLUMN public.parking_reports.damage_amount IS '投稿者が書いた支払額。看板の最大料金そのものではない。';

CREATE INDEX IF NOT EXISTS parking_reports_status_created_idx
    ON public.parking_reports (status, created_at DESC);

ALTER TABLE public.parking_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public insert to parking_reports" ON public.parking_reports;
CREATE POLICY "Allow public insert to parking_reports"
ON public.parking_reports
FOR INSERT
TO anon, authenticated
WITH CHECK (status = 'pending');

DROP POLICY IF EXISTS "Allow public select approved reports" ON public.parking_reports;
CREATE POLICY "Allow public select approved reports"
ON public.parking_reports
FOR SELECT
TO anon, authenticated
USING (status = 'approved');

GRANT INSERT, SELECT ON public.parking_reports TO anon, authenticated;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
    (
        'parking-reports',
        'parking-reports',
        false,
        4194304,
        ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
    ),
    (
        'report-photos',
        'report-photos',
        true,
        4194304,
        ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
    )
ON CONFLICT (id) DO UPDATE
SET
    public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;
