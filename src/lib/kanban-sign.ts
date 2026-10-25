import { readCautionAmounts, type CautionAmounts } from "@/lib/caution-amounts";
import { assessDanger, extractRates, type KanbanOcrResult } from "@/lib/kanban-ocr";
import { TRAP_TYPES, type DangerLevel, type TrapType } from "@/lib/types";

const SLUR = /ぼったくり|ぼったく|詐欺|悪質|悪徳|極悪/;
const UNREAD = "例外条件の注記は読み取れませんでした";

export type SignDraft = {
  summary_warning: string;
  quoted_text: string | null;
  trap_types: TrapType[];
  danger_level: DangerLevel;
  estimated_damage: number | null;
};

export type SignDraftResult =
  | { ok: true; draft: SignDraft; amounts: CautionAmounts | null }
  | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asText(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function attachRates(summary: string, quote: string, reading: Record<string, unknown>): string {
  if (extractRates({ text: `${summary}\n${quote}` })) return quote;
  const rates = extractRates({
    unitMinutes: reading.unit_minutes,
    unitPrice: reading.unit_price_yen,
    capAmount: reading.cap_yen,
  });
  if (!rates) return quote;
  const sentence = `時間料金は${rates.unitMinutes}分${rates.unitPrice}円、最大料金は${rates.capAmount}円。`;
  return `${quote} ${sentence}`.trim().slice(0, 800);
}

export function signDraftFromReading(raw: unknown): SignDraftResult {
  if (!isRecord(raw)) return { ok: false, error: "読み取り結果の形式が不正です。" };
  if (raw.source !== "gemini") {
    return { ok: false, error: "画像から読み取った結果だけを保存できます。" };
  }

  const detected = Array.isArray(raw.detected_traps) ? raw.detected_traps : [];
  const trapTypes = TRAP_TYPES.filter((trap) => detected.includes(trap));
  const summary = asText(raw.summary_warning, 500);
  const quote = attachRates(summary, asText(raw.quoted_text, 800), raw);

  if (SLUR.test(summary) || SLUR.test(quote)) {
    return { ok: false, error: "評価語が含まれるため保存できません。" };
  }
  if (summary.length < 10) {
    return { ok: false, error: "注記が短すぎるため保存できません。" };
  }
  if (quote.length < 4 && summary.startsWith(UNREAD)) {
    return { ok: false, error: "看板を読み取れなかったため、保存しません。" };
  }

  const amounts = readCautionAmounts({
    summary,
    quote,
    damage: null,
    traps: trapTypes,
    preset: null,
  });
  const gap = amounts ? amounts.overlooked - amounts.cap : 0;

  return {
    ok: true,
    amounts,
    draft: {
      summary_warning: summary,
      quoted_text: quote.length > 0 ? quote : null,
      trap_types: trapTypes,
      danger_level: assessDanger(trapTypes, raw.danger_level),
      estimated_damage: gap > 0 && gap <= 1_000_000 ? gap : null,
    },
  };
}

function reading(partial: Partial<KanbanOcrResult> & Pick<KanbanOcrResult, "source" | "summary_warning" | "quoted_text" | "detected_traps">): KanbanOcrResult {
  return {
    danger_level: 1,
    estimated_damage_yen: 0,
    confidence: 0.8,
    estimate_note: "",
    unit_minutes: null,
    unit_price_yen: null,
    cap_yen: null,
    parking_name: null,
    ...partial,
  };
}

function signDraftSelfCheck(): string[] {
  const errors: string[] = [];
  const ntt = signDraftFromReading(
    reading({
      source: "gemini",
      detected_traps: ["SPECIFIC_DAY_EXCLUDED"],
      summary_warning: "時間料金は20分500円、最大料金は1600円という注記です。",
      quoted_text: "特定日は最大料金なし。",
      unit_minutes: 20,
      unit_price_yen: 500,
      cap_yen: 1600,
    }),
  );
  if (!ntt.ok || ntt.draft.estimated_damage !== 15000 || ntt.amounts?.cap !== 1600 || ntt.amounts.overlooked !== 16600) {
    errors.push(`ntt: ${JSON.stringify(ntt)}`);
  }

  const listed = signDraftFromReading(
    reading({
      source: "gemini",
      detected_traps: [],
      summary_warning: "注記は通常の最大料金です。例外条件は見当たりません。",
      quoted_text: "30分600円、最大料金4000円",
      unit_minutes: 30,
      unit_price_yen: 600,
      cap_yen: 4000,
    }),
  );
  if (!listed.ok || listed.amounts || listed.draft.estimated_damage != null || listed.draft.trap_types.length !== 0) {
    errors.push(`listed: ${JSON.stringify(listed)}`);
  }

  const keyword = signDraftFromReading(
    reading({
      source: "keyword",
      detected_traps: ["SPECIFIC_DAY_EXCLUDED"],
      summary_warning: "特定日は最大料金の対象外という注記です。",
      quoted_text: "土日祝は適用外",
    }),
  );
  if (keyword.ok) errors.push("keyword source was accepted");

  const unread = signDraftFromReading(
    reading({
      source: "gemini",
      detected_traps: [],
      summary_warning: "例外条件の注記は読み取れませんでした。看板の原文と照合してください。",
      quoted_text: "",
    }),
  );
  if (unread.ok) errors.push("unread result was accepted");

  return errors;
}

const signDraftErrors = signDraftSelfCheck();
if (signDraftErrors.length > 0) {
  throw new Error(`看板保存の自己検証に失敗しました。\n${signDraftErrors.join("\n")}`);
}
