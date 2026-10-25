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
    return jsonError("報告を指定してください。", 400);
  }
  const reportId = typeof body === "object" && body !== null && "report_id" in body ? String(body.report_id) : "";
  if (!UUID_PATTERN.test(reportId)) return jsonError("報告IDの形式が不正です。", 400);

  const admin = getSupabaseAdmin();
  if (!admin) return jsonError("保存先が設定されていません。", 503);

  const updated = await admin
    .from("parking_reports")
    .update({ status: "rejected" })
    .eq("id", reportId)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();
  if (updated.error) {
    console.error("[admin] 報告の却下に失敗", updated.error.message);
    return jsonError("却下できませんでした。", 502);
  }
  if (!updated.data) return jsonError("未確認の報告が見つかりません。", 404);
  return Response.json({ report_id: reportId, status: "rejected" }, { headers: { "Cache-Control": "no-store" } });
}
