import { describeSpecificDay, holidayCoverageWarning, isSpecificDay } from "@/lib/holidays";
import {
  formatTokyoLocal,
  minutesBetween,
  parseTokyoLocal,
  splitTokyoStay,
  tokyoClock,
  tokyoDateString,
  tokyoWeekday,
} from "@/lib/tokyo";
import type { SimOutcome, SimulateInput, TrapType } from "@/lib/types";
import { TRAP_TYPES } from "@/lib/types";

const UNIT_CHOICES = [10, 15, 20, 30, 60];
const MAX_STAY_MINUTES = 14 * 24 * 60;

function uniqueTraps(traps: TrapType[]): TrapType[] {
  const seen = new Set<TrapType>();
  const result: TrapType[] = [];
  for (const trap of traps) {
    if (!seen.has(trap)) {
      seen.add(trap);
      result.push(trap);
    }
  }
  return result;
}

function isTrapType(value: string): value is TrapType {
  return (TRAP_TYPES as readonly string[]).includes(value);
}

function billableUnits(minutes: number, unitMinutes: number): number {
  if (minutes <= 0) return 0;
  return Math.ceil(minutes / unitMinutes);
}

function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((totalWeight, weight) => totalWeight + weight, 0);
  if (sum <= 0) return weights.map(() => 0);

  const shares = weights.map((weight) => Math.floor((total * weight) / sum));
  let remainder = total - shares.reduce((totalShare, share) => totalShare + share, 0);
  const order = weights
    .map((weight, index) => ({ weight, index }))
    .sort((a, b) => b.weight - a.weight || a.index - b.index);

  let cursor = 0;
  while (remainder > 0 && order.length > 0) {
    shares[order[cursor % order.length].index] += 1;
    remainder -= 1;
    cursor += 1;
  }

  return shares;
}

function validate(input: SimulateInput): string | null {
  const entry = parseTokyoLocal(input.entryAt);
  const exit = parseTokyoLocal(input.exitAt);

  if (!entry || !exit) return "入庫と出庫は YYYY-MM-DDTHH:mm の形で指定してください。";
  if (exit <= entry) return "出庫は入庫より後にしてください。";

  const minutes = minutesBetween(entry, exit);
  if (minutes > MAX_STAY_MINUTES) return "滞在は14日以内で試算できます。";
  if (!UNIT_CHOICES.includes(input.unitMinutes)) return "単位時間は10分、15分、20分、30分、60分から選んでください。";
  if (!Number.isInteger(input.unitPrice) || input.unitPrice < 1 || input.unitPrice > 10000) {
    return "単位料金は1円から10,000円の整数にしてください。";
  }
  if (!Number.isInteger(input.capAmount) || input.capAmount < 1 || input.capAmount > 200000) {
    return "最大料金は1円から200,000円の整数にしてください。";
  }
  if (!Array.isArray(input.trapTypes) || input.trapTypes.some((trap) => !isTrapType(trap))) {
    return "注記の種類が不正です。";
  }
  if (typeof input.isReentry !== "boolean" || typeof input.isCapBay !== "boolean") {
    return "再入庫と車室の指定を確認してください。";
  }

  return null;
}

export function simulate(input: SimulateInput): SimOutcome {
  const error = validate(input);
  if (error) return { ok: false, error };

  const entry = parseTokyoLocal(input.entryAt);
  const exit = parseTokyoLocal(input.exitAt);
  if (!entry || !exit) return { ok: false, error: "日時を解釈できませんでした。" };

  const traps = uniqueTraps(input.trapTypes);
  const ranges = splitTokyoStay(entry, exit);
  const totalMinutes = minutesBetween(entry, exit);
  const singleStayRaw = billableUnits(totalMinutes, input.unitMinutes) * input.unitPrice;
  const expectedAmount = Math.min(singleStayRaw, input.capAmount);
  const reset = traps.includes("RESET_AT_MIDNIGHT");
  const specific = traps.includes("SPECIFIC_DAY_EXCLUDED");
  const repeatBlocked = traps.includes("NO_REPEAT_CAP") && input.isReentry;
  const bayBlocked = traps.includes("BAY_LIMITED_CAP") && !input.isCapBay;

  const globalReason = bayBlocked
    ? "上限の対象外の車室のため、最大料金は適用されない"
    : repeatBlocked
      ? "再入庫のため、1回限りの最大料金は適用されない"
      : null;

  const drafts = ranges.map((range) => {
    const date = tokyoDateString(range.start);
    const specificLabel = specific ? describeSpecificDay(date) : null;
    let capEligible = true;
    let reason = "この区間は最大料金の対象";

    if (globalReason) {
      capEligible = false;
      reason = globalReason;
    } else if (specificLabel) {
      capEligible = false;
      reason = `特定日（${specificLabel}）のため、この日は最大料金の適用外`;
    } else if (specific) {
      reason = "平日のため、この日は最大料金の対象";
    }

    return {
      date,
      weekday: tokyoWeekday(range.start),
      start: tokyoClock(range.start),
      end: range.end.getTime() === nextBoundaryLabel(range.end) ? "24:00" : tokyoClock(range.end),
      minutes: minutesBetween(range.start, range.end),
      capEligible,
      reason,
    };
  });

  const rules = [
    "期待額は、看板の大きな「最大料金」が滞在全体に1回だけ効くものとして計算しています。",
    "時刻は日本時間です。単位時間に満たない端数は切り上げます。",
  ];

  if (reset) {
    rules.push("注記により、0時で暦日ごとに料金を区切り、上限も日ごとに判定します。");
  } else if (drafts.length > 1) {
    rules.push("日付をまたいでも1滞在として切り上げます。特定日の区間だけ上限の外に出します。");
  }

  if (specific) {
    rules.push("土日と、2025年から2027年の国民の祝日・振替休日・国民の休日を特定日としています。");
    const uncovered = drafts
      .map((slice) => holidayCoverageWarning(slice.date))
      .find((warning): warning is string => Boolean(warning));
    if (uncovered) rules.push(uncovered);
  }

  if (traps.includes("NO_REPEAT_CAP")) {
    rules.push(
      input.isReentry
        ? "再入庫として、1回限りの最大料金は使っていません。"
        : "再入庫ではないため、1回限りの最大料金は有効な前提です。",
    );
  }

  if (traps.includes("BAY_LIMITED_CAP")) {
    rules.push(
      input.isCapBay
        ? "上限対象の車室に停めた前提です。"
        : "上限対象外の車室に停めた前提です。",
    );
  }

  if (reset) {
    const slices = drafts.map((slice) => {
      const units = billableUnits(slice.minutes, input.unitMinutes);
      const rawAmount = units * input.unitPrice;
      const chargedAmount = slice.capEligible ? Math.min(rawAmount, input.capAmount) : rawAmount;
      return { ...slice, units, rawAmount, chargedAmount };
    });
    const perDayRaw = slices.reduce((sum, slice) => sum + slice.rawAmount, 0);
    const actualAmount = slices.reduce((sum, slice) => sum + slice.chargedAmount, 0);

    if (perDayRaw !== singleStayRaw) {
      rules.push("日ごとに切り上げたため、時間料金の合計が1滞在で切った額と違います。");
    }

    const delta = actualAmount - expectedAmount;
    return {
      ok: true,
      result: {
        expectedAmount,
        actualAmount,
        delta,
        damage: Math.max(0, delta),
        totalMinutes,
        singleStayRaw,
        slices,
        capAdjustment: 0,
        billing: "per_day",
        rules,
      },
    };
  }

  const rawShares = allocate(
    singleStayRaw,
    drafts.map((slice) => slice.minutes),
  );
  const slices = drafts.map((slice, index) => ({
    ...slice,
    units: null,
    rawAmount: rawShares[index] ?? 0,
    chargedAmount: rawShares[index] ?? 0,
  }));
  const eligibleRaw = slices
    .filter((slice) => slice.capEligible)
    .reduce((sum, slice) => sum + slice.rawAmount, 0);
  const capAdjustment = eligibleRaw === 0 ? 0 : Math.min(eligibleRaw, input.capAmount) - eligibleRaw;
  const actualAmount = singleStayRaw + capAdjustment;
  const delta = actualAmount - expectedAmount;

  return {
    ok: true,
    result: {
      expectedAmount,
      actualAmount,
      delta,
      damage: Math.max(0, delta),
      totalMinutes,
      singleStayRaw,
      slices,
      capAdjustment,
      billing: "single_stay",
      rules,
    },
  };
}

function nextBoundaryLabel(date: Date): number {
  const local = formatTokyoLocal(date);
  return local.endsWith("T00:00") ? date.getTime() : Number.NaN;
}

function assertCase(
  errors: string[],
  name: string,
  input: SimulateInput,
  expected: { actual: number; expectedAmount: number; damage: number },
) {
  const outcome = simulate(input);
  if (!outcome.ok) {
    errors.push(`${name}: ${outcome.error}`);
    return;
  }

  const { actualAmount, expectedAmount, damage } = outcome.result;
  if (
    actualAmount !== expected.actual ||
    expectedAmount !== expected.expectedAmount ||
    damage !== expected.damage
  ) {
    errors.push(
      `${name}: actual=${actualAmount} expected=${expectedAmount} damage=${damage}`,
    );
  }
}

function runSimulateSelfCheck(): string[] {
  const errors: string[] = [];
  const friday = parseTokyoLocal("2026-10-23T22:00");
  if (!friday || tokyoWeekday(friday) !== "金") errors.push("2026-10-23 が金曜になっていません。");
  if (!isSpecificDay("2026-10-24") || isSpecificDay("2026-10-23")) {
    errors.push("土日の特定日判定がずれています。");
  }
  if (describeSpecificDay("2026-09-22") !== "国民の休日") {
    errors.push("2026-09-22 の国民の休日が判定できません。");
  }
  if (describeSpecificDay("2026-05-06") !== "振替休日") {
    errors.push("2026-05-06 の振替休日が判定できません。");
  }

  const base = {
    isReentry: false,
    isCapBay: true,
  };

  assertCase(errors, "cap-within", {
    ...base,
    entryAt: "2026-10-23T10:00",
    exitAt: "2026-10-23T13:00",
    unitMinutes: 60,
    unitPrice: 400,
    capAmount: 1500,
    trapTypes: [],
  }, { actual: 1200, expectedAmount: 1200, damage: 0 });

  assertCase(errors, "cap-once", {
    ...base,
    entryAt: "2026-10-23T08:00",
    exitAt: "2026-10-23T18:00",
    unitMinutes: 60,
    unitPrice: 400,
    capAmount: 1500,
    trapTypes: [],
  }, { actual: 1500, expectedAmount: 1500, damage: 0 });

  assertCase(errors, "overnight-without-trap", {
    ...base,
    entryAt: "2026-10-23T20:00",
    exitAt: "2026-10-24T08:00",
    unitMinutes: 60,
    unitPrice: 400,
    capAmount: 1500,
    trapTypes: [],
  }, { actual: 1500, expectedAmount: 1500, damage: 0 });

  assertCase(errors, "reset-and-specific", {
    ...base,
    entryAt: "2026-10-23T22:00",
    exitAt: "2026-10-24T10:00",
    unitMinutes: 20,
    unitPrice: 200,
    capAmount: 1200,
    trapTypes: ["RESET_AT_MIDNIGHT", "SPECIFIC_DAY_EXCLUDED"],
  }, { actual: 7200, expectedAmount: 1200, damage: 6000 });

  assertCase(errors, "reset-only", {
    ...base,
    entryAt: "2026-10-23T20:00",
    exitAt: "2026-10-24T08:00",
    unitMinutes: 60,
    unitPrice: 400,
    capAmount: 1500,
    trapTypes: ["RESET_AT_MIDNIGHT"],
  }, { actual: 3000, expectedAmount: 1500, damage: 1500 });

  assertCase(errors, "specific-saturday", {
    ...base,
    entryAt: "2026-10-24T09:00",
    exitAt: "2026-10-24T18:00",
    unitMinutes: 20,
    unitPrice: 200,
    capAmount: 900,
    trapTypes: ["SPECIFIC_DAY_EXCLUDED"],
  }, { actual: 5400, expectedAmount: 900, damage: 4500 });

  assertCase(errors, "reentry", {
    ...base,
    isReentry: true,
    entryAt: "2026-10-24T10:00",
    exitAt: "2026-10-24T16:00",
    unitMinutes: 20,
    unitPrice: 300,
    capAmount: 1000,
    trapTypes: ["NO_REPEAT_CAP"],
  }, { actual: 5400, expectedAmount: 1000, damage: 4400 });

  assertCase(errors, "bay", {
    ...base,
    isCapBay: false,
    entryAt: "2026-10-23T10:00",
    exitAt: "2026-10-23T15:00",
    unitMinutes: 30,
    unitPrice: 200,
    capAmount: 1100,
    trapTypes: ["BAY_LIMITED_CAP"],
  }, { actual: 2000, expectedAmount: 1100, damage: 900 });

  const invalid = simulate({
    ...base,
    entryAt: "2026-10-24T10:00",
    exitAt: "2026-10-24T09:00",
    unitMinutes: 20,
    unitPrice: 200,
    capAmount: 1000,
    trapTypes: [],
  });
  if (invalid.ok) errors.push("出庫が入庫より前でも通ってしまいました。");

  return errors;
}

const simulateSelfCheckErrors = runSimulateSelfCheck();
if (simulateSelfCheckErrors.length > 0) {
  throw new Error(`料金シミュレーションの自己検証に失敗しました。\n${simulateSelfCheckErrors.join("\n")}`);
}
