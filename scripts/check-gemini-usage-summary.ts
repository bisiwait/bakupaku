import type { GeminiUsageEventRow } from "@/lib/gemini-usage";
import { buildGeminiUsageSummary } from "@/lib/gemini-usage";

/** 管理画面のコスト集計（日本時間・今月見込み）のスモークテスト */
const events: GeminiUsageEventRow[] = [
  {
    source: "signboard_crawl",
    prompt_tokens: 1000,
    output_tokens: 100,
    thinking_tokens: 0,
    estimated_usd: 0.0005,
    call_count: 1,
    created_at: "2026-11-05T01:00:00.000Z",
  },
  {
    source: "signboard_auto_ocr",
    prompt_tokens: 5000,
    output_tokens: 800,
    thinking_tokens: 200,
    estimated_usd: 0.004,
    call_count: 1,
    created_at: "2026-11-05T02:00:00.000Z",
  },
  {
    source: "signboard_crawl",
    prompt_tokens: 900,
    output_tokens: 90,
    thinking_tokens: 0,
    estimated_usd: 0.0004,
    call_count: 1,
    created_at: "2026-11-04T15:00:00.000Z",
  },
];

const summary = buildGeminiUsageSummary(events, {
  days: 31,
  rate: 150,
  now: new Date("2026-11-05T03:00:00.000Z"),
});

if (summary.today.call_count !== 3) throw new Error("today call_count");
if (summary.month.call_count !== 3) throw new Error("month call_count");
if (summary.by_source_month.length !== 2) throw new Error("by_source_month length");
if (summary.month.projected_jpy <= summary.month.estimated_jpy) throw new Error("projected");

console.log("gemini-usage-summary ok", summary.month.estimated_jpy, summary.month.projected_jpy);
