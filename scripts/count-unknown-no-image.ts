/** 画像なし＋根拠不明（sign_data_source 未設定）の件数を数える。 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";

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

loadEnvFile(resolve(process.cwd(), ".env"));
loadEnvFile(resolve(process.cwd(), ".env.local"));

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error("Supabase env missing");

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

type Row = {
  id: string;
  photo_url: string | null;
  signboard_image_path: string | null;
  sign_data_source: string | null;
  signboard_read_at: string | null;
  is_active: boolean | null;
};

function isUnknownNoImage(row: Row): boolean {
  if (row.is_active === false) return false;
  if (row.signboard_image_path) return false;
  const src = (row.sign_data_source ?? "").trim();
  if (src === "signboard_image") return false;
  if (src && src !== "unknown") return false;
  return true;
}

function isGooglePhoto(url: string | null): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && /(^|\.)googleusercontent\.com$/i.test(parsed.hostname);
  } catch {
    return false;
  }
}

async function main() {
  const rows: Row[] = [];
  for (let from = 0; ; from += 500) {
    const page = await db
      .from("parkings")
      .select("id, photo_url, signboard_image_path, sign_data_source, signboard_read_at, is_active")
      .range(from, from + 499);
    if (page.error) throw new Error(page.error.message);
    rows.push(...((page.data ?? []) as Row[]));
    if ((page.data ?? []).length < 500) break;
  }
  const targets = rows.filter(isUnknownNoImage);
  const withGoogle = targets.filter((row) => isGooglePhoto(row.photo_url));
  console.log(
    JSON.stringify(
      {
        unknown_no_image: targets.length,
        with_google_photo: withGoogle.length,
        needs_maps_scrape: targets.length - withGoogle.length,
      },
      null,
      2,
    ),
  );
}

void main();
