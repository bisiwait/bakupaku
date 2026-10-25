import { connection } from "next/server";
import { adminDenied } from "@/lib/admin-guard";
import { geminiFailureMessage, hasGeminiKey } from "@/lib/gemini-kanban";
import { readSign } from "@/lib/report-sign-reader";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_BYTES = 4 * 1024 * 1024;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

function jsonError(error: string, status: number) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

/** 自サイトの Supabase Storage に置いた写真だけを取りに行く（任意URLへのリクエストを防ぐ）。 */
function isOwnStorageUrl(value: string): boolean {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!base) return false;
  try {
    const target = new URL(value);
    const own = new URL(base);
    return target.protocol === "https:" && target.host === own.host && target.pathname.startsWith("/storage/v1/object/");
  } catch {
    return false;
  }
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
  const photoUrl = typeof found.data.photo_url === "string" ? found.data.photo_url : "";
  if (!photoUrl) return jsonError("この報告には写真がないため、再解析できません。", 400);
  if (!isOwnStorageUrl(photoUrl)) return jsonError("保存先の写真ではないため、再解析できません。", 400);

  let bytes: Uint8Array;
  let mimeType: string;
  try {
    const response = await fetch(photoUrl, { cache: "no-store", signal: AbortSignal.timeout(15_000), redirect: "error" });
    if (!response.ok) return jsonError("写真を取得できませんでした。", 502);
    mimeType = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (!IMAGE_TYPES.includes(mimeType)) return jsonError("画像形式を判別できませんでした。", 400);
    const buffer = new Uint8Array(await response.arrayBuffer());
    if (buffer.byteLength === 0 || buffer.byteLength > MAX_BYTES) return jsonError("写真のサイズが大きすぎます。", 400);
    bytes = buffer;
  } catch (error) {
    console.error("[admin] 写真の取得に失敗", error instanceof Error ? error.message : error);
    return jsonError("写真を取得できませんでした。", 502);
  }

  try {
    const reading = await readSign(Buffer.from(bytes).toString("base64"), mimeType);
    return Response.json({ reading }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[admin] Geminiの再解析に失敗", error instanceof Error ? error.message : error);
    return jsonError(geminiFailureMessage(error), 502);
  }
}
