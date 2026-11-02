import { connection } from "next/server";
import { adminDenied } from "@/lib/admin-guard";
import { geminiFailureMessage, hasGeminiKey } from "@/lib/gemini-kanban";
import { loadParkingReportPhoto } from "@/lib/report-photo";
import { readSign } from "@/lib/report-sign-reader";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function jsonError(error: string, status: number) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  await connection();
  const denied = await adminDenied();
  if (denied) return denied;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("報告を指定してください。", 400);
  }
  const reportId = typeof body === "object" && body !== null && "report_id" in body ? String(body.report_id) : "";
  if (!UUID_PATTERN.test(reportId)) return jsonError("報告IDの形式が不正です。", 400);

  if (!hasGeminiKey()) return jsonError("再解析には GEMINI_API_KEY が必要です。", 503);
  const admin = getSupabaseAdmin();
  if (!admin) return jsonError("保存先が設定されていません。", 503);

  const found = await admin.from("parking_reports").select("id, photo_url").eq("id", reportId).maybeSingle();
  if (found.error) {
    console.error("[admin] 再解析対象の取得に失敗", found.error.message);
    return jsonError("報告を読めませんでした。", 502);
  }
  if (!found.data) return jsonError("報告が見つかりません。", 404);
  const photoRef = typeof found.data.photo_url === "string" ? found.data.photo_url : "";
  if (!photoRef) return jsonError("この報告には写真がないため、再解析できません。", 400);

  const loaded = await loadParkingReportPhoto(photoRef);
  if (!loaded.ok) return jsonError(loaded.error, 400);

  try {
    const reading = await readSign(Buffer.from(loaded.bytes).toString("base64"), loaded.mimeType);
    return Response.json({ reading }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[admin] Geminiの再解析に失敗", error instanceof Error ? error.message : error);
    return jsonError(geminiFailureMessage(error), 502);
  }
}
