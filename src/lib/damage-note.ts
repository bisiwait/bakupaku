import type { TrapType } from "@/lib/types";

export function hasBillableDamage(damage: number | null | undefined): damage is number {
  return typeof damage === "number" && Number.isFinite(damage) && damage > 0;
}

export function missingDamageNote(traps: readonly TrapType[]): string {
  if (traps.includes("SPECIFIC_DAY_EXCLUDED") || traps.includes("NO_REPEAT_CAP")) {
    return "【青天井リスク】特定日・連泊による上限消滅の報告あり";
  }
  if (traps.includes("RESET_AT_MIDNIGHT")) {
    return "【日付変更リセット】深夜跨ぎで通常加算のリスクあり";
  }
  return "【注意注記あり】現地看板の適用条件をご確認ください";
}
