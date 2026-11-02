import { formatYen } from "@/lib/format";
import { parseKanbanText } from "@/lib/parse-kanban";
import { simulate } from "@/lib/simulate";
import { TRAP_TYPES, type DangerLevel, type SimulateResult, type TrapType } from "@/lib/types";

/** 画像OCRと注記テキストの両方が返す、看板読み取りの公開形。 */
export type KanbanOcrResult = {
  detected_traps: TrapType[];
  danger_level: DangerLevel;
  summary_warning: string;
  quoted_text: string;
  estimated_damage_yen: number;
  confidence: number;
  source: "gemini" | "keyword";
  estimate_note: string;
  unit_minutes: number | null;
  unit_price_yen: number | null;
  cap_yen: number | null;
  parking_name: string | null;
};

function cleanParkingName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.replace(/ぼったくり|ぼったく|詐欺|悪質|悪徳/g, "").replace(/\s+/g, " ").trim().slice(0, 120);
  return trimmed.length > 0 ? trimmed : null;
}

function rateFields(rates: Rates | null): Pick<KanbanOcrResult, "unit_minutes" | "unit_price_yen" | "cap_yen"> {
  if (!rates) return { unit_minutes: null, unit_price_yen: null, cap_yen: null };
  return { unit_minutes: rates.unitMinutes, unit_price_yen: rates.unitPrice, cap_yen: rates.capAmount };
}

const UNIT_MINUTES = [10, 15, 20, 30, 60] as const;
const CARELESS_ENTRY = "2026-10-23T22:00";
const CARELESS_EXIT = "2026-10-24T10:00";
const SLUR = /ぼったくり|ぼったく|詐欺|悪質|悪徳/;

type Rates = {
  unitMinutes: number;
  unitPrice: number;
  capAmount: number;
};

function normalizeDigits(value: string): string {
  return value.replace(/[０-９]/g, (digit) => String.fromCharCode(digit.charCodeAt(0) - 0xfee0));
}

function readInt(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "string" && /^-?\d+$/.test(value.trim())) return Number(value.trim());
  return null;
}

function clampConfidence(value: unknown): number {
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(number)) return 0.4;
  const unit = number > 1 && number <= 100 && Number.isInteger(number) ? number / 100 : number;
  return Math.round(Math.min(1, Math.max(0, unit)) * 100) / 100;
}

export function assessDanger(traps: TrapType[], suggested?: unknown): DangerLevel {
  if (traps.length === 0) return 1;
  if (traps.length >= 3) return 3;
  if (traps.includes("RESET_AT_MIDNIGHT") && traps.includes("SPECIFIC_DAY_EXCLUDED")) return 3;
  if (traps.length === 2) return 2;

  const level = readInt(suggested);
  if (level === 2 && (traps[0] === "SPECIFIC_DAY_EXCLUDED" || traps[0] === "NO_REPEAT_CAP")) return 2;
  return 1;
}

export function extractRates(source: {
  text?: string;
  unitMinutes?: unknown;
  unitPrice?: unknown;
  capAmount?: unknown;
}): Rates | null {
  const text = normalizeDigits(source.text ?? "");
  const unitMatch =
    text.match(/(\d{1,2})\s*分(?:あたり|毎|につき|\/)?\s*(\d{1,3}(?:,\d{3})+|\d{1,5})\s*円/) ??
    text.match(/(\d{1,2})\s*分\s*[／/]\s*(\d{1,3}(?:,\d{3})+|\d{1,5})\s*円/);
  const hourMatch = text.match(/(?:1|１)\s*時間\s*(\d{1,3}(?:,\d{3})+|\d{1,5})\s*円/);
  const capMatch =
    text.match(/最大料金\s*(\d{1,3}(?:,\d{3})+|\d{1,6})\s*円/) ??
    text.match(/上限\s*(\d{1,3}(?:,\d{3})+|\d{1,6})\s*円/);
  const unitMinutes =
    readInt(source.unitMinutes) ??
    (unitMatch ? Number(unitMatch[1]) : hourMatch ? 60 : null);
  const unitPrice =
    readInt(source.unitPrice) ??
    (unitMatch ? Number(unitMatch[2].replaceAll(",", "")) : hourMatch ? Number(hourMatch[1].replaceAll(",", "")) : null);
  const capAmount = readInt(source.capAmount) ?? (capMatch ? Number(capMatch[1].replaceAll(",", "")) : null);

  if (
    unitMinutes === null ||
    unitPrice === null ||
    capAmount === null ||
    !UNIT_MINUTES.includes(unitMinutes as (typeof UNIT_MINUTES)[number]) ||
    unitPrice < 1 ||
    unitPrice > 10000 ||
    capAmount < 1 ||
    capAmount > 200000
  ) {
    return null;
  }

  return { unitMinutes, unitPrice, capAmount };
}

/** 金曜深夜から土曜午前まで、注記が効いたときの差額。金額が足りないときは null。 */
export function estimateCarelessDamage(traps: TrapType[], rates: Rates): SimulateResult | null {
  const outcome = simulate({
    entryAt: CARELESS_ENTRY,
    exitAt: CARELESS_EXIT,
    unitMinutes: rates.unitMinutes,
    unitPrice: rates.unitPrice,
    capAmount: rates.capAmount,
    trapTypes: traps,
    isReentry: traps.includes("NO_REPEAT_CAP"),
    isCapBay: !traps.includes("BAY_LIMITED_CAP"),
  });
  return outcome.ok ? outcome.result : null;
}

export function formatEstimateNote(traps: TrapType[], result: SimulateResult): string {
  const reentry = traps.includes("NO_REPEAT_CAP")
    ? "再入庫として計算しています。"
    : "再入庫ではない前提です。";
  const bay = traps.includes("BAY_LIMITED_CAP")
    ? "上限対象外の車室として計算しています。"
    : "上限対象の車室として計算しています。";
  return `試算は金曜22:00入庫、土曜10:00出庫です。注記どおりの支払額は${formatYen(result.actualAmount)}、大きい文字の最大料金が滞在全体に1回効く期待額は${formatYen(result.expectedAmount)}、差額は${formatYen(result.damage)}です。${reentry}${bay}`;
}

function fallbackSummary(traps: TrapType[]): string {
  if (traps.length === 0) {
    return "例外条件の注記は読み取れませんでした。看板の原文と照合してください。";
  }
  const names = traps
    .map((trap) => {
      if (trap === "RESET_AT_MIDNIGHT") return "当日24時リセット";
      if (trap === "SPECIFIC_DAY_EXCLUDED") return "特定日除外";
      if (trap === "NO_REPEAT_CAP") return "1回限り上限";
      return "車室限定上限";
    })
    .join("、");
  return `注記から読み取った条件: ${names}。看板の原文と照合してください。`;
}

function cleanSummary(value: unknown, traps: TrapType[]): string {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (text.length < 10 || SLUR.test(text)) return fallbackSummary(traps);
  return text.slice(0, 500);
}

export function normalizeKanbanModel(raw: unknown, fallbackQuote = ""): KanbanOcrResult | { error: string } {
  if (typeof raw !== "object" || raw === null) {
    return { error: "看板の読み取り結果を解釈できませんでした。" };
  }

  const record = raw as Record<string, unknown>;
  const detected = Array.isArray(record.detected_traps) ? record.detected_traps : [];
  const traps = TRAP_TYPES.filter((trap) => detected.includes(trap));
  const rates = extractRates({
    unitMinutes: record.unit_minutes,
    unitPrice: record.unit_price_yen,
    capAmount: record.cap_yen,
  });
  const simulated = rates ? estimateCarelessDamage(traps, rates) : null;
  const modelDamage = readInt(record.estimated_damage_yen);
  const quoted = typeof record.quoted_text === "string" ? record.quoted_text.trim().slice(0, 400) : "";

  return {
    detected_traps: traps,
    danger_level: assessDanger(traps, record.danger_level),
    summary_warning: cleanSummary(record.summary_warning, traps),
    quoted_text: quoted || fallbackQuote.trim().slice(0, 400),
    estimated_damage_yen: simulated ? simulated.damage : Math.min(2_000_000, Math.max(0, modelDamage ?? 0)),
    confidence: clampConfidence(record.confidence),
    source: "gemini",
    parking_name: cleanParkingName(record.parking_name),
    ...rateFields(rates),
    estimate_note: simulated
      ? formatEstimateNote(traps, simulated)
      : "単位料金か最大料金が看板から確定できなかったため、サーバーでは差額を再計算していません。",
  };
}

export function kanbanFromText(text: string, note?: string): KanbanOcrResult | { error: string } {
  const parsed = parseKanbanText(text, false);
  if (!parsed.ok) return { error: parsed.error };

  const traps = parsed.trapTypes;
  const rates = extractRates({ text });
  const simulated = rates ? estimateCarelessDamage(traps, rates) : null;

  return {
    detected_traps: traps,
    danger_level: assessDanger(traps),
    summary_warning: cleanSummary(parsed.summary, traps),
    quoted_text: text.trim().slice(0, 400),
    estimated_damage_yen: simulated?.damage ?? 0,
    confidence: traps.length > 0 ? 0.62 : 0.35,
    source: "keyword",
    parking_name: null,
    ...rateFields(rates),
    estimate_note:
      note ??
      (simulated
        ? formatEstimateNote(traps, simulated)
        : "金額の単位が足りないため、差額は計算していません。看板の原文と照合してください。"),
  };
}

function runOcrSelfCheck(): string[] {
  const errors: string[] = [];
  const rates = { unitMinutes: 20, unitPrice: 200, capAmount: 1200 };
  const traps: TrapType[] = ["RESET_AT_MIDNIGHT", "SPECIFIC_DAY_EXCLUDED"];
  const simulated = estimateCarelessDamage(traps, rates);
  if (!simulated || simulated.damage !== 6000 || simulated.actualAmount !== 7200) {
    errors.push("金曜深夜の差額が6,000円になりません。");
  }

  const normalized = normalizeKanbanModel({
    detected_traps: ["RESET_AT_MIDNIGHT", "NOT_A_TRAP", "SPECIFIC_DAY_EXCLUDED"],
    danger_level: 1,
    summary_warning: "日付をまたぐと0時で区切り、土曜は最大料金の対象外という注記があります。",
    quoted_text: "翌日0時。土日祝は適用外。",
    estimated_damage_yen: 1,
    confidence: 1.4,
    unit_minutes: 20,
    unit_price_yen: 200,
    cap_yen: 1200,
  });
  if ("error" in normalized) {
    errors.push(normalized.error);
  } else if (
    normalized.estimated_damage_yen !== 6000 ||
    normalized.danger_level !== 3 ||
    normalized.detected_traps.length !== 2 ||
    normalized.confidence !== 1
  ) {
    errors.push("モデル出力の正規化が期待と違います。");
  }

  const fromText = kanbanFromText("20分200円。最大料金1,200円。土日祝は適用外。翌日0時で区切る。");
  if ("error" in fromText || fromText.estimated_damage_yen !== 6000 || !fromText.detected_traps.includes("RESET_AT_MIDNIGHT")) {
    errors.push("注記テキストからの差額計算が期待と違います。");
  }

  const slur = normalizeKanbanModel({
    detected_traps: [],
    danger_level: 3,
    summary_warning: "これはぼったくりの看板です。絶対に停めてはいけません。",
    quoted_text: "",
    estimated_damage_yen: -5,
    confidence: 0.2,
  });
  if ("error" in slur || slur.danger_level !== 1 || SLUR.test(slur.summary_warning) || slur.estimated_damage_yen !== 0) {
    errors.push("評価語か危険度の補正が効いていません。");
  }

  return errors;
}

const ocrSelfCheckErrors = runOcrSelfCheck();
if (ocrSelfCheckErrors.length > 0) {
  throw new Error(`看板読み取りの自己検証に失敗しました。\n${ocrSelfCheckErrors.join("\n")}`);
}
