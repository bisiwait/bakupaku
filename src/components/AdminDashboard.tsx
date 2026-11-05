"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AdminSignDesk } from "@/components/AdminSignDesk";
import { CoverageSummaryBanner } from "@/components/CoverageSummaryBanner";
import { inJapan, MiniMapPicker } from "@/components/MiniMapPicker";
import { RemovalRequests } from "@/components/RemovalRequests";
import { GeminiUsagePanel } from "@/components/GeminiUsagePanel";
import { AdminGeminiCostBanner } from "@/components/AdminGeminiCostBanner";
import { HazardStatusPanel } from "@/components/HazardStatusPanel";
import { ScrapeStatusPanel } from "@/components/ScrapeStatusPanel";
import { SignboardBulkImport } from "@/components/SignboardBulkImport";
import { SignDataSourceBadge } from "@/components/SignDataSourceBadge";
import { SignboardUploadModal } from "@/components/SignboardUploadModal";
import { GoogleMapsLink } from "@/components/GoogleMapsLink";
import { formatYen } from "@/lib/format";
import {
  estimateStatusShortLabel,
  formatEstimateDamageSummary,
  isHazardTrapType,
  type ReportEstimateStatus,
} from "@/lib/report-ai-judgment";
import { DangerBadge } from "@/components/TrapBadge";
import { DANGER_META, TRAP_META } from "@/lib/traps";
import type { DangerLevel, TrapType } from "@/lib/types";

const TRAP_OPTIONS = [
  ["SPECIFIC_DAY_EXCLUDED", "特定日除外"],
  ["NO_REPEAT_CAP", "1回限り上限"],
  ["RESET_AT_MIDNIGHT", "当日24時リセット"],
  ["ROOM_LIMITED", "車室限定上限"],
  ["BAY_LIMITED_CAP", "車室限定上限"],
  ["OTHER_RESTRICTION", "その他の除外条件"],
  ["NONE", "上限が外れる注記は未検出"],
] as const;

type PendingReport = {
  id: string;
  parking_name: string;
  address: string | null;
  lat: number | null;
  lng: number | null;
  photo_url: string | null;
  damage_amount: number;
  trap_type: string;
  sign_notes: string;
  created_at: string;
  linked_parking_id?: string | null;
  ai_judgment?: {
    analyzed_at: string;
    is_hazard: boolean;
    trap_type: string;
    parking_name: string;
    sign_notes: string;
    estimated_damage: number;
    summary: string;
    estimate_status?: ReportEstimateStatus;
    unit_minutes?: number | null;
    unit_price_yen?: number | null;
    cap_yen?: number | null;
    expected_amount?: number | null;
    actual_amount?: number | null;
    estimate_note?: string;
    keyword_highlights?: string[];
  } | null;
  ai_judgment_label?: string | null;
};

type ListedParking = {
  id: string;
  name: string;
  address: string | null;
  latitude: number;
  longitude: number;
  trap_types: string[];
  danger_level: number | null;
  estimated_damage: number | null;
  created_at: string;
  is_active: boolean;
  /** parking-signboards バケット内のパス。未登録なら null。 */
  signboard_image_path: string | null;
  signboard_posted_label?: string | null;
  signboard_image_url: string | null;
  sign_data_source?: string | null;
  signboard_read_at?: string | null;
};

type SortKey = "name" | "danger_level" | "trap_types" | "estimated_damage" | "created_at";

type Filters = {
  q: string;
  danger: number[];
  trap: string;
  active: "" | "1" | "0";
  sign: "" | "1" | "0";
  damageMin: string;
  damageMax: string;
  from: string;
  to: string;
  sort: SortKey;
  dir: "asc" | "desc";
};

const EMPTY_FILTERS: Filters = {
  q: "",
  danger: [],
  trap: "",
  active: "",
  sign: "",
  damageMin: "",
  damageMax: "",
  from: "",
  to: "",
  sort: "created_at",
  dir: "desc",
};

const TRAP_FILTER_OPTIONS = [
  ["SPECIFIC_DAY_EXCLUDED", "特定日除外"],
  ["NO_REPEAT_CAP", "1回限り上限"],
  ["RESET_AT_MIDNIGHT", "当日24時リセット"],
  ["BAY_LIMITED_CAP", "車室限定上限"],
  ["OTHER_RESTRICTION", "その他の除外条件"],
  ["NONE", "注記なし"],
] as const;

function asDanger(value: number | null): DangerLevel {
  return value === 2 || value === 3 ? value : 1;
}

function isFiltered(filters: Filters): boolean {
  return Boolean(
    filters.q.trim() || filters.danger.length || filters.trap || filters.active || filters.sign || filters.damageMin || filters.damageMax || filters.from || filters.to,
  );
}

function toQuery(filters: Filters, offset: number): string {
  const params = new URLSearchParams({ tab: "parkings", offset: String(offset), sort: filters.sort, dir: filters.dir });
  if (filters.q.trim()) params.set("q", filters.q.trim());
  if (filters.danger.length) params.set("danger", filters.danger.join(","));
  if (filters.trap) params.set("trap", filters.trap);
  if (filters.active) params.set("active", filters.active);
  if (filters.sign) params.set("sign", filters.sign);
  if (filters.damageMin) params.set("damage_min", filters.damageMin);
  if (filters.damageMax) params.set("damage_max", filters.damageMax);
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  return params.toString();
}

function trapLabel(value: string): string {
  const known = TRAP_OPTIONS.find(([code]) => code === value);
  if (known) return known[1];
  if (value in TRAP_META) return TRAP_META[value as TrapType].name;
  return value;
}

function formatWhen(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function PendingCard({ report, onDone }: { report: PendingReport; onDone: (id: string) => void }) {
  const [name, setName] = useState(report.parking_name);
  const [notes, setNotes] = useState(report.sign_notes);
  const [trap, setTrap] = useState(report.trap_type || "NONE");
  const [damage, setDamage] = useState(String(report.damage_amount ?? 0));
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [lat, setLat] = useState<number | null>(typeof report.lat === "number" ? report.lat : null);
  const [lng, setLng] = useState<number | null>(typeof report.lng === "number" ? report.lng : null);
  const [showMap, setShowMap] = useState(false);
  const [reanalyzing, setReanalyzing] = useState(false);
  const [reanalysisNote, setReanalysisNote] = useState("");
  const [beforeReanalysis, setBeforeReanalysis] = useState<{ name: string; trap: string; damage: string; notes: string } | null>(null);
  const [aiLabel, setAiLabel] = useState(report.ai_judgment_label ?? "");
  const [aiHazard, setAiHazard] = useState(report.ai_judgment?.is_hazard ?? null);
  const [aiDetail, setAiDetail] = useState(report.ai_judgment?.estimate_note ?? "");
  const [aiJudgment, setAiJudgment] = useState(report.ai_judgment ?? null);
  const hasPoint = lat != null && lng != null;
  const moved = hasPoint && (lat !== report.lat || lng !== report.lng);
  const linkedId = report.linked_parking_id ?? null;
  const hazardInForm = isHazardTrapType(trap);
  const canAddToMap = linkedId != null || hazardInForm;

  function applyReadingToForm(reading: {
    parking_name: string;
    trap_type: string;
    sign_notes: string;
    estimated_damage: number;
    summary: string;
  }) {
    if (reading.parking_name && reading.parking_name !== "名称不明パーキング") setName(reading.parking_name);
    setTrap(reading.trap_type);
    setDamage(String(reading.estimated_damage));
    setNotes(reading.sign_notes || reading.summary || notes);
  }

  // 保存済み AI 判定があれば、承認用の入力欄へ反映する。
  useEffect(() => {
    const judgment = report.ai_judgment;
    if (!judgment) return;
    applyReadingToForm(judgment);
    setAiJudgment(judgment);
    setAiLabel(report.ai_judgment_label ?? "");
    setAiHazard(judgment.is_hazard);
    setAiDetail(judgment.estimate_note ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 初回表示時のみ
  }, [report.id]);

  // 写真を Gemini Vision で読み、地雷かどうかの AI 判定を保存して入力欄に反映する。
  async function reanalyze() {
    setReanalyzing(true);
    setError("");
    setReanalysisNote("");
    try {
      const response = await fetch("/api/admin/reanalyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ report_id: report.id }),
      });
      const body = (await response.json()) as {
        error?: string;
        reading?: { parking_name: string; trap_type: string; sign_notes: string; estimated_damage: number; summary: string };
        ai_judgment?: PendingReport["ai_judgment"];
        judgment_label?: string;
      };
      if (!response.ok || !body.reading) {
        setError(body.error ?? "AI判定できませんでした。");
        return;
      }
      const reading = body.reading;
      setBeforeReanalysis({ name, trap, damage, notes });
      applyReadingToForm(reading);
      setAiJudgment(body.ai_judgment ?? null);
      setAiLabel(body.judgment_label ?? "");
      setAiHazard(body.ai_judgment?.is_hazard ?? isHazardTrapType(reading.trap_type));
      setAiDetail(body.ai_judgment?.estimate_note ?? "");
      setReanalysisNote("看板を転記し、転記テキストから罠と差額を試算しました。写真と照合してから承認してください。");
    } catch {
      setError("再解析できませんでした。");
    } finally {
      setReanalyzing(false);
    }
  }

  function undoReanalysis() {
    if (!beforeReanalysis) return;
    setName(beforeReanalysis.name);
    setTrap(beforeReanalysis.trap);
    setDamage(beforeReanalysis.damage);
    setNotes(beforeReanalysis.notes);
    setBeforeReanalysis(null);
    setReanalysisNote("再解析の前の内容に戻しました。");
  }

  async function act(path: "approve" | "reject") {
    if (path === "approve" && !aiLabel) {
      setError("承認前に「AI判定を実行」してください。");
      return;
    }
    if (path === "approve" && !canAddToMap) {
      setError("AI・入力どちらも罠なしのため、地雷マップへの新規追加はできません。却下するか、トラップ種別を手で直してください。");
      return;
    }
    if (path === "approve" && hasPoint && !inJapan(lat as number, lng as number)) {
      setError("位置が日本国内ではありません。地図で直してください。");
      return;
    }
    setPending(true);
    setError("");
    const payload =
      path === "reject"
        ? { report_id: report.id }
        : {
            report_id: report.id,
            parking_name: name,
            address: report.address,
            lat,
            lng,
            photo_url: report.photo_url,
            trap_type: trap,
            damage_amount: Number(damage),
            sign_notes: notes,
          };
    try {
      const response = await fetch(`/api/admin/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(body.error ?? "処理できませんでした。");
        return;
      }
      onDone(report.id);
    } catch {
      setError("処理できませんでした。");
    } finally {
      setPending(false);
    }
  }

  return (
    <article className="rounded-3xl border border-line bg-panel p-4">
      {report.photo_url ? (
        <a href={report.photo_url} target="_blank" rel="noreferrer">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={report.photo_url} alt="" className="max-h-56 w-full rounded-2xl border border-line object-contain" />
        </a>
      ) : (
        <p className="text-sm text-muted">写真は保存されていません。</p>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted">{formatWhen(report.created_at)}</p>
        <div className="flex flex-wrap items-center gap-2">
          {beforeReanalysis ? (
            <button type="button" onClick={undoReanalysis} className="rounded-full border border-line px-3 py-1 text-xs font-bold">
              AI判定の前に戻す
            </button>
          ) : null}
          <button
            type="button"
            disabled={reanalyzing || !report.photo_url}
            onClick={() => void reanalyze()}
            className="rounded-full border border-hazard px-3 py-1 text-xs font-bold text-hazard disabled:opacity-50"
          >
            {reanalyzing ? "判定中…" : "AI判定を実行"}
          </button>
        </div>
      </div>
      <p className="mt-1 text-right text-[11px] text-muted">AI判定は押したときだけ Gemini 課金されます</p>
      {aiLabel ? (
        <div
          className={`mt-3 rounded-xl border px-3 py-2 text-sm leading-relaxed ${
            aiHazard ? "border-hazard/50 bg-hazard/10" : "border-line bg-asphalt/40"
          }`}
        >
          <p className="font-bold">AI判定（転記＋試算）</p>
          <p className="mt-1">{aiLabel}</p>
          {aiJudgment?.estimate_status ? (
            <p className="mt-2 text-xs font-bold text-foreground">
              {formatEstimateDamageSummary({
                estimate_status: aiJudgment.estimate_status,
                estimated_damage: aiJudgment.estimated_damage,
                expected_amount: aiJudgment.expected_amount ?? null,
                actual_amount: aiJudgment.actual_amount ?? null,
              })}
              <span className="ml-2 rounded-full border border-line px-2 py-0.5 text-[10px] font-normal text-muted">
                {estimateStatusShortLabel(aiJudgment.estimate_status)}
              </span>
            </p>
          ) : null}
          {aiJudgment?.unit_minutes && aiJudgment.unit_price_yen && aiJudgment.cap_yen ? (
            <p className="mt-1 text-xs text-muted">
              試算に使った料金: {aiJudgment.unit_minutes}分{formatYen(aiJudgment.unit_price_yen)}／最大
              {formatYen(aiJudgment.cap_yen)}
            </p>
          ) : aiJudgment?.unit_minutes && aiJudgment.unit_price_yen ? (
            <p className="mt-1 text-xs text-amber-200/90">
              転記から拾えた料金（試算未使用）: {aiJudgment.unit_minutes}分{formatYen(aiJudgment.unit_price_yen)}
              {aiJudgment.cap_yen != null ? `／最大${formatYen(aiJudgment.cap_yen)}` : "（最大料金は未確定）"}
            </p>
          ) : null}
          {aiJudgment?.expected_amount != null && aiJudgment.actual_amount != null ? (
            <p className="mt-1 text-xs text-muted">
              試算内訳: 素朴想定 {formatYen(aiJudgment.expected_amount)} → 注記込み {formatYen(aiJudgment.actual_amount)}
            </p>
          ) : null}
          {Number(damage) > 0 && aiJudgment?.estimate_status !== "simulated_positive" ? (
            <p className="mt-1 text-xs text-muted">フォームの被害額 {formatYen(Number(damage))}</p>
          ) : null}
          {aiDetail ? <p className="mt-2 text-xs leading-relaxed text-muted">{aiDetail}</p> : null}
          {aiJudgment?.sign_notes ? (
            <p className="mt-2 text-[11px] leading-relaxed text-muted/80">
              転記: {aiJudgment.sign_notes.slice(0, 280)}
              {aiJudgment.sign_notes.length > 280 ? "…" : ""}
            </p>
          ) : null}
          <p className="mt-2 text-xs text-muted">
            {linkedId
              ? "承認すると登録済み地点の看板データを更新します。"
              : aiHazard
                ? "承認すると地雷マップ（公開地図）に新しい地点として載ります。"
                : "地点の紐づけがない非地雷報告は、マップへの新規追加はできません。"}
          </p>
        </div>
      ) : (
        <p className="mt-2 text-xs text-amber-200">AI判定がまだありません。写真がある報告は、承認前に「AI判定を実行」してください。</p>
      )}
      {linkedId ? (
        <p className="mt-2 rounded-xl border border-emerald-600/40 bg-emerald-950/30 px-3 py-2 text-xs leading-relaxed">
          地図の登録済み駐車場（ID: {linkedId.slice(0, 8)}…）に紐づいています。承認すると看板画像の保存と料金・注記の更新を行います（新規地点は作りません）。
          <Link href={`/parking/${linkedId}`} className="ml-1 font-bold text-hazard underline">
            駐車場ページ
          </Link>
        </p>
      ) : (
        <p className="mt-2 text-xs text-muted">地点の紐づけがない報告です。承認すると地図に新しい駐車場として追加します。</p>
      )}
      {reanalysisNote ? <p className="mt-2 text-xs leading-relaxed text-muted">{reanalysisNote}</p> : null}
      <label className="mt-3 block text-sm">
        駐車場名
        <input value={name} onChange={(event) => setName(event.target.value)} className="mt-1 w-full rounded-xl border border-line bg-asphalt px-3 py-2" />
      </label>
      <label className="mt-3 block text-sm">
        トラップ種別
        <select value={trap} onChange={(event) => setTrap(event.target.value)} className="mt-1 w-full rounded-xl border border-line bg-asphalt px-3 py-2">
          {TRAP_OPTIONS.map(([code, label]) => (
            <option key={code} value={code}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="mt-3 block text-sm">
        想定差額（円）
        <input
          type="number"
          min={0}
          value={damage}
          onChange={(event) => setDamage(event.target.value)}
          className="mt-1 w-full rounded-xl border border-line bg-asphalt px-3 py-2"
        />
      </label>
      <label className="mt-3 block text-sm">
        看板注記
        <textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={4} className="mt-1 w-full rounded-xl border border-line bg-asphalt px-3 py-2" />
      </label>
      <div className="mt-3">
        <p className="text-sm">報告された位置</p>
        {showMap ? (
          <div className="mt-1">
            <MiniMapPicker
              lat={lat}
              lng={lng}
              onChange={(nextLat, nextLng) => {
                setLat(Number(nextLat.toFixed(6)));
                setLng(Number(nextLng.toFixed(6)));
              }}
            />
          </div>
        ) : (
          // 地図は開いたカードだけ作る（承認待ちが多くても、ブラウザの地図の数に上限があるため）。
          <div className="mt-1 flex flex-wrap items-center gap-3 text-sm">
            <span className="text-xs tabular-nums text-muted">
              {hasPoint ? `${(lat as number).toFixed(6)}, ${(lng as number).toFixed(6)}` : "座標はありません。"}
            </span>
            <button
              type="button"
              onClick={() => setShowMap(true)}
              className="rounded-full border border-line px-3 py-1 text-xs font-bold"
            >
              地図で位置を確認・調整
            </button>
          </div>
        )}
        <p className="mt-2 flex flex-wrap items-center gap-3 text-xs">
          {hasPoint ? (
            <a
              className="text-hazard"
              href={`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`}
              target="_blank"
              rel="noreferrer"
            >
              Googleマップで位置確認
            </a>
          ) : null}
          {moved ? (
            <button
              type="button"
              onClick={() => {
                setLat(typeof report.lat === "number" ? report.lat : null);
                setLng(typeof report.lng === "number" ? report.lng : null);
              }}
              className="font-bold text-muted underline"
            >
              報告時の位置に戻す
            </button>
          ) : null}
        </p>
      </div>
      {error ? <p className="mt-3 text-sm text-blast">{error}</p> : null}
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={pending || (linkedId == null && !hazardInForm)}
          onClick={() => void act("approve")}
          className="rounded-full bg-emerald-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
        >
          {linkedId ? "承認して駐車場を更新" : "承認して地雷マップに公開"}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => void act("reject")}
          className="rounded-full bg-zinc-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
        >
          却下
        </button>
      </div>
    </article>
  );
}

export function AdminDashboard() {
  const [tab, setTab] = useState<"pending" | "parkings" | "removals" | "scrape" | "sign" | "gemini">("parkings");
  const [removalCount, setRemovalCount] = useState<number | null>(null);
  // false のときは supabase/migrations/add_admin_enhancements.sql が未実行（is_active 列が無い）。
  const [activeColumn, setActiveColumn] = useState(true);
  // false のときは supabase/migrations/add_signboard_image.sql が未実行（signboard_image_path 列が無い）。
  const [signColumn, setSignColumn] = useState(true);
  const [sourceColumn, setSourceColumn] = useState(true);
  const [uploadTarget, setUploadTarget] = useState<ListedParking | null>(null);
  const [coverage, setCoverage] = useState<{ total: number; withImage: number; imageOcrBacked: number } | null>(null);
  const [reports, setReports] = useState<PendingReport[] | null>(null);
  const [parkings, setParkings] = useState<ListedParking[] | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [matched, setMatched] = useState<number | null>(null);
  const [applied, setApplied] = useState<Filters>(EMPTY_FILTERS);
  const [nextOffset, setNextOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");

  async function loadPending() {
    setError("");
    const response = await fetch("/api/admin?tab=pending");
    const body = (await response.json()) as { reports?: PendingReport[]; error?: string };
    if (!response.ok || !body.reports) {
      setError(body.error ?? "承認待ちを読めませんでした。");
      setReports([]);
      return;
    }
    setReports(body.reports);
  }

  async function loadParkings(next: Filters = filters, offset = 0) {
    setError("");
    const response = await fetch(`/api/admin?${toQuery(next, offset)}`);
    const body = (await response.json()) as {
      parkings?: ListedParking[];
      total?: number;
      matched?: number;
      next_offset?: number;
      has_more?: boolean;
      active_column?: boolean;
      sign_column?: boolean;
      coverage?: { total: number; with_image: number; image_ocr_backed?: number } | null;
      source_column?: boolean;
      error?: string;
    };
    if (body.coverage) {
      setCoverage({
        total: body.coverage.total,
        withImage: body.coverage.with_image,
        imageOcrBacked: typeof body.coverage.image_ocr_backed === "number" ? body.coverage.image_ocr_backed : 0,
      });
    }
    if (body.active_column === false) setActiveColumn(false);
    if (body.sign_column === false) setSignColumn(false);
    if (body.source_column === false) setSourceColumn(false);
    if (!response.ok || !body.parkings) {
      setError(body.error ?? "駐車場一覧を読めませんでした。");
      if (offset === 0) setParkings([]);
      return;
    }
    const incoming = body.parkings;
    setParkings((current) => {
      if (offset === 0) return incoming;
      const known = new Set((current ?? []).map((item) => item.id));
      return [...(current ?? []), ...incoming.filter((item) => !known.has(item.id))];
    });
    setTotal(typeof body.total === "number" ? body.total : incoming.length);
    setMatched(typeof body.matched === "number" ? body.matched : incoming.length);
    setNextOffset(typeof body.next_offset === "number" ? body.next_offset : offset + incoming.length);
    setHasMore(body.has_more === true);
    setApplied(next);
  }

  // 絞り込みや並び替えを変えたら、先頭から読み直す。
  function applyFilters(next: Filters) {
    setFilters(next);
    setError("");
    void loadParkings(next).catch(() => setError("駐車場一覧を読めませんでした。"));
  }

  function sortBy(key: SortKey) {
    const dir = filters.sort === key ? (filters.dir === "asc" ? "desc" : "asc") : key === "name" ? "asc" : "desc";
    applyFilters({ ...filters, sort: key, dir });
  }

  function toggleDanger(level: number) {
    const danger = filters.danger.includes(level) ? filters.danger.filter((item) => item !== level) : [...filters.danger, level].sort();
    applyFilters({ ...filters, danger });
  }

  async function loadMore() {
    setLoadingMore(true);
    try {
      await loadParkings(applied, nextOffset);
    } catch {
      setError("続きを読めませんでした。");
    } finally {
      setLoadingMore(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await loadPending();
      } catch {
        if (!cancelled) {
          setError("承認待ちを読めませんでした。");
          setReports([]);
        }
      }
      try {
        await loadParkings(EMPTY_FILTERS);
      } catch {
        if (!cancelled) setParkings([]);
      }
      // 削除申請の未対応件数。SQL 未実行などで読めなくても、タブの外には出さない。
      try {
        const response = await fetch("/api/admin?tab=removals&count=1");
        const body = (await response.json()) as { pending_count?: number };
        if (!cancelled && response.ok && typeof body.pending_count === "number") setRemovalCount(body.pending_count);
      } catch {
        // 件数が出ないだけ。
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 地図に出す／出さない（行は消さない）。
  async function toggleActive(parking: ListedParking) {
    const next = !parking.is_active;
    if (!next && !window.confirm(`「${parking.name}」を地図から非公開にします。よろしいですか？\n（データは消さず、あとで再公開できます）`)) return;
    setBusyId(parking.id);
    setError("");
    try {
      const response = await fetch("/api/admin/visibility", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ parking_id: parking.id, is_active: next }),
      });
      const body = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(body.error ?? "公開状態を変更できませんでした。");
        return;
      }
      // 公開状態で絞っているときは、条件に合わなくなった行を外す。
      setParkings((current) =>
        (current ?? []).flatMap((item) => {
          if (item.id !== parking.id) return [item];
          if ((applied.active === "1" && !next) || (applied.active === "0" && next)) return [];
          return [{ ...item, is_active: next }];
        }),
      );
    } catch {
      setError("公開状態を変更できませんでした。");
    } finally {
      setBusyId("");
    }
  }

  // 看板画像の保存後、画面を読み直さずに行へ反映する。
  function applySignboard(parkingId: string, saved: { signboard_image_path: string; signboard_image_url: string | null }) {
    // 画像がなかった駐車場に付いたときだけ「画像あり」が1件増える（差し替えは件数が変わらない）。
    const hadImage = (parkings ?? []).find((item) => item.id === parkingId)?.signboard_image_path != null;
    if (!hadImage) {
      setCoverage((current) =>
        current ? { ...current, withImage: Math.min(current.total, current.withImage + 1) } : current,
      );
    }
    setParkings((current) =>
      (current ?? []).flatMap((item) => {
        if (item.id !== parkingId) return [item];
        // 「画像なし」で絞っているときは、画像が付いた行を外す。
        if (applied.sign === "0") return [];
        return [{ ...item, ...saved, signboard_posted_label: null }];
      }),
    );
  }

  async function removeParking(id: string) {
    if (!window.confirm("この駐車場を地図から取り下げます。よろしいですか？")) return;
    setBusyId(id);
    setError("");
    try {
      const response = await fetch("/api/admin/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ parking_id: id }),
      });
      const body = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(body.error ?? "取り下げできませんでした。");
        return;
      }
      const removed = (parkings ?? []).find((item) => item.id === id);
      const removedHadImage = removed?.signboard_image_path != null;
      const removedImageOcr =
        removed?.sign_data_source === "signboard_image" ||
        Boolean(removed?.signboard_read_at && removed?.signboard_image_path);
      setCoverage((current) =>
        current
          ? {
              total: Math.max(0, current.total - 1),
              withImage: Math.max(0, current.withImage - (removedHadImage ? 1 : 0)),
              imageOcrBacked: Math.max(0, current.imageOcrBacked - (removedImageOcr ? 1 : 0)),
            }
          : current,
      );
      setParkings((current) => (current ?? []).filter((item) => item.id !== id));
      setTotal((current) => (current == null ? current : Math.max(0, current - 1)));
      setMatched((current) => (current == null ? current : Math.max(0, current - 1)));
      setNextOffset((current) => Math.max(0, current - 1));
    } catch {
      setError("取り下げできませんでした。");
    } finally {
      setBusyId("");
    }
  }

  const pendingCount = reports?.length ?? 0;

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-bold tracking-[0.2em] text-hazard">管理</p>
          <h1 className="mt-2 font-display text-4xl">バクパク 管理ダッシュボード</h1>
        </div>
      </header>
      <AdminGeminiCostBanner onOpenDetail={() => setTab("gemini")} />
      <div className="mt-6 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setTab("parkings")}
          className={`rounded-full px-4 py-2 text-sm font-bold ${tab === "parkings" ? "bg-hazard text-ink" : "border border-line"}`}
        >
          登録済みパーキング管理 ({total ?? "…"})
        </button>
        <button
          type="button"
          onClick={() => setTab("pending")}
          className={`rounded-full px-4 py-2 text-sm font-bold ${tab === "pending" ? "bg-hazard text-ink" : "border border-line"}`}
        >
          承認待ち報告 ({pendingCount})
        </button>
        <button
          type="button"
          onClick={() => setTab("removals")}
          className={`rounded-full px-4 py-2 text-sm font-bold ${tab === "removals" ? "bg-hazard text-ink" : "border border-line"}`}
        >
          削除申請 ({removalCount ?? "…"})
        </button>
        <button
          type="button"
          onClick={() => setTab("scrape")}
          className={`rounded-full px-4 py-2 text-sm font-bold ${tab === "scrape" ? "bg-hazard text-ink" : "border border-line"}`}
        >
          巡回ステータス
        </button>
        <button
          type="button"
          onClick={() => setTab("gemini")}
          className={`rounded-full px-4 py-2 text-sm font-bold ${tab === "gemini" ? "bg-hazard text-ink" : "border border-line"}`}
        >
          Gemini / コスト
        </button>
        <button
          type="button"
          onClick={() => setTab("sign")}
          className={`rounded-full px-4 py-2 text-sm font-bold ${tab === "sign" ? "bg-hazard text-ink" : "border border-line"}`}
        >
          看板の直接修正
        </button>
      </div>
      {error ? <p className="mt-4 text-sm text-blast">{error}</p> : null}
      {tab === "pending" ? (
        <section className="mt-6">
          {reports === null ? <p className="text-sm text-muted">読み込んでいます…</p> : null}
          {reports !== null && reports.length === 0 ? <p className="text-sm text-muted">承認待ちの報告はありません。</p> : null}
          <div className="grid gap-4 lg:grid-cols-2">
            {(reports ?? []).map((report) => (
              <PendingCard key={report.id} report={report} onDone={(id) => setReports((current) => (current ?? []).filter((item) => item.id !== id))} />
            ))}
          </div>
        </section>
      ) : null}
      {tab === "parkings" ? (
        <section className="mt-6">
          <div className="mb-4">
            <CoverageSummaryBanner
              coverage={coverage}
              unavailable={!signColumn}
              onShowMissing={() => applyFilters({ ...filters, sign: "0" })}
            />
          </div>
          {signColumn ? (
            <div className="mb-4">
              <SignboardBulkImport onFinished={() => void loadParkings(applied).catch(() => undefined)} />
            </div>
          ) : null}
          {!sourceColumn ? (
            <p className="mb-4 rounded-2xl border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
              試算根拠の表示には supabase/migrations/add_sign_data_source.sql を SQL Editor で実行してください。
            </p>
          ) : null}
          <form
            className="space-y-3 rounded-3xl border border-line bg-panel p-4"
            onSubmit={(event) => {
              event.preventDefault();
              applyFilters(filters);
            }}
          >
            <div className="flex gap-2">
              <input
                value={filters.q}
                onChange={(event) => setFilters({ ...filters, q: event.target.value })}
                placeholder="駐車場名で検索"
                className="w-full rounded-xl border border-line bg-asphalt px-3 py-2"
              />
              <button type="submit" className="shrink-0 rounded-full bg-hazard px-4 py-2 text-sm font-bold text-ink">
                絞り込む
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted">警戒度</span>
              {([1, 2, 3] as DangerLevel[]).map((level) => {
                const active = filters.danger.includes(level);
                return (
                  <button
                    key={level}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleDanger(level)}
                    className={`rounded-full px-3 py-1 font-bold ${active ? "bg-hazard text-ink" : "border border-line"}`}
                  >
                    {DANGER_META[level].label}
                  </button>
                );
              })}
              <label className="ml-2 flex items-center gap-2">
                <span className="text-muted">注記</span>
                <select
                  value={filters.trap}
                  onChange={(event) => applyFilters({ ...filters, trap: event.target.value })}
                  className="rounded-xl border border-line bg-asphalt px-3 py-1.5"
                >
                  <option value="">すべて</option>
                  {TRAP_FILTER_OPTIONS.map(([code, label]) => (
                    <option key={code} value={code}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {activeColumn ? (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-muted">公開状態</span>
                {(
                  [
                    ["", "すべて"],
                    ["1", "公開中"],
                    ["0", "非公開"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={filters.active === value}
                    onClick={() => applyFilters({ ...filters, active: value })}
                    className={`rounded-full px-3 py-1 font-bold ${filters.active === value ? "bg-hazard text-ink" : "border border-line"}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-xs leading-relaxed text-muted">
                公開／非公開の切り替えには、supabase/migrations/add_admin_enhancements.sql の実行が必要です。
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <label className="flex items-center gap-2">
                <span className="text-muted">看板画像</span>
                <select
                  value={filters.sign}
                  disabled={!signColumn}
                  onChange={(event) => applyFilters({ ...filters, sign: event.target.value as Filters["sign"] })}
                  className="rounded-xl border border-line bg-asphalt px-3 py-1.5 disabled:opacity-50"
                >
                  <option value="">すべて</option>
                  <option value="1">画像あり</option>
                  <option value="0">画像なし</option>
                </select>
              </label>
              {!signColumn ? (
                <span className="text-xs text-muted">
                  看板画像の登録には、supabase/migrations/add_signboard_image.sql の実行が必要です。
                </span>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted">想定差額</span>
              <input
                type="number"
                min={0}
                inputMode="numeric"
                value={filters.damageMin}
                onChange={(event) => setFilters({ ...filters, damageMin: event.target.value })}
                placeholder="下限(円)"
                className="w-28 rounded-xl border border-line bg-asphalt px-3 py-1.5"
              />
              <span className="text-muted">〜</span>
              <input
                type="number"
                min={0}
                inputMode="numeric"
                value={filters.damageMax}
                onChange={(event) => setFilters({ ...filters, damageMax: event.target.value })}
                placeholder="上限(円)"
                className="w-28 rounded-xl border border-line bg-asphalt px-3 py-1.5"
              />
              <span className="ml-2 text-muted">登録日</span>
              <input
                type="date"
                value={filters.from}
                onChange={(event) => setFilters({ ...filters, from: event.target.value })}
                className="rounded-xl border border-line bg-asphalt px-3 py-1.5"
              />
              <span className="text-muted">〜</span>
              <input
                type="date"
                value={filters.to}
                onChange={(event) => setFilters({ ...filters, to: event.target.value })}
                className="rounded-xl border border-line bg-asphalt px-3 py-1.5"
              />
              <button
                type="button"
                onClick={() => applyFilters({ ...EMPTY_FILTERS, sort: filters.sort, dir: filters.dir })}
                className="ml-auto rounded-full border border-line px-3 py-1 font-bold"
              >
                条件をクリア
              </button>
            </div>
          </form>
          <p className="mt-4 text-sm">
            <span className="font-bold">登録 {total ?? "…"} 件</span>
            <span className="ml-2 text-muted">
              {isFiltered(applied) ? `条件に一致 ${matched ?? 0} 件、` : ""}
              {hasMore ? `${parkings?.length ?? 0} 件を表示中` : `${parkings?.length ?? 0} 件をすべて表示`}
            </span>
          </p>
          <div className="mt-2 overflow-x-auto rounded-3xl border border-line">
            {/* 列幅を固定し、見出しと各行の左右位置・折り返しをそろえる。 */}
            <table className="w-full min-w-[1480px] table-fixed text-left text-sm">
              <colgroup>
                <col />
                <col className="w-36" />
                <col className="w-40" />
                <col className="w-28" />
                <col className="w-44" />
                <col className="w-36" />
                <col className="w-40" />
                <col className="w-44" />
                <col className="w-52" />
              </colgroup>
              <thead className="border-b border-line text-muted">
                <tr>
                  {(
                    [
                      ["name", "駐車場名", "text-left"],
                      ["danger_level", "警戒度", "text-left"],
                      ["trap_types", "タイプ", "text-left"],
                      ["estimated_damage", "被害額", "text-right"],
                      ["created_at", "登録日", "text-left"],
                    ] as const
                  ).map(([key, label, align]) => (
                    <th
                      key={key}
                      aria-sort={applied.sort === key ? (applied.dir === "asc" ? "ascending" : "descending") : "none"}
                      className={`px-4 py-3 align-middle font-normal ${align}`}
                    >
                      <button
                        type="button"
                        onClick={() => sortBy(key)}
                        className={`whitespace-nowrap font-bold ${applied.sort === key ? "text-hazard" : ""}`}
                      >
                        {label}
                        {applied.sort === key ? (applied.dir === "asc" ? " ▲" : " ▼") : " ↕"}
                      </button>
                    </th>
                  ))}
                  <th className="px-4 py-3 align-middle font-bold">試算根拠</th>
                  <th className="px-4 py-3 align-middle font-bold">看板画像</th>
                  <th className="px-4 py-3 align-middle font-bold">公開</th>
                  <th className="px-4 py-3 align-middle font-normal" />
                </tr>
              </thead>
              <tbody>
                {parkings !== null && parkings.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-6 text-center text-muted">
                      条件に合う駐車場はありません。
                    </td>
                  </tr>
                ) : null}
                {(parkings ?? []).map((parking) => (
                  <tr key={parking.id} className={`border-b border-line last:border-0 ${parking.is_active ? "" : "opacity-60"}`}>
                    <td className="break-words px-4 py-3 align-middle">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                        <Link
                          href={`/parking/${parking.id}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline decoration-line underline-offset-4 hover:text-hazard"
                          title={parking.is_active ? "詳細ページを別タブで開く" : "非公開のため、管理者の確認用として別タブで開く"}
                        >
                          {parking.name}
                          <span className="sr-only">（別タブで開く）</span>
                        </Link>
                        <GoogleMapsLink
                          lat={parking.latitude}
                          lng={parking.longitude}
                          name={parking.name}
                          address={parking.address}
                        />
                        {parking.is_active ? null : (
                          <span className="whitespace-nowrap text-xs text-muted">（確認用）</span>
                        )}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 align-middle">
                      <DangerBadge level={asDanger(parking.danger_level)} />
                    </td>
                    <td className="break-words px-4 py-3 align-middle">{(parking.trap_types ?? []).map(trapLabel).join("、") || "なし"}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right align-middle tabular-nums">
                      {parking.estimated_damage != null ? formatYen(parking.estimated_damage) : "なし"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 align-middle tabular-nums">{formatWhen(parking.created_at)}</td>
                    <td className="px-4 py-3 align-middle">
                      {sourceColumn ? (
                        <SignDataSourceBadge
                          sign_data_source={parking.sign_data_source}
                          signboard_image_path={parking.signboard_image_path}
                          signboard_read_at={parking.signboard_read_at}
                        />
                      ) : (
                        <span className="text-xs text-muted">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 align-middle">
                      <div className="flex flex-col items-start gap-1.5">
                        {parking.signboard_image_path ? (
                          <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">画像あり</span>
                        ) : (
                          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-800">画像なし</span>
                        )}
                        {parking.signboard_posted_label ? (
                          <span className="whitespace-nowrap text-xs text-muted">投稿 {parking.signboard_posted_label}</span>
                        ) : null}
                        <div className="flex items-center gap-2">
                          {signColumn ? (
                            <button
                              type="button"
                              onClick={() => setUploadTarget(parking)}
                              className="whitespace-nowrap rounded-full border border-line px-2.5 py-0.5 text-xs font-bold"
                            >
                              {parking.signboard_image_path ? "画像変更" : "画像追加"}
                            </button>
                          ) : null}
                          {parking.signboard_image_url ? (
                            <a
                              href={parking.signboard_image_url}
                              target="_blank"
                              rel="noreferrer"
                              className="whitespace-nowrap text-xs underline"
                            >
                              表示
                            </a>
                          ) : null}
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 align-middle">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${parking.is_active ? "bg-emerald-600 text-white" : "bg-zinc-600 text-white"}`}
                      >
                        {parking.is_active ? "公開中" : "非公開"}
                      </span>
                      {activeColumn ? (
                        <button
                          type="button"
                          disabled={busyId === parking.id}
                          onClick={() => void toggleActive(parking)}
                          className="ml-2 rounded-full border border-line px-2.5 py-0.5 text-xs font-bold disabled:opacity-50"
                        >
                          {parking.is_active ? "非公開" : "再公開"}
                        </button>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-right align-middle">
                      <button
                        type="button"
                        disabled={busyId === parking.id}
                        onClick={() => void removeParking(parking.id)}
                        className="whitespace-nowrap rounded-full border border-line px-3 py-1 font-bold disabled:opacity-50"
                      >
                        削除（掲載取り下げ）
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {hasMore ? (
            <div className="mt-4 text-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void loadMore()}
                className="rounded-full border border-line px-5 py-2 text-sm font-bold disabled:opacity-50"
              >
                {loadingMore ? "読み込んでいます…" : "さらに50件表示"}
              </button>
            </div>
          ) : null}
        </section>
      ) : null}
      {uploadTarget ? (
        <SignboardUploadModal
          key={uploadTarget.id}
          parkingId={uploadTarget.id}
          parkingName={uploadTarget.name}
          currentImageUrl={uploadTarget.signboard_image_url}
          onClose={() => setUploadTarget(null)}
          onSaved={applySignboard}
        />
      ) : null}
      {tab === "removals" ? (
        <div className="mt-6">
          <RemovalRequests onPendingCount={setRemovalCount} />
        </div>
      ) : null}
      {tab === "scrape" ? (
        <div className="mt-6 space-y-6">
          <HazardStatusPanel />
          <ScrapeStatusPanel />
        </div>
      ) : null}
      {tab === "gemini" ? (
        <div className="mt-6">
          <GeminiUsagePanel />
        </div>
      ) : null}
      {tab === "sign" ? (
        <div className="mt-6 space-y-8">
          <AdminSignDesk onSignboardSaved={() => void loadParkings(applied).catch(() => undefined)} />
        </div>
      ) : null}
    </div>
  );
}
