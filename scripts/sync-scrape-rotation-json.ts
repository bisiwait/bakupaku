/**
 * scrape_gmaps_parkings.py のローテーション定義から scrape-rotation.json を生成する。
 * npx tsx scripts/sync-scrape-rotation-json.ts
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PY = resolve(ROOT, "scripts/scrape_gmaps_parkings.py");

function parseDayBlocks(block: string): string[][] {
  const days: string[][] = [];
  const dayRe = /\(\s*([\s\S]*?)\s*\)/g;
  let match: RegExpExecArray | null;
  while ((match = dayRe.exec(block)) !== null) {
    const inner = match[1];
    const items = [...inner.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    if (items.length > 0) days.push(items);
  }
  return days;
}

function parseConst(source: string, name: string): string[][] {
  const marker = `${name}: tuple[tuple[str, ...], ...] = (`;
  const start = source.indexOf(marker);
  if (start < 0) throw new Error(`missing ${name}`);
  let depth = 0;
  let i = start + marker.length;
  const begin = i;
  for (; i < source.length; i++) {
    const ch = source[i];
    if (ch === "(") depth++;
    if (ch === ")") {
      if (depth === 0) {
        return parseDayBlocks(source.slice(begin, i));
      }
      depth--;
    }
  }
  throw new Error(`unclosed ${name}`);
}

function zipDays(a: string[][], b: string[][]): string[][] {
  if (a.length !== b.length) throw new Error(`day count mismatch ${a.length} vs ${b.length}`);
  return a.map((day, index) => {
    const extra = b[index] ?? [];
    if (day.length + extra.length !== 16) {
      throw new Error(`day ${index} must be 16 areas, got ${day.length + extra.length}`);
    }
    return [...day, ...extra];
  });
}

const source = readFileSync(PY, "utf8");
const weekA = zipDays(parseConst(source, "ROTATION_WEEK_A"), parseConst(source, "_EXTRA_WEEK_A"));
const weekB = zipDays(parseConst(source, "ROTATION_WEEK_B"), parseConst(source, "_EXTRA_WEEK_B"));

const setA = new Set(weekA.flat());
const setB = new Set(weekB.flat());
for (const q of setA) {
  if (setB.has(q)) throw new Error(`A/B overlap: ${q}`);
}

const payload = {
  week_labels: ["A", "B"],
  weekdays: ["月", "火", "水", "木", "金", "土", "日"],
  areas_per_day: 16,
  weeks: { A: weekA, B: weekB },
};

const text = `${JSON.stringify(payload, null, 2)}\n`;
const dataPath = resolve(ROOT, "data/scrape-rotation.json");
const srcPath = resolve(ROOT, "src/lib/scrape-rotation.json");
mkdirSync(dirname(dataPath), { recursive: true });
mkdirSync(dirname(srcPath), { recursive: true });
writeFileSync(dataPath, text, "utf8");
writeFileSync(srcPath, text, "utf8");
console.log(`Wrote ${dataPath} and ${srcPath} (${weekA.length} days x 2 weeks)`);