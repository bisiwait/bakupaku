import { connection } from "next/server";
import { adminDenied } from "@/lib/admin-guard";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ACTIONS = ["unpublish", "resolve", "reject", "reopen"] as const;
type Action = (typeof ACTIONS)[number];

function jsonError(error: string, status: number) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

const MIGRATION_HINT = "supabase/migrations/add_admin_enhancements.sql を SQL Editor で実行してください。";

/**
 * 削除・掲載取り下げ申請の処理。
 *  - unpublish: 駐車場を非公開にして、申請を「対応済み」にする（ワンクリック非公開化）
 *  - resolve:   非公開にせず「対応済み」にする（修正済みなど）
 *  - reject:    「却下」にする
 *  - reopen:    「未対応」に戻す
 */
export async function POST(request: Request) {
  await connection();
  const denied = await adminDenied();
  if (denied) return denied;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("申請を指定してください。", 400);
  }
  const record = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  const requestId = typeof record.request_id === "string" ? record.request_id : "";
  if (!UUID_PATTERN.test(requestId)) return jsonError("申請IDの形式が不正です。", 400);
  const action = ACTIONS.find((item) => item === record.action) as Action | undefined;
  if (!action) return jsonError("操作の種類が不正です。", 400);
  const parkingId = typeof record.parking_id === "string" ? record.parking_id : "";
  // 対応メモ（却下の理由、訂正の内容など）。空文字のときはメモを消す。送られていないときは変えない。
  const noteGiven = typeof record.note === "string";
  const note = noteGiven ? String(record.note).replace(/\r\n/g, "\n").trim() : "";
  if (note.length > 2000) return jsonError("対応メモは2000文字以内にしてください。", 400);
  if (action === "unpublish" && !UUID_PATTERN.test(parkingId)) {
    return jsonError("非公開にする駐車場を選んでください。", 400);
  }

  const admin = getSupabaseAdmin();
  if (!admin) return jsonError("保存先が設定されていません。", 503);

  const existing = await admin.from("removal_requests").select("id, status, parking_id").eq("id", requestId).maybeSingle();
  if (existing.error) {
    console.error("[admin] 申請の取得に失敗", existing.error.message);
    return jsonError(`申請を読めませんでした。${MIGRATION_HINT}`, 502);
  }
  if (!existing.data) return jsonError("申請が見つかりません。", 404);

  let previousActive: boolean | null = null;
  if (action === "unpublish") {
    const target = await admin.from("parkings").select("id, is_active").eq("id", parkingId).maybeSingle();
    if (target.error) {
      console.error("[admin] 駐車場の取得に失敗", target.error.message);
      return jsonError(`駐車場を読めませんでした。${MIGRATION_HINT}`, 502);
    }
    if (!target.data) return jsonError("駐車場が見つかりません。", 404);
    previousActive = target.data.is_active !== false;
    const hidden = await admin.from("parkings").update({ is_active: false }).eq("id", parkingId);
    if (hidden.error) {
      console.error("[admin] 非公開化に失敗", hidden.error.message);
      return jsonError("非公開にできませんでした。", 502);
    }
  }

  const nextStatus = action === "reject" ? "rejected" : action === "reopen" ? "pending" : "resolved";
  const patch: Record<string, unknown> = {
    status: nextStatus,
    resolved_at: nextStatus === "pending" ? null : new Date().toISOString(),
  };
  if (action === "unpublish") patch.parking_id = parkingId;

  let noteSaved = true;
  let updated = await admin
    .from("removal_requests")
    .update(noteGiven ? { ...patch, admin_note: note || null } : patch)
    .eq("id", requestId)
    .select("id, status")
    .maybeSingle();
  if (updated.error && noteGiven && /admin_note|schema cache/i.test(updated.error.message)) {
    // add_removal_note.sql が未実行なら、メモ以外は保存する。
    noteSaved = false;
    updated = await admin.from("removal_requests").update(patch).eq("id", requestId).select("id, status").maybeSingle();
  }
  if (updated.error || !updated.data) {
    console.error("[admin] 申請の更新に失敗", updated.error?.message);
    // 申請側を更新できなかったときは、非公開にした分を元に戻す。
    if (action === "unpublish" && previousActive !== false) {
      await admin.from("parkings").update({ is_active: true }).eq("id", parkingId);
    }
    return jsonError("申請の状態を更新できませんでした。", 502);
  }

  return Response.json(
    {
      request_id: requestId,
      status: updated.data.status,
      parking_id: action === "unpublish" ? parkingId : null,
      note_saved: noteGiven ? noteSaved : null,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
