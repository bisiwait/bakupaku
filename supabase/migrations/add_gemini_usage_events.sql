-- Gemini API の呼び出しごとの記録。管理画面で日別の概算費用を出す。
-- Supabase SQL Editor で実行（何度実行しても安全）。

CREATE TABLE IF NOT EXISTS public.gemini_usage_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source TEXT NOT NULL CHECK (char_length(source) BETWEEN 1 AND 64),
    model TEXT NOT NULL CHECK (char_length(model) BETWEEN 1 AND 120),
    prompt_tokens INTEGER NOT NULL DEFAULT 0 CHECK (prompt_tokens >= 0),
    output_tokens INTEGER NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
    thinking_tokens INTEGER NOT NULL DEFAULT 0 CHECK (thinking_tokens >= 0),
    estimated_usd NUMERIC(12, 6) NOT NULL DEFAULT 0 CHECK (estimated_usd >= 0),
    call_count INTEGER NOT NULL DEFAULT 1 CHECK (call_count >= 1),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS gemini_usage_events_created_idx
    ON public.gemini_usage_events (created_at DESC);

CREATE INDEX IF NOT EXISTS gemini_usage_events_source_created_idx
    ON public.gemini_usage_events (source, created_at DESC);

ALTER TABLE public.gemini_usage_events ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.gemini_usage_events IS
    'Gemini API 1回の呼び出し。service role のみ書き込み。日別集計は管理画面が行う。';
