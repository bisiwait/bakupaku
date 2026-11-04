import type { SignReading } from "@/lib/report-sign-reader";
import { TRAP_META } from "@/lib/traps";
import type { TrapType } from "@/lib/types";

export type ReportAiJudgment = {
  analyzed_at: string;
  is_hazard: boolean;
  trap_type: SignReading["trap_type"];
  parking_name: string;
  sign_notes: string;
  estimated_damage: number;
  summary: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 看板報告の trap_type から、バクパク上「地雷（罠あり）」かどうか。NONE は非地雷。 */
export function isHazardTrapType(trapType: string): boolean {
  return trapType !== "NONE" && trapType !== "";
}

export function judgmentFromReading(reading: SignReading): ReportAiJudgment {
  return {
    analyzed_at: new Date().toISOString(),
    is_hazard: isHazardTrapType(reading.trap_type),
    trap_type: reading.trap_type,
    parking_name: reading.parking_name,
    sign_notes: reading.sign_notes,
    estimated_damage: reading.estimated_damage,
    summary: reading.summary,
  };
}

export function parseReportAiJudgment(metadata: unknown): ReportAiJudgment | null {
  if (!isRecord(metadata) || !isRecord(metadata.ai_judgment)) return null;
  const raw = metadata.ai_judgment;
  const trap = typeof raw.trap_type === "string" ? raw.trap_type : "NONE";
  const analyzedAt = typeof raw.analyzed_at === "string" ? raw.analyzed_at : "";
  if (!analyzedAt) return null;
  const damage = Number(raw.estimated_damage);
  return {
    analyzed_at: analyzedAt,
    is_hazard: raw.is_hazard === true || isHazardTrapType(trap),
    trap_type: trap as SignReading["trap_type"],
    parking_name: typeof raw.parking_name === "string" ? raw.parking_name : "",
    sign_notes: typeof raw.sign_notes === "string" ? raw.sign_notes : "",
    estimated_damage: Number.isInteger(damage) && damage >= 0 ? damage : 0,
    summary: typeof raw.summary === "string" ? raw.summary : "",
  };
}

export function hazardJudgmentLabel(judgment: Pick<ReportAiJudgment, "is_hazard" | "trap_type">): string {
  if (!judgment.is_hazard) return "地雷ではない（看板から罠の注記は読み取れませんでした）";
  if (judgment.trap_type in TRAP_META) return `地雷（${TRAP_META[judgment.trap_type as TrapType].name}）`;
  return "地雷（種別要確認）";
}
