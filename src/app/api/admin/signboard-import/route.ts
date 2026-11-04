import { connection } from "next/server";
import { adminDenied } from "@/lib/admin-guard";
import { geminiFailureMessage, hasGeminiKey, readKanbanWithGemini } from "@/lib/gemini-kanban";
import { signDraftFromReading } from "@/lib/kanban-sign";
import { updateParkingSign } from "@/lib/repository";
import { SIGNBOARD_BUCKET } from "@/lib/signboard";
import { detectImage, SIGNBOARD_MAX_BYTES, storeSignboardImage } from "@/lib/signboard-storage";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

// Gemini の読み取りに十数秒かかることがあるため、余裕を持たせる。
export const maxDuration = 60;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// 「看板」と判定する最低限の確信度。
const MIN_CONFIDENCE = 0.6;

function jsonError(error: string, status: number) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

/** Google のユーザー写真の配信元だけを取りに行く（任意URLへのリクエストを防ぐ）。 */
function isGoogleImageUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && /(^|\.)googleusercontent\.com$/i.test(url.hostname);
  } catch {
    return false;
  }
}

type ImportOutcome =
  | "saved"
  | "image_saved_text_failed"
  | "not_sign"
  | "has_image"
  | "no_photo"
  | "fetch_failed"
  | "read_failed";

function result(parkingId: string, outcome: ImportOutcome, message: string, extra: Record<string, unknown> = {}) {
  return Response.json({ parking_id: parkingId, outcome, message, ...extra }, { headers: { "Cache-Control": "no-store" } });
}

/** 看板画像から料金・注記を読み取った日時を記録する。列がまだ無い環境では何もしない。 */
async function markRead(admin: NonNullable<ReturnType<typeof getSupabaseAdmin>>, parkingId: string) {
  const marked = await admin.from("parkings").update({ signboard_read_at: new Date().toISOString() }).eq("id", parkingId);
  if (marked.error && !/signboard_read_at|schema cache/i.test(marked.error.message)) {
    console.error("[signboard-import] 読み取り日時の記録に失敗", marked.error.message);
  }
}

/**
 * 取り込める駐車場の一覧。
 * 既定: Google の写真があり、看板画像が未登録で、公開中のもの。
 * ?source=image: 看板画像が保存済みで、料金・注記をまだ読んでいない公開中のもの（画像から読み直す）。
 *   列 signboard_read_at が無い環境では、被害額がまだ出ていないものを対象にする。
 * ?source=image&scope=all: 看板画像が保存済みの公開中のものすべて。
 */
export async function GET(request: Request) {
  await connection();
  const denied = await adminDenied();
  if (denied) return denied;
  const admin = getSupabaseAdmin();
  if (!admin) return jsonError("保存先が設定されていません。", 503);

  const params = new URL(request.url).searchParams;
  if (params.get("source") === "image") {
    // signboard_read_at 列（add_signboard_read_at.sql）がまだ無い環境では、金額が出ていないものを対象にする。
    async function listImages(withRead: boolean) {
      return admin!
        .from("parkings")
        .select(`id, name, estimated_damage, is_active${withRead ? ", signboard_read_at" : ""}`)
        .not("signboard_image_path", "is", null)
        .order("created_at", { ascending: false })
        .limit(1000);
    }
    let withReadColumn = true;
    let listedImages = await listImages(true);
    if (listedImages.error && /signboard_read_at/i.test(listedImages.error.message)) {
      withReadColumn = false;
      listedImages = await listImages(false);
    }
    if (listedImages.error) {
      if (/signboard_image_path|schema cache|does not exist/i.test(listedImages.error.message)) {
        return jsonError("看板画像の列がまだありません。supabase/migrations/add_signboard_image.sql を実行してください。", 502);
      }
      return jsonError("一覧を読めませんでした。", 502);
    }
    const all = params.get("scope") === "all";
    const rows = (listedImages.data ?? []) as unknown as Array<{
      id: string;
      name: string;
      estimated_damage: number | null;
      is_active: boolean | null;
      signboard_read_at?: string | null;
    }>;
    const candidates = rows
      .filter((row) => {
        if (row.is_active === false) return false;
        if (all) return true;
        return withReadColumn ? !row.signboard_read_at : !(Number(row.estimated_damage) > 0);
      })
      .map((row) => ({ id: row.id, name: row.name }));
    return Response.json({ candidates, read_column: withReadColumn }, { headers: { "Cache-Control": "no-store" } });
  }

  const listed = await admin
    .from("parkings")
    .select("id, name, photo_url, is_active")
    .not("photo_url", "is", null)
    .is("signboard_image_path", null)
    .order("created_at", { ascending: false })
    .limit(1000);
  if (listed.error) {
    if (/signboard_image_path|schema cache|does not exist/i.test(listed.error.message)) {
      return jsonError("看板画像の列がまだありません。supabase/migrations/add_signboard_image.sql を実行してください。", 502);
    }
    return jsonError("一覧を読めませんでした。", 502);
  }
  const candidates = (listed.data ?? [])
    .filter((row) => row.is_active !== false && typeof row.photo_url === "string" && isGoogleImageUrl(row.photo_url))
    .map((row) => ({ id: row.id as string, name: row.name as string }));
  return Response.json({ candidates }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * 1件ぶんを処理する。Google の写真を取得 → Gemini で読み取り → 看板と判定できたときだけ、
 * 看板画像として保存し、料金・注記も読み取り結果で更新する。
 */
export async function POST(request: Request) {
  await connection();
  const denied = await adminDenied();
  if (denied) return denied;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("駐車場を指定してください。", 400);
  }
  const parkingId = typeof body === "object" && body !== null && "parking_id" in body ? String(body.parking_id) : "";
  // source: "image" のときは、保存済みの看板画像から料金・注記だけを読み直す。
  const fromSavedImage = typeof body === "object" && body !== null && "source" in body && body.source === "image";
  if (!UUID_PATTERN.test(parkingId)) return jsonError("駐車場IDの形式が不正です。", 400);
  if (!hasGeminiKey()) return jsonError("読み取りには GEMINI_API_KEY が必要です。", 503);
  const admin = getSupabaseAdmin();
  if (!admin) return jsonError("保存先が設定されていません。", 503);

  const found = await admin
    .from("parkings")
    .select("id, photo_url, signboard_image_path, is_active")
    .eq("id", parkingId)
    .maybeSingle();
  if (found.error) return jsonError("駐車場を読めませんでした。", 502);
  if (!found.data) return jsonError("駐車場が見つかりません。", 404);
  if (found.data.is_active === false) return result(parkingId, "no_photo", "非公開のため対象外です。");

  let bytes: Uint8Array;
  if (fromSavedImage) {
    // 1'. 保存済みの看板画像を、ストレージから直接読む。
    const savedPath = typeof found.data.signboard_image_path === "string" ? found.data.signboard_image_path : "";
    if (!savedPath) return result(parkingId, "no_photo", "看板画像が未登録のため対象外です。");
    const downloaded = await admin.storage.from(SIGNBOARD_BUCKET).download(savedPath);
    if (downloaded.error || !downloaded.data) {
      console.error("[signboard-import] 保存済み画像の取得に失敗", downloaded.error?.message);
      return result(parkingId, "fetch_failed", "保存済みの看板画像を取得できませんでした。");
    }
    bytes = new Uint8Array(await downloaded.data.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > SIGNBOARD_MAX_BYTES) {
      return result(parkingId, "fetch_failed", "看板画像のサイズが大きすぎるか、空でした。");
    }
  } else {
    if (found.data.signboard_image_path) return result(parkingId, "has_image", "すでに看板画像があるため、そのままにしました。");
    const photoUrl = typeof found.data.photo_url === "string" ? found.data.photo_url : "";
    if (!photoUrl) return result(parkingId, "no_photo", "Google の写真がありません。");
    if (!isGoogleImageUrl(photoUrl)) return result(parkingId, "fetch_failed", "対象外の画像アドレスです。");

    // 1. 写真を取得する。
    try {
      const response = await fetch(photoUrl, {
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
        redirect: "error",
      });
      if (!response.ok) return result(parkingId, "fetch_failed", `写真を取得できませんでした（HTTP ${response.status}）。リンクが切れている可能性があります。`);
      const buffer = new Uint8Array(await response.arrayBuffer());
      if (buffer.byteLength === 0 || buffer.byteLength > SIGNBOARD_MAX_BYTES) {
        return result(parkingId, "fetch_failed", "写真のサイズが大きすぎるか、空でした。");
      }
      bytes = buffer;
    } catch (error) {
      console.error("[signboard-import] 写真の取得に失敗", error instanceof Error ? error.message : error);
      return result(parkingId, "fetch_failed", "写真を取得できませんでした。");
    }
  }
  const detected = detectImage(bytes);
  if (!detected) return result(parkingId, "fetch_failed", "画像として読めませんでした。");

  // 2. 看板を読み取る（看板の直接修正と同じ読み取り）。
  let reading;
  try {
    reading = await readKanbanWithGemini(
      { base64: Buffer.from(bytes).toString("base64"), mimeType: detected.mime },
      { source: "admin_import" },
    );
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    console.error("[signboard-import] 読み取りに失敗", raw);
    const busy = /429|RESOURCE_EXHAUSTED|quota|503|overloaded|UNAVAILABLE/i.test(raw);
    return result(
      parkingId,
      "read_failed",
      busy ? "読み取りが混み合っています。しばらくしてから、やり直してください。" : geminiFailureMessage(error),
    );
  }

  // 3. 看板と判定できるか。料金が読めていて、確信度が足りているものだけを通す。
  const draft = signDraftFromReading(reading);
  const hasRate = reading.cap_yen != null || reading.unit_price_yen != null;
  // 保存済みの画像は、すでに看板として登録されたもの。「最大料金なし」「段階料金」などで料金を1組に絞れなくても、
  // 看板として読めていれば（確信度が足りていれば）注記を更新する。Google の写真は、料金が読めたものだけを通す。
  const rateRequired = !fromSavedImage;
  if (!draft.ok || (rateRequired && !hasRate) || reading.confidence < MIN_CONFIDENCE) {
    return result(
      parkingId,
      "not_sign",
      fromSavedImage
        ? "看板画像から料金を読み取れなかったため、料金・注記は更新しませんでした。"
        : "料金表の看板としては読み取れなかったため、保存しませんでした。",
      { confidence: reading.confidence },
    );
  }

  if (fromSavedImage) {
    // 保存済みの画像はそのまま。料金・注記だけを読み取り結果で更新する。
    const updated = await updateParkingSign(parkingId, draft.draft, { dataSource: "signboard_image" });
    if (!updated.ok) return result(parkingId, "read_failed", `料金・注記を更新できませんでした。${updated.error}`);
    await markRead(admin, parkingId);
    return result(parkingId, "saved", "看板画像から、料金・注記を更新しました。", {
      confidence: reading.confidence,
      estimated_damage: draft.draft.estimated_damage,
    });
  }

  // 4. 画像を看板画像として保存し、そのあと料金・注記を更新する。
  const stored = await storeSignboardImage(admin, parkingId, bytes, detected);
  if (!stored.ok) return result(parkingId, "read_failed", stored.error);

  const saved = await updateParkingSign(parkingId, draft.draft, { dataSource: "signboard_image" });
  if (!saved.ok) {
    return result(parkingId, "image_saved_text_failed", `画像は保存しましたが、料金・注記を更新できませんでした。${saved.error}`, {
      signboard_image_path: stored.path,
    });
  }
  await markRead(admin, parkingId);
  return result(parkingId, "saved", "看板画像を保存し、料金・注記を更新しました。", {
    signboard_image_path: stored.path,
    confidence: reading.confidence,
  });
}
