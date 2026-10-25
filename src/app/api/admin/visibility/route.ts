import { connection } from "next/server";
import { adminDenied } from "@/lib/admin-guard";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function jsonError(error: string, status: number) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

/** 駐車場の公開／非公開を切り替える（行は消さない）。 */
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
  const record = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  const parkingId = typeof record.parking_id === "string" ? record.parking_id : "";
  if (!UUID_PATTERN.test(parkingId)) return jsonError("駐車場IDの形式が不正です。", 400);
  if (typeof record.is_active !== "boolean") return jsonError("公開か非公開かを指定してください。", 400);

  const admin = getSupabaseAdmin();
  if (!admin) return jsonError("保存先が設定されていません。", 503);

  const updated = await admin
    .from("parkings")
    .update({ is_active: record.is_active })
    .eq("id", parkingId)
    .select("id, is_active")
    .maybeSingle();
  if (updated.error) {
    console.error("[admin] 公開状態の更新に失敗", updated.error.message);
    if (/is_active|schema cache/i.test(updated.error.message)) {
      return jsonError("非公開フラグの列がまだありません。supabase/migrations/add_admin_enhancements.sql を SQL Editor で実行してください。", 502);
    }
    return jsonError("公開状態を変更できませんでした。", 502);
  }
  if (!updated.data) return jsonError("駐車場が見つかりません。", 404);
  return Response.json(
    { parking_id: parkingId, is_active: updated.data.is_active !== false },
    { headers: { "Cache-Control": "no-store" } },
  );
}
