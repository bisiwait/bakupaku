import type { CautionAmounts } from "@/lib/caution-amounts";
import { formatYen } from "@/lib/format";

export function CautionCallout({ note, amounts }: { note: string; amounts: CautionAmounts }) {
  return (
    <div className="rounded-2xl border-2 border-hazard bg-hazard/15 px-4 py-3">
      <p className="text-sm font-bold leading-relaxed text-hazard">{note}</p>
      <p className="mt-3 text-sm font-bold leading-relaxed text-paper">
        普通に停めたら最大{formatYen(amounts.cap)}で収まるところが、適用外になると
        <span className="mx-1 font-display text-3xl leading-none text-blast">{formatYen(amounts.overlooked)}</span>
        になる
      </p>
      <p className="mt-2 text-[10px] leading-relaxed text-muted">{amounts.basis}</p>
    </div>
  );
}
