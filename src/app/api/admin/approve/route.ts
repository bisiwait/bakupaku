import { connection } from "next/server";
import { cookies } from "next/headers";
import { isAdminSession } from "@/lib/admin-session";
import { applyUserSignboardToParking, parkingIdFromReportMetadata } from "@/lib/apply-user-signboard-report";
import { isHazardTrapType } from "@/lib/report-ai-judgment";
import { assessDanger } from "@/lib/kanban-ocr";
import { signDataSourceFields } from "@/lib/sign-data-source";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { TRAP_TYPES, type TrapType } from "@/lib/types";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SLUR = /ぼったくり|ぼったく|詐欺|悪質|悪徳|極悪/;
const REPORT_TRAPS = [
  "SPECIFIC_DAY_EXCLUDED",
  "NO_REPEAT_CAP",
  "RESET_AT_MIDNIGHT",
  "ROOM_LIMITED",
  "BAY_LIMITED_CAP",
  "OTHER_RESTRICTION",
  "NONE",
] as const;

function jsonError(error: string, status: number) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

function parkingTraps(trap: string): TrapType[] {
  if (trap === "ROOM_LIMITED") return ["BAY_LIMITED_CAP"];
  if ((TRAP_TYPES as readonly string[]).includes(trap)) return [trap as TrapType];
  return [];
}

export async function POST(request: Request) {
  await connection();
  if (!isAdminSession((await cookies()).get("admin_session")?.value)) {
    return jsonError("管理者のログインが必要です。", 401);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("内容を確認してください。", 400);
  }
  if (typeof body !== "object" || body === null) return jsonError("内容を確認してください。", 400);
  const record = body as Record<string, unknown>;
  const reportId = typeof record.report_id === "string" ? record.report_id : "";
  if (!UUID_PATTERN.test(reportId)) return jsonError("報告IDの形式が不正です。", 400);

  const name = typeof record.parking_name === "string" ? record.parking_name.trim() : "";
  if (name.length < 1 || name.length > 80 || SLUR.test(name)) {
    return jsonError("駐車場名は1〜80文字の施設名にしてください。", 400);
  }
  const notes = typeof record.sign_notes === "string" ? record.sign_notes.trim() : "";
  if (notes.length < 10 || notes.length > 500 || SLUR.test(notes)) {
    return jsonError("看板注記は10〜500文字で、看板の事実だけを書いてください。", 400);
  }
  const address = typeof record.address === "string" && record.address.trim() ? record.address.trim().slice(0, 200) : null;
  if (address && SLUR.test(address)) return jsonError("住所は地名だけにしてください。", 400);

  const lat = Number(record.lat);
  const lng = Number(record.lng);
  if (!Number.isFinite(lat) || lat < 24 || lat > 46 || !Number.isFinite(lng) || lng < 122 || lng > 154) {
    return jsonError("座標がないため、地図に出せません。", 400);
  }
  const damage = Number(record.damage_amount);
  if (!Number.isInteger(damage) || damage < 0 || damage > 1_000_000) {
    return jsonError("想定差額は0〜1,000,000円の整数にしてください。", 400);
  }
  const trap = typeof record.trap_type === "string" ? record.trap_type : "NONE";
  if (!(REPORT_TRAPS as readonly string[]).includes(trap)) return jsonError("トラップ種別を確認してください。", 400);
  const photo = typeof record.photo_url === "string" && /^https:\/\/\S+$/i.test(record.photo_url) ? record.photo_url : null;
  const traps = parkingTraps(trap);

  const admin = getSupabaseAdmin();
  if (!admin) return jsonError("保存先が設定されていません。", 503);

  const reportRow = await admin
    .from("parking_reports")
    .select("id, photo_url, metadata")
    .eq("id", reportId)
    .eq("status", "pending")
    .maybeSingle();
  if (reportRow.error) {
    console.error("[admin] 報告の取得に失敗", reportRow.error.message);
    return jsonError("報告を読めませんでした。", 502);
  }
  if (!reportRow.data) return jsonError("未確認の報告が見つかりません。", 404);

  const linkedParkingId = parkingIdFromReportMetadata(reportRow.data.metadata);
  const photoRef = typeof reportRow.data.photo_url === "string" ? reportRow.data.photo_url : "";

  if (!linkedParkingId) {
    if (!isHazardTrapType(trap)) {
      return jsonError(
        "入力のトラップ種別が「罠なし」のため、地雷マップへの新規追加はできません。AI判定を確認するか、却下してください。登録済み地点への更新だけ行う場合は、報告時に駐車場を紐づけてください。",
        400,
      );
    }
  }

  if (linkedParkingId) {
    if (!photoRef) return jsonError("写真がないため、登録済みの駐車場に看板を反映できません。", 400);
    const applied = await applyUserSignboardToParking({
      parkingId: linkedParkingId,
      photoRef,
      adminForm: { trapType: trap, signNotes: notes, damageAmount: damage },
    });
    if (!applied.ok) return jsonError(applied.error, applied.status);

    const updated = await admin
      .from("parking_reports")
      .update({
        status: "approved",
        metadata: {
          ...(typeof reportRow.data.metadata === "object" && reportRow.data.metadata !== null ? reportRow.data.metadata : {}),
          applied_at: new Date().toISOString(),
          applied_parking_id: linkedParkingId,
          ocr_used: applied.ocrUsed,
          signboard_image_path: applied.signboard_image_path ?? null,
        },
      })
      .eq("id", reportId)
      .eq("status", "pending")
      .select("id")
      .maybeSingle();
    if (updated.error || !updated.data) {
      console.error("[admin] 報告の承認更新に失敗", updated.error?.message);
      return jsonError("駐車場は更新しましたが、報告の承認状態を保存できませんでした。", 502);
    }

    return Response.json(
      {
        parking_id: linkedParkingId,
        report_id: reportId,
        updated_existing: true,
        message: applied.message,
        ocr_used: applied.ocrUsed,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  const inserted = await admin
    .from("parkings")
    .insert({
      name,
      address,
      latitude: lat,
      longitude: lng,
      danger_level: assessDanger(traps),
      trap_types: traps,
      summary_warning: notes,
      quoted_text: notes,
      photo_url: photo,
      estimated_damage: damage > 0 ? damage : null,
      ...signDataSourceFields("admin_manual"),
    })
    .select("id")
    .single();
  if (inserted.error || !inserted.data) {
    console.error("[admin] parkings への反映に失敗", inserted.error?.message);
    return jsonError("地図への追加に失敗しました。", 502);
  }

  const updated = await admin
    .from("parking_reports")
    .update({ status: "approved" })
    .eq("id", reportId)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();
  if (updated.error || !updated.data) {
    await admin.from("parkings").delete().eq("id", inserted.data.id);
    console.error("[admin] 報告の承認更新に失敗", updated.error?.message);
    return jsonError("未確認の報告が見つからなかったため、地図には追加していません。", 404);
  }

  return Response.json({ parking_id: inserted.data.id, report_id: reportId }, { headers: { "Cache-Control": "no-store" } });
}
