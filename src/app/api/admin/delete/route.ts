import { connection } from "next/server";
import { cookies } from "next/headers";
import { isAdminSession } from "@/lib/admin-session";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function jsonError(error: string, status: number) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  await connection();
  if (!isAdminSession((await cookies()).get("admin_session")?.value)) {
    return jsonError("管理者のログインが必要です。", 401);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("駐車場を指定してください。", 400);
  }
  const parkingId = typeof body === "object" && body !== null && "parking_id" in body ? String(body.parking_id) : "";
  if (!UUID_PATTERN.test(parkingId)) return jsonError("駐車場IDの形式が不正です。", 400);

  const admin = getSupabaseAdmin();
  if (!admin) return jsonError("保存先が設定されていません。", 503);

  const deleted = await admin.from("parkings").delete().eq("id", parkingId).select("id").maybeSingle();
  if (deleted.error) {
    console.error("[admin] 駐車場の削除に失敗", deleted.error.message);
    return jsonError("掲載を取り下げられませんでした。", 502);
  }
  if (!deleted.data) return jsonError("駐車場が見つかりません。", 404);
  return Response.json({ parking_id: parkingId }, { headers: { "Cache-Control": "no-store" } });
}
