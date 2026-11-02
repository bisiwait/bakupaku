import { getSupabaseAdmin } from "@/lib/supabase-admin";

export type GeminiUsageSource =
  | "signboard_crawl"
  | "signboard_auto_ocr"
  | "admin_kanban"
  | "admin_report"
  | "user_report_approve"
  | "admin_import"
  | "classify_external";

const INPUT_USD_PER_M: Record<string, number> = {
  "gemini-2.5-flash": 0.3,
  "gemini-2.5-flash-lite": 0.1,
  "gemini-3.5-flash-lite": 0.3,
};

const OUTPUT_USD_PER_M: Record<string, number> = {
  "gemini-2.5-flash": 2.5,
  "gemini-2.5-flash-lite": 0.4,
  "gemini-3.5-flash-lite": 2.5,
};

const DEFAULT_INPUT_USD = 0.3;
const DEFAULT_OUTPUT_USD = 2.5;

export function usdJpyRate(): number {
  const raw = process.env.GEMINI_USD_JPY?.trim();
  const parsed = raw ? Number(raw) : 150;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 150;
}

function ratesForModel(model: string): { input: number; output: number } {
  const key = model.trim().toLowerCase();
  return {
    input: INPUT_USD_PER_M[key] ?? DEFAULT_INPUT_USD,
    output: OUTPUT_USD_PER_M[key] ?? DEFAULT_OUTPUT_USD,
  };
}

export function estimateGeminiUsd(
  model: string,
  tokens: { prompt: number; output: number; thinking: number },
): number {
  const { input, output } = ratesForModel(model);
  const billedOutput = Math.max(0, tokens.output) + Math.max(0, tokens.thinking);
  const usd =
    (Math.max(0, tokens.prompt) * input + billedOutput * output) / 1_000_000;
  return Math.round(usd * 1_000_000) / 1_000_000;
}

function readTokenCount(meta: Record<string, unknown>, keys: string[]): number {
  for (const key of keys) {
    const value = meta[key];
    if (typeof value === "number" && Number.isFinite(value) && value >= 0) return Math.floor(value);
  }
  return 0;
}

/** @google/genai の usageMetadata からトークン数を読む。 */
export function tokensFromUsageMetadata(meta: unknown): {
  prompt: number;
  output: number;
  thinking: number;
} {
  if (!meta || typeof meta !== "object") return { prompt: 0, output: 0, thinking: 0 };
  const record = meta as Record<string, unknown>;
  const prompt = readTokenCount(record, ["promptTokenCount", "prompt_token_count"]);
  const thinking = readTokenCount(record, ["thoughtsTokenCount", "thinkingTokenCount", "thoughts_token_count"]);
  let output = readTokenCount(record, ["candidatesTokenCount", "candidates_token_count"]);
  if (output === 0) {
    const total = readTokenCount(record, ["totalTokenCount", "total_token_count"]);
    if (total > prompt) output = total - prompt - thinking;
  }
  return { prompt, output, thinking };
}

export async function recordGeminiUsage(input: {
  source: GeminiUsageSource;
  model: string;
  usageMetadata?: unknown;
  promptTokens?: number;
  outputTokens?: number;
  thinkingTokens?: number;
}): Promise<void> {
  const admin = getSupabaseAdmin();
  if (!admin) return;

  const fromMeta = tokensFromUsageMetadata(input.usageMetadata);
  const prompt = input.promptTokens ?? fromMeta.prompt;
  const output = input.outputTokens ?? fromMeta.output;
  const thinking = input.thinkingTokens ?? fromMeta.thinking;
  const estimated_usd = estimateGeminiUsd(input.model, { prompt, output, thinking });

  try {
    const inserted = await admin.from("gemini_usage_events").insert({
      source: input.source,
      model: input.model.slice(0, 120),
      prompt_tokens: prompt,
      output_tokens: output,
      thinking_tokens: thinking,
      estimated_usd,
      call_count: 1,
    });
    if (inserted.error && !/gemini_usage_events|schema cache|does not exist/i.test(inserted.error.message)) {
      console.error("[gemini-usage] 記録に失敗", inserted.error.message);
    }
  } catch (error) {
    console.error("[gemini-usage] 記録に失敗", error instanceof Error ? error.message : error);
  }
}

export type GeminiDailyRow = {
  day: string;
  call_count: number;
  prompt_tokens: number;
  output_tokens: number;
  thinking_tokens: number;
  estimated_usd: number;
  estimated_jpy: number;
  by_source: Record<string, { call_count: number; estimated_usd: number }>;
};

function jstDayKey(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).format(
    date,
  );
}

export type GeminiUsageSummary = {
  available: boolean;
  days: number;
  rate_usd_jpy: number;
  rows: GeminiDailyRow[];
  total_usd: number;
  total_jpy: number;
  note: string;
};

const SOURCE_LABEL: Record<GeminiUsageSource, string> = {
  signboard_crawl: "看板巡回",
  signboard_auto_ocr: "看板保存後OCR",
  admin_kanban: "看板読み取り",
  admin_report: "報告の再解析",
  user_report_approve: "ユーザー看板の承認",
  admin_import: "看板一括読み取り",
  classify_external: "外部取り込み",
};

export function geminiSourceLabel(source: string): string {
  return SOURCE_LABEL[source as GeminiUsageSource] ?? source;
}

export async function summarizeGeminiUsage(days = 31): Promise<GeminiUsageSummary> {
  const admin = getSupabaseAdmin();
  const rate = usdJpyRate();
  const empty: GeminiUsageSummary = {
    available: false,
    days,
    rate_usd_jpy: rate,
    rows: [],
    total_usd: 0,
    total_jpy: 0,
    note: "gemini_usage_events テーブルがまだありません。supabase/migrations/add_gemini_usage_events.sql を SQL Editor で実行してください。",
  };
  if (!admin) {
    return { ...empty, note: "保存先が設定されていないため、利用記録を読めません。" };
  }

  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const listed = await admin
    .from("gemini_usage_events")
    .select("source, prompt_tokens, output_tokens, thinking_tokens, estimated_usd, call_count, created_at")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(20_000);

  if (listed.error) {
    if (/gemini_usage_events|schema cache|does not exist/i.test(listed.error.message)) return empty;
    return { ...empty, note: listed.error.message };
  }

  const byDay = new Map<string, GeminiDailyRow>();
  let totalUsd = 0;

  for (const row of listed.data ?? []) {
    const day = jstDayKey(String(row.created_at));
    if (!day) continue;
    const usd = Number(row.estimated_usd) || 0;
    const calls = Number(row.call_count) || 1;
    const source = typeof row.source === "string" ? row.source : "unknown";
    totalUsd += usd;

    const current =
      byDay.get(day) ??
      ({
        day,
        call_count: 0,
        prompt_tokens: 0,
        output_tokens: 0,
        thinking_tokens: 0,
        estimated_usd: 0,
        estimated_jpy: 0,
        by_source: {},
      } satisfies GeminiDailyRow);

    current.call_count += calls;
    current.prompt_tokens += Number(row.prompt_tokens) || 0;
    current.output_tokens += Number(row.output_tokens) || 0;
    current.thinking_tokens += Number(row.thinking_tokens) || 0;
    current.estimated_usd = Math.round((current.estimated_usd + usd) * 1_000_000) / 1_000_000;
    current.estimated_jpy = Math.round(current.estimated_usd * rate);
    const src = current.by_source[source] ?? { call_count: 0, estimated_usd: 0 };
    src.call_count += calls;
    src.estimated_usd = Math.round((src.estimated_usd + usd) * 1_000_000) / 1_000_000;
    current.by_source[source] = src;
    byDay.set(day, current);
  }

  const rows = [...byDay.values()].sort((a, b) => b.day.localeCompare(a.day));
  return {
    available: true,
    days,
    rate_usd_jpy: rate,
    rows,
    total_usd: Math.round(totalUsd * 1_000_000) / 1_000_000,
    total_jpy: Math.round(totalUsd * rate),
    note: "API の usage と公開料金表から算出した概算です。請求書（AI Studio の課金）と数円〜数十円ずれることがあります。",
  };
}
