import { connection } from "next/server";
import { adminDenied } from "@/lib/admin-guard";
import { processSignboardImportOne } from "@/lib/signboard-import-process";
import { hasGeminiKey } from "@/lib/gemini-kanban";
import { isGoogleMapPhotoUrl, isUnknownSignSource } from "@/lib/unknown-sign-parking";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

// Gemini の読み取りに十数秒かかることがあるため、余裕を持たせる。
export const maxDuration = 60;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function jsonError(error: string, status: number) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

function result(parkingId: string, outcome: string, message: string, extra: Record<string, unknown> = {}) {
  return Response.json({ parking_id: parkingId, outcome, message, ...extra }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * 取り込める駐車場の一覧。
 * 既定: Google の写真があり、看板画像が未登録で、公開中のもの。
 * ?filter=unknown_no_image: 上記のうち sign_data_source 未記録（根拠不明）だけ。
 * ?source=image: 看板画像が保存済みで、料金・注記をまだ読んでいない公開中のもの。
 */
export async function GET(request: Request) {
  await connection();
  const denied = await adminDenied();
  if (denied) return denied;
  const admin = getSupabaseAdmin();
  if (!admin) return jsonError("保存先が設定されていません。", 503);

  const params = new URL(request.url).searchParams;
  if (params.get("source") === "image") {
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

  const unknownOnly = params.get("filter") === "unknown_no_image";
  const listed = await admin
    .from("parkings")
    .select("id, name, photo_url, sign_data_source, is_active")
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
    .filter((row) => {
      if (row.is_active === false) return false;
      if (typeof row.photo_url !== "string" || !isGoogleMapPhotoUrl(row.photo_url)) return false;
      if (unknownOnly && !isUnknownSignSource({ ...row, signboard_image_path: null })) {
        return false;
      }
      return true;
    })
    .map((row) => ({ id: row.id as string, name: row.name as string }));
  return Response.json({ candidates, filter: unknownOnly ? "unknown_no_image" : null }, { headers: { "Cache-Control": "no-store" } });
}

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
  const fromSavedImage = typeof body === "object" && body !== null && "source" in body && body.source === "image";
  if (!UUID_PATTERN.test(parkingId)) return jsonError("駐車場IDの形式が不正です。", 400);
  if (!hasGeminiKey()) return jsonError("読み取りには GEMINI_API_KEY が必要です。", 503);

  const processed = await processSignboardImportOne(parkingId, { fromSavedImage, geminiSource: "admin_import" });
  return result(processed.parking_id, processed.outcome, processed.message, {
    confidence: processed.confidence,
    estimated_damage: processed.estimated_damage,
    signboard_image_path: processed.signboard_image_path,
  });
}
