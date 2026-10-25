/** 管理画面から登録する看板画像の保存先。 */
export const SIGNBOARD_BUCKET = "parking-signboards";

/** 公開バケットのオブジェクトURLを作る。Supabase のURLが無ければ null。 */
export function signboardPublicUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!base) return null;
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  return `${base.replace(/\/+$/, "")}/storage/v1/object/public/${SIGNBOARD_BUCKET}/${encoded}`;
}
