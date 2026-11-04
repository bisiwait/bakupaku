import { formatYen } from "@/lib/format";
import { readKanbanWithGemini } from "@/lib/gemini-kanban";
import { estimateCarelessDamage, extractRates, formatEstimateNote, kanbanFromText } from "@/lib/kanban-ocr";
import { parseKanbanText } from "@/lib/parse-kanban";
import type { SignReading } from "@/lib/report-sign-reader";
import { REPORT_TRAP_TYPES } from "@/lib/report-sign-reader";
import { TRAP_META } from "@/lib/traps";
import type { TrapType } from "@/lib/types";
import { TRAP_TYPES } from "@/lib/types";

/** 差額0が「試算不能」か「試算結果0」かを区別する。 */
export const REPORT_ESTIMATE_STATUSES = [
  "legacy",
  "transcript_insufficient",
  "no_trap",
  "rates_missing",
  "simulated_zero",
  "simulated_positive",
] as const;

export type ReportEstimateStatus = (typeof REPORT_ESTIMATE_STATUSES)[number];

export type ReportAiJudgment = {
  analyzed_at: string;
  is_hazard: boolean;
  trap_type: SignReading["trap_type"];
  detected_traps: TrapType[];
  parking_name: string;
  sign_notes: string;
  estimated_damage: number;
  summary: string;
  estimate_status: ReportEstimateStatus;
  /** 看板転記から extractRates で読んだ単位料金・最大料金。 */
  unit_minutes: number | null;
  unit_price_yen: number | null;
  cap_yen: number | null;
  expected_amount: number | null;
  actual_amount: number | null;
  estimate_note: string;
  keyword_highlights: string[];
};

function isReportEstimateStatus(value: string): value is ReportEstimateStatus {
  return (REPORT_ESTIMATE_STATUSES as readonly string[]).includes(value);
}

export function resolveEstimateStatus(input: {
  transcriptLength: number;
  keywordTraps: TrapType[];
  hasRates: boolean;
  simulated: boolean;
  damage: number;
}): ReportEstimateStatus {
  if (input.keywordTraps.length === 0) {
    return input.transcriptLength < 4 ? "transcript_insufficient" : "no_trap";
  }
  if (!input.hasRates || !input.simulated) return "rates_missing";
  return input.damage > 0 ? "simulated_positive" : "simulated_zero";
}

function inferEstimateStatus(
  raw: Record<string, unknown>,
  partial: Pick<
    ReportAiJudgment,
    "detected_traps" | "estimated_damage" | "expected_amount" | "actual_amount" | "estimate_note"
  >,
): ReportEstimateStatus {
  const stored = raw.estimate_status;
  if (typeof stored === "string" && isReportEstimateStatus(stored)) return stored;

  if (partial.estimate_note.includes("旧形式")) return "legacy";
  if (partial.expected_amount != null && partial.actual_amount != null) {
    return partial.estimated_damage > 0 ? "simulated_positive" : "simulated_zero";
  }
  if (partial.detected_traps.length > 0) return "rates_missing";
  if (partial.estimate_note.includes("短すぎ")) return "transcript_insufficient";
  return "no_trap";
}

/** 管理画面用：試算状態と差額を一行で示す。 */
export function formatEstimateDamageSummary(
  judgment: Pick<
    ReportAiJudgment,
    "estimate_status" | "estimated_damage" | "expected_amount" | "actual_amount"
  >,
): string {
  switch (judgment.estimate_status) {
    case "simulated_positive":
      return `想定差額 ${formatYen(judgment.estimated_damage)}（試算済み）`;
    case "simulated_zero":
      return "想定差額 0円（試算済み・標準シナリオでは差なし）";
    case "rates_missing":
      return "想定差額 未試算（試算不能：単位料金と最大料金をセットで確定できませんでした）";
    case "transcript_insufficient":
      return "想定差額 未試算（転記が短すぎて試算できません）";
    case "no_trap":
      return "想定差額 0円（罠キーワードなし・試算対象外）";
    case "legacy":
      return "想定差額 不明（旧形式の判定。AI判定を再実行してください）";
    default:
      return "想定差額 不明";
  }
}

export function estimateStatusShortLabel(status: ReportEstimateStatus): string {
  switch (status) {
    case "simulated_positive":
      return "試算済み（差あり）";
    case "simulated_zero":
      return "試算済み（差0）";
    case "rates_missing":
      return "試算不能";
    case "transcript_insufficient":
      return "転記不足";
    case "no_trap":
      return "試算対象外";
    case "legacy":
      return "旧形式";
    default:
      return "不明";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function transcriptFromKanban(quoted: string, summary: string): string {
  return [quoted.trim(), summary.trim()].filter(Boolean).join("\n").slice(0, 4000);
}

/** 管理フォーム用の主トラップ（罠が無ければ NONE）。 */
export function reportTrapTypeForAdmin(traps: TrapType[]): SignReading["trap_type"] {
  if (traps.length === 0) return "NONE";
  const primary = traps[0];
  if (primary === "BAY_LIMITED_CAP") return "ROOM_LIMITED";
  if (primary === "SPECIFIC_DAY_EXCLUDED") return "SPECIFIC_DAY_EXCLUDED";
  if (primary === "NO_REPEAT_CAP") return "NO_REPEAT_CAP";
  if (primary === "RESET_AT_MIDNIGHT") return "RESET_AT_MIDNIGHT";
  return "OTHER_RESTRICTION";
}

export function isHazardTrapType(trapType: string): boolean {
  return trapType !== "NONE" && trapType !== "";
}

/**
 * 看板画像 → Gemini で文字転記 → 転記テキストだけから罠キーワード判定と simulate 試算。
 * Gemini の trap_type / estimated_damage は使わない。
 */
export async function buildReportJudgmentFromImage(
  base64: string,
  mimeType: string,
): Promise<{ judgment: ReportAiJudgment; reading: SignReading }> {
  const kanban = await readKanbanWithGemini({ base64, mimeType }, { source: "admin_report" });
  const transcript = transcriptFromKanban(kanban.quoted_text, kanban.summary_warning);
  const parsed = transcript.length >= 4 ? parseKanbanText(transcript, false) : null;
  const keywordTraps = parsed && parsed.ok ? parsed.trapTypes : [];
  const highlights = parsed && parsed.ok ? parsed.highlights : [];

  const rates = extractRates({ text: transcript });
  const fromText = transcript.length >= 4 ? kanbanFromText(transcript) : null;
  const simulated =
    rates && keywordTraps.length > 0 ? estimateCarelessDamage(keywordTraps, rates) : null;

  let damage = 0;
  let expected: number | null = null;
  let actual: number | null = null;
  let estimateNote =
    "看板から料金（30分◯◯円と最大料金など）が確定できなかったため、差額は0円です。転記を確認してください。";

  if (keywordTraps.length === 0) {
    estimateNote =
      transcript.length < 4
        ? "看板の文字転記が短すぎます。写真を確認し、必要なら手入力してください。"
        : "転記した文言に、特定日除外・1回限り上限・24時リセットなどの表現は見つかりませんでした。";
  } else if (!rates || !simulated) {
    estimateNote = `注記から罠の種類（${keywordTraps.map((t) => TRAP_META[t].name).join("、")}）は読めましたが、30分/60分単位と最大料金をセットで読めなかったため、差額は0円です。`;
  } else {
    damage = simulated.damage;
    expected = simulated.expectedAmount;
    actual = simulated.actualAmount;
    estimateNote = formatEstimateNote(keywordTraps, simulated);
    if (fromText && !("error" in fromText) && fromText.estimate_note) {
      estimateNote = fromText.estimate_note;
    }
  }

  const trapType = reportTrapTypeForAdmin(keywordTraps);
  const parkingName = (kanban.parking_name || "名称不明パーキング").slice(0, 120);
  const summary =
    keywordTraps.length > 0
      ? `看板注記に${TRAP_META[keywordTraps[0]].name}の表現があります。`
      : "看板から罠になる注記は読み取れませんでした。";
  const estimateStatus = resolveEstimateStatus({
    transcriptLength: transcript.length,
    keywordTraps,
    hasRates: rates != null,
    simulated: simulated != null,
    damage,
  });

  const judgment: ReportAiJudgment = {
    analyzed_at: new Date().toISOString(),
    is_hazard: keywordTraps.length > 0,
    trap_type: trapType,
    detected_traps: keywordTraps,
    parking_name: parkingName,
    sign_notes: transcript.slice(0, 2000),
    estimated_damage: damage,
    summary: summary.slice(0, 80),
    estimate_status: estimateStatus,
    unit_minutes: rates?.unitMinutes ?? kanban.unit_minutes,
    unit_price_yen: rates?.unitPrice ?? kanban.unit_price_yen,
    cap_yen: rates?.capAmount ?? kanban.cap_yen,
    expected_amount: expected,
    actual_amount: actual,
    estimate_note: estimateNote,
    keyword_highlights: highlights,
  };

  const reading: SignReading = {
    parking_name: parkingName,
    trap_type: trapType,
    sign_notes: judgment.sign_notes,
    estimated_damage: damage,
    summary: judgment.summary,
  };

  return { judgment, reading };
}

/** @deprecated Gemini の trap/damage をそのまま使う旧経路。新規は buildReportJudgmentFromImage を使う。 */
export function judgmentFromReading(reading: SignReading): ReportAiJudgment {
  return {
    analyzed_at: new Date().toISOString(),
    is_hazard: isHazardTrapType(reading.trap_type),
    trap_type: reading.trap_type,
    detected_traps: [],
    parking_name: reading.parking_name,
    sign_notes: reading.sign_notes,
    estimated_damage: reading.estimated_damage,
    summary: reading.summary,
    estimate_status: "legacy",
    unit_minutes: null,
    unit_price_yen: null,
    cap_yen: null,
    expected_amount: null,
    actual_amount: null,
    estimate_note: "旧形式の判定です。AI判定を再実行してください。",
    keyword_highlights: [],
  };
}

export function parseReportAiJudgment(metadata: unknown): ReportAiJudgment | null {
  if (!isRecord(metadata) || !isRecord(metadata.ai_judgment)) return null;
  const raw = metadata.ai_judgment;
  const trap = typeof raw.trap_type === "string" ? raw.trap_type : "NONE";
  const analyzedAt = typeof raw.analyzed_at === "string" ? raw.analyzed_at : "";
  if (!analyzedAt) return null;
  const damage = Number(raw.estimated_damage);
  const traps = Array.isArray(raw.detected_traps)
    ? raw.detected_traps.filter((t): t is TrapType => typeof t === "string" && (TRAP_TYPES as readonly string[]).includes(t))
    : [];
  const estimateNote = typeof raw.estimate_note === "string" ? raw.estimate_note : "";
  const expectedAmount = typeof raw.expected_amount === "number" ? raw.expected_amount : null;
  const actualAmount = typeof raw.actual_amount === "number" ? raw.actual_amount : null;
  const estimatedDamage = Number.isInteger(damage) && damage >= 0 ? damage : 0;
  const estimateStatus = inferEstimateStatus(raw, {
    detected_traps: traps,
    estimated_damage: estimatedDamage,
    expected_amount: expectedAmount,
    actual_amount: actualAmount,
    estimate_note: estimateNote,
  });

  return {
    analyzed_at: analyzedAt,
    is_hazard: traps.length > 0,
    trap_type: (REPORT_TRAP_TYPES.includes(trap as SignReading["trap_type"])
      ? trap
      : "NONE") as SignReading["trap_type"],
    detected_traps: traps,
    parking_name: typeof raw.parking_name === "string" ? raw.parking_name : "",
    sign_notes: typeof raw.sign_notes === "string" ? raw.sign_notes : "",
    estimated_damage: estimatedDamage,
    summary: typeof raw.summary === "string" ? raw.summary : "",
    estimate_status: estimateStatus,
    unit_minutes: typeof raw.unit_minutes === "number" ? raw.unit_minutes : null,
    unit_price_yen: typeof raw.unit_price_yen === "number" ? raw.unit_price_yen : null,
    cap_yen: typeof raw.cap_yen === "number" ? raw.cap_yen : null,
    expected_amount: expectedAmount,
    actual_amount: actualAmount,
    estimate_note: estimateNote,
    keyword_highlights: Array.isArray(raw.keyword_highlights)
      ? raw.keyword_highlights.filter((h): h is string => typeof h === "string")
      : [],
  };
}

export function hazardJudgmentLabel(judgment: Pick<ReportAiJudgment, "is_hazard" | "trap_type" | "detected_traps">): string {
  if (!judgment.is_hazard || judgment.detected_traps.length === 0) {
    return "地雷ではない（転記テキストに罠の表現がありません）";
  }
  const names = judgment.detected_traps.map((t) => TRAP_META[t].name).join("、");
  return `地雷（${names}）`;
}

function selfCheck(): string[] {
  const errors: string[] = [];
  const plain = "30分300円。最大料金1500円。";
  const parsed = parseKanbanText(plain, false);
  if (!parsed.ok || parsed.trapTypes.length !== 0) errors.push("plain parking should have no traps");
  const withWeekend = parseKanbanText("30分300円。最大料金1500円。土日祝は最大料金の対象外。", false);
  if (!withWeekend.ok || !withWeekend.trapTypes.includes("SPECIFIC_DAY_EXCLUDED")) errors.push("weekend keyword");
  if (reportTrapTypeForAdmin(["BAY_LIMITED_CAP"]) !== "ROOM_LIMITED") errors.push("bay map");
  if (
    resolveEstimateStatus({
      transcriptLength: 100,
      keywordTraps: ["RESET_AT_MIDNIGHT"],
      hasRates: false,
      simulated: false,
      damage: 0,
    }) !== "rates_missing"
  ) {
    errors.push("rates_missing status");
  }
  if (
    resolveEstimateStatus({
      transcriptLength: 100,
      keywordTraps: ["SPECIFIC_DAY_EXCLUDED"],
      hasRates: true,
      simulated: true,
      damage: 0,
    }) !== "simulated_zero"
  ) {
    errors.push("simulated_zero status");
  }
  return errors;
}

const errors = selfCheck();
if (errors.length > 0) {
  throw new Error(`報告AI判定の自己検証に失敗しました。\n${errors.join("\n")}`);
}
