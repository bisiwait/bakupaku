/** 看板画像なし＋ sign_data_source 未記録（UI の「根拠不明」に相当）。 */
export function isUnknownSignSource(row: {
  signboard_image_path?: string | null;
  sign_data_source?: string | null;
  is_active?: boolean | null;
}): boolean {
  if (row.is_active === false) return false;
  if (row.signboard_image_path) return false;
  const src = (row.sign_data_source ?? "").trim();
  if (src === "signboard_image") return false;
  if (src && src !== "unknown") return false;
  return true;
}

export function isGoogleMapPhotoUrl(value: string | null | undefined): boolean {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && /(^|\.)googleusercontent\.com$/i.test(url.hostname);
  } catch {
    return false;
  }
}
