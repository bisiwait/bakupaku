import { formatSignDataSourceHint, inferSignDataSource, type SignDataSource } from "@/lib/sign-data-source";

type Props = {
  sign_data_source: string | null | undefined;
  signboard_image_path: string | null | undefined;
  signboard_read_at?: string | null;
};

export function SignDataSourceBadge({ sign_data_source, signboard_image_path, signboard_read_at }: Props) {
  const source: SignDataSource = inferSignDataSource({
    sign_data_source,
    signboard_image_path,
    signboard_read_at: signboard_read_at ?? null,
  });
  const { label, detail, tone } = formatSignDataSourceHint({
    source,
    hasSignboardImage: Boolean(signboard_image_path),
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
      <span className="text-[10px] leading-snug text-muted">{detail}</span>
    </span>
  );
}
