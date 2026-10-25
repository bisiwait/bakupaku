type Props = {
  /** 登録総数と、看板画像がある件数。集計前は null。 */
  coverage: { total: number; withImage: number } | null;
  /** 看板画像の列がまだ無い（SQL 未実行）とき true。 */
  unavailable?: boolean;
  /** 「画像なしだけ表示」を押したときの処理。 */
  onShowMissing?: () => void;
};

function formatRate(withImage: number, total: number): string {
  if (total <= 0) return "0";
  const rate = Math.round((withImage / total) * 1000) / 10;
  return Number.isInteger(rate) ? String(rate) : rate.toFixed(1);
}

/** 看板画像の登録の進み具合。件数は親の state から渡すので、登録のたびに即時に変わる。 */
export function CoverageSummaryBanner({ coverage, unavailable = false, onShowMissing }: Props) {
  if (unavailable) {
    return (
      <div className="rounded-3xl border border-line bg-panel p-4 text-sm text-muted">
        看板画像の登録状況は、supabase/migrations/add_signboard_image.sql を実行すると表示されます。
      </div>
    );
  }
  if (!coverage) {
    return <div className="rounded-3xl border border-line bg-panel p-4 text-sm text-muted">看板画像の登録状況を集計しています…</div>;
  }

  const withImage = Math.min(coverage.withImage, coverage.total);
  const without = Math.max(0, coverage.total - withImage);
  const rate = formatRate(withImage, coverage.total);
  const complete = coverage.total > 0 && without === 0;

  return (
    <section aria-label="看板画像の登録進捗" className="rounded-3xl border border-line bg-panel p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-bold">看板画像の登録進捗</h2>
        <p className="text-sm" aria-live="polite">
          カバー率 <span className="font-display text-2xl tabular-nums">{rate}</span>
          <span className="font-bold">％</span>
        </p>
      </div>

      <div
        role="progressbar"
        aria-label="看板画像のカバー率"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Number(rate)}
        className="mt-3 h-3 w-full overflow-hidden rounded-full bg-zinc-700"
      >
        <div
          className={`h-full rounded-full transition-[width] duration-500 ${complete ? "bg-emerald-400" : "bg-emerald-500"}`}
          style={{ width: `${Math.min(100, Number(rate))}%` }}
        />
      </div>

      <dl className="mt-4 grid gap-3 sm:grid-cols-3" aria-live="polite">
        <div className="rounded-2xl border border-line bg-asphalt p-3">
          <dt className="text-xs text-muted">登録総数</dt>
          <dd className="mt-1 text-2xl font-bold tabular-nums">
            {coverage.total.toLocaleString("ja-JP")}
            <span className="ml-1 text-sm font-normal">件</span>
          </dd>
        </div>
        <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-3">
          <dt className="text-xs text-emerald-300">画像あり</dt>
          <dd className="mt-1 text-2xl font-bold tabular-nums text-emerald-300">
            {withImage.toLocaleString("ja-JP")}
            <span className="ml-1 text-sm font-normal">件</span>
          </dd>
        </div>
        <div className="rounded-2xl border border-amber-400/50 bg-amber-400/10 p-3">
          <dt className="flex items-center justify-between gap-2 text-xs text-amber-300">
            <span>画像なし（要対応）</span>
            {onShowMissing && without > 0 ? (
              <button
                type="button"
                onClick={onShowMissing}
                className="rounded-full border border-amber-400/60 px-2 py-0.5 text-[11px] font-bold text-amber-200"
              >
                だけ表示
              </button>
            ) : null}
          </dt>
          <dd className="mt-1 text-2xl font-bold tabular-nums text-amber-300">
            {without.toLocaleString("ja-JP")}
            <span className="ml-1 text-sm font-normal">件</span>
          </dd>
        </div>
      </dl>
      {complete ? <p className="mt-3 text-xs text-emerald-300">すべての駐車場に看板画像が登録されています。</p> : null}
    </section>
  );
}
