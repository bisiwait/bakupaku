import { formatYen } from "@/lib/format";
import { TRAP_META } from "@/lib/traps";
import { TRAP_TYPES, type TrapType } from "@/lib/types";

export type KanbanParse = {
  ok: true;
  mode: "keyword" | "stub";
  trapTypes: TrapType[];
  summary: string;
  prices: number[];
  highlights: string[];
  message: string;
};

const RULES: { trap: TrapType; pattern: RegExp; label: string }[] = [
  {
    trap: "RESET_AT_MIDNIGHT",
    pattern: /24\s*時(?!間)|２４\s*時(?!間)|午前\s*[0０]\s*時|深夜\s*[0０]\s*時|(?:^|[^0-9０-９])[0０]\s*時|日付をまた|翌日分|翌日0|翌日０/,
    label: "日付をまたぐと料金を区切る表現",
  },
  {
    trap: "SPECIFIC_DAY_EXCLUDED",
    pattern: /土日|祝日|祝祭|特定日|特別日|平日に限|平日のみ|平日の入庫|年末年始|イベント/,
    label: "特定の日は最大料金の対象外、という表現",
  },
  {
    trap: "NO_REPEAT_CAP",
    pattern: /[1１一]\s*回限り|[1１一]\s*回のみ|再入庫|最初の\s*[1１一]\s*回|当日\s*[1１一]\s*回|24\s*時間に\s*[1１一]\s*回/,
    label: "上限が1回限り、または再入庫でやり直す表現",
  },
  {
    trap: "BAY_LIMITED_CAP",
    pattern: /番車室|車室のみ|一部車室|指定車室|屋根付|屋根なし/,
    label: "車室を限定する表現",
  },
];

function isTrap(value: TrapType): value is TrapType {
  return (TRAP_TYPES as readonly string[]).includes(value);
}

export function parseKanbanText(text: string, imageAttached: boolean): KanbanParse | { ok: false; error: string } {
  const source = text.trim();

  if (source.length > 2000) {
    return { ok: false, error: "注記テキストは2000文字以内にしてください。" };
  }

  if (source.length < 4) {
    if (!imageAttached) {
      return { ok: false, error: "看板の注記を貼り付けるか、画像を選んでください。" };
    }

    return {
      ok: true,
      mode: "stub",
      trapTypes: [],
      summary: "",
      prices: [],
      highlights: [],
      message:
        "画像そのものを読むOCRは未接続です。注記の文字を貼り付けると、例外条件の下書きを作ります。",
    };
  }

  const highlights: string[] = [];
  const trapTypes: TrapType[] = [];

  for (const rule of RULES) {
    if (rule.pattern.test(source) && isTrap(rule.trap)) {
      trapTypes.push(rule.trap);
      highlights.push(rule.label);
    }
  }

  const prices = Array.from(source.matchAll(/(\d{1,3}(?:,\d{3})+|\d{2,6})\s*円/g), (match) =>
    Number(match[1].replaceAll(",", "")),
  );
  const uniquePrices = prices.filter((price, index) => prices.indexOf(price) === index);
  const priceText =
    uniquePrices.length > 0 ? `金額の記載: ${uniquePrices.map((price) => formatYen(price)).join("、")}。` : "";
  const conditionText =
    trapTypes.length > 0
      ? `注記から読み取った条件: ${trapTypes.map((trap) => TRAP_META[trap].name).join("、")}。`
      : "例外条件のキーワードは見つかりませんでした。";

  return {
    ok: true,
    mode: "keyword",
    trapTypes,
    prices: uniquePrices,
    highlights,
    summary: `${conditionText}${priceText}看板の原文と照合してください。`.slice(0, 500),
    message: imageAttached
      ? "添付画像の画素は読んでいません。貼り付けた注記テキストだけを見ています。"
      : "キーワードで注記を分類した下書きです。看板の原文と照合してください。",
  };
}

function runParseSelfCheck(): string[] {
  const sample =
    "最大料金1,200円。ただし平日8:00〜20:00の入庫に限る。土日祝は適用外。日付をまたぐ場合は翌日0時で区切る。再入庫は新規。1〜8番車室のみ。";
  const parsed = parseKanbanText(sample, false);
  if (!parsed.ok) return [parsed.error];

  const missing = TRAP_TYPES.filter((trap) => !parsed.trapTypes.includes(trap));
  if (missing.length > 0) return [`キーワード抽出漏れ: ${missing.join(",")}`];
  if (!parsed.prices.includes(1200)) return ["金額1,200円を抽出できませんでした。"];
  return [];
}

const parseSelfCheckErrors = runParseSelfCheck();
if (parseSelfCheckErrors.length > 0) {
  throw new Error(`看板テキスト抽出の自己検証に失敗しました。\n${parseSelfCheckErrors.join("\n")}`);
}
