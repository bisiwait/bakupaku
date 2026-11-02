import { sniffReportImage } from "@/lib/parking-reports";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export const REPORT_PHOTOS_BUCKET = "report-photos";
export const PARKING_REPORTS_BUCKET = "parking-reports";
const MAX_BYTES = 4 * 1024 * 1024;
const OBJECT_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp|gif)$/i;

/** 自サイトの Supabase Storage に置いた写真だけを取りに行く（任意URLへのリクエストを防ぐ）。 */
export function isOwnStorageUrl(value: string): boolean {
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

export async function photoUrlForAdmin(path: unknown): Promise<string | null> {
  if (typeof path !== "string" || !path) return null;
  if (/^https:\/\/\S+$/i.test(path)) return path;
  if (!OBJECT_PATTERN.test(path)) return null;
  const admin = getSupabaseAdmin();
  if (!admin) return null;
  for (const bucket of [PARKING_REPORTS_BUCKET, REPORT_PHOTOS_BUCKET]) {
    const signed = await admin.storage.from(bucket).createSignedUrl(path, 60 * 30);
    if (signed.data?.signedUrl) return signed.data.signedUrl;
  }
  const publicUrl = admin.storage.from(REPORT_PHOTOS_BUCKET).getPublicUrl(path).data.publicUrl;
  return publicUrl || null;
}

export async function loadParkingReportPhoto(
  photoRef: string,
): Promise<{ ok: true; bytes: Uint8Array; mimeType: string } | { ok: false; error: string }> {
  const admin = getSupabaseAdmin();
  if (!admin) return { ok: false, error: "保存先が設定されていません。" };

  let bytes: Uint8Array;
  if (/^https:\/\/\S+$/i.test(photoRef)) {
    if (!isOwnStorageUrl(photoRef)) return { ok: false, error: "保存先の写真ではないため、取得できません。" };
    try {
      const response = await fetch(photoRef, { cache: "no-store", signal: AbortSignal.timeout(15_000), redirect: "error" });
      if (!response.ok) return { ok: false, error: "写真を取得できませんでした。" };
      bytes = new Uint8Array(await response.arrayBuffer());
    } catch {
      return { ok: false, error: "写真を取得できませんでした。" };
    }
  } else if (OBJECT_PATTERN.test(photoRef)) {
    let downloaded = await admin.storage.from(PARKING_REPORTS_BUCKET).download(photoRef);
    if (downloaded.error || !downloaded.data) {
      downloaded = await admin.storage.from(REPORT_PHOTOS_BUCKET).download(photoRef);
    }
    if (downloaded.error || !downloaded.data) return { ok: false, error: "写真を取得できませんでした。" };
    bytes = new Uint8Array(await downloaded.data.arrayBuffer());
  } else {
    return { ok: false, error: "写真の参照形式が不正です。" };
  }

  if (bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) {
    return { ok: false, error: "写真のサイズが大きすぎます。" };
  }
  const sniffed = sniffReportImage(bytes);
  if (sniffed) return { ok: true, bytes, mimeType: sniffed };
  return { ok: false, error: "画像形式を判別できませんでした。" };
}
