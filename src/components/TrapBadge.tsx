import type { DangerLevel, TrapType } from "@/lib/types";
import { DANGER_META, TRAP_META } from "@/lib/traps";

const DANGER_CLASS: Record<DangerLevel, string> = {
  1: "bg-hazard text-ink",
  2: "bg-alert text-ink",
  3: "bg-blast text-white",
};

export function DangerBadge({ level }: { level: DangerLevel }) {
  const meta = DANGER_META[level];
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold ${DANGER_CLASS[level]}`}>
      {meta.label}
    </span>
  );
}

export function TrapBadge({ trap }: { trap: TrapType }) {
  return (
    <span className="inline-flex rounded-full border border-line bg-asphalt-2 px-2.5 py-1 text-xs text-paper">
      {TRAP_META[trap].short}
    </span>
  );
}
