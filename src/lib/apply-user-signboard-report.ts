import { hasGeminiKey, readKanbanWithGemini } from "@/lib/gemini-kanban";
import { assessDanger } from "@/lib/kanban-ocr";
import { signDraftFromReading, type SignDraft } from "@/lib/kanban-sign";
import { loadParkingReportPhoto } from "@/lib/report-photo";
import { updateParkingSign } from "@/lib/repository";
import { detectImage, storeSignboardImage } from "@/lib/signboard-storage";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { TRAP_TYPES, type TrapType } from "@/lib/types";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MIN_CONFIDENCE = 0.6;

const REPORT_TRAPS = [
  "SPECIFIC_DAY_EXCLUDED",
  "NO_REPEAT_CAP",
  "RESET_AT_MIDNIGHT",
  "ROOM_LIMITED",
  "BAY_LIMITED_CAP",
  "OTHER_RESTRICTION",
  "NONE",
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parkingTraps(trap: string): TrapType[] {
  if (trap === "ROOM_LIMITED") return ["BAY_LIMITED_CAP"];
  if ((TRAP_TYPES as readonly string[]).includes(trap)) return [trap as TrapType];
  return [];
}

export function signDraftFromAdminForm(input: {
  trapType: string;
  signNotes: string;
  damageAmount: number;
}): SignDraft {
  const traps = parkingTraps(input.trapType);
  const damage = input.damageAmount > 0 ? input.damageAmount : null;
  return {
    summary_warning: input.signNotes.trim(),
    quoted_text: input.signNotes.trim().slice(0, 800) || null,
    trap_types: traps,
    danger_level: assessDanger(traps),
    estimated_damage: damage,
  };
}

export function parkingIdFromReportMetadata(metadata: unknown): string | null {
  if (!isRecord(metadata)) return null;
  const raw = metadata.parking_id;
  return typeof raw === "string" && UUID_PATTERN.test(raw) ? raw : null;
}

async function markRead(admin: NonNullable<ReturnType<typeof getSupabaseAdmin>>, parkingId: string) {
  const marked = await admin.from("parkings").update({ signboard_read_at: new Date().toISOString() }).eq("id", parkingId);
  if (marked.error && !/signboard_read_at|schema cache/i.test(marked.error.message)) {
    console.error("[apply-user-signboard] 読み取り日時の記録に失敗", marked.error.message);
  }
}

export type ApplyUserSignboardInput = {
  parkingId: string;
  photoRef: string;
  adminForm: {
    trapType: string;
    signNotes: string;
    damageAmount: number;
  };
};

export type ApplyUserSignboardResult =
  | { ok: true; parkingId: string; signUpdated: boolean; ocrUsed: boolean; message: string; signboard_image_path?: string }
  | { ok: false; error: string; status: number };

/**
 * ユーザー看板報告の写真を、既存 parkings に看板画像として保存し、料金・注記を更新する。
 * Gemini で読めたときは OCR 結果を優先し、失敗時は管理者が確認した入力値を使う。
 */
export async function applyUserSignboardToParking(input: ApplyUserSignboardInput): Promise<ApplyUserSignboardResult> {
  if (!UUID_PATTERN.test(input.parkingId)) {
    return { ok: false, error: "駐車場IDの形式が不正です。", status: 400 };
  }
  const trap = input.adminForm.trapType;
  if (!(REPORT_TRAPS as readonly string[]).includes(trap)) {
    return { ok: false, error: "トラップ種別を確認してください。", status: 400 };
  }

  const admin = getSupabaseAdmin();
  if (!admin) return { ok: false, error: "保存先が設定されていません。", status: 503 };

  const found = await admin.from("parkings").select("id, is_active").eq("id", input.parkingId).maybeSingle();
  if (found.error) return { ok: false, error: "駐車場を読めませんでした。", status: 502 };
  if (!found.data) return { ok: false, error: "駐車場が見つかりません。", status: 404 };
  if (found.data.is_active === false) return { ok: false, error: "非公開の駐車場には反映できません。", status: 400 };

  const loaded = await loadParkingReportPhoto(input.photoRef);
  if (!loaded.ok) return { ok: false, error: loaded.error, status: 400 };

  const detected = detectImage(loaded.bytes);
  if (!detected) return { ok: false, error: "画像として読めませんでした。", status: 400 };

  const stored = await storeSignboardImage(admin, input.parkingId, loaded.bytes, detected);
  if (!stored.ok) return { ok: false, error: stored.error, status: 502 };

  let draft: SignDraft | null = null;
  let ocrUsed = false;
  if (hasGeminiKey()) {
    try {
      const reading = await readKanbanWithGemini(
        { base64: Buffer.from(loaded.bytes).toString("base64"), mimeType: detected.mime },
        { source: "user_report_approve" },
      );
      const fromOcr = signDraftFromReading(reading);
      const hasRate = reading.cap_yen != null || reading.unit_price_yen != null;
      if (fromOcr.ok && reading.confidence >= MIN_CONFIDENCE && (hasRate || reading.summary_warning.length >= 10)) {
        draft = fromOcr.draft;
        ocrUsed = true;
      }
    } catch (error) {
      console.error("[apply-user-signboard] OCRに失敗", error instanceof Error ? error.message : error);
    }
  }

  if (!draft) {
    draft = signDraftFromAdminForm(input.adminForm);
  }

  const saved = await updateParkingSign(input.parkingId, draft, {
    dataSource: ocrUsed ? "signboard_image" : "admin_manual",
  });
  if (!saved.ok) {
    return {
      ok: false,
      error: ocrUsed
        ? `看板画像は保存しましたが、料金・注記を更新できませんでした。${saved.error}`
        : saved.error,
      status: saved.status,
    };
  }

  await markRead(admin, input.parkingId);
  return {
    ok: true,
    parkingId: input.parkingId,
    signUpdated: true,
    ocrUsed,
    signboard_image_path: stored.path,
    message: ocrUsed
      ? "看板画像を保存し、読み取り結果で料金・注記を更新しました。"
      : "看板画像を保存し、確認内容で料金・注記を更新しました。",
  };
}

export function applyUserSignboardSelfCheck(): string[] {
  const errors: string[] = [];
  const draft = signDraftFromAdminForm({
    trapType: "SPECIFIC_DAY_EXCLUDED",
    signNotes: "土日祝は最大料金の対象外という注記です。看板にその旨が記載されています。",
    damageAmount: 1200,
  });
  if (draft.trap_types[0] !== "SPECIFIC_DAY_EXCLUDED" || draft.estimated_damage !== 1200) errors.push("admin draft");
  if (parkingIdFromReportMetadata({ parking_id: "not-uuid" })) errors.push("bad uuid accepted");
  if (!parkingIdFromReportMetadata({ parking_id: "550e8400-e29b-41d4-8716-446655440000" })) errors.push("uuid rejected");
  return errors;
}

const applyErrors = applyUserSignboardSelfCheck();
if (applyErrors.length > 0) {
  throw new Error(`ユーザー看板反映の自己検証に失敗しました。\n${applyErrors.join("\n")}`);
}
