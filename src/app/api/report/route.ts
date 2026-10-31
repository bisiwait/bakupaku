import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { readExifGps, type GpsPoint } from "@/lib/exif-gps";
import { geminiFailureMessage, hasGeminiKey } from "@/lib/gemini-kanban";
import { getParkingDetail } from "@/lib/repository";
import { readReportPhoto } from "@/lib/parking-reports";
import { readSign, type SignReading } from "@/lib/report-sign-reader";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

// 看板の読み取りに十数秒かかることがあるため、スマホ投稿でも余裕を持たせる。
export const maxDuration = 60;

const BUCKET = "report-photos";
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function jsonError(error: string, status: number) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

function logReportFailure(stage: string, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[report] ${stage}: ${message}`);
}

function formNumber(value: FormDataEntryValue | null): number | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function asPoint(lat: number | null, lng: number | null): GpsPoint | null {
  if (lat == null || lng == null) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

async function ensurePhotoBucket(admin: NonNullable<ReturnType<typeof getSupabaseAdmin>>) {
  const existing = await admin.storage.getBucket(BUCKET);
  if (!existing.error) return;
  const created = await admin.storage.createBucket(BUCKET, {
    public: true,
    fileSizeLimit: 4 * 1024 * 1024,
    allowedMimeTypes: ["image/jpeg", "image/png", "image/webp", "image/gif"],
  });
  if (created.error && !/already exists/i.test(created.error.message)) {
    throw new Error(`Storageバケット ${BUCKET} を作成できませんでした。${created.error.message}`);
  }
}

export async function POST(request: NextRequest) {
  await connection();
  let form: FormData;
  try {
    form = await request.formData();
  } catch (error) {
    logReportFailure("フォームの読み込みに失敗", error);
    return jsonError("フォームを読めませんでした。", 400);
  }

  const image = await readReportPhoto(form);
  if (!image.ok) return jsonError(image.error, 400);

  const clientPoint = asPoint(formNumber(form.get("lat")), formNumber(form.get("lng")));
  const exifPoint = readExifGps(image.value.bytes);
  let point = clientPoint ?? exifPoint;

  const parkingId = typeof form.get("parkingId") === "string" ? String(form.get("parkingId")) : "";
  let linkedName: string | null = null;
  if (!point && UUID_PATTERN.test(parkingId)) {
    const detail = await getParkingDetail(parkingId);
    if (detail.status === "ok") {
      point = { lat: detail.parking.latitude, lng: detail.parking.longitude };
      linkedName = detail.parking.name;
    }
  } else if (UUID_PATTERN.test(parkingId)) {
    const detail = await getParkingDetail(parkingId);
    if (detail.status === "ok") linkedName = detail.parking.name;
  }

  if (!point) {
    return jsonError(
      "位置が分からないと報告を受け付けられません。現地で現在地を許可するか、位置情報の付いた写真を送ってください。",
      400,
    );
  }

  if (!hasGeminiKey()) {
    logReportFailure("Gemini", new Error("GEMINI_API_KEY が未設定です。"));
    return jsonError("画像の読み取りには GEMINI_API_KEY が必要です。", 503);
  }

  let reading: SignReading;
  try {
    reading = await readSign(image.value.base64, image.value.mimeType);
  } catch (error) {
    logReportFailure("Geminiの看板解析に失敗", error);
    return jsonError(geminiFailureMessage(error), 502);
  }

  const admin = getSupabaseAdmin();
  if (!admin) {
    logReportFailure("Supabase", new Error("SUPABASE_SERVICE_ROLE_KEY が未設定です。"));
    return jsonError("保存先が設定されていません。", 503);
  }

  const id = crypto.randomUUID();
  const extension =
    image.value.mimeType === "image/png" ? "png" : image.value.mimeType === "image/webp" ? "webp" : image.value.mimeType === "image/gif" ? "gif" : "jpg";
  const objectPath = `${id}.${extension}`;

  try {
    await ensurePhotoBucket(admin);
  } catch (error) {
    logReportFailure("Storageバケットの準備に失敗", error);
    return jsonError("画像の保存先がまだありません。supabase/migrations/create_parking_reports.sql を SQL Editor で実行してください。", 502);
  }

  const uploaded = await admin.storage.from(BUCKET).upload(objectPath, Buffer.from(image.value.bytes), {
    contentType: image.value.mimeType,
    upsert: false,
  });
  if (uploaded.error) {
    logReportFailure("Storageへの画像保存に失敗", uploaded.error);
    return jsonError("看板写真を保存できませんでした。report-photos バケットを確認してください。", 502);
  }

  const photoUrl = admin.storage.from(BUCKET).getPublicUrl(objectPath).data.publicUrl;
  const parkingName = reading.parking_name === "名称不明パーキング" && linkedName ? linkedName : reading.parking_name;
  const inserted = await admin.from("parking_reports").insert({
    id,
    parking_name: parkingName,
    lat: point?.lat ?? null,
    lng: point?.lng ?? null,
    photo_url: photoUrl,
    damage_amount: reading.estimated_damage,
    trap_type: reading.trap_type,
    comment: reading.sign_notes || null,
    status: "pending",
    metadata: {
      summary: reading.summary,
      sign_notes: reading.sign_notes,
      trap_type: reading.trap_type,
      estimated_damage: reading.estimated_damage,
      analysis: { summary_warning: reading.summary || reading.sign_notes },
    },
  }).select("id").single();

  if (inserted.error || !inserted.data) {
    logReportFailure("parking_reports への保存に失敗", inserted.error ?? new Error("insert returned no row"));
    await admin.storage.from(BUCKET).remove([objectPath]);
    const message = inserted.error?.message ?? "";
    if (/parking_reports|schema cache|does not exist|relation/i.test(message)) {
      return jsonError("報告テーブルがまだありません。supabase/migrations/create_parking_reports.sql を SQL Editor で実行してください。", 502);
    }
    return jsonError("報告を保存できませんでした。", 502);
  }

  return Response.json(
    {
      report: { id, status: "pending", lat: point?.lat ?? null, lng: point?.lng ?? null },
      reading,
    },
    { status: 201, headers: { "Cache-Control": "no-store" } },
  );
}
