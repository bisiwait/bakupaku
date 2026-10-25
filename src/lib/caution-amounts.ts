import { estimateCarelessDamage, extractRates } from "@/lib/kanban-ocr";
import type { RatePreset, TrapType } from "@/lib/types";

export type CautionAmounts = {
  cap: number;
  overlooked: number;
  basis: string;
  capUnit?: string;
  overlookedUnit?: string;
  overlookedPrefix?: string;
  uncapped?: boolean;
  only?: boolean;
};

const YEN = String.raw`(\d{1,3}(?:,\d{3})+|\d{1,6})`;

function normalize(value: string): string {
  return value
    .replace(/[０-９]/g, (digit) => String.fromCharCode(digit.charCodeAt(0) - 0xfee0))
    .replace(/[¥￥]\s*(\d[\d,]*)/g, "$1円")
    .replace(/[／]/g, "/")
    .replace(/[：]/g, ":")
    .replace(/ｈ/g, "h")
    .replace(/最大料金[はが]/g, "最大料金")
    .replace(/上限料金[はが]/g, "最大料金")
    .replace(/上限金額[はが]/g, "最大料金");
}

function isOpenSky(traps: readonly TrapType[]): boolean {
  return traps.includes("SPECIFIC_DAY_EXCLUDED") || traps.includes("NO_REPEAT_CAP");
}

function contrastsDays(text: string): boolean {
  return /平日/.test(text) && /土日|祝|特定日|特別日/.test(text);
}

function specificTotals(text: string, cap: number): number[] {
  const pattern = /(?:土日祝日?|土日|祝日|特定日|特別日)([^円]{0,24}?)(\d{1,3}(?:,\d{3})+|\d{2,6})\s*円/g;
  const found: number[] = [];
  for (const match of text.matchAll(pattern)) {
    if (match[1].includes("分")) continue;
    const amount = asYen(match[2]);
    if (amount > cap && amount <= 2_000_000) found.push(amount);
  }
  return found;
}

function asYen(raw: string): number {
  return Number(raw.replaceAll(",", ""));
}

function uniqueAmounts(values: number[]): number[] {
  return [...new Set(values.filter((amount) => amount >= 100 && amount <= 2_000_000))];
}

function manAmounts(text: string): number[] {
  const found: number[] = [];
  for (const match of text.matchAll(/(\d+)\s*万\s*(\d+)\s*千\s*円/g)) {
    found.push(Number(match[1]) * 10000 + Number(match[2]) * 1000);
  }
  for (const match of text.matchAll(/(\d+)\s*万\s*(\d{3,5})\s*円/g)) {
    found.push(Number(match[1]) * 10000 + Number(match[2]));
  }
  for (const match of text.matchAll(/(\d+)\s*万円/g)) {
    found.push(Number(match[1]) * 10000);
  }
  return found;
}

const UNIT_MINUTES = [10, 15, 20, 30, 60];

function looseTrapRates(text: string): { unitMinutes: number; unitPrice: number; capAmount: number } | null {
  const unit = text.match(/(\d{1,3})\s*分\s*\/?\s*(\d{2,5})\s*円/);
  if (!unit) return null;
  const unitMinutes = Number(unit[1]);
  if (!UNIT_MINUTES.includes(unitMinutes)) return null;
  const caps = amounts(text, new RegExp(String.raw`最大(?:料金|金額)?\s*:?\s*${YEN}\s*円`, "g"));
  if (caps.length === 0) return null;
  return { unitMinutes, unitPrice: Number(unit[2]), capAmount: Math.min(...caps) };
}

function amounts(text: string, pattern: RegExp): number[] {
  return Array.from(text.matchAll(pattern), (match) => asYen(match[1])).filter(
    (amount) => amount >= 100 && amount <= 2_000_000,
  );
}

export function readCautionAmounts(input: {
  summary: string;
  quote: string | null;
  damage: number | null;
  traps: readonly TrapType[];
  preset: RatePreset | null;
}): CautionAmounts | null {
  const text = normalize(`${input.summary}\n${input.quote ?? ""}`);
  const rates = input.preset
    ? {
        unitMinutes: input.preset.unitMinutes,
        unitPrice: input.preset.unitPrice,
        capAmount: input.preset.capAmount,
      }
    : extractRates({ text });

  if (rates && input.traps.length > 0) {
    const simulated = estimateCarelessDamage([...input.traps], rates);
    if (simulated && simulated.actualAmount > rates.capAmount) {
      return {
        cap: rates.capAmount,
        overlooked: simulated.actualAmount,
        basis: "金曜22時から土曜10時まで、上限が外れた場合の試算です。",
      };
    }
  }

  const caps = [
    ...amounts(text, new RegExp(String.raw`最大(?:料金)?\s*:?\s*${YEN}\s*円`, "g")),
    ...amounts(text, new RegExp(String.raw`定額\s*:?\s*${YEN}\s*円`, "g")),
    ...amounts(text, new RegExp(String.raw`上限\s*:?\s*${YEN}\s*円`, "g")),
  ];
  const cap = caps.length > 0 ? Math.min(...caps) : null;
  const openSky = isOpenSky(input.traps);

  if (cap != null) {
    const charged = uniqueAmounts([
      ...amounts(text, new RegExp(String.raw`${YEN}\s*円(?:程|ほど|も|以上)?(?:の)?(?:かか|請求|取ら|払|でした)`, "g")),
      ...manAmounts(text),
    ]).filter((amount) => amount > cap);
    if (charged.length > 0) {
      return {
        cap,
        overlooked: Math.max(...charged),
        basis: "投稿に書かれた金額です。",
      };
    }

    const highestCap = Math.max(...caps);
    if (openSky && highestCap > cap && contrastsDays(text)) {
      return {
        cap,
        overlooked: highestCap,
        basis: "平日の上限と、特定日の上限です。",
      };
    }

    const specific = specificTotals(text, cap);
    if (openSky && specific.length > 0) {
      return {
        cap,
        overlooked: Math.max(...specific),
        basis: "投稿に書かれた特定日の金額です。",
      };
    }

    if (typeof input.damage === "number" && input.damage > 0) {
      const overlooked = cap + input.damage;
      if (overlooked > cap && overlooked <= 2_000_000) {
        return {
          cap,
          overlooked,
          basis: "上限金額に、想定差額を足した額です。",
        };
      }
    }
  }

  if (openSky) {
    const loose = looseTrapRates(text);
    if (loose) {
      const simulated = estimateCarelessDamage([...input.traps], loose);
      if (simulated && simulated.actualAmount > loose.capAmount) {
        return {
          cap: loose.capAmount,
          overlooked: simulated.actualAmount,
          basis: "金曜22時から土曜10時まで、上限が外れた場合の試算です。",
        };
      }
    }
  }

  return null;
}

export function cautionAmountSelfCheck(): string[] {
  const errors: string[] = [];
  const ntt = readCautionAmounts({
    summary: "時間料金は20分500円、最大料金は1600円という記載です。",
    quote: "特定日は最大料金なし。",
    damage: 15000,
    traps: ["SPECIFIC_DAY_EXCLUDED"],
    preset: null,
  });
  if (!ntt || ntt.cap !== 1600 || ntt.overlooked !== 16600) {
    errors.push(`ntt: ${JSON.stringify(ntt)}`);
  }

  const once = readCautionAmounts({
    summary: "",
    quote: "大きな文字で一日最大料金400円と書いている下にすごく小さな字で一回限りと書いていた。",
    damage: 4400,
    traps: ["NO_REPEAT_CAP"],
    preset: null,
  });
  if (!once || once.cap !== 400 || once.overlooked !== 4800) {
    errors.push(`once: ${JSON.stringify(once)}`);
  }

  const weekend = readCautionAmounts({
    summary: "",
    quote: "営業時間内最大料金800円／平日 営業時間内最大料金1200円／土日祝",
    damage: 400,
    traps: ["SPECIFIC_DAY_EXCLUDED"],
    preset: null,
  });
  if (!weekend || weekend.cap !== 800 || weekend.overlooked !== 1200) {
    errors.push(`weekend: ${JSON.stringify(weekend)}`);
  }

  const posted = readCautionAmounts({
    summary: "",
    quote: "いつもは定額900円なのに、盆休みは上限無しに変更されていて、4200円も取られた。",
    damage: 0,
    traps: [],
    preset: null,
  });
  if (!posted || posted.cap !== 900 || posted.overlooked !== 4200) {
    errors.push(`posted: ${JSON.stringify(posted)}`);
  }

  const capOnly = readCautionAmounts({
    summary: "",
    quote: "最大料金4000円！",
    damage: 0,
    traps: [],
    preset: null,
  });
  if (capOnly) errors.push(`capOnly: ${JSON.stringify(capOnly)}`);

  const miyajima = readCautionAmounts({
    summary: "",
    quote: "30分／200円（7時〜21時） 12時間最大2,000円",
    damage: 0,
    traps: [],
    preset: null,
  });
  if (miyajima) errors.push(`miyajima: ${JSON.stringify(miyajima)}`);

  const evening = readCautionAmounts({
    summary: "",
    quote: "夕方17時迄に出庫する場合は1400円上限ですが、17時を過ぎてからだと660円上限かかる事になります。",
    damage: 0,
    traps: [],
    preset: null,
  });
  if (evening) errors.push(`evening: ${JSON.stringify(evening)}`);

  const dayCaps = readCautionAmounts({
    summary: "",
    quote: "平日 当日最大料金：1400円 土日祝 当日最大料金：2000円",
    damage: 0,
    traps: ["SPECIFIC_DAY_EXCLUDED"],
    preset: null,
  });
  if (!dayCaps || dayCaps.cap !== 1400 || dayCaps.overlooked !== 2000) {
    errors.push(`dayCaps: ${JSON.stringify(dayCaps)}`);
  }

  const airport = readCautionAmounts({
    summary: "",
    quote: "1h500円、24h最大3500円、土日祝等4500円",
    damage: 0,
    traps: ["SPECIFIC_DAY_EXCLUDED"],
    preset: null,
  });
  if (!airport || airport.cap !== 3500 || airport.overlooked !== 4500) {
    errors.push(`airport: ${JSON.stringify(airport)}`);
  }

  const hourly = readCautionAmounts({
    summary: "",
    quote: "平日60分/600円 土日祝日60分/1200円 最大料金無し",
    damage: 0,
    traps: ["SPECIFIC_DAY_EXCLUDED"],
    preset: null,
  });
  if (hourly) errors.push(`hourly: ${JSON.stringify(hourly)}`);

  const removed = readCautionAmounts({
    summary: "",
    quote: "ここは24時間1700円と止めようと思いましたが、特定日で最大料金無く20分550円",
    damage: 0,
    traps: ["SPECIFIC_DAY_EXCLUDED"],
    preset: null,
  });
  if (removed) errors.push(`removed: ${JSON.stringify(removed)}`);

  const weekendUnit = readCautionAmounts({
    summary: "",
    quote: "平日最大1500円 土日20分300円に改悪しています",
    damage: 0,
    traps: ["SPECIFIC_DAY_EXCLUDED"],
    preset: null,
  });
  if (!weekendUnit || weekendUnit.cap !== 1500 || weekendUnit.overlooked !== 10500) {
    errors.push(`weekendUnit: ${JSON.stringify(weekendUnit)}`);
  }

  const listed = readCautionAmounts({
    summary: "時間料金は30分600円、最大料金は4000円という記載です。",
    quote: "30分/600円、最大料金4000円",
    damage: 0,
    traps: [],
    preset: null,
  });
  if (listed) errors.push(`listed: ${JSON.stringify(listed)}`);

  return errors;
}
