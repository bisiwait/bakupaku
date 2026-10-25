-- バクパク（BAKUPAKU）
-- Supabase SQL Editor、または psql で実行する。
-- 駐車場の客観的な看板表記と、被害報告だけを保存する。

-- Supabase では PostGIS が extensions スキーマに入る。
-- public だけを見ていると st_makepoint が見つからず、作成処理全体が巻き戻る。
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
SET search_path TO public, extensions;

-- 駐車場マスタ
CREATE TABLE parkings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(255) NOT NULL,
    address TEXT,
    operator_name VARCHAR(100),
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    danger_level INT DEFAULT 1 CHECK (danger_level BETWEEN 1 AND 3), -- 1:注意, 2:警戒, 3:上限適用外リスク
    trap_types TEXT[] NOT NULL DEFAULT '{}', -- 例: ['RESET_AT_MIDNIGHT', 'SPECIFIC_DAY_EXCLUDED', 'NO_REPEAT_CAP', 'BAY_LIMITED_CAP']
    summary_warning TEXT NOT NULL, -- 看板注記の客観的な要約
    quoted_text TEXT, -- 看板注記または投稿の抜粋。施設の評価ではない
    photo_url TEXT,
    estimated_damage INT, -- 想定差額。最大料金が全体に1回効くと期待した額との差
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 空間検索用インデックス
CREATE INDEX parkings_geo_idx ON parkings USING GIST (
    CAST(ST_SetSRID(ST_MakePoint(longitude, latitude), 4326) AS geography)
);

CREATE INDEX parkings_danger_idx ON parkings (danger_level);

-- 被害報告（UGC）
CREATE TABLE trap_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    parking_id UUID REFERENCES parkings(id) ON DELETE CASCADE,
    trap_types TEXT[] NOT NULL DEFAULT '{}',
    actual_paid_amount INT,
    comment TEXT NOT NULL,
    photo_url TEXT NOT NULL,
    is_approved BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX trap_reports_parking_idx ON trap_reports (parking_id);

COMMENT ON TABLE parkings IS '看板の表記から転記した駐車場マスタ。施設の人格的評価は持たない。';
COMMENT ON COLUMN parkings.danger_level IS '1:注意 2:警戒 3:上限が外れやすい条件が重なる（表示上の爆死リスク）';
COMMENT ON COLUMN parkings.summary_warning IS '看板に書かれている例外条件の転記';
COMMENT ON TABLE trap_reports IS '利用者が看板表記または請求額の事実を投稿する報告';

-- 近傍検索。radius_m はメートル。geography なので球面距離。
CREATE OR REPLACE FUNCTION nearby_parkings(
    lat DOUBLE PRECISION,
    lng DOUBLE PRECISION,
    radius_m INTEGER DEFAULT 3000
)
RETURNS SETOF parkings
LANGUAGE sql
STABLE
AS $$
    SELECT p.*
    FROM parkings AS p
    WHERE ST_DWithin(
        CAST(ST_SetSRID(ST_MakePoint(p.longitude, p.latitude), 4326) AS geography),
        CAST(ST_SetSRID(ST_MakePoint(lng, lat), 4326) AS geography),
        radius_m
    )
    ORDER BY ST_Distance(
        CAST(ST_SetSRID(ST_MakePoint(p.longitude, p.latitude), 4326) AS geography),
        CAST(ST_SetSRID(ST_MakePoint(lng, lat), 4326) AS geography)
    );
$$;

ALTER TABLE parkings ENABLE ROW LEVEL SECURITY;
ALTER TABLE trap_reports ENABLE ROW LEVEL SECURITY;

CREATE POLICY parkings_select_all
    ON parkings
    FOR SELECT
    TO anon, authenticated
    USING (true);

CREATE POLICY parkings_insert_public
    ON parkings
    FOR INSERT
    TO anon, authenticated
    WITH CHECK (
        char_length(name) BETWEEN 1 AND 80
        AND char_length(summary_warning) BETWEEN 10 AND 500
        AND danger_level BETWEEN 1 AND 3
        AND latitude BETWEEN 24 AND 46
        AND longitude BETWEEN 122 AND 154
    );

CREATE POLICY trap_reports_select_approved
    ON trap_reports
    FOR SELECT
    TO anon, authenticated
    USING (is_approved = true);

CREATE POLICY trap_reports_insert_public
    ON trap_reports
    FOR INSERT
    TO anon, authenticated
    WITH CHECK (
        char_length(comment) BETWEEN 10 AND 800
        AND char_length(photo_url) BETWEEN 8 AND 450000
        AND cardinality(trap_types) >= 1
    );

GRANT SELECT, INSERT ON parkings TO anon, authenticated;
GRANT SELECT, INSERT ON trap_reports TO anon, authenticated;
GRANT EXECUTE ON FUNCTION nearby_parkings(DOUBLE PRECISION, DOUBLE PRECISION, INTEGER) TO anon, authenticated;

-- 権利者からの削除・修正申請。本文は公開しない。
CREATE TABLE removal_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    applicant_role TEXT NOT NULL CHECK (applicant_role IN ('operator', 'owner', 'user', 'other')),
    parking_name TEXT NOT NULL CHECK (char_length(parking_name) BETWEEN 1 AND 120),
    parking_url TEXT CHECK (parking_url IS NULL OR char_length(parking_url) BETWEEN 1 AND 500),
    email TEXT NOT NULL CHECK (char_length(email) BETWEEN 5 AND 200),
    reason TEXT NOT NULL CHECK (reason IN ('revised', 'closed', 'inaccurate', 'other')),
    detail TEXT NOT NULL CHECK (char_length(detail) BETWEEN 10 AND 2000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE removal_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY removal_requests_insert_public
    ON removal_requests
    FOR INSERT
    TO anon, authenticated
    WITH CHECK (
        applicant_role IN ('operator', 'owner', 'user', 'other')
        AND reason IN ('revised', 'closed', 'inaccurate', 'other')
        AND char_length(parking_name) BETWEEN 1 AND 120
        AND char_length(email) BETWEEN 5 AND 200
        AND char_length(detail) BETWEEN 10 AND 2000
        AND (parking_url IS NULL OR char_length(parking_url) <= 500)
    );

GRANT INSERT ON removal_requests TO anon, authenticated;
