import { filterParkings } from "@/lib/filter-parkings";
import type { SignDraft } from "@/lib/kanban-sign";
import type { SignDataSource } from "@/lib/sign-data-source";
import { signDataSourceFields } from "@/lib/sign-data-source";
import { PRESETS, SEED_PARKINGS, SEED_REPORTS } from "@/lib/seed";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import type {
  DangerLevel,
  DataSource,
  Parking,
  ParkingListResult,
  ParkingQuery,
  TrapReport,
  TrapType,
} from "@/lib/types";
import { signboardPublicUrl } from "@/lib/signboard";
import type { NewParkingInput, NewReportInput } from "@/lib/validators";

type ParkingRow = {
  id: string;
  name: string;
  address: string | null;
  operator_name: string | null;
  latitude: number;
  longitude: number;
  danger_level: number;
  trap_types: string[] | null;
  summary_warning: string;
  quoted_text?: string | null;
  photo_url: string | null;
  estimated_damage: number | null;
  created_at: string;
  // false は掲載取り下げ。列がまだ無い環境では undefined になる。
  is_active?: boolean | null;
  // 管理画面から登録した看板画像（parking-signboards バケット内のパス）。
  signboard_image_path?: string | null;
  // 看板写真の投稿月の表示用ラベル（巡回で集めた写真のときだけ入る）。
  signboard_posted_label?: string | null;
  sign_data_source?: string | null;
  signboard_read_at?: string | null;
};

type ReportRow = {
  id: string;
  parking_id: string;
  trap_types: string[] | null;
  actual_paid_amount: number | null;
  comment: string;
  photo_url: string;
  is_approved: boolean;
  created_at: string;
};

type MemoryStore = {
  parkings: Parking[];
  reports: TrapReport[];
};

const globalStore = globalThis as typeof globalThis & { __bakupakuStore?: MemoryStore };

function memoryStore(): MemoryStore {
  if (!globalStore.__bakupakuStore) {
    globalStore.__bakupakuStore = { parkings: [], reports: [] };
  }
  return globalStore.__bakupakuStore;
}

function asDanger(value: number): DangerLevel {
  if (value === 2 || value === 3) return value;
  return 1;
}

function asTraps(values: string[] | null | undefined): TrapType[] {
  return (values ?? []).filter((value): value is TrapType =>
    value === "RESET_AT_MIDNIGHT" ||
    value === "SPECIFIC_DAY_EXCLUDED" ||
    value === "NO_REPEAT_CAP" ||
    value === "BAY_LIMITED_CAP",
  );
}

/**
 * withPhoto が false（公開側の既定）のときは、写真のアドレスを返さない。
 * Google マップ由来の写真は、公開ページでは見せない方針（権利の問題）。管理者の確認用にだけ true にする。
 */
function mapParking(row: ParkingRow, reportCount: number, options: { withPhoto?: boolean } = {}): Parking {
  return {
    id: row.id,
    name: row.name,
    address: row.address,
    operator_name: row.operator_name,
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    danger_level: asDanger(Number(row.danger_level)),
    trap_types: asTraps(row.trap_types),
    summary_warning: row.summary_warning,
    quoted_text: row.quoted_text?.trim() ? row.quoted_text : null,
    // 管理画面で登録した看板画像があれば、それを優先して見せる。
    photo_url: options.withPhoto ? (signboardPublicUrl(row.signboard_image_path) ?? row.photo_url) : null,
    photo_posted_label: row.signboard_image_path ? row.signboard_posted_label?.trim() || null : null,
    estimated_damage: row.estimated_damage == null ? null : Number(row.estimated_damage),
    sign_data_source: typeof row.sign_data_source === "string" ? row.sign_data_source : null,
    signboard_read_at: typeof row.signboard_read_at === "string" ? row.signboard_read_at : null,
    has_signboard_image: Boolean(row.signboard_image_path),
    created_at: row.created_at,
    preset: PRESETS[row.id] ?? null,
    report_count: reportCount,
    distance_m: null,
  };
}

function mapReport(row: ReportRow): TrapReport {
  return {
    id: row.id,
    parking_id: row.parking_id,
    trap_types: asTraps(row.trap_types),
    actual_paid_amount: row.actual_paid_amount,
    comment: row.comment,
    photo_url: row.photo_url,
    is_approved: row.is_approved,
    created_at: row.created_at,
  };
}

function localParkings(): Parking[] {
  const memory = memoryStore();
  const reports = [...SEED_REPORTS, ...memory.reports];
  return [...SEED_PARKINGS, ...memory.parkings].map((parking) => ({
    ...parking,
    preset: PRESETS[parking.id] ?? parking.preset,
    report_count: reports.filter((report) => report.parking_id === parking.id && report.is_approved).length,
  }));
}

function localReports(parkingId?: string): TrapReport[] {
  const memory = memoryStore();
  return [...SEED_REPORTS, ...memory.reports]
    .filter((report) => report.is_approved && (!parkingId || report.parking_id === parkingId))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

async function loadRemoteParkings(): Promise<{ ok: true; parkings: Parking[] } | { ok: false; message: string }> {
  const supabase = getSupabase();
  if (!supabase) return { ok: false, message: "Supabaseが設定されていません。" };

  const pageSize = 1000;
  // 報告件数の集計は、駐車場の取得と同時に走らせる（待ち時間を足し算にしない）。
  const countsPromise = Promise.resolve(
    supabase.from("trap_reports").select("parking_id").eq("is_approved", true).limit(5000),
  ).catch(() => null);
  const data: ParkingRow[] = [];
  for (let from = 0; ; from += pageSize) {
    const selected = await supabase
      .from("parkings")
      .select("*")
      .order("id", { ascending: true })
      .range(from, from + pageSize - 1);
    if (selected.error || !selected.data) {
      return {
        ok: false,
        message: "Supabaseから駐車場を取得できませんでした。接続と schema.sql の適用を確認してください。",
      };
    }
    data.push(...(selected.data as ParkingRow[]).filter((row) => row.is_active !== false));
    if (selected.data.length < pageSize) break;
  }

  const counts = await countsPromise;
  const countMap = new Map<string, number>();
  if (counts && !counts.error && counts.data) {
    for (const row of counts.data as { parking_id: string }[]) {
      countMap.set(row.parking_id, (countMap.get(row.parking_id) ?? 0) + 1);
    }
  }

  return {
    ok: true,
    parkings: data.map((row) => mapParking(row, countMap.get(row.id) ?? 0)),
  };
}

async function reportCountsForParkingIds(
  supabase: NonNullable<ReturnType<typeof getSupabase>>,
  ids: string[],
): Promise<Map<string, number>> {
  const countMap = new Map<string, number>();
  if (ids.length === 0) return countMap;

  const counts = await supabase.from("trap_reports").select("parking_id").eq("is_approved", true).in("parking_id", ids);
  if (counts.error || !counts.data) return countMap;

  for (const row of counts.data as { parking_id: string }[]) {
    countMap.set(row.parking_id, (countMap.get(row.parking_id) ?? 0) + 1);
  }
  return countMap;
}

/** 地図の初回表示用。全国マスタを読まず、近傍だけ Supabase から取る。 */
async function loadNearbyParkings(
  lat: number,
  lng: number,
  radiusM: number,
): Promise<{ ok: true; parkings: Parking[] } | { ok: false; message: string }> {
  const supabase = getSupabase();
  if (!supabase) return { ok: false, message: "Supabaseが設定されていません。" };

  const nearby = await supabase.rpc("nearby_parkings", {
    lat,
    lng,
    radius_m: Math.round(radiusM),
  });
  if (nearby.error || !Array.isArray(nearby.data)) {
    return { ok: false, message: "近くの地点を取得できませんでした。" };
  }

  const rows = (nearby.data as ParkingRow[]).filter((row) => row.is_active !== false);
  const countMap = await reportCountsForParkingIds(
    supabase,
    rows.map((row) => row.id),
  );
  return { ok: true, parkings: rows.map((row) => mapParking(row, countMap.get(row.id) ?? 0)) };
}

export async function listParkings(query: ParkingQuery): Promise<ParkingListResult> {
  if (!isSupabaseConfigured()) {
    return { source: "seed", parkings: filterParkings(localParkings(), query) };
  }

  const hasGeo = query.lat != null && query.lng != null;
  if (hasGeo) {
    const loaded = await loadNearbyParkings(query.lat as number, query.lng as number, query.radius ?? DEFAULT_LIST_RADIUS_M);
    if (!loaded.ok) return { source: "error", message: loaded.message };
    return { source: "supabase", parkings: filterParkings(loaded.parkings, query) };
  }

  const loaded = await loadRemoteParkings();
  if (!loaded.ok) return { source: "error", message: loaded.message };
  return { source: "supabase", parkings: filterParkings(loaded.parkings, query) };
}

const DEFAULT_LIST_RADIUS_M = 8_000;

export type ParkingDetail =
  | { status: "ok"; source: DataSource; parking: Parking; reports: TrapReport[]; hidden?: boolean }
  | { status: "missing" }
  | { status: "error"; message: string };

/**
 * includeInactive は管理者の確認用。非公開の駐車場も読む（RLS を通らないよう service role で読む）。
 * 呼び出し側で、管理者のログインを確かめてから true にすること。
 */
export async function getParkingDetail(id: string, options: { includeInactive?: boolean } = {}): Promise<ParkingDetail> {
  if (!isSupabaseConfigured()) {
    const parking = localParkings().find((item) => item.id === id);
    if (!parking) return { status: "missing" };
    return { status: "ok", source: "seed", parking, reports: localReports(id) };
  }

  const supabase = (options.includeInactive ? getSupabaseAdmin() : null) ?? getSupabase();
  if (!supabase) return { status: "error", message: "Supabaseが設定されていません。" };

  const selected = await supabase.from("parkings").select("*").eq("id", id).maybeSingle();
  if (selected.error) {
    return { status: "error", message: "駐車場の取得に失敗しました。" };
  }
  const hidden = (selected.data as ParkingRow | null)?.is_active === false;
  if (!selected.data || (hidden && !options.includeInactive)) return { status: "missing" };

  const reports = await supabase
    .from("trap_reports")
    .select("*")
    .eq("parking_id", id)
    .eq("is_approved", true)
    .order("created_at", { ascending: false });

  if (reports.error) {
    return { status: "error", message: "報告の取得に失敗しました。" };
  }

  const reportRows = ((reports.data ?? []) as ReportRow[]).map(mapReport);
  return {
    status: "ok",
    source: "supabase",
    parking: mapParking(selected.data as ParkingRow, reportRows.length, { withPhoto: Boolean(options.includeInactive) }),
    reports: reportRows,
    hidden,
  };
}

function parkingFromInput(id: string, input: NewParkingInput): Parking {
  return {
    id,
    name: input.name,
    address: input.address,
    operator_name: input.operatorName,
    latitude: input.latitude,
    longitude: input.longitude,
    danger_level: input.dangerLevel,
    trap_types: input.trapTypes,
    summary_warning: input.summaryWarning,
    quoted_text: null,
    photo_url: input.photoUrl,
    estimated_damage: input.estimatedDamage,
    created_at: new Date().toISOString(),
    preset: null,
    report_count: 0,
    distance_m: null,
  };
}

export async function createParking(
  input: NewParkingInput,
): Promise<{ ok: true; parking: Parking } | { ok: false; error: string; status: number }> {
  if (!isSupabaseConfigured()) {
    const parking = parkingFromInput(crypto.randomUUID(), input);
    memoryStore().parkings.push(parking);
    return { ok: true, parking };
  }

  const supabase = getSupabase();
  if (!supabase) return { ok: false, error: "Supabaseが設定されていません。", status: 500 };

  const inserted = await supabase
    .from("parkings")
    .insert({
      name: input.name,
      address: input.address,
      operator_name: input.operatorName,
      latitude: input.latitude,
      longitude: input.longitude,
      danger_level: input.dangerLevel,
      trap_types: input.trapTypes,
      summary_warning: input.summaryWarning,
      estimated_damage: input.estimatedDamage,
      photo_url: input.photoUrl,
    })
    .select("*")
    .single();

  if (inserted.error || !inserted.data) {
    return { ok: false, error: "地点を保存できませんでした。入力条件とデータベースの権限を確認してください。", status: 502 };
  }

  return { ok: true, parking: mapParking(inserted.data as ParkingRow, 0) };
}

export async function createReport(
  input: NewReportInput,
): Promise<{ ok: true; report: TrapReport; parking: Parking } | { ok: false; error: string; status: number }> {
  let parkingId = input.parkingId;
  let createdParking: Parking | null = null;

  if (!parkingId) {
    if (!input.parking) return { ok: false, error: "地点を指定してください。", status: 400 };
    const created = await createParking(input.parking);
    if (!created.ok) return created;
    createdParking = created.parking;
    parkingId = created.parking.id;
  }

  const detail = createdParking ? null : await getParkingDetail(parkingId);
  if (!createdParking) {
    if (!detail || detail.status === "missing") return { ok: false, error: "指定した地点が見つかりません。", status: 404 };
    if (detail.status === "error") return { ok: false, error: detail.message, status: 502 };
  }

  const parking = createdParking ?? (detail && detail.status === "ok" ? detail.parking : null);
  if (!parking || !parkingId) return { ok: false, error: "地点を確定できませんでした。", status: 500 };

  const reportBase = {
    parking_id: parkingId,
    trap_types: input.trapTypes,
    actual_paid_amount: input.actualPaidAmount,
    comment: input.comment,
    photo_url: input.photoUrl,
    is_approved: true,
  };

  if (!isSupabaseConfigured()) {
    const report: TrapReport = {
      id: crypto.randomUUID(),
      ...reportBase,
      created_at: new Date().toISOString(),
    };
    memoryStore().reports.push(report);
    return { ok: true, report, parking: { ...parking, report_count: parking.report_count + 1 } };
  }

  const supabase = getSupabase();
  if (!supabase) return { ok: false, error: "Supabaseが設定されていません。", status: 500 };

  const inserted = await supabase.from("trap_reports").insert(reportBase).select("*").single();
  if (inserted.error || !inserted.data) {
    return { ok: false, error: "報告を保存できませんでした。", status: 502 };
  }

  return {
    ok: true,
    report: mapReport(inserted.data as ReportRow),
    parking: { ...parking, report_count: parking.report_count + 1 },
  };
}

export async function updateParkingSign(
  id: string,
  draft: SignDraft,
  options: { dataSource: Exclude<SignDataSource, "unknown"> },
): Promise<{ ok: true; parking: Parking } | { ok: false; error: string; status: number }> {
  const admin = getSupabaseAdmin();
  if (!admin) return { ok: false, error: "保存先が設定されていません。", status: 503 };

  const base = {
    summary_warning: draft.summary_warning,
    quoted_text: draft.quoted_text,
    trap_types: draft.trap_types,
    danger_level: draft.danger_level,
    estimated_damage: draft.estimated_damage,
  };
  const withSource = { ...base, ...signDataSourceFields(options.dataSource) };

  let updated = await admin.from("parkings").update(withSource).eq("id", id).select("id").maybeSingle();
  if (updated.error && /sign_data_source|schema cache/i.test(updated.error.message)) {
    updated = await admin.from("parkings").update(base).eq("id", id).select("id").maybeSingle();
  }

  if (updated.error) return { ok: false, error: "看板の内容を保存できませんでした。", status: 502 };
  if (!updated.data) return { ok: false, error: "駐車場が見つかりません。", status: 404 };

  const detail = await getParkingDetail(id);
  if (detail.status === "missing") return { ok: false, error: "駐車場が見つかりません。", status: 404 };
  if (detail.status === "error") return { ok: false, error: detail.message, status: 502 };
  return { ok: true, parking: detail.parking };
}
