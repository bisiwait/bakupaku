import { connection } from "next/server";
import { adminDenied } from "@/lib/admin-guard";
import { detectImage, SIGNBOARD_MAX_BYTES, storeSignboardImage } from "@/lib/signboard-storage";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function jsonError(error: string, status: number) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

/** 駐車場の看板画像を保存し、parkings.signboard_image_path を更新する。 */
export async function POST(request: Request) {
  await connection();
  const denied = await adminDenied();
  if (denied) return denied;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError("画像を読み取れませんでした。", 400);
  }
  const parkingId = String(form.get("parking_id") ?? "");
  if (!UUID_PATTERN.test(parkingId)) return jsonError("駐車場IDの形式が不正です。", 400);
  const file = form.get("file");
  if (!(file instanceof File)) return jsonError("画像を選んでください。", 400);
  if (file.size === 0) return jsonError("空のファイルです。", 400);
  if (file.size > SIGNBOARD_MAX_BYTES) return jsonError("画像は4MB以下にしてください。", 413);

  const bytes = new Uint8Array(await file.arrayBuffer());
  const detected = detectImage(bytes);
  if (!detected) return jsonError("JPEG・PNG・WebP・GIF の画像を選んでください。", 400);

  const admin = getSupabaseAdmin();
  if (!admin) return jsonError("保存先が設定されていません。", 503);

  const stored = await storeSignboardImage(admin, parkingId, bytes, detected);
  if (!stored.ok) return jsonError(stored.error, stored.status);

  return Response.json(
    {
      parking_id: parkingId,
      signboard_image_path: stored.path,
      signboard_image_url: stored.url,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
