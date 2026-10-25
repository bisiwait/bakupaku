import { formatYen } from "@/lib/format";
import { hasBillableDamage, missingDamageNote } from "@/lib/damage-note";
import type { TrapType } from "@/lib/types";

export function DamageAmount({
  damage,
  traps,
  variant = "block",
}: {
  damage: number | null;
  traps: readonly TrapType[];
  variant?: "block" | "inline" | "hero" | "compact";
}) {
  if (hasBillableDamage(damage)) {
    const amount = `+${formatYen(damage)}`;
    if (variant === "inline") {
      return <span className="text-blast">想定差額 {amount}</span>;
    }
    const size = variant === "hero" ? "text-4xl sm:text-5xl whitespace-nowrap" : variant === "compact" ? "text-2xl" : "text-4xl";
    return (
      <p className={variant === "hero" ? "mt-6" : "shrink-0 text-right"}>
        <span className={`block text-muted ${variant === "compact" ? "text-[10px]" : "text-xs"}`}>想定差額</span>
        <span className={`font-display text-blast ${size}`}>{amount}</span>
      </p>
    );
  }

  const note = missingDamageNote(traps);
  if (variant === "inline") {
    return <span className="text-hazard">{note}</span>;
  }
  return (
    <p className="mt-4 max-w-full rounded-2xl border border-hazard/50 bg-hazard/10 px-4 py-3 text-sm font-bold leading-relaxed break-words text-hazard">
      {note}
    </p>
  );
}
