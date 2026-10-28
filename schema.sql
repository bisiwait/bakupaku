-- 地雷パーキング（hazard_parkings）
-- Supabase SQL Editor にそのまま貼り付けて実行する。
-- 既存の parkings テーブルとは別。無料枠の PostGIS を使う。

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
SET search_path TO public, extensions;

CREATE TABLE IF NOT EXISTS public.hazard_parkings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    unique_key TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    address TEXT NOT NULL,
    location geography(Point, 4326) NOT NULL,
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    severity TEXT NOT NULL CHECK (severity IN ('HIGH', 'MEDIUM')),
    hazard_reasons TEXT[] NOT NULL DEFAULT '{}',
    evidence_text TEXT NOT NULL,
    raw_pricing TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT hazard_parkings_reasons_not_empty CHECK (cardinality(hazard_reasons) >= 1)
);

CREATE INDEX IF NOT EXISTS hazard_parkings_location_gix
    ON public.hazard_parkings
    USING GIST (location);

CREATE INDEX IF NOT EXISTS hazard_parkings_severity_idx
    ON public.hazard_parkings (severity);

CREATE OR REPLACE FUNCTION public.hazard_parkings_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS hazard_parkings_set_updated_at ON public.hazard_parkings;
CREATE TRIGGER hazard_parkings_set_updated_at
    BEFORE UPDATE ON public.hazard_parkings
    FOR EACH ROW
    EXECUTE PROCEDURE public.hazard_parkings_touch_updated_at();

COMMENT ON TABLE public.hazard_parkings IS '備考テキストから抽出した地雷パーキング。unique_key で Upsert する。';
COMMENT ON COLUMN public.hazard_parkings.unique_key IS 'MD5(名前|住所)。重複時は上書き。';
COMMENT ON COLUMN public.hazard_parkings.location IS 'SRID 4326 の Point。経度・緯度の順。';
COMMENT ON COLUMN public.hazard_parkings.hazard_reasons IS '当たった地雷ルール（日本語ラベル）。';
COMMENT ON COLUMN public.hazard_parkings.evidence_text IS '判定の根拠になった原文備考。';

ALTER TABLE public.hazard_parkings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS hazard_parkings_select_all ON public.hazard_parkings;
CREATE POLICY hazard_parkings_select_all
    ON public.hazard_parkings
    FOR SELECT
    TO anon, authenticated
    USING (true);

GRANT SELECT ON public.hazard_parkings TO anon, authenticated;
-- 書き込みは service_role（GitHub Actions / upsert スクリプト）のみ。RLS をバイパスする。
