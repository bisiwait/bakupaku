export function mapPageError(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const mapsHost =
    host === "google.com" ||
    host === "maps.google.com" ||
    host.endsWith(".google.com") ||
    host === "maps.app.goo.gl" ||
    host === "goo.gl";
  const mapsPath = url.pathname.includes("/maps") || host.startsWith("maps.") || host === "maps.app.goo.gl";
  if (!mapsHost || !mapsPath) return null;
  return "これは地図のページです。アドレスバーのURLには写真が入っていません。料金表の画面をスクリーンショットし、下のファイルから選ぶか、写真を開いて画像アドレスをコピーして貼ってください。";
}
