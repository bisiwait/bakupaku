const MAX_EDGE = 1600;
const MAX_BYTES = 1_200_000;

function canvasBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/jpeg", quality);
  });
}

/** スマホの原版は数MBになり、Vercelの上限で落ちる。看板が読める大きさまで縮小する。 */
export async function compressReportPhoto(file: File): Promise<File> {
  if (typeof createImageBitmap !== "function") return file;

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return file;
  }

  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    if (scale === 1 && file.size <= MAX_BYTES && file.type === "image/jpeg") return file;

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.drawImage(bitmap, 0, 0, width, height);

    let blob: Blob | null = null;
    for (let quality = 0.82; quality >= 0.5; quality -= 0.12) {
      blob = await canvasBlob(canvas, quality);
      if (blob && blob.size <= MAX_BYTES) break;
    }
    if (!blob) return file;
    return new File([blob], "kanban.jpg", { type: "image/jpeg", lastModified: Date.now() });
  } finally {
    bitmap.close();
  }
}
