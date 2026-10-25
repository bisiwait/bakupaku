import { geminiFailureMessage, hasGeminiKey, readKanbanWithGemini } from "@/lib/gemini-kanban";
import type { KanbanOcrResult } from "@/lib/kanban-ocr";
import { getParkingDetail } from "@/lib/repository";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import type { TrapType } from "@/lib/types";

const BUCKET = "parking-reports";
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const SLUR = /ぼったくり|ぼったく|詐欺|悪質|悪徳|極悪/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const OBJECT_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp|gif)$/i;

export type ReportImage = { bytes: Uint8Array; mimeType: string; base64: string };

export type ParkingReportInput = {
  parkingName: string;
  address: string | null;
  lat: number | null;
  lng: number | null;
  damageAmount: number;
  trapType: TrapType | null;
  comment: string | null;
};

export type ParkingReportRow = {
  id: string;
  parking_name: string;
  address: string | null;
  lat: number | null;
  lng: number | null;
  damage_amount: number;
  trap_type: string | null;
  comment: string | null;
  status: "pending" | "approved" | "rejected";
  created_at: string;
  photo_url: string | null;
  analysis_summary: string | null;
};

type Valid<T> = { ok: true; value: T } | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function sniffReportImage(bytes: Uint8Array): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return "image/gif";
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

function extensionFor(mimeType: string): string {
  if (mimeType === "image/png") return "png";
  if (mimeType === "image/webp") return "webp";
  if (mimeType === "image/gif") return "gif";
  return "jpg";
}

function textField(value: FormDataEntryValue | null, max: number): string | null | undefined {
  if (value == null || value === "") return null;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed.length > max) return undefined;
  return trimmed.length === 0 ? null : trimmed;
}

function hasSlur(value: string | null): boolean {
  return value != null && SLUR.test(value);
}

export function parsePhotoReport(form: FormData): Valid<{ parkingId: string | null }> {
  const raw = textField(form.get("parkingId") ?? form.get("parking_id"), 80);
  if (raw === undefined) return { ok: false, error: "地点の指定を確認してください。" };
  if (raw && !UUID_PATTERN.test(raw)) return { ok: false, error: "地点IDの形式が不正です。" };
  return { ok: true, value: { parkingId: raw } };
}

export function reportDraftFromAnalysis(
  analysis: KanbanOcrResult | null,
  linked: { name: string; address: string | null; lat: number; lng: number } | null,
): ParkingReportInput {
  const readName = analysis?.parking_name && !hasSlur(analysis.parking_name) ? analysis.parking_name : null;
  const parkingName = (linked?.name || readName || "看板写真").slice(0, 120);
  const comment = analysis?.summary_warning && !hasSlur(analysis.summary_warning) ? analysis.summary_warning.slice(0, 800) : null;
  const trap = analysis?.detected_traps[0];
  return {
    parkingName,
    address: linked?.address ?? null,
    lat: linked?.lat ?? null,
    lng: linked?.lng ?? null,
    damageAmount: 0,
    trapType: trap ?? null,
    comment,
  };
}

export async function readReportPhoto(form: FormData): Promise<Valid<ReportImage>> {
  const photo = form.get("photo") ?? form.get("image") ?? form.get("file");
  if (!(photo instanceof File) || photo.size === 0) {
    return { ok: false, error: "看板の写真を選んでください。" };
  }
  if (photo.size > MAX_IMAGE_BYTES) return { ok: false, error: "画像は4MB以下にしてください。" };

  const bytes = new Uint8Array(await photo.arrayBuffer());
  if (bytes.byteLength < 32) return { ok: false, error: "画像データが短すぎます。" };
  const mimeType = sniffReportImage(bytes);
  if (!mimeType) return { ok: false, error: "画像は JPEG、PNG、WebP、GIF のいずれかにしてください。" };
  return { ok: true, value: { bytes, mimeType, base64: Buffer.from(bytes).toString("base64") } };
}

export async function analyzeReportImage(image: ReportImage): Promise<
  { ok: true; analysis: KanbanOcrResult } | { ok: false; error: string; status: number }
> {
  if (!hasGeminiKey()) return { ok: false, error: "画像の読み取りには GEMINI_API_KEY が必要です。", status: 503 };
  try {
    return { ok: true, analysis: await readKanbanWithGemini({ base64: image.base64, mimeType: image.mimeType }) };
  } catch (error) {
    return { ok: false, error: geminiFailureMessage(error), status: 502 };
  }
}

function storageMessage(error: { message?: string } | null): string {
  const message = error?.message ?? "";
  if (/bucket not found/i.test(message)) {
    return "画像の保存先がまだありません。supabase/migrations/create_parking_reports.sql を SQL Editor で実行してください。";
  }
  if (/parking_reports|schema cache|does not exist|relation/i.test(message)) {
    return "報告テーブルがまだありません。supabase/migrations/create_parking_reports.sql を SQL Editor で実行してください。";
  }
  return "報告を保存できませんでした。";
}

function asStatus(value: unknown): ParkingReportRow["status"] | null {
  if (value === "pending" || value === "approved" || value === "rejected") return value;
  return null;
}

function mapRow(row: Record<string, unknown>, photoUrl: string | null): ParkingReportRow | null {
  const id = typeof row.id === "string" ? row.id : "";
  const status = asStatus(row.status);
  if (!UUID_PATTERN.test(id) || !status || typeof row.parking_name !== "string") return null;
  const metadata = isRecord(row.metadata) ? row.metadata : {};
  const analysis = isRecord(metadata.analysis) ? metadata.analysis : null;
  const summary = analysis && typeof analysis.summary_warning === "string" ? analysis.summary_warning : null;
  return {
    id,
    parking_name: row.parking_name,
    address: typeof row.address === "string" ? row.address : null,
    lat: typeof row.lat === "number" ? row.lat : null,
    lng: typeof row.lng === "number" ? row.lng : null,
    damage_amount: Number.isInteger(row.damage_amount) ? Number(row.damage_amount) : 0,
    trap_type: typeof row.trap_type === "string" ? row.trap_type : null,
    comment: typeof row.comment === "string" ? row.comment : null,
    status,
    created_at: typeof row.created_at === "string" ? row.created_at : "",
    photo_url: photoUrl,
    analysis_summary: summary,
  };
}

async function signedPhoto(path: unknown): Promise<string | null> {
  if (typeof path !== "string") return null;
  if (/^https:\/\/\S+$/i.test(path)) return path;
  if (!OBJECT_PATTERN.test(path)) return null;
  const admin = getSupabaseAdmin();
  if (!admin) return null;
  const signed = await admin.storage.from(BUCKET).createSignedUrl(path, 60 * 30);
  return signed.data?.signedUrl ?? null;
}

async function linkedParking(parkingId: string | null) {
  if (!parkingId) return null;
  const detail = await getParkingDetail(parkingId);
  if (detail.status !== "ok") return null;
  return {
    name: detail.parking.name,
    address: detail.parking.address,
    lat: detail.parking.latitude,
    lng: detail.parking.longitude,
  };
}

export async function saveParkingReport(
  parkingId: string | null,
  image: ReportImage,
): Promise<
  { ok: true; id: string; analysis: KanbanOcrResult | null; analysisError: string | null } | { ok: false; error: string; status: number }
> {
  const admin = getSupabaseAdmin();
  if (!admin) return { ok: false, error: "保存先が設定されていません。", status: 503 };

  let analysis: KanbanOcrResult | null = null;
  let analysisError: string | null = null;
  const read = await analyzeReportImage(image);
  if (read.ok) analysis = read.analysis;
  else if (read.status !== 503) analysisError = read.error;
  const input = reportDraftFromAnalysis(analysis, await linkedParking(parkingId));

  const id = crypto.randomUUID();
  const objectPath = `${id}.${extensionFor(image.mimeType)}`;
  const uploaded = await admin.storage.from(BUCKET).upload(objectPath, Buffer.from(image.bytes), {
    contentType: image.mimeType,
    upsert: false,
  });
  if (uploaded.error) return { ok: false, error: storageMessage(uploaded.error), status: 502 };

  const inserted = await admin.from("parking_reports").insert({
    id,
    parking_name: input.parkingName,
    address: input.address,
    lat: input.lat,
    lng: input.lng,
    photo_url: objectPath,
    damage_amount: input.damageAmount,
    trap_type: input.trapType,
    comment: input.comment,
    status: "pending",
    metadata: { analysis, analysis_error: analysisError },
  }).select("id").single();

  if (inserted.error || !inserted.data) {
    await admin.storage.from(BUCKET).remove([objectPath]);
    return { ok: false, error: storageMessage(inserted.error), status: 502 };
  }

  return { ok: true, id, analysis, analysisError };
}

async function listByStatus(status: ParkingReportRow["status"]): Promise<
  { ok: true; reports: ParkingReportRow[] } | { ok: false; error: string; status: number }
> {
  const admin = getSupabaseAdmin();
  if (!admin) return { ok: false, error: "保存先が設定されていません。", status: 503 };

  const listed = await admin
    .from("parking_reports")
    .select("id, parking_name, address, lat, lng, damage_amount, trap_type, comment, status, created_at, photo_url, metadata")
    .eq("status", status)
    .order("created_at", { ascending: false })
    .limit(30);

  if (listed.error) return { ok: false, error: storageMessage(listed.error), status: 502 };

  const reports: ParkingReportRow[] = [];
  for (const row of listed.data ?? []) {
    const mapped = mapRow(row as Record<string, unknown>, await signedPhoto((row as { photo_url?: unknown }).photo_url));
    if (mapped) reports.push(mapped);
  }
  return { ok: true, reports };
}

export function listPendingReports() {
  return listByStatus("pending");
}

export function listApprovedReports() {
  return listByStatus("approved");
}

export async function setReportStatus(
  id: string,
  status: "approved" | "rejected",
): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  if (!UUID_PATTERN.test(id)) return { ok: false, error: "報告IDの形式が不正です。", status: 400 };
  const admin = getSupabaseAdmin();
  if (!admin) return { ok: false, error: "保存先が設定されていません。", status: 503 };

  const updated = await admin
    .from("parking_reports")
    .update({ status })
    .eq("id", id)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();

  if (updated.error) return { ok: false, error: storageMessage(updated.error), status: 502 };
  if (!updated.data) return { ok: false, error: "未確認の報告が見つかりません。", status: 404 };
  return { ok: true };
}

function parkingReportSelfCheck(): string[] {
  const errors: string[] = [];
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0x00]);
  if (sniffReportImage(jpeg) !== "image/jpeg") errors.push("jpeg");
  if (sniffReportImage(new Uint8Array([0x3c, 0x68, 0x74, 0x6d])) !== null) errors.push("html");
  const form = new FormData();
  form.set("lat", "35.680000");
  form.set("lng", "139.770000");
  form.set("parkingName", "ぼったくり駐車場");
  const ignored = parsePhotoReport(form);
  if (!ignored.ok || ignored.value.parkingId !== null) errors.push("client place");
  form.set("parkingId", "not-a-uuid");
  if (parsePhotoReport(form).ok) errors.push("bad id");
  const draft = reportDraftFromAnalysis(
    {
      detected_traps: ["SPECIFIC_DAY_EXCLUDED"],
      danger_level: 2,
      summary_warning: "土日祝は最大料金の対象外という注記です。",
      quoted_text: "土日祝は適用外",
      estimated_damage_yen: 0,
      confidence: 0.8,
      source: "gemini",
      estimate_note: "",
      unit_minutes: null,
      unit_price_yen: null,
      cap_yen: null,
      parking_name: "ぼったくり駐車場",
    },
    null,
  );
  if (draft.parkingName !== "看板写真" || draft.lat !== null || draft.trapType !== "SPECIFIC_DAY_EXCLUDED") {
    errors.push("draft");
  }
  return errors;
}

const parkingReportErrors = parkingReportSelfCheck();
if (parkingReportErrors.length > 0) {
  throw new Error(`被害報告の自己検証に失敗しました。\n${parkingReportErrors.join("\n")}`);
}
