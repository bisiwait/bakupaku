/**
 * 保存済み看板画像 1 件を Gemini で読み取り、parkings の料金・注記を更新する。
 * 看板巡回 Python から subprocess で呼ぶ。
 *
 * 用法: npx tsx scripts/signboard-ocr-one.ts <parking-id>
 * 標準出力: { "outcome": "saved"|"not_sign"|"read_failed"|"no_image", "message": string, ... }
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { geminiFailureMessage, hasGeminiKey, readKanbanWithGemini } from "../src/lib/gemini-kanban";
import { signDraftFromReading } from "../src/lib/kanban-sign";
import { updateParkingSign } from "../src/lib/repository";
import { SIGNBOARD_BUCKET } from "../src/lib/signboard";
import { detectImage } from "../src/lib/signboard-storage";
import { getSupabaseAdmin } from "../src/lib/supabase-admin";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MIN_CONFIDENCE = 0.6;

type Outcome = "saved" | "not_sign" | "read_failed" | "no_image";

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

function emit(outcome: Outcome, message: string, extra: Record<string, unknown> = {}) {
  const body = { outcome, message, ...extra };
  console.log(JSON.stringify(body));
  process.exitCode = outcome === "saved" ? 0 : 1;
}

async function markRead(admin: NonNullable<ReturnType<typeof getSupabaseAdmin>>, parkingId: string) {
  const marked = await admin.from("parkings").update({ signboard_read_at: new Date().toISOString() }).eq("id", parkingId);
  if (marked.error && !/signboard_read_at|schema cache/i.test(marked.error.message)) {
    console.error("[signboard-ocr-one] 読み取り日時の記録に失敗", marked.error.message);
  }
}

async function main() {
  loadEnvFile(resolve(process.cwd(), ".env"), false);
  loadEnvFile(resolve(process.cwd(), ".env.local"), true);

  const parkingId = process.argv[2]?.trim() ?? "";
  if (!UUID_PATTERN.test(parkingId)) {
    emit("read_failed", "駐車場IDの形式が不正です。");
    return;
  }
  if (!hasGeminiKey()) {
    emit("read_failed", "GEMINI_API_KEY が必要です。");
    return;
  }
  const admin = getSupabaseAdmin();
  if (!admin) {
    emit("read_failed", "保存先が設定されていません。");
    return;
  }

  const found = await admin
    .from("parkings")
    .select("id, signboard_image_path, is_active")
    .eq("id", parkingId)
    .maybeSingle();
  if (found.error || !found.data) {
    emit("read_failed", "駐車場を読めませんでした。");
    return;
  }
  if (found.data.is_active === false) {
    emit("read_failed", "非公開のため対象外です。");
    return;
  }
  const path = typeof found.data.signboard_image_path === "string" ? found.data.signboard_image_path : "";
  if (!path) {
    emit("no_image", "看板画像が未登録です。");
    return;
  }

  const downloaded = await admin.storage.from(SIGNBOARD_BUCKET).download(path);
  if (downloaded.error || !downloaded.data) {
    emit("read_failed", "看板画像を取得できませんでした。");
    return;
  }
  const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
  const detected = detectImage(bytes);
  if (!detected) {
    emit("read_failed", "画像として読めませんでした。");
    return;
  }

  let reading;
  try {
    reading = await readKanbanWithGemini(
      { base64: Buffer.from(bytes).toString("base64"), mimeType: detected.mime },
      { source: "signboard_auto_ocr" },
    );
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    if (/402|RESOURCE_EXHAUSTED|credits? are depleted|prepay/i.test(raw)) {
      emit("read_failed", "GEMINI_CREDITS_DEPLETED");
      return;
    }
    emit("read_failed", geminiFailureMessage(error));
    return;
  }

  const draft = signDraftFromReading(reading);
  if (!draft.ok || reading.confidence < MIN_CONFIDENCE) {
    emit("not_sign", "看板として読み取れなかったため、料金・注記は更新しませんでした。", {
      confidence: reading.confidence,
    });
    return;
  }

  const updated = await updateParkingSign(parkingId, draft.draft, { dataSource: "signboard_image" });
  if (!updated.ok) {
    emit("read_failed", `料金・注記を更新できませんでした。${updated.error}`);
    return;
  }
  await markRead(admin, parkingId);
  emit("saved", "看板画像から、料金・注記を更新しました。", {
    confidence: reading.confidence,
    estimated_damage: draft.draft.estimated_damage,
  });
}

main().catch((error: unknown) => {
  emit("read_failed", error instanceof Error ? error.message : "看板の読み取りに失敗しました。");
});
