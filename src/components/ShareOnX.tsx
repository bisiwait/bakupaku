"use client";

import { hasBillableDamage } from "@/lib/damage-note";
import { parkingShareTitle } from "@/lib/share-copy";
import type { TrapType } from "@/lib/types";

export function ShareOnX({
  name,
  damage,
  traps,
  path,
}: {
  name: string;
  damage: number | null;
  traps: readonly TrapType[];
  path: string;
}) {
  function openShare() {
    const url = `${window.location.origin}${path}`;
    const headline = parkingShareTitle(name, damage, traps);
    const amount = hasBillableDamage(damage) ? `\n想定差額+${Math.round(damage).toLocaleString("ja-JP")}円` : "";
    const text = `${headline}${amount}\n#バクパク #看板注記\n${url}`;
    window.open(`https://x.com/intent/post?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  }

  return (
    <button type="button" onClick={openShare} className="rounded-full bg-paper px-4 py-2 text-sm font-bold text-ink">
      Xで注意喚起をシェアする
    </button>
  );
}
