/**
 * 看板画像なし＋根拠不明の駐車場を、看板画像OCR 根拠に近づける。
 *
 * 1) Google クチコミ写真 (photo_url) があるもの → Gemini OCR で看板保存
 * 2) 残り → Google マップ巡回 (scrape_signboard_photos.py --no-signboard-image) が必要
 *
 * 用法:
 *   npx tsx scripts/fill-unknown-signboard-ocr.ts --dry-run
 *   npx tsx scripts/fill-unknown-signboard-ocr.ts
 *   npx tsx scripts/fill-unknown-signboard-ocr.ts --google-only
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { processSignboardImportOne } from "../src/lib/signboard-import-process";
import { isGoogleMapPhotoUrl, isUnknownSignSource } from "../src/lib/unknown-sign-parking";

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

type Row = {
  id: string;
  name: string;
  photo_url: string | null;
  signboard_image_path: string | null;
  sign_data_source: string | null;
  is_active: boolean | null;
};

function sleep(ms: number) {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

async function main() {
  loadEnvFile(resolve(process.cwd(), ".env"));
  loadEnvFile(resolve(process.cwd(), ".env.local"));

  const dryRun = process.argv.includes("--dry-run");
  const googleOnly = process.argv.includes("--google-only");

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase env missing");

  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const rows: Row[] = [];
  for (let from = 0; ; from += 500) {
    const page = await db
      .from("parkings")
      .select("id, name, photo_url, signboard_image_path, sign_data_source, is_active")
      .range(from, from + 499);
    if (page.error) throw new Error(page.error.message);
    rows.push(...((page.data ?? []) as Row[]));
    if ((page.data ?? []).length < 500) break;
  }

  const targets = rows.filter(isUnknownSignSource);
  const google = targets.filter((row) => isGoogleMapPhotoUrl(row.photo_url));
  const scrape = targets.filter((row) => !isGoogleMapPhotoUrl(row.photo_url));

  console.log(`根拠不明・看板画像なし: ${targets.length} 件`);
  console.log(`  Google 写真から OCR 可能: ${google.length} 件`);
  console.log(`  マップ巡回が必要: ${scrape.length} 件`);

  if (dryRun) {
    for (const row of google) console.log(`  [google] ${row.name} (${row.id})`);
    if (!googleOnly) {
      for (const row of scrape.slice(0, 10)) console.log(`  [scrape] ${row.name} (${row.id})`);
      if (scrape.length > 10) console.log(`  … 他 ${scrape.length - 10} 件`);
    }
    return;
  }

  let saved = 0;
  for (const row of google) {
    console.log(`\n[google OCR] ${row.name}`);
    const result = await processSignboardImportOne(row.id);
    console.log(`  → ${result.outcome}: ${result.message}`);
    if (result.outcome === "saved" || result.outcome === "image_saved_text_failed") saved += 1;
    await sleep(1500);
  }

  if (!googleOnly && scrape.length > 0) {
    console.log("\n---");
    console.log(`${scrape.length} 件は Google マップから看板写真を取る必要があります。`);
    console.log("次を繰り返し実行してください（1回15件程度、OCR まで自動）:");
    console.log("  python scripts/scrape_signboard_photos.py --no-signboard-image --batch 15");
    console.log("GitHub Actions「看板写真の自動巡回」でも同様に、看板画像未登録が優先されます。");
  }

  const after = await db
    .from("parkings")
    .select("id, signboard_image_path, sign_data_source, is_active")
    .range(0, 4999);
  if (!after.error) {
    const remaining = ((after.data ?? []) as Row[]).filter(isUnknownSignSource).length;
    console.log(`\n完了。Google 経路で OCR 更新: ${saved} 件。残り根拠不明・画像なし: ${remaining} 件`);
  }
}

void main();
