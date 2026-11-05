import { geminiFailureMessage, hasGeminiKey, readKanbanWithGemini } from "@/lib/gemini-kanban";
import { signDraftFromReading } from "@/lib/kanban-sign";
import { isGoogleMapPhotoUrl } from "@/lib/unknown-sign-parking";
import { updateParkingSign } from "@/lib/repository";
import { SIGNBOARD_BUCKET } from "@/lib/signboard";
import { detectImage, SIGNBOARD_MAX_BYTES, storeSignboardImage } from "@/lib/signboard-storage";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import type { GeminiUsageSource } from "@/lib/gemini-usage-labels";

const MIN_CONFIDENCE = 0.6;

export type SignboardImportOutcome =
  | "saved"
  | "image_saved_text_failed"
  | "not_sign"
  | "has_image"
  | "no_photo"
  | "fetch_failed"
  | "read_failed";

export type SignboardImportResult = {
  parking_id: string;
  outcome: SignboardImportOutcome;
  message: string;
  confidence?: number;
  estimated_damage?: number | null;
  signboard_image_path?: string;
};

async function markRead(admin: NonNullable<ReturnType<typeof getSupabaseAdmin>>, parkingId: string) {
  const marked = await admin.from("parkings").update({ signboard_read_at: new Date().toISOString() }).eq("id", parkingId);
  if (marked.error && !/signboard_read_at|schema cache/i.test(marked.error.message)) {
    console.error("[signboard-import] 読み取り日時の記録に失敗", marked.error.message);
  }
}

function fail(parkingId: string, outcome: SignboardImportOutcome, message: string, extra: Partial<SignboardImportResult> = {}): SignboardImportResult {
  return { parking_id: parkingId, outcome, message, ...extra };
}

/** Google 写真または保存済み看板画像から OCR し、成功時は signboard_image を根拠に更新する。 */
export async function processSignboardImportOne(
  parkingId: string,
  options: { fromSavedImage?: boolean; geminiSource?: GeminiUsageSource } = {},
): Promise<SignboardImportResult> {
  const fromSavedImage = options.fromSavedImage === true;
  const geminiSource = options.geminiSource ?? (fromSavedImage ? "signboard_auto_ocr" : "signboard_auto_ocr");
  if (!hasGeminiKey()) return fail(parkingId, "read_failed", "読み取りには GEMINI_API_KEY が必要です。");
  const admin = getSupabaseAdmin();
  if (!admin) return fail(parkingId, "read_failed", "保存先が設定されていません。");

  const found = await admin
    .from("parkings")
    .select("id, photo_url, signboard_image_path, is_active")
    .eq("id", parkingId)
    .maybeSingle();
  if (found.error || !found.data) return fail(parkingId, "read_failed", "駐車場を読めませんでした。");
  if (found.data.is_active === false) return fail(parkingId, "no_photo", "非公開のため対象外です。");

  let bytes: Uint8Array;
  if (fromSavedImage) {
    const savedPath = typeof found.data.signboard_image_path === "string" ? found.data.signboard_image_path : "";
    if (!savedPath) return fail(parkingId, "no_photo", "看板画像が未登録のため対象外です。");
    const downloaded = await admin.storage.from(SIGNBOARD_BUCKET).download(savedPath);
    if (downloaded.error || !downloaded.data) {
      return fail(parkingId, "fetch_failed", "保存済みの看板画像を取得できませんでした。");
    }
    bytes = new Uint8Array(await downloaded.data.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > SIGNBOARD_MAX_BYTES) {
      return fail(parkingId, "fetch_failed", "看板画像のサイズが大きすぎるか、空でした。");
    }
  } else {
    if (found.data.signboard_image_path) return fail(parkingId, "has_image", "すでに看板画像があるため、そのままにしました。");
    const photoUrl = typeof found.data.photo_url === "string" ? found.data.photo_url : "";
    if (!photoUrl) return fail(parkingId, "no_photo", "Google の写真がありません。");
    if (!isGoogleMapPhotoUrl(photoUrl)) return fail(parkingId, "fetch_failed", "対象外の画像アドレスです。");
    try {
      const response = await fetch(photoUrl, {
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
        redirect: "error",
      });
      if (!response.ok) {
        return fail(parkingId, "fetch_failed", `写真を取得できませんでした（HTTP ${response.status}）。`);
      }
      const buffer = new Uint8Array(await response.arrayBuffer());
      if (buffer.byteLength === 0 || buffer.byteLength > SIGNBOARD_MAX_BYTES) {
        return fail(parkingId, "fetch_failed", "写真のサイズが大きすぎるか、空でした。");
      }
      bytes = buffer;
    } catch {
      return fail(parkingId, "fetch_failed", "写真を取得できませんでした。");
    }
  }

  const detected = detectImage(bytes);
  if (!detected) return fail(parkingId, "fetch_failed", "画像として読めませんでした。");

  let reading;
  try {
    reading = await readKanbanWithGemini(
      { base64: Buffer.from(bytes).toString("base64"), mimeType: detected.mime },
      { source: geminiSource },
    );
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    const busy = /429|RESOURCE_EXHAUSTED|quota|503|overloaded|UNAVAILABLE/i.test(raw);
    return fail(
      parkingId,
      "read_failed",
      busy ? "読み取りが混み合っています。" : geminiFailureMessage(error),
    );
  }

  const draft = signDraftFromReading(reading);
  const hasRate = reading.cap_yen != null || reading.unit_price_yen != null;
  const rateRequired = !fromSavedImage;
  if (!draft.ok || (rateRequired && !hasRate) || reading.confidence < MIN_CONFIDENCE) {
    return fail(
      parkingId,
      "not_sign",
      fromSavedImage
        ? "看板画像から料金を読み取れなかったため、更新しませんでした。"
        : "料金表の看板としては読み取れなかったため、保存しませんでした。",
      { confidence: reading.confidence },
    );
  }

  if (fromSavedImage) {
    const updated = await updateParkingSign(parkingId, draft.draft, { dataSource: "signboard_image" });
    if (!updated.ok) return fail(parkingId, "read_failed", `料金・注記を更新できませんでした。${updated.error}`);
    await markRead(admin, parkingId);
    return {
      parking_id: parkingId,
      outcome: "saved",
      message: "看板画像から、料金・注記を更新しました。",
      confidence: reading.confidence,
      estimated_damage: draft.draft.estimated_damage,
    };
  }

  const stored = await storeSignboardImage(admin, parkingId, bytes, detected);
  if (!stored.ok) return fail(parkingId, "read_failed", stored.error);

  const saved = await updateParkingSign(parkingId, draft.draft, { dataSource: "signboard_image" });
  if (!saved.ok) {
    return {
      parking_id: parkingId,
      outcome: "image_saved_text_failed",
      message: `画像は保存しましたが、料金・注記を更新できませんでした。${saved.error}`,
      signboard_image_path: stored.path,
    };
  }
  await markRead(admin, parkingId);
  return {
    parking_id: parkingId,
    outcome: "saved",
    message: "看板画像を保存し、料金・注記を更新しました。",
    signboard_image_path: stored.path,
    confidence: reading.confidence,
    estimated_damage: draft.draft.estimated_damage,
  };
}
