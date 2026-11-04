import type { Parking } from "@/lib/types";
import { formatSignDataSourceHint, inferSignDataSource, type SignDataSource } from "@/lib/sign-data-source";

type Props = {
  sign_data_source: string | null | undefined;
  signboard_image_path?: string | null | undefined;
  /** 公開 API ではパスの代わりに has_signboard_image を渡す。 */
  has_signboard_image?: boolean;
  signboard_read_at?: string | null;
  /** 一覧など狭い場所向け。詳細行を省略する。 */
  compact?: boolean;
};

export function SignDataSourceBadge({
  sign_data_source,
  signboard_image_path,
  has_signboard_image,
  signboard_read_at,
  compact = false,
}: Props) {
  const source: SignDataSource = inferSignDataSource({
    sign_data_source,
    signboard_image_path,
    has_signboard_image,
    signboard_read_at: signboard_read_at ?? null,
  });
  const hasSignboardImage = has_signboard_image ?? Boolean(signboard_image_path);
  const { label, detail, tone } = formatSignDataSourceHint({
    source,
    hasSignboardImage,
    readAt: signboard_read_at ?? null,
  });

  const toneClass =
    tone === "ok"
      ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-200"
      : tone === "warn"
        ? "border-amber-400/50 bg-amber-400/10 text-amber-100"
        : "border-line bg-asphalt/60 text-muted";

  return (
    <span className="inline-flex flex-col gap-0.5">
      <span className={`inline-flex w-fit rounded-full border px-2 py-0.5 text-[11px] font-bold ${toneClass}`}>{label}</span>
      {compact ? null : <span className="text-[10px] leading-snug text-muted">{detail}</span>}
    </span>
  );
}

/** 地図・詳細ページ用。試算根拠バッジと短い注記。 */
export function PublicEstimateSourceNote({
  parking,
  compact = false,
}: {
  parking: Pick<Parking, "sign_data_source" | "signboard_read_at" | "has_signboard_image">;
  compact?: boolean;
}) {
  return (
    <div className={compact ? "mt-1.5" : "mt-3"}>
      <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-muted">試算の根拠</p>
      <SignDataSourceBadge
        sign_data_source={parking.sign_data_source}
        has_signboard_image={parking.has_signboard_image}
        signboard_read_at={parking.signboard_read_at}
        compact={compact}
      />
      {!compact ? (
        <p className="mt-1.5 text-[10px] leading-snug text-muted">
          「看板画像OCR」は看板写真から読み取った内容に基づく試算です。その他はテキストや手入力由来で、画像による裏付けは未確認です。
        </p>
      ) : null}
    </div>
  );
}
