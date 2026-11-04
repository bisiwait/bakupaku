/** parkings.sign_data_source — 試算・注記の根拠。最終的には signboard_image を正とする。 */
export const SIGN_DATA_SOURCES = [
  "signboard_image",
  "scraped_review",
  "hazard_text",
  "admin_manual",
  "text_recalc",
  "unknown",
] as const;

export type SignDataSource = (typeof SIGN_DATA_SOURCES)[number];

const STORED_SOURCES = new Set<string>(SIGN_DATA_SOURCES.filter((s) => s !== "unknown"));

export function isSignDataSource(value: string): value is SignDataSource {
  return (SIGN_DATA_SOURCES as readonly string[]).includes(value);
}

export function isStoredSignDataSource(value: string): value is Exclude<SignDataSource, "unknown"> {
  return STORED_SOURCES.has(value);
}

export function signDataSourceFields(source: Exclude<SignDataSource, "unknown">): {
  sign_data_source: string;
  sign_data_source_at: string;
} {
  return { sign_data_source: source, sign_data_source_at: new Date().toISOString() };
}

export function isImageBackedSource(source: SignDataSource | null | undefined): boolean {
  return source === "signboard_image";
}

/** DB に値が無い旧データ向けの推定（signboard_read_at がある場合は画像 OCR 済みとみなす）。 */
export function inferSignDataSource(input: {
  sign_data_source: string | null | undefined;
  signboard_image_path: string | null | undefined;
  signboard_read_at: string | null | undefined;
  has_signboard_image?: boolean;
}): SignDataSource {
  const raw = typeof input.sign_data_source === "string" ? input.sign_data_source.trim() : "";
  if (raw && isStoredSignDataSource(raw)) return raw;
  const hasImage = input.has_signboard_image ?? Boolean(input.signboard_image_path);
  if (input.signboard_read_at && hasImage) return "signboard_image";
  return "unknown";
}

export type SignDataSourceHint = {
  source: SignDataSource;
  hasSignboardImage: boolean;
  readAt: string | null;
};

/** 管理画面用ラベル。画像があるのに OCR 根拠でないときは注記を付ける。 */
export function formatSignDataSourceHint(hint: SignDataSourceHint): { label: string; detail: string; tone: "ok" | "warn" | "muted" } {
  const { source, hasSignboardImage, readAt } = hint;
  const mismatch = hasSignboardImage && !isImageBackedSource(source);

  switch (source) {
    case "signboard_image":
      return {
        label: "看板画像OCR",
        detail: readAt ? `読取 ${formatWhen(readAt)}` : "看板画像から試算",
        tone: "ok",
      };
    case "scraped_review":
      return {
        label: "クチコミ等テキスト",
        detail: mismatch ? "画像はあるが試算はテキスト由来" : "地図巡回のレビュー等から試算",
        tone: mismatch ? "warn" : "warn",
      };
    case "hazard_text":
      return {
        label: "地雷抽出テキスト",
        detail: mismatch ? "画像はあるが試算はテキスト由来" : "地雷パイプラインの注記から試算",
        tone: mismatch ? "warn" : "warn",
      };
    case "admin_manual":
      return {
        label: "管理入力",
        detail: mismatch ? "画像はあるが試算は手入力" : "承認・手修正の入力",
        tone: mismatch ? "warn" : "muted",
      };
    case "text_recalc":
      return {
        label: "テキスト再試算",
        detail: "注記テキストのみから被害額を再計算",
        tone: "warn",
      };
    default:
      return {
        label: "根拠不明",
        detail: hasSignboardImage ? "画像あり・試算根拠未記録（要 OCR）" : "試算根拠未記録",
        tone: "warn",
      };
  }
}

function formatWhen(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    month: "numeric",
    day: "numeric",
  }).format(date);
}

function selfCheck(): string[] {
  const errors: string[] = [];
  if (!isImageBackedSource("signboard_image")) errors.push("image backed");
  if (isImageBackedSource("scraped_review")) errors.push("review not image");
  const fields = signDataSourceFields("hazard_text");
  if (fields.sign_data_source !== "hazard_text" || !fields.sign_data_source_at) errors.push("fields");
  if (inferSignDataSource({ sign_data_source: null, signboard_image_path: "x", signboard_read_at: "2026-01-01T00:00:00Z" }) !== "signboard_image") {
    errors.push("infer read_at");
  }
  return errors;
}

const errors = selfCheck();
if (errors.length > 0) {
  throw new Error(`sign_data_source の自己検証に失敗しました。\n${errors.join("\n")}`);
}
