import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { NATIONAL_UPSERT_ROWS } from "../src/lib/national-parkings";

function loadEnvFile(file: string, override: boolean) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator < 1) continue;
    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (override || process.env[key] == null || process.env[key] === "") {
      process.env[key] = value;
    }
  }
}

function jwtRole(key: string): string | null {
  const payload = key.split(".")[1];
  if (!payload) return null;
  try {
    const json = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { role?: unknown };
    return typeof json.role === "string" ? json.role : null;
  } catch {
    return null;
  }
}

async function main() {
  loadEnvFile(resolve(process.cwd(), ".env"), false);
  loadEnvFile(resolve(process.cwd(), ".env.local"), true);

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY を .env.local に入れてください。");
  }
  if (jwtRole(key) !== "service_role") {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY は service_role の鍵にしてください。anon key では既存行を更新できません。");
  }

  const supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const payload = NATIONAL_UPSERT_ROWS.map((row) => ({
    id: row.id,
    name: row.name,
    address: row.address,
    operator_name: row.operator_name,
    latitude: row.latitude,
    longitude: row.longitude,
    danger_level: row.danger_level,
    trap_types: row.trap_types,
    summary_warning: row.summary_warning,
    quoted_text: row.quoted_text,
    estimated_damage: row.estimated_damage,
    photo_url: row.photo_url ?? null,
  }));

  const { error } = await supabase.from("parkings").upsert(payload, { onConflict: "id" });
  if (error) {
    const missingQuote = /quoted_text/.test(error.message);
    const hint = missingQuote ? " 先に supabase/quoted-text.sql を実行してください。" : "";
    throw new Error(`投入に失敗しました: ${error.message}${hint}`);
  }

  console.log(`${payload.length}件を parkings へ upsert しました。`);
  for (const row of payload) {
    console.log(`- ${row.name} / 危険度${row.danger_level} / 差額${row.estimated_damage}円`);
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "投入に失敗しました。";
  console.error(message);
  process.exitCode = 1;
});
