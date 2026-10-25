import type { DangerLevel, TrapType } from "@/lib/types";

export const TRAP_META: Record<
  TrapType,
  { name: string; short: string; description: string }
> = {
  RESET_AT_MIDNIGHT: {
    name: "当日24時リセット",
    short: "0時で区切る",
    description:
      "日付をまたぐと料金を区切り、最大料金も日ごとにやり直す、という注記です。単体では、上限がもう1回分乗ることが多い条件です。",
  },
  SPECIFIC_DAY_EXCLUDED: {
    name: "特定日除外",
    short: "土日祝は対象外",
    description:
      "土日祝や時間帯によっては最大料金が適用されない、という注記です。その日は時間料金がそのまま乗ります。",
  },
  NO_REPEAT_CAP: {
    name: "1回限り上限",
    short: "再入庫でやり直し",
    description:
      "当日最初の1回だけ最大料金で、出庫後の再入庫は通常料金、という注記です。",
  },
  BAY_LIMITED_CAP: {
    name: "車室限定上限",
    short: "一部の車室だけ",
    description:
      "最大料金は指定された車室だけ、という注記です。番号や屋根の有無で対象が分かれます。",
  },
};

export const DANGER_META: Record<
  DangerLevel,
  { label: string; hint: string; pin: string }
> = {
  1: {
    label: "注意",
    hint: "上限が外れる条件が1つある",
    pin: "#ffe14a",
  },
  2: {
    label: "警戒",
    hint: "条件次第で時間料金が大きく乗る",
    pin: "#ff7a1a",
  },
  3: {
    label: "上限適用外リスク",
    hint: "上限が外れる条件が重なっている",
    pin: "#ff3b30",
  },
};
