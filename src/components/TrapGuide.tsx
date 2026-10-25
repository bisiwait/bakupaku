import { CalendarX2, Clock3, RotateCcw, SquareParking } from "lucide-react";
import type { TrapType } from "@/lib/types";
import { TRAP_META } from "@/lib/traps";

const ICONS: Record<TrapType, typeof Clock3> = {
  RESET_AT_MIDNIGHT: Clock3,
  SPECIFIC_DAY_EXCLUDED: CalendarX2,
  NO_REPEAT_CAP: RotateCcw,
  BAY_LIMITED_CAP: SquareParking,
};

const ORDER: TrapType[] = [
  "RESET_AT_MIDNIGHT",
  "SPECIFIC_DAY_EXCLUDED",
  "NO_REPEAT_CAP",
  "BAY_LIMITED_CAP",
];

export function TrapGuide() {
  return (
    <section id="traps" className="mx-auto max-w-6xl px-4 py-16">
      <p className="text-sm font-bold tracking-[0.2em] text-hazard">注記の4類型</p>
      <h2 className="mt-2 font-display text-4xl">大きい文字の裏にある条件</h2>
      <p className="mt-4 max-w-2xl leading-relaxed text-muted">
        24時リセットだけなら、上限がもう1回分乗ることが多いです。特定日除外と重なると、その日は時間料金が青天井になります。
      </p>
      <div className="mt-8 grid gap-4 md:grid-cols-2">
        {ORDER.map((trap) => {
          const Icon = ICONS[trap];
          const meta = TRAP_META[trap];
          return (
            <article key={trap} className="rounded-3xl border border-line bg-panel p-5">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-2xl bg-hazard text-ink">
                  <Icon size={18} aria-hidden="true" />
                </span>
                <h3 className="font-display text-2xl">{meta.name}</h3>
              </div>
              <p className="mt-4 leading-relaxed text-paper/85">{meta.description}</p>
            </article>
          );
        })}
      </div>
    </section>
  );
}
