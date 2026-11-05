import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { geminiSourceLabel, type GeminiUsageSource } from "@/lib/gemini-usage-labels";

export type { GeminiUsageSource } from "@/lib/gemini-usage-labels";
export { geminiSourceLabel } from "@/lib/gemini-usage-labels";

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
  by_source: Record<string, { call_count: number; estimated_usd: number; estimated_jpy: number }>;
};

export type GeminiUsageEventRow = {
  source: string;
  prompt_tokens: number;
  output_tokens: number;
  thinking_tokens: number;
  estimated_usd: number;
  call_count: number;
  created_at: string;
};

export type GeminiCostBucket = {
  call_count: number;
  estimated_usd: number;
  estimated_jpy: number;
};

export type GeminiSourceTotal = {
  source: string;
  label: string;
  call_count: number;
  estimated_usd: number;
  estimated_jpy: number;
  share_percent: number;
};

export type GeminiMonthSummary = {
  key: string;
  label: string;
  day_of_month: number;
  days_in_month: number;
  call_count: number;
  estimated_usd: number;
  estimated_jpy: number;
  projected_jpy: number;
};

function jstDayKey(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).format(
    date,
  );
}

function jstMonthKeyFromDay(dayKey: string): string | null {
  const [year, month] = dayKey.split("-");
  if (!year || !month) return null;
  return `${year}-${month}`;
}

function jstMonthLabel(monthKey: string): string {
  const [year, month] = monthKey.split("-");
  if (!year || !month) return monthKey;
  return `${Number(year)}年${Number(month)}月`;
}

function jstMonthMeta(now: Date): { monthKey: string; label: string; dayOfMonth: number; daysInMonth: number } {
  const dayKey = jstDayKey(now.toISOString());
  if (!dayKey) {
    return { monthKey: "", label: "", dayOfMonth: 1, daysInMonth: 30 };
  }
  const monthKey = jstMonthKeyFromDay(dayKey) ?? "";
  const [, , dayPart] = dayKey.split("-");
  const dayOfMonth = Number(dayPart) || 1;
  const year = Number(dayKey.slice(0, 4));
  const month = Number(dayKey.slice(5, 7));
  const daysInMonth = new Date(year, month, 0).getDate();
  return { monthKey, label: jstMonthLabel(monthKey), dayOfMonth, daysInMonth };
}

function roundUsd(usd: number): number {
  return Math.round(usd * 1_000_000) / 1_000_000;
}

function usdToJpy(usd: number, rate: number): number {
  return Math.round(usd * rate);
}

function addToBucket(bucket: GeminiCostBucket, usd: number, calls: number, rate: number) {
  bucket.call_count += calls;
  bucket.estimated_usd = roundUsd(bucket.estimated_usd + usd);
  bucket.estimated_jpy = usdToJpy(bucket.estimated_usd, rate);
}

function addToSourceMap(
  map: Map<string, GeminiCostBucket>,
  source: string,
  usd: number,
  calls: number,
  rate: number,
) {
  const current = map.get(source) ?? { call_count: 0, estimated_usd: 0, estimated_jpy: 0 };
  addToBucket(current, usd, calls, rate);
  map.set(source, current);
}

export function sourceTotalsFromMap(map: Map<string, GeminiCostBucket>, rate: number, totalUsd: number): GeminiSourceTotal[] {
  const denom = totalUsd > 0 ? totalUsd : 0;
  return [...map.entries()]
    .map(([source, stats]) => ({
      source,
      label: geminiSourceLabel(source),
      call_count: stats.call_count,
      estimated_usd: stats.estimated_usd,
      estimated_jpy: stats.estimated_jpy,
      share_percent: denom > 0 ? Math.round((stats.estimated_usd / denom) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.estimated_usd - a.estimated_usd);
}

export type GeminiUsageSummary = {
  available: boolean;
  days: number;
  rate_usd_jpy: number;
  rows: GeminiDailyRow[];
  total_usd: number;
  total_jpy: number;
  today: GeminiCostBucket;
  month: GeminiMonthSummary;
  by_source_month: GeminiSourceTotal[];
  by_source_period: GeminiSourceTotal[];
  note: string;
  pricing_note: string;
};

const PRICING_NOTE =
  "Gemini 公開料金（入力/出力トークン単価）と GEMINI_USD_JPY（未設定時150円）から自動計算。AI Studio の Prepay 残高・請求書と完全一致しません。";

function emptyBucket(): GeminiCostBucket {
  return { call_count: 0, estimated_usd: 0, estimated_jpy: 0 };
}

function emptyMonth(now: Date, rate: number): GeminiMonthSummary {
  const meta = jstMonthMeta(now);
  return {
    key: meta.monthKey,
    label: meta.label,
    day_of_month: meta.dayOfMonth,
    days_in_month: meta.daysInMonth,
    call_count: 0,
    estimated_usd: 0,
    estimated_jpy: 0,
    projected_jpy: 0,
  };
}

export function buildGeminiUsageSummary(
  events: GeminiUsageEventRow[],
  options: { days: number; rate: number; now?: Date },
): Omit<GeminiUsageSummary, "available" | "note"> {
  const now = options.now ?? new Date();
  const rate = options.rate;
  const meta = jstMonthMeta(now);
  const todayKey = jstDayKey(now.toISOString());
  const windowStart = new Date(now.getTime() - options.days * 86_400_000);
  const windowStartKey = jstDayKey(windowStart.toISOString());

  const byDay = new Map<string, GeminiDailyRow>();
  const bySourceMonth = new Map<string, GeminiCostBucket>();
  const bySourcePeriod = new Map<string, GeminiCostBucket>();
  const today = emptyBucket();
  const month = emptyMonth(now, rate);
  let periodUsd = 0;
  let monthUsd = 0;

  for (const row of events) {
    const created = String(row.created_at);
    const day = jstDayKey(created);
    if (!day) continue;
    if (windowStartKey && day < windowStartKey) continue;

    const usd = Number(row.estimated_usd) || 0;
    const calls = Number(row.call_count) || 1;
    const source = typeof row.source === "string" ? row.source : "unknown";
    periodUsd += usd;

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

    current.prompt_tokens += Number(row.prompt_tokens) || 0;
    current.output_tokens += Number(row.output_tokens) || 0;
    current.thinking_tokens += Number(row.thinking_tokens) || 0;
    addToBucket(current, usd, calls, rate);
    const src = current.by_source[source] ?? { call_count: 0, estimated_usd: 0, estimated_jpy: 0 };
    addToBucket(src, usd, calls, rate);
    current.by_source[source] = src;
    byDay.set(day, current);

    if (todayKey && day === todayKey) addToBucket(today, usd, calls, rate);

    const monthKey = jstMonthKeyFromDay(day);
    if (monthKey && monthKey === meta.monthKey) {
      monthUsd += usd;
      month.call_count += calls;
      addToSourceMap(bySourceMonth, source, usd, calls, rate);
    }

    addToSourceMap(bySourcePeriod, source, usd, calls, rate);
  }

  month.estimated_usd = roundUsd(monthUsd);
  month.estimated_jpy = usdToJpy(month.estimated_usd, rate);
  month.projected_jpy =
    meta.dayOfMonth > 0 ? Math.round((month.estimated_jpy / meta.dayOfMonth) * meta.daysInMonth) : month.estimated_jpy;

  const rows = [...byDay.values()].sort((a, b) => b.day.localeCompare(a.day));
  return {
    days: options.days,
    rate_usd_jpy: rate,
    rows,
    total_usd: roundUsd(periodUsd),
    total_jpy: usdToJpy(periodUsd, rate),
    today,
    month,
    by_source_month: sourceTotalsFromMap(bySourceMonth, rate, monthUsd),
    by_source_period: sourceTotalsFromMap(bySourcePeriod, rate, periodUsd),
    pricing_note: PRICING_NOTE,
  };
}

export async function summarizeGeminiUsage(days = 31): Promise<GeminiUsageSummary> {
  const admin = getSupabaseAdmin();
  const rate = usdJpyRate();
  const now = new Date();
  const empty: GeminiUsageSummary = {
    available: false,
    days,
    rate_usd_jpy: rate,
    rows: [],
    total_usd: 0,
    total_jpy: 0,
    today: emptyBucket(),
    month: emptyMonth(now, rate),
    by_source_month: [],
    by_source_period: [],
    note: "gemini_usage_events テーブルがまだありません。supabase/migrations/add_gemini_usage_events.sql を SQL Editor で実行してください。",
    pricing_note: PRICING_NOTE,
  };
  if (!admin) {
    return { ...empty, note: "保存先が設定されていないため、利用記録を読めません。" };
  }

  const fetchDays = Math.max(days, 62);
  const since = new Date(Date.now() - fetchDays * 86_400_000).toISOString();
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

  const built = buildGeminiUsageSummary((listed.data ?? []) as GeminiUsageEventRow[], { days, rate, now });
  return {
    available: true,
    ...built,
    note: "記録は API 呼び出しのたびに増えます（この機能を入れたあとの分から）。AI Studio の Prepay 残高は別画面で確認してください。",
  };
}
