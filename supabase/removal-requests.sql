-- 既に schema.sql を実行済みのプロジェクトへ、削除・修正申請テーブルだけを追加する。
-- Supabase SQL Editor で、このファイルだけを実行する。
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
SET search_path TO public, extensions;

CREATE TABLE IF NOT EXISTS removal_requests (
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

DROP POLICY IF EXISTS removal_requests_insert_public ON removal_requests;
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
