import { connection } from "next/server";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { isAdminSession } from "@/lib/admin-session";
import { signboardPublicUrl } from "@/lib/signboard";
import { photoUrlForAdmin } from "@/lib/report-photo";
import { parkingIdFromReportMetadata } from "@/lib/apply-user-signboard-report";
import { hazardJudgmentLabel, parseReportAiJudgment } from "@/lib/report-ai-judgment";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

const SLUR = /ぼったくり|ぼったく|詐欺|悪質|悪徳|極悪/;

const SORT_KEYS = ["name", "danger_level", "trap_types", "estimated_damage", "created_at"] as const;
const TRAP_FILTERS = ["RESET_AT_MIDNIGHT", "SPECIFIC_DAY_EXCLUDED", "NO_REPEAT_CAP", "BAY_LIMITED_CAP", "ROOM_LIMITED", "OTHER_RESTRICTION"];

function toNonNegativeInt(value: string | null): number | null {
  if (value == null || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 && parsed <= 100_000_000 ? parsed : null;
}

// YYYY-MM-DD を日本時間の日の始まり／終わりに直す。
function toJstDay(value: string | null, endOfDay: boolean): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}+09:00`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

const REMOVAL_STATUSES = ["pending", "resolved", "rejected"];

function removalMessage(message: string): string {
  if (/status|parking_id|resolved_at|schema cache|does not exist|removal_requests/i.test(message)) {
    return "削除申請の管理に必要な列がまだありません。supabase/migrations/add_admin_enhancements.sql を SQL Editor で実行してください。";
  }
  return "削除申請を読めませんでした。";
}

function jsonError(error: string, status: number) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

function storageMessage(message: string): string {
  if (/parking_reports|parkings|schema cache|does not exist|relation/i.test(message)) {
    return "テーブルがまだありません。supabase/migrations/create_parking_reports.sql を SQL Editor で実行してください。";
  }
  return "一覧を読めませんでした。";
}

export async function GET(request: NextRequest) {
  await connection();
  if (!isAdminSession((await cookies()).get("admin_session")?.value)) {
    return jsonError("管理者のログインが必要です。", 401);
  }

  const admin = getSupabaseAdmin();
  if (!admin) return jsonError("保存先が設定されていません。", 503);

  const tab = request.nextUrl.searchParams.get("tab");
  if (tab === "pending") {
    const listed = await admin
      .from("parking_reports")
      .select("id, parking_name, address, lat, lng, photo_url, damage_amount, trap_type, comment, created_at, metadata")
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(50);
    if (listed.error) return jsonError(storageMessage(listed.error.message), 502);
    const reports = [];
    for (const row of listed.data ?? []) {
      const metadata = row.metadata;
      const aiJudgment = parseReportAiJudgment(metadata);
      const photoUrl = await photoUrlForAdmin(row.photo_url);
      reports.push({
        id: row.id,
        parking_name: row.parking_name,
        address: row.address,
        lat: row.lat,
        lng: row.lng,
        photo_url: photoUrl,
        damage_amount: row.damage_amount ?? 0,
        trap_type: row.trap_type ?? "NONE",
        sign_notes: row.comment ?? "",
        created_at: row.created_at,
        linked_parking_id: parkingIdFromReportMetadata(metadata),
        ai_judgment: aiJudgment,
        ai_judgment_label: aiJudgment ? hazardJudgmentLabel(aiJudgment) : null,
      });
    }
    return Response.json({ reports }, { headers: { "Cache-Control": "no-store" } });
  }

  if (tab === "parkings") {
    const rawQuery = request.nextUrl.searchParams.get("q") ?? "";
    const query = rawQuery.replace(/[%_\\]/g, "").trim().slice(0, 80);
    const PAGE_SIZE = 50;
    const rawOffset = Number(request.nextUrl.searchParams.get("offset") ?? "0");
    const offset = Number.isInteger(rawOffset) && rawOffset >= 0 ? Math.min(rawOffset, 100_000) : 0;
    const params = request.nextUrl.searchParams;

    // 並び替えの列は許可リストだけ受け付ける。
    const sortKey = SORT_KEYS.includes(params.get("sort") as (typeof SORT_KEYS)[number])
      ? (params.get("sort") as (typeof SORT_KEYS)[number])
      : "created_at";
    const ascending = params.get("dir") ? params.get("dir") === "asc" : sortKey === "name";

    const dangerLevels = (params.get("danger") ?? "")
      .split(",")
      .map((item) => Number(item))
      .filter((item) => item === 1 || item === 2 || item === 3);
    const trap = params.get("trap") ?? "";
    const damageMin = toNonNegativeInt(params.get("damage_min"));
    const damageMax = toNonNegativeInt(params.get("damage_max"));
    const dateFrom = toJstDay(params.get("from"), false);
    const dateTo = toJstDay(params.get("to"), true);

    // 公開状態の絞り込み。1 = 公開中だけ、0 = 非公開だけ。
    const activeParam = params.get("active");
    const activeFilter = activeParam === "1" ? true : activeParam === "0" ? false : null;
    // 看板画像の絞り込み。1 = 画像ありだけ、0 = 画像なしだけ。
    const signParam = params.get("sign");
    const signFilter = signParam === "1" ? true : signParam === "0" ? false : null;
    const filtered =
      Boolean(query) ||
      dangerLevels.length > 0 ||
      Boolean(trap) ||
      damageMin != null ||
      damageMax != null ||
      Boolean(dateFrom) ||
      Boolean(dateTo) ||
      activeFilter !== null ||
      signFilter !== null;

    // is_active / signboard_image_path / sign_data_source 列は migrations で追加する。未適用でも一覧は読めるようにする。
    function buildListed(withActive: boolean, withSign: boolean, withPosted: boolean, withSource: boolean) {
      let listed = admin!
        .from("parkings")
        .select(
          `id, name, address, latitude, longitude, trap_types, danger_level, estimated_damage, created_at${withActive ? ", is_active" : ""}${withSign ? ", signboard_image_path" : ""}${withSign && withPosted ? ", signboard_posted_label" : ""}${withSource ? ", sign_data_source, signboard_read_at" : ""}`,
          { count: "exact" },
        )
        // 同じ値の行が並んでも順序がぶれないよう、id を最後のキーにする。
        .order(sortKey, { ascending, nullsFirst: false })
        .order("id", { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);
      if (query) listed = listed.ilike("name", `%${query}%`);
      if (dangerLevels.length > 0) listed = listed.in("danger_level", dangerLevels);
      if (trap === "NONE") listed = listed.eq("trap_types", "{}");
      else if (TRAP_FILTERS.includes(trap)) listed = listed.contains("trap_types", [trap]);
      if (damageMin != null) listed = listed.gte("estimated_damage", damageMin);
      if (damageMax != null) listed = listed.lte("estimated_damage", damageMax);
      if (dateFrom) listed = listed.gte("created_at", dateFrom);
      if (dateTo) listed = listed.lte("created_at", dateTo);
      if (withActive && activeFilter === true) listed = listed.neq("is_active", false);
      if (withActive && activeFilter === false) listed = listed.eq("is_active", false);
      if (withSign && signFilter === true) listed = listed.not("signboard_image_path", "is", null);
      if (withSign && signFilter === false) listed = listed.is("signboard_image_path", null);
      return listed;
    }

    let activeColumn = true;
    let signColumn = true;
    let postedColumn = true;
    let sourceColumn = true;
    let result = await buildListed(true, true, true, true);
    for (let attempt = 0; attempt < 4 && result.error; attempt += 1) {
      const message = result.error.message;
      if (sourceColumn && /sign_data_source|signboard_read_at/i.test(message)) sourceColumn = false;
      else if (postedColumn && /signboard_posted/i.test(message)) postedColumn = false;
      else if (signColumn && /signboard_image_path/i.test(message)) signColumn = false;
      else if (activeColumn && /is_active/i.test(message)) activeColumn = false;
      else break;
      result = await buildListed(activeColumn, signColumn, postedColumn, sourceColumn);
    }
    if (result.error) return jsonError(storageMessage(result.error.message), 502);
    const fetched = (result.data ?? []) as unknown as Array<Record<string, unknown> & { name?: string }>;
    const parkings = fetched
      .filter((row) => !SLUR.test(String(row.name ?? "")))
      .map((row) => {
        const path = typeof row.signboard_image_path === "string" && row.signboard_image_path ? row.signboard_image_path : null;
        return {
          ...row,
          is_active: row.is_active !== false,
          signboard_image_path: path,
          signboard_image_url: path ? signboardPublicUrl(path) : null,
          signboard_posted_label:
            path && typeof row.signboard_posted_label === "string" && row.signboard_posted_label ? row.signboard_posted_label : null,
          sign_data_source: typeof row.sign_data_source === "string" ? row.sign_data_source : null,
          signboard_read_at: typeof row.signboard_read_at === "string" ? row.signboard_read_at : null,
        };
      });
    const nextOffset = offset + fetched.length;
    const hasMore = result.count != null && nextOffset < result.count;

    // 条件で絞っているときも、登録全体の件数は別に数える。
    let total = result.count ?? parkings.length;
    if (filtered) {
      const all = await admin.from("parkings").select("id", { count: "exact", head: true });
      if (!all.error && all.count != null) total = all.count;
    }
    // 看板画像の登録進捗。絞り込みに関係なく、登録全体で数える（先頭ページを読むときだけ）。
    let coverage: { total: number; with_image: number; image_ocr_backed: number } | null = null;
    if (signColumn && offset === 0) {
      const countImageOcr = sourceColumn
        ? admin.from("parkings").select("id", { count: "exact", head: true }).eq("sign_data_source", "signboard_image")
        : admin.from("parkings").select("id", { count: "exact", head: true }).not("signboard_read_at", "is", null);
      const [everyone, withImage, imageOcr] = await Promise.all([
        admin.from("parkings").select("id", { count: "exact", head: true }),
        admin.from("parkings").select("id", { count: "exact", head: true }).not("signboard_image_path", "is", null),
        countImageOcr,
      ]);
      if (!everyone.error && !withImage.error && !imageOcr.error && everyone.count != null && withImage.count != null && imageOcr.count != null) {
        coverage = { total: everyone.count, with_image: withImage.count, image_ocr_backed: imageOcr.count };
      }
    }
    return Response.json(
      {
        parkings,
        coverage,
        matched: result.count ?? parkings.length,
        total,
        next_offset: nextOffset,
        has_more: hasMore,
        active_column: activeColumn,
        sign_column: signColumn,
        source_column: sourceColumn,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  if (tab === "removals") {
    // タブ見出しの件数だけ欲しいとき（count=1）は、一覧を作らずに返す。
    if (request.nextUrl.searchParams.get("count") === "1") {
      const counted = await admin.from("removal_requests").select("id", { count: "exact", head: true }).eq("status", "pending");
      if (counted.error) return jsonError(removalMessage(counted.error.message), 502);
      return Response.json({ pending_count: counted.count ?? 0 }, { headers: { "Cache-Control": "no-store" } });
    }
    const statusParam = request.nextUrl.searchParams.get("status") ?? "pending";
    const status = REMOVAL_STATUSES.includes(statusParam) ? statusParam : "pending";
    // admin_note 列（add_removal_note.sql）が未実行でも、一覧は読めるようにする。
    const removalColumns = "id, applicant_role, parking_name, parking_url, email, reason, detail, status, parking_id, created_at, resolved_at";
    const listRemovals = (withNote: boolean) =>
      admin
        .from("removal_requests")
        .select(withNote ? `${removalColumns}, admin_note` : removalColumns)
        .eq("status", status)
        .order("created_at", { ascending: false })
        .limit(100);
    let noteColumn = true;
    let listedResult = await listRemovals(true);
    if (listedResult.error && /admin_note/i.test(listedResult.error.message)) {
      noteColumn = false;
      listedResult = await listRemovals(false);
    }
    if (listedResult.error) return jsonError(removalMessage(listedResult.error.message), 502);
    const listed = { data: (listedResult.data ?? []) as unknown as Array<Record<string, unknown>> };

    // 申請ごとに、対応する駐車場の候補を付ける。紐付け済み → URL 内のID → 名前の部分一致、の順。
    const requests = [];
    for (const row of listed.data ?? []) {
      let candidates: Array<{ id: string; name: string; address: string | null; is_active: boolean }> = [];
      const linkedId =
        (typeof row.parking_id === "string" && row.parking_id) ||
        String(row.parking_url ?? "").match(/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i)?.[0] ||
        "";
      if (linkedId) {
        const byId = await admin.from("parkings").select("id, name, address, is_active").eq("id", linkedId).maybeSingle();
        if (byId.data) candidates = [byId.data as (typeof candidates)[number]];
      }
      if (candidates.length === 0) {
        const keyword = String(row.parking_name ?? "").replace(/[%_\\,()]/g, "").trim().slice(0, 60);
        if (keyword) {
          const byName = await admin
            .from("parkings")
            .select("id, name, address, is_active")
            .ilike("name", `%${keyword}%`)
            .limit(5);
          if (!byName.error) candidates = (byName.data ?? []) as typeof candidates;
        }
      }
      requests.push({
        ...row,
        candidates: candidates
          .filter((item) => !SLUR.test(item.name))
          .map((item) => ({ ...item, is_active: item.is_active !== false })),
      });
    }

    // タブ見出し用に、未対応の件数は常に返す。
    const pending = await admin.from("removal_requests").select("id", { count: "exact", head: true }).eq("status", "pending");
    return Response.json(
      { requests, pending_count: pending.count ?? 0, status, note_column: noteColumn },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  return jsonError("tab は pending / parkings / removals のいずれかです。", 400);
}
