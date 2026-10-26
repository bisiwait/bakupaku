import type { SupabaseClient } from "@supabase/supabase-js";
import { SIGNBOARD_BUCKET, signboardPublicUrl } from "@/lib/signboard";

// Vercel の関数はリクエスト本文が約4.5MBまでのため、余裕を見て4MBにする。
export const SIGNBOARD_MAX_BYTES = 4 * 1024 * 1024;

export type DetectedImage = { ext: string; mime: string };

/** ファイルの先頭バイトから画像形式を判定する（拡張子や Content-Type は信用しない）。 */
export function detectImage(bytes: Uint8Array): DetectedImage | null {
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

export type StoreResult =
  | { ok: true; path: string; url: string | null }
  | { ok: false; status: number; error: string };

function columnMissing(message: string): boolean {
  return /signboard_image_path|schema cache|does not exist/i.test(message);
}

/**
 * 看板画像を保存し、parkings.signboard_image_path を更新する。
 * DB を更新できなかったときは置いた画像を消し、差し替え前の画像は新しい画像が紐付いてから消す。
 */
export async function storeSignboardImage(
  admin: SupabaseClient,
  parkingId: string,
  bytes: Uint8Array,
  detected: DetectedImage,
): Promise<StoreResult> {
  const found = await admin.from("parkings").select("id, signboard_image_path").eq("id", parkingId).maybeSingle();
  if (found.error) {
    console.error("[signboard] 対象取得に失敗", found.error.message);
    if (columnMissing(found.error.message)) {
      return {
        ok: false,
        status: 502,
        error: "看板画像の列がまだありません。supabase/migrations/add_signboard_image.sql を SQL Editor で実行してください。",
      };
    }
    return { ok: false, status: 502, error: "駐車場を読めませんでした。" };
  }
  if (!found.data) return { ok: false, status: 404, error: "駐車場が見つかりません。" };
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
      fileSizeLimit: SIGNBOARD_MAX_BYTES,
      allowedMimeTypes: ["image/jpeg", "image/png", "image/webp", "image/gif"],
    });
    if (created.error && !/already exists/i.test(created.error.message)) {
      console.error("[signboard] バケットの作成に失敗", created.error.message);
      return { ok: false, status: 502, error: "保存先のバケットを作れませんでした。" };
    }
    uploaded = await admin.storage.from(SIGNBOARD_BUCKET).upload(objectPath, bytes, options);
  }
  if (uploaded.error) {
    console.error("[signboard] アップロードに失敗", uploaded.error.message);
    return { ok: false, status: 502, error: "画像を保存できませんでした。時間をおいて、もう一度お試しください。" };
  }

  // 手で入れた画像は、巡回で見つけた写真の投稿月と結び付けない（巡回で上書きされないよう、投稿月は空にする）。
  const select = "id, signboard_image_path";
  // 画像を差し替えたら、読み取り済みの印も外して「読み直し」の対象に戻す。
  // 追加の列（add_signboard_posted_at.sql / add_signboard_read_at.sql）が未実行でも、画像の保存は通す。
  const attempts: Array<Record<string, unknown>> = [
    {
      signboard_image_path: objectPath,
      signboard_posted_at: null,
      signboard_posted_label: null,
      signboard_source_url: null,
      signboard_read_at: null,
    },
    {
      signboard_image_path: objectPath,
      signboard_posted_at: null,
      signboard_posted_label: null,
      signboard_source_url: null,
    },
    { signboard_image_path: objectPath },
  ];
  let updated = await admin.from("parkings").update(attempts[0]).eq("id", parkingId).select(select).maybeSingle();
  for (let index = 1; index < attempts.length && updated.error; index += 1) {
    if (!/signboard_posted|signboard_source|signboard_read|schema cache/i.test(updated.error.message)) break;
    updated = await admin.from("parkings").update(attempts[index]).eq("id", parkingId).select(select).maybeSingle();
  }
  if (updated.error || !updated.data) {
    await admin.storage.from(SIGNBOARD_BUCKET).remove([objectPath]);
    console.error("[signboard] パス更新に失敗", updated.error?.message);
    return { ok: false, status: 502, error: "画像は保存できましたが、駐車場への紐付けに失敗しました。もう一度お試しください。" };
  }

  if (previousPath && previousPath !== objectPath) {
    await admin.storage.from(SIGNBOARD_BUCKET).remove([previousPath]).catch(() => undefined);
  }
  return { ok: true, path: objectPath, url: signboardPublicUrl(objectPath) };
}
