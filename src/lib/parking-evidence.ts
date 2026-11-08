/** 看板画像 OCR 済みなど、テキスト取り込みで上書きしてはいけない行。 */
export function isImageBackedParking(row: {
  sign_data_source?: string | null;
  signboard_image_path?: string | null;
}): boolean {
  if (row.signboard_image_path) return true;
  return (row.sign_data_source ?? "").trim() === "signboard_image";
}

/** 夜の巡回など、photo_url だけ足してよい最小更新。 */
export function photoUrlOnlyPatch(
  id: string,
  photoUrl: string | null,
): { id: string; photo_url: string } | null {
  if (!photoUrl) return null;
  return { id, photo_url: photoUrl };
}

function selfCheck(): string[] {
  const errors: string[] = [];
  if (!isImageBackedParking({ sign_data_source: "signboard_image", signboard_image_path: null })) {
    errors.push("source signboard_image");
  }
  if (!isImageBackedParking({ sign_data_source: "scraped_review", signboard_image_path: "signboards/x.jpg" })) {
    errors.push("path backed");
  }
  if (isImageBackedParking({ sign_data_source: "scraped_review", signboard_image_path: null })) {
    errors.push("review only");
  }
  if (photoUrlOnlyPatch("id", null) !== null) {
    errors.push("null photo");
  }
  const patch = photoUrlOnlyPatch("id", "https://example.com/photo.jpg");
  if (!patch || patch.photo_url !== "https://example.com/photo.jpg") {
    errors.push("photo patch");
  }
  return errors;
}

const errors = selfCheck();
if (errors.length > 0) {
  throw new Error(`parking-evidence の自己検証に失敗しました。\n${errors.join("\n")}`);
}
