/**
 * parkings の estimated_damage を、quoted_text / summary_warning から再試算して更新する。
 *
 * 用法:
 *   npx tsx scripts/backfill-estimated-damage.ts           # 0円/null かつ罠ありだけ
 *   npx tsx scripts/backfill-estimated-damage.ts --dry-run
 *   npx tsx scripts/backfill-estimated-damage.ts --all     # 罠ありはすべて再計算
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { signDataSourceFields } from "../src/lib/sign-data-source";
import { estimateDamageFromText } from "../src/lib/estimate-damage-from-text";
import type { TrapType } from "../src/lib/types";

function loadEnvFile(file: string, override: boolean) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator < 1) continue;
    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (override || process.env[key] == null || process.env[key] === "") process.env[key] = value;
  }
}

const TRAP_SET = new Set<string>(["RESET_AT_MIDNIGHT", "SPECIFIC_DAY_EXCLUDED", "NO_REPEAT_CAP", "BAY_LIMITED_CAP"]);

function asTraps(values: unknown): TrapType[] {
  if (!Array.isArray(values)) return [];
  return values.filter((value): value is TrapType => typeof value === "string" && TRAP_SET.has(value));
}

type Row = {
  id: string;
  name: string;
  trap_types: string[] | null;
  quoted_text: string | null;
  summary_warning: string;
  estimated_damage: number | null;
  sign_data_source: string | null;
};

async function main() {
  loadEnvFile(resolve(process.cwd(), ".env"), false);
  loadEnvFile(resolve(process.cwd(), ".env.local"), true);

  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const all = args.includes("--all");

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が必要です。");

  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const rows: Row[] = [];
  for (let from = 0; ; from += 500) {
    const page = await supabase
      .from("parkings")
      .select("id, name, trap_types, quoted_text, summary_warning, estimated_damage, sign_data_source")
      .order("id")
      .range(from, from + 499);
    if (page.error) throw new Error(page.error.message);
    rows.push(...((page.data ?? []) as Row[]));
    if ((page.data ?? []).length < 500) break;
  }

  let candidates = 0;
  let updated = 0;
  let stillZero = 0;

  for (const row of rows) {
    const traps = asTraps(row.trap_types);
    if (traps.length === 0) continue;

    const current = row.estimated_damage == null ? 0 : Number(row.estimated_damage);
    if (!all && current > 0) continue;

    candidates += 1;
    const text = [row.quoted_text ?? "", row.summary_warning ?? ""].filter(Boolean).join("\n");
    const damage = estimateDamageFromText(text, traps);
    if (damage <= 0) {
      stillZero += 1;
      continue;
    }
    if (damage === current) continue;

    updated += 1;
    console.log(`${row.name}: ${current} → ${damage}`);
    if (dryRun) continue;

    const payload: { estimated_damage: number; sign_data_source?: string; sign_data_source_at?: string } = {
      estimated_damage: damage,
    };
    if (row.sign_data_source !== "signboard_image") {
      Object.assign(payload, signDataSourceFields("text_recalc"));
    }

    const { error } = await supabase.from("parkings").update(payload).eq("id", row.id);
    if (error) throw new Error(`${row.id}: ${error.message}`);
  }

  console.log(
    `対象 ${candidates} 件 / 更新 ${updated} 件 / 試算しても0のまま ${stillZero} 件${dryRun ? "（dry-run）" : ""}`,
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
