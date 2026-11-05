/**
 * 看板画像は保存済みだが signboard_image 根拠が付いていない行を OCR する。
 * 巡回後の WinError 2 などの取りこぼし用。
 *
 * npx tsx scripts/ocr-saved-signboards.ts
 * npx tsx scripts/ocr-saved-signboards.ts --dry-run
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { processSignboardImportOne } from "../src/lib/signboard-import-process";

type Row = {
  id: string;
  name: string;
  signboard_image_path: string | null;
  sign_data_source: string | null;
  signboard_read_at: string | null;
  is_active: boolean | null;
};

function needsSignboardOcr(row: Row): boolean {
  if (row.is_active === false || !row.signboard_image_path) return false;
  return (row.sign_data_source ?? "").trim() !== "signboard_image";
}

function loadEnvFile(file: string) {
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
    if (process.env[key] == null || process.env[key] === "") process.env[key] = value;
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  loadEnvFile(resolve(process.cwd(), ".env"));
  loadEnvFile(resolve(process.cwd(), ".env.local"));
  const dryRun = process.argv.includes("--dry-run");

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase env missing");

  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const rows: Row[] = [];
  for (let from = 0; ; from += 500) {
    const page = await db
      .from("parkings")
      .select("id, name, signboard_image_path, sign_data_source, signboard_read_at, is_active")
      .not("signboard_image_path", "is", null)
      .range(from, from + 499);
    if (page.error) throw new Error(page.error.message);
    rows.push(...((page.data ?? []) as Row[]));
    if ((page.data ?? []).length < 500) break;
  }

  const targets = rows.filter(needsSignboardOcr);

  console.log(`OCR 対象: ${targets.length} 件（看板画像あり・根拠未完了）`);
  if (dryRun) {
    for (const row of targets) console.log(`  ${row.name} (${row.id})`);
    return;
  }

  let saved = 0;
  let failed = 0;
  for (const row of targets) {
    console.log(`\n${row.name}`);
    const result = await processSignboardImportOne(row.id, { fromSavedImage: true });
    console.log(`  → ${result.outcome}: ${result.message}`);
    if (result.outcome === "saved") saved += 1;
    else failed += 1;
    await sleep(1500);
  }
  console.log(`\n完了: OCR 成功 ${saved} / 失敗・スキップ ${failed}`);
}

void main();
