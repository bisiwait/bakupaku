/**
 * 地図巡回 JSON を parkings へ upsert する。
 *
 * 既定: Gemini なし（キーワード＋試算のみ）。根拠は scraped_review。裏付けは看板巡回 OCR へ。
 * 明示的に Gemini を使う: --with-gemini（高コスト・通常不要）
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { signDataSourceFields } from "../src/lib/sign-data-source";
import { classifyRawParking, type ClassifiedParking, type RawParking } from "../src/lib/classify-external";
import { isImageBackedParking, photoUrlOnlyPatch } from "../src/lib/parking-evidence";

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

function stableId(name: string, lat: number, lng: number): string {
  const hash = createHash("sha256").update(`bakupaku:${name}:${lat.toFixed(5)}:${lng.toFixed(5)}`).digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

type ExistingParking = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  sign_data_source?: string | null;
  signboard_image_path?: string | null;
  photo_url?: string | null;
};

type PreparedParking = RawParking & { photo_url: string | null };

const SIGN_HINT = /上限|特定日|特別日|土日|祝日|最大|リセット|24\s*時|２４\s*時|高額|万|青天井|看板|1\s*回限り|再入庫|車室/;

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function starRating(value: unknown): number | null {
  const numeric = asNumber(value);
  if (numeric != null) return numeric;
  if (typeof value !== "string") return null;
  const matched = value.match(/([1-5])\s*つ星/) ?? value.match(/([1-5])\s*star/i) ?? value.match(/星\s*([1-5])/);
  return matched ? Number(matched[1]) : null;
}

function httpsUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const url = value.trim();
  if (!url.startsWith("https://") || url.length > 2000) return null;
  return url;
}

function quoteFromReviews(text: string): string {
  const bracket = text.match(/「([^」]{4,180})」/);
  if (bracket) return bracket[1];
  const sentence = text
    .split(/\n|(?<=。)/)
    .map((part) => part.trim())
    .find((part) => SIGN_HINT.test(part));
  return sentence?.slice(0, 400) ?? "";
}

function reviewBundle(value: unknown): { text: string; photoUrl: string | null } | null {
  if (!Array.isArray(value)) return null;
  const texts: string[] = [];
  let photoUrl: string | null = null;
  for (const item of value) {
    if (typeof item !== "object" || item === null) continue;
    const row = item as Record<string, unknown>;
    const rating = starRating(row.rating);
    if (rating != null && (rating < 1 || rating > 2)) continue;
    const rawText = row.review_text ?? row.text ?? row.body;
    const text = typeof rawText === "string" ? rawText : "";
    const trimmed = text.replace(/\s+/g, " ").trim();
    if (trimmed) texts.push(trimmed.slice(0, 1500));
    if (!photoUrl && Array.isArray(row.photo_urls)) {
      photoUrl = row.photo_urls.map(httpsUrl).find((url): url is string => Boolean(url)) ?? null;
    }
  }
  const ranked = texts.sort((left, right) => Number(SIGN_HINT.test(right)) - Number(SIGN_HINT.test(left)));
  return { text: ranked.join("\n").slice(0, 1800), photoUrl };
}

function toRaw(value: unknown): PreparedParking | null {
  if (typeof value !== "object" || value === null) return null;
  const row = value as Record<string, unknown>;
  if (typeof row.name !== "string") return null;
  const lat = asNumber(row.lat);
  const lng = asNumber(row.lng);
  if (lat == null || lng == null) return null;

  const reviews = reviewBundle(row.low_reviews);
  const explicitQuote = typeof row.quoted_text_candidate === "string" ? row.quoted_text_candidate.trim() : "";
  const photo = reviews?.photoUrl ?? httpsUrl(row.photo_url);
  return {
    name: row.name,
    address: typeof row.address === "string" ? row.address : undefined,
    lat,
    lng,
    raw_review: reviews ? reviews.text : typeof row.raw_review === "string" ? row.raw_review : undefined,
    quoted_text_candidate: explicitQuote || (reviews ? quoteFromReviews(reviews.text) : undefined),
    operator: typeof row.operator === "string" ? row.operator : undefined,
    photo_url: photo,
  };
}

function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (degree: number) => (degree * Math.PI) / 180;
  const dLat = toRad(lat1 - lat2);
  const dLng = toRad(lng1 - lng2);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(a)));
}

function normalizeName(name: string): string {
  return name.normalize("NFKC").replace(/\s+/g, "").trim();
}

async function loadExisting(supabase: ReturnType<typeof createClient>): Promise<ExistingParking[]> {
  const pageSize = 1000;
  const rows: ExistingParking[] = [];
  for (let from = 0; ; from += pageSize) {
    const selected = await supabase
      .from("parkings")
      .select("id,name,latitude,longitude,sign_data_source,signboard_image_path,photo_url")
      .order("id", { ascending: true })
      .range(from, from + pageSize - 1);
    if (selected.error || !selected.data) {
      throw new Error(`既存駐車場の確認に失敗しました: ${selected.error?.message ?? "空の応答"}`);
    }
    rows.push(...(selected.data as ExistingParking[]));
    if (selected.data.length < pageSize) break;
  }
  return rows;
}

function matchExistingId(
  existing: ExistingParking[],
  name: string,
  lat: number,
  lng: number,
  reservedIds: Set<string>,
): string | null {
  const own = stableId(name, lat, lng);
  if (existing.some((row) => row.id === own)) return own;

  const key = normalizeName(name);
  const named = existing.find((row) => normalizeName(row.name) === key && !reservedIds.has(row.id));
  if (named) return named.id;

  let nearest: { id: string; meters: number } | null = null;
  for (const row of existing) {
    if (reservedIds.has(row.id)) continue;
    const meters = distanceMeters(lat, lng, row.latitude, row.longitude);
    if (meters <= 8 && (!nearest || meters < nearest.meters)) nearest = { id: row.id, meters };
  }
  return nearest?.id ?? null;
}

async function mapPool<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await fn(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}

async function main() {
  loadEnvFile(resolve(process.cwd(), ".env"), false);
  loadEnvFile(resolve(process.cwd(), ".env.local"), true);

  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  if (args.includes("--rules") && args.includes("--with-gemini")) {
    throw new Error("--rules は非推奨です。既定がルールのみです。Gemini を使うときだけ --with-gemini を付けてください。");
  }
  const useGemini =
    args.includes("--with-gemini") && Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
  if (args.includes("--with-gemini") && !useGemini) {
    console.warn("--with-gemini を指定しましたが GEMINI_API_KEY がありません。ルールのみで続行します。");
  }
  const fileArg = args.find((arg) => !arg.startsWith("--"));
  const file = resolve(process.cwd(), fileArg ?? "data/raw-parkings.json");
  if (!existsSync(file)) {
    throw new Error(`${file} がありません。動作確認は data/raw-parkings.sample.json を指定してください。`);
  }

  const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;
  if (!Array.isArray(parsed)) throw new Error("入力はJSON配列にしてください。");

  const useGeminiFlag = useGemini;
  const classified = await mapPool(parsed, useGeminiFlag ? 4 : 8, async (item, index) => {
    const raw = toRaw(item);
    if (!raw) return { ok: false as const, error: `${index + 1}件目の形式が不正です。` };
    const result = await classifyRawParking(raw, { useGemini: useGeminiFlag });
    if (!result.ok) return result;
    return { ...result, photo_url: raw.photo_url };
  });

  const pending: { value: ClassifiedParking; source: "rules" | "gemini"; photo_url: string | null }[] = [];
  const errors: string[] = [];
  let skippedNoTrap = 0;
  classified.forEach((item, index) => {
    if (!item.ok) {
      errors.push(item.error);
      return;
    }
    if (item.value.trap_types.length === 0) {
      skippedNoTrap += 1;
      return;
    }
    pending.push({ value: item.value, source: item.source, photo_url: item.photo_url });
    console.log(
      `${index + 1}. [${item.source}] ${item.value.name} / 危険度${item.value.danger_level} / 差額${item.value.estimated_damage}円 / ${item.value.trap_types.join(",") || "条件なし"}${item.photo_url ? " / 画像あり" : ""}`,
    );
  });

  if (errors.length > 0) {
    for (const error of errors) console.error(error);
  }
  if (skippedNoTrap > 0) {
    console.log(`例外条件が読めない ${skippedNoTrap}件は、地雷候補ではないため投入しません。`);
  }
  if (pending.length === 0) {
    console.log("今回投入できる地雷はありません。");
    if (errors.length > 0) process.exitCode = 1;
    return;
  }
  if (dryRun) {
    console.log(`${pending.length}件を分類しました。--dry-run のためデータベースには書いていません。`);
    if (errors.length > 0) process.exitCode = 1;
    return;
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY を .env.local に入れてください。");
  if (jwtRole(key) !== "service_role") throw new Error("SUPABASE_SERVICE_ROLE_KEY は service_role の鍵にしてください。");

  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const existing = await loadExisting(supabase);
  const reservedIds = new Set(pending.map((item) => stableId(item.value.name, item.value.latitude, item.value.longitude)));
  const byId = new Map<string, ClassifiedParking & { id: string; photo_url: string | null }>();
  for (const item of pending) {
    const matched = matchExistingId(existing, item.value.name, item.value.latitude, item.value.longitude, reservedIds);
    const id = matched ?? stableId(item.value.name, item.value.latitude, item.value.longitude);
    if (matched) console.log(`既存レコードを更新します: ${item.value.name}`);
    byId.set(id, { ...item.value, id, photo_url: item.photo_url });
  }
  const rows = [...byId.values()];
  const existingById = new Map(existing.map((row) => [row.id, row]));
  let skippedProtected = 0;

  type FullRow = ClassifiedParking & { id: string; photo_url: string | null };
  const fullRows: FullRow[] = [];
  const photoPatches: { id: string; photo_url: string }[] = [];

  for (const row of rows) {
    const prev = existingById.get(row.id);
    if (prev && isImageBackedParking(prev)) {
      const patch = photoUrlOnlyPatch(row.id, !prev.photo_url && row.photo_url ? row.photo_url : null);
      if (patch) photoPatches.push(patch);
      else skippedProtected += 1;
      continue;
    }
    fullRows.push(row);
  }

  console.log(
    `投入: 全文更新 ${fullRows.length} 件 / 看板OCR済みのためスキップ ${skippedProtected} 件 / 写真のみ ${photoPatches.length} 件 / 分類 ${useGeminiFlag ? "Gemini" : "ルールのみ"}`,
  );

  for (let offset = 0; offset < fullRows.length; offset += 200) {
    const chunk = fullRows.slice(offset, offset + 200);
    for (const group of [chunk.filter((row) => row.photo_url), chunk.filter((row) => !row.photo_url)]) {
      if (group.length === 0) continue;
      const payload = group.map((row) => {
        const base = {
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
          ...signDataSourceFields("scraped_review"),
        };
        return row.photo_url ? { ...base, photo_url: row.photo_url } : base;
      });
      const { error } = await supabase.from("parkings").upsert(payload, { onConflict: "id" });
      if (error) {
        const hint = /quoted_text/.test(error.message) ? " 先に supabase/quoted-text.sql を実行してください。" : "";
        throw new Error(`投入に失敗しました: ${error.message}${hint}`);
      }
    }
  }

  if (photoPatches.length > 0) {
    for (let offset = 0; offset < photoPatches.length; offset += 200) {
      const chunk = photoPatches.slice(offset, offset + 200);
      const { error } = await supabase.from("parkings").upsert(chunk, { onConflict: "id" });
      if (error) throw new Error(`写真のみ更新に失敗しました: ${error.message}`);
    }
  }

  console.log(`${rows.length}件を処理しました（全文 ${fullRows.length} / 写真のみ ${photoPatches.length}）。`);
  if (errors.length > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "取り込みに失敗しました。");
  process.exitCode = 1;
});
