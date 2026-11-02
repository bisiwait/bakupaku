import { estimateCarelessDamage, extractRates } from "@/lib/kanban-ocr";
import { parseKanbanText } from "@/lib/parse-kanban";
import type { TrapType } from "@/lib/types";

function yenValues(text: string): number[] {
  return Array.from(text.matchAll(/(\d{1,3}(?:,\d{3})+|\d{2,6})\s*円/g), (match) =>
    Number(match[1].replaceAll(",", "")),
  );
}

function trapsFromText(text: string): TrapType[] {
  if (text.trim().length < 4) return [];
  const parsed = parseKanbanText(text, false);
  return parsed.ok ? parsed.trapTypes : [];
}

/**
 * 注記テキストと罠種別から、金曜22時→土曜10時の想定差額（円）を出す。
 * trapTypes を渡さないときは text から罠も推定する。
 */
export function estimateDamageFromText(source: string, trapTypes?: readonly TrapType[]): number {
  const text = source.replace(/\s+/g, " ").trim();
  if (text.length < 4) return 0;

  const traps = trapTypes && trapTypes.length > 0 ? [...trapTypes] : trapsFromText(text);
  if (traps.length === 0) return 0;

  const rates = extractRates({ text });
  const simulated = rates ? estimateCarelessDamage(traps, rates) : null;
  const amounts = yenValues(text);
  const paid = amounts.length > 0 ? Math.max(...amounts) : null;
  const capMatch = text.match(/最大料金\s*(\d{1,3}(?:,\d{3})+|\d{1,6})\s*円/);
  const cap = rates?.capAmount ?? (capMatch ? Number(capMatch[1].replaceAll(",", "")) : null);
  if (simulated) return simulated.damage;
  if (paid != null && cap != null) return Math.max(0, paid - cap);
  return 0;
}
