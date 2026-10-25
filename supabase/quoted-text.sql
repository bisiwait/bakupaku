-- 既存の parkings に、看板注記の原文抜粋を足す。
-- 新規に schema.sql から作る場合も、この列は schema.sql に含まれます。
ALTER TABLE parkings ADD COLUMN IF NOT EXISTS quoted_text TEXT;

COMMENT ON COLUMN parkings.quoted_text IS '看板に書かれていた注記の抜粋。施設の評価ではない。';
