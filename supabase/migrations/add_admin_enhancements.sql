-- バクパク 管理ダッシュボード拡張
--   1. 削除・掲載取り下げ申請（removal_requests）にステータスと駐車場への紐付けを足す
--   2. 巡回の実行ログ（scrape_logs）
--   3. 駐車場の非公開フラグ（parkings.is_active。ソフトデリート）
--
-- Supabase の SQL Editor に、このファイルの中身をそのまま貼り付けて Run する。
-- 何度実行しても壊れない（IF NOT EXISTS / IF EXISTS を使っている）。
--
-- 注意: removal_requests は supabase/removal-requests.sql で作成済みのため、
--       既存の列（applicant_role / parking_name / parking_url / email / reason / detail）は残し、
--       足りない列だけ ALTER TABLE で追加する。お問い合わせフォームはこの既存の列に書き込む。

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
SET search_path TO public, extensions;

-- ---------------------------------------------------------------
-- 1. 削除・掲載取り下げ申請
-- ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.removal_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    applicant_role TEXT NOT NULL CHECK (applicant_role IN ('operator', 'owner', 'user', 'other')),
    parking_name TEXT NOT NULL CHECK (char_length(parking_name) BETWEEN 1 AND 120),
    parking_url TEXT CHECK (parking_url IS NULL OR char_length(parking_url) BETWEEN 1 AND 500),
    email TEXT NOT NULL CHECK (char_length(email) BETWEEN 5 AND 200),
    reason TEXT NOT NULL CHECK (reason IN ('revised', 'closed', 'inaccurate', 'other')),
    detail TEXT NOT NULL CHECK (char_length(detail) BETWEEN 10 AND 2000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 対応する駐車場。駐車場を物理削除しても申請の記録は残す。
ALTER TABLE public.removal_requests
    ADD COLUMN IF NOT EXISTS parking_id UUID REFERENCES public.parkings(id) ON DELETE SET NULL;

-- 対応状況。既存の申請は未対応（pending）になる。
ALTER TABLE public.removal_requests
    ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'resolved', 'rejected'));

ALTER TABLE public.removal_requests
    ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS removal_requests_status_idx
    ON public.removal_requests (status, created_at DESC);

ALTER TABLE public.removal_requests ENABLE ROW LEVEL SECURITY;

-- 公開側からは「未対応の申請」としてしか書き込めないようにする。読み取りポリシーは作らない。
DROP POLICY IF EXISTS removal_requests_insert_public ON public.removal_requests;
CREATE POLICY removal_requests_insert_public
    ON public.removal_requests
    FOR INSERT
    TO anon, authenticated
    WITH CHECK (
        applicant_role IN ('operator', 'owner', 'user', 'other')
        AND reason IN ('revised', 'closed', 'inaccurate', 'other')
        AND char_length(parking_name) BETWEEN 1 AND 120
        AND char_length(email) BETWEEN 5 AND 200
        AND char_length(detail) BETWEEN 10 AND 2000
        AND (parking_url IS NULL OR char_length(parking_url) <= 500)
        AND status = 'pending'
        AND parking_id IS NULL
        AND resolved_at IS NULL
    );

GRANT INSERT ON public.removal_requests TO anon, authenticated;

-- ---------------------------------------------------------------
-- 2. スクレイピング実行ログ
-- ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.scrape_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    target_area TEXT,
    total_found INTEGER DEFAULT 0,
    new_added INTEGER DEFAULT 0,
    status TEXT DEFAULT 'success',
    error_message TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS scrape_logs_created_idx
    ON public.scrape_logs (created_at DESC);

-- 公開側には見せない。service role（サーバー）だけが読み書きする。
ALTER TABLE public.scrape_logs ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------
-- 3. 駐車場の非公開フラグ（ソフトデリート）
-- ---------------------------------------------------------------
ALTER TABLE public.parkings
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS parkings_inactive_idx
    ON public.parkings (id) WHERE is_active = false;

-- 公開側（anon / authenticated）からは非公開の行を見えなくする。
-- nearby_parkings は SECURITY INVOKER なので、この方針がそのまま効く。
DROP POLICY IF EXISTS parkings_select_all ON public.parkings;
CREATE POLICY parkings_select_all
    ON public.parkings
    FOR SELECT
    TO anon, authenticated
    USING (is_active IS NOT FALSE);

COMMENT ON COLUMN public.parkings.is_active IS 'false なら地図・詳細ページに出さない（掲載取り下げ。行は残す）';
COMMENT ON TABLE public.scrape_logs IS '夜の巡回の実行結果。管理画面の巡回ステータスに出す';
