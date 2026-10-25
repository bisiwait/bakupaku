import { connection } from "next/server";
import { adminDenied } from "@/lib/admin-guard";
import { SIGNBOARD_BUCKET, signboardPublicUrl } from "@/lib/signboard";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// Vercel の関数はリクエスト本文が約4.5MBまでのため、余裕を見て4MBにする。
const MAX_BYTES = 4 * 1024 * 1024;

function jsonError(error: string, status: number) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

/** ファイルの先頭バイトから画像形式を判定する（拡張子や Content-Type は信用しない）。 */
function detectImage(bytes: Uint8Array): { ext: string; mime: string } | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ext: "jpg", mime: "image/jpeg" };
  }
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { ext: "png", mime: "image/png" };
  }
  if (
    bytes.length >= 12 &&
    String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.slice(8, 12)) === "WEBP"
  ) {
    return { ext: "webp", mime: "image/webp" };
  }
  if (bytes.length >= 6 && String.fromCharCode(...bytes.slice(0, 4)) === "GIF8") {
    return { ext: "gif", mime: "image/gif" };
  }
  return null;
}

function columnMissing(message: string): boolean {
  return /signboard_image_path|schema cache|does not exist/i.test(message);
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
  if (file.size > MAX_BYTES) return jsonError("画像は4MB以下にしてください。", 413);

  const bytes = new Uint8Array(await file.arrayBuffer());
  const detected = detectImage(bytes);
  if (!detected) return jsonError("JPEG・PNG・WebP・GIF の画像を選んでください。", 400);

  const admin = getSupabaseAdmin();
  if (!admin) return jsonError("保存先が設定されていません。", 503);

  const found = await admin.from("parkings").select("id, signboard_image_path").eq("id", parkingId).maybeSingle();
  if (found.error) {
    console.error("[admin] 看板画像の対象取得に失敗", found.error.message);
    if (columnMissing(found.error.message)) {
      return jsonError("看板画像の列がまだありません。supabase/migrations/add_signboard_image.sql を SQL Editor で実行してください。", 502);
    }
    return jsonError("駐車場を読めませんでした。", 502);
  }
  if (!found.data) return jsonError("駐車場が見つかりません。", 404);
  const previousPath =
    typeof found.data.signboard_image_path === "string" && found.data.signboard_image_path
      ? found.data.signboard_image_path
      : null;

  const objectPath = `${parkingId}/${Date.now()}.${detected.ext}`;
  const options = { contentType: detected.mime, cacheControl: "31536000", upsert: false };
  let uploaded = await admin.storage.from(SIGNBOARD_BUCKET).upload(objectPath, bytes, options);
  if (uploaded.error && /bucket not found|not found/i.test(uploaded.error.message)) {
    const created = await admin.storage.createBucket(SIGNBOARD_BUCKET, {
      public: true,
      fileSizeLimit: MAX_BYTES,
      allowedMimeTypes: ["image/jpeg", "image/png", "image/webp", "image/gif"],
    });
    if (created.error && !/already exists/i.test(created.error.message)) {
      console.error("[admin] 看板画像バケットの作成に失敗", created.error.message);
      return jsonError("保存先のバケットを作れませんでした。", 502);
    }
    uploaded = await admin.storage.from(SIGNBOARD_BUCKET).upload(objectPath, bytes, options);
  }
  if (uploaded.error) {
    console.error("[admin] 看板画像のアップロードに失敗", uploaded.error.message);
    return jsonError("画像を保存できませんでした。時間をおいて、もう一度お試しください。", 502);
  }

  const updated = await admin
    .from("parkings")
    .update({ signboard_image_path: objectPath })
    .eq("id", parkingId)
    .select("id, signboard_image_path")
    .maybeSingle();
  if (updated.error || !updated.data) {
    // DB を更新できなかったときは、置いた画像を残さない。
    await admin.storage.from(SIGNBOARD_BUCKET).remove([objectPath]);
    console.error("[admin] 看板画像のパス更新に失敗", updated.error?.message);
    return jsonError("画像は保存できましたが、駐車場への紐付けに失敗しました。もう一度お試しください。", 502);
  }

  // 差し替え前の画像は、新しい画像が紐付いてから消す（失敗しても無視）。
  if (previousPath && previousPath !== objectPath) {
    await admin.storage.from(SIGNBOARD_BUCKET).remove([previousPath]).catch(() => undefined);
  }

  return Response.json(
    {
      parking_id: parkingId,
      signboard_image_path: objectPath,
      signboard_image_url: signboardPublicUrl(objectPath),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
