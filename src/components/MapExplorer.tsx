"use client";

import { LocateFixed, Search, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { CautionCallout } from "@/components/CautionCallout";
import { GoogleMapsLink } from "@/components/GoogleMapsLink";
import { DamageAmount } from "@/components/DamageAmount";
import { ReviewQuote } from "@/components/ReviewQuote";
import { MapCanvas } from "@/components/MapCanvas";
import { DangerBadge, TrapBadge } from "@/components/TrapBadge";
import { PublicEstimateSourceNote } from "@/components/SignDataSourceBadge";
import { readCautionAmounts } from "@/lib/caution-amounts";
import { hasBillableDamage, missingDamageNote } from "@/lib/damage-note";
import { filterParkings, firstParkingMatch } from "@/lib/filter-parkings";
import { formatDistance } from "@/lib/format";
import { densestArea, type AreaFrame } from "@/lib/geo";
import type { DangerLevel, Parking, TrapType } from "@/lib/types";
import { DANGER_META, TRAP_META } from "@/lib/traps";
import { TRAP_TYPES } from "@/lib/types";

const TOKYO_STATION = { lat: 35.681236, lng: 139.767125 };
const HOME_LABEL = "地点が集中している地域";
const DEFAULT_RADIUS = 8000;
const LOCATION_KEY = "bakupaku:map-origin";
// 地点が届く前に地図を出すときの初期表示（東京駅まわり）。
const DEFAULT_VIEW: AreaFrame = {
  lat: TOKYO_STATION.lat,
  lng: TOKYO_STATION.lng,
  bounds: { west: 139.65, south: 35.6, east: 139.88, north: 35.76 },
};

function pointView(lat: number, lng: number): AreaFrame {
  const pad = 0.02;
  return { lat, lng, bounds: { west: lng - pad, south: lat - pad, east: lng + pad, north: lat + pad } };
}

function readCachedOrigin(): { lat: number; lng: number } | null {
  try {
    const raw = window.localStorage.getItem(LOCATION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { lat?: unknown; lng?: unknown };
    if (typeof parsed.lat !== "number" || typeof parsed.lng !== "number") return null;
    if (!Number.isFinite(parsed.lat) || !Number.isFinite(parsed.lng)) return null;
    return { lat: parsed.lat, lng: parsed.lng };
  } catch {
    return null;
  }
}

function writeCachedOrigin(lat: number, lng: number) {
  try {
    window.localStorage.setItem(LOCATION_KEY, JSON.stringify({ lat, lng }));
  } catch {
    // 保存できなくても地図は動かす。
  }
}

type CameraFocus = {
  lat: number;
  lng: number;
  zoom?: number;
  bounds?: AreaFrame["bounds"];
  token: number;
};

type ParkingListResponse = { parkings?: Parking[]; error?: string; source?: "seed" | "supabase" };

function listOrigin(): { lat: number; lng: number } {
  return readCachedOrigin() ?? { lat: TOKYO_STATION.lat, lng: TOKYO_STATION.lng };
}

function parkingListUrl(options: { lat?: number; lng?: number; radius?: number; all?: boolean } = {}): string {
  const params = new URLSearchParams();
  if (options.all) return "/api/parkings";
  const origin = options.lat != null && options.lng != null ? { lat: options.lat, lng: options.lng } : listOrigin();
  params.set("lat", String(origin.lat));
  params.set("lng", String(origin.lng));
  params.set("radius", String(options.radius ?? DEFAULT_RADIUS));
  return `/api/parkings?${params.toString()}`;
}

async function mergeParkingFromUrl(
  parkings: Parking[],
  parkingId: string | null,
): Promise<Parking[]> {
  if (!parkingId || parkings.some((parking) => parking.id === parkingId)) return parkings;
  try {
    const response = await fetch(`/api/parkings/${encodeURIComponent(parkingId)}`);
    const body = (await response.json()) as { parking?: Parking };
    if (response.ok && body.parking) return [body.parking, ...parkings];
  } catch {
    // 共有リンク用の1件だけ。失敗しても近傍の一覧はそのまま使う。
  }
  return parkings;
}

function SearchField({
  query,
  compact,
  onQueryChange,
}: {
  query: string;
  compact?: boolean;
  onQueryChange: (value: string) => void;
}) {
  return (
    <form
      className={`flex min-w-0 flex-1 items-center gap-2 rounded-full border border-line bg-asphalt px-3 ${
        compact ? "py-1.5" : "min-w-[10rem] py-2"
      }`}
      onSubmit={(event) => {
        event.preventDefault();
        const input = event.currentTarget.querySelector("input");
        input?.blur();
      }}
    >
      <Search size={16} aria-hidden="true" />
      <input
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.key !== "Enter") return;
          event.preventDefault();
          event.currentTarget.blur();
        }}
        placeholder="地名・地点名"
        className="w-full min-w-0 bg-transparent text-sm outline-none [&::-webkit-search-cancel-button]:hidden"
        aria-label="地点を検索"
      />
      {query ? (
        <button
          type="button"
          onClick={() => onQueryChange("")}
          className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted active:bg-panel"
          aria-label="検索を消す"
        >
          <X size={16} />
        </button>
      ) : null}
    </form>
  );
}

export function MapExplorer() {
  const [base, setBase] = useState<Parking[]>([]);
  const [source, setSource] = useState<"seed" | "supabase" | null>(null);
  const [danger, setDanger] = useState<DangerLevel[]>([]);
  const [traps, setTraps] = useState<TrapType[]>([]);
  const [query, setQuery] = useState("");
  const [radius, setRadius] = useState(DEFAULT_RADIUS);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [originLabel, setOriginLabel] = useState<string | null>(null);
  const [focus, setFocus] = useState<CameraFocus | null>(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [locating, setLocating] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [startView, setStartView] = useState<AreaFrame>(DEFAULT_VIEW);
  const [headerSearch, setHeaderSearch] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setHeaderSearch(document.getElementById("header-search"));
  }, []);

  useEffect(() => {
    const cached = readCachedOrigin();
    if (cached) {
      setStartView(pointView(cached.lat, cached.lng));
      setOriginLabel("現在地");
      setFocus({ lat: cached.lat, lng: cached.lng, zoom: 14, token: 1 });
    }
    setMapReady(true);
  }, []);

  useEffect(() => {
    const parkingId = new URLSearchParams(window.location.search).get("parking");
    let cancelled = false;

    async function loadParkings() {
      try {
        const response = await fetch(parkingListUrl());
        const body = (await response.json()) as ParkingListResponse;
        if (cancelled) return;
        if (!response.ok || !body.parkings || !body.source) {
          setMessage(body.error ?? "地点一覧を取得できませんでした。");
          return;
        }
        const parkings = await mergeParkingFromUrl(body.parkings, parkingId);
        if (cancelled) return;
        setBase(parkings);
        setSource(body.source);
        const focused = parkingId ? parkings.find((parking) => parking.id === parkingId) : undefined;
        if (focused) {
          setSelectedId(focused.id);
          setOriginLabel("指定した地点");
          setFocus({ lat: focused.latitude, lng: focused.longitude, zoom: 14, token: 1 });
        }
      } catch {
        if (!cancelled) setMessage("地点一覧を取得できませんでした。");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadParkings();
    return () => {
      cancelled = true;
    };
  }, []);

  const visible = useMemo(() => filterParkings(base, { danger, traps }), [base, danger, traps]);
  const searchHit = useMemo(() => firstParkingMatch(base, query), [base, query]);
  const home = useMemo(() => densestArea(base), [base]);
  const selected =
    visible.find((parking) => parking.id === selectedId) ??
    (searchHit && searchHit.id === selectedId ? searchHit : null);
  const mapParkings = useMemo(() => {
    if (!searchHit || visible.some((parking) => parking.id === searchHit.id)) return visible;
    return [searchHit, ...visible];
  }, [visible, searchHit]);

  async function loadAll() {
    setLoading(true);
    setMessage("");
    try {
      const response = await fetch(parkingListUrl({ all: true }));
      const body = (await response.json()) as ParkingListResponse;
      if (!response.ok || !body.parkings || !body.source) {
        setMessage(body.error ?? "地点一覧を取得できませんでした。");
        return;
      }
      setBase(body.parkings);
      setSource(body.source);
      const area = densestArea(body.parkings);
      setOriginLabel(HOME_LABEL);
      if (area) setFocus({ ...area, token: Date.now() });
    } catch {
      setMessage("地点一覧を取得できませんでした。");
    } finally {
      setLoading(false);
    }
  }

  function focusHere(lat: number, lng: number) {
    writeCachedOrigin(lat, lng);
    setMessage("");
    setOriginLabel("現在地");
    setFocus({ lat, lng, zoom: 14, token: Date.now() });
    setLoading(false);
    setLocating(false);
  }

  function locate() {
    if (!navigator.geolocation) {
      setMessage("このブラウザでは現在地を取得できません。");
      return;
    }
    setLocating(true);
    setMessage("");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        focusHere(position.coords.latitude, position.coords.longitude);
        if (base.length === 0) void loadAllKeepView(position.coords.latitude, position.coords.longitude);
      },
      () => {
        setLocating(false);
        setMessage("現在地を取得できませんでした。位置情報の許可を確認してください。");
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
    );
  }

  async function loadAllKeepView(lat: number, lng: number) {
    try {
      const response = await fetch(parkingListUrl({ lat, lng, radius }));
      const body = (await response.json()) as ParkingListResponse;
      if (!response.ok || !body.parkings || !body.source) return;
      setBase(body.parkings);
      setSource(body.source);
      setFocus({ lat, lng, zoom: 14, token: Date.now() });
    } catch {
      // 一覧が空のときだけ呼ぶ。失敗しても現在地の表示は残す。
    }
  }

  function toggleDanger(level: DangerLevel) {
    setDanger((current) =>
      current.includes(level) ? current.filter((item) => item !== level) : [...current, level],
    );
  }

  function toggleTrap(trap: TrapType) {
    setTraps((current) => (current.includes(trap) ? current.filter((item) => item !== trap) : [...current, trap]));
  }

  const selectedCaution = selected
    ? readCautionAmounts({
        summary: selected.summary_warning,
        quote: selected.quoted_text,
        damage: selected.estimated_damage,
        traps: selected.trap_types,
        preset: selected.preset,
      })
    : null;
  const hasFilter = danger.length > 0 || traps.length > 0;

  useEffect(() => {
    const keyword = query.trim();
    if (!keyword) return;

    if (searchHit) {
      const timer = window.setTimeout(() => {
        setSelectedId(searchHit.id);
        setFocus({ lat: searchHit.latitude, lng: searchHit.longitude, zoom: 14, token: Date.now() });
      }, 280);
      return () => window.clearTimeout(timer);
    }

    if (keyword.length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const response = await fetch(`/api/geocode?q=${encodeURIComponent(keyword)}`, { signal: controller.signal });
          const body = (await response.json()) as {
            lat?: number;
            lng?: number;
            bounds?: { west: number; south: number; east: number; north: number } | null;
          };
          if (!response.ok || body.lat == null || body.lng == null) return;
          setSelectedId(null);
          setFocus({
            lat: body.lat,
            lng: body.lng,
            bounds: body.bounds ?? undefined,
            zoom: 13,
            token: Date.now(),
          });
        } catch (error) {
          if (error instanceof DOMException && error.name === "AbortError") return;
        }
      })();
    }, 700);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, searchHit]);

  return (
    <section id="map" className="border-y border-line bg-asphalt-2">
      {headerSearch ? createPortal(<SearchField compact query={query} onQueryChange={setQuery} />, headerSearch) : null}
      <div className="mx-auto grid max-w-6xl gap-4 px-4 py-3 lg:max-w-7xl">
        <div className="hidden min-w-0">
          <p className="text-sm font-bold tracking-[0.2em] text-hazard">注記マップ</p>
          <h2 className="mt-2 font-display text-4xl">停める前に、注記を見る</h2>
          {source === "seed" ? (
            <p className="mt-3 rounded-2xl border border-hazard/40 bg-hazard/10 px-3 py-2 text-sm leading-relaxed">
              いま表示しているのは動作確認用の架空サンプルです。実在の施設の評価ではありません。
            </p>
          ) : null}
          <label className="mt-4 flex items-center gap-2 rounded-full border border-line bg-asphalt px-3 py-2">
            <Search size={16} aria-hidden="true" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="地名・地点名"
              className="w-full bg-transparent text-sm outline-none"
              aria-label="地点を検索"
            />
          </label>
          <div className="mt-4 flex flex-wrap gap-2">
            {([1, 2, 3] as DangerLevel[]).map((level) => (
              <button
                key={level}
                type="button"
                aria-pressed={danger.includes(level)}
                onClick={() => toggleDanger(level)}
                className={`rounded-full px-3 py-1 text-xs font-bold ${
                  danger.includes(level) ? "bg-paper text-ink" : "border border-line"
                }`}
              >
                {DANGER_META[level].label}
              </button>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {TRAP_TYPES.map((trap) => (
              <button
                key={trap}
                type="button"
                aria-pressed={traps.includes(trap)}
                onClick={() => toggleTrap(trap)}
                className={`rounded-full px-3 py-1 text-xs ${
                  traps.includes(trap) ? "bg-hazard text-ink" : "border border-line"
                }`}
              >
                {TRAP_META[trap].short}
              </button>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="button" onClick={locate} className="inline-flex items-center gap-1 rounded-full bg-hazard px-3 py-2 text-sm font-bold text-ink">
              <LocateFixed size={14} aria-hidden="true" />
              現在地
            </button>
            <button
              type="button"
              onClick={() => {
                setOriginLabel("東京駅");
                setFocus({ lat: TOKYO_STATION.lat, lng: TOKYO_STATION.lng, zoom: 14, token: Date.now() });
              }}
              className="rounded-full border border-line px-3 py-2 text-sm"
            >
              東京駅から
            </button>
            <button type="button" onClick={() => void loadAll()} className="rounded-full border border-line px-3 py-2 text-sm">
              全体
            </button>
            <label className="text-xs text-muted">
              半径
              <select
                value={radius}
                onChange={(event) => {
                  setRadius(Number(event.target.value));
                }}
                className="ml-2 rounded-full border border-line bg-asphalt px-2 py-1 text-paper"
                aria-label="検索半径"
              >
                <option value={1000}>1km</option>
                <option value={3000}>3km</option>
                <option value={8000}>8km</option>
                <option value={20000}>20km</option>
                <option value={50000}>50km</option>
              </select>
            </label>
          </div>
          <p className="mt-3 text-sm text-muted">
            {loading ? "読み込み中…" : `${visible.length}件`}
            {originLabel ? ` / ${originLabel}` : ""}
          </p>
          {message ? <p className="mt-2 text-sm text-blast">{message}</p> : null}
          <ul className="mt-3 max-h-[420px] space-y-2 overflow-auto pr-1">
            {visible.map((parking) => (
              <li key={parking.id}>
                <button
                  type="button"
                  onClick={() => setSelectedId(parking.id)}
                  className={`w-full whitespace-normal rounded-2xl border px-3 py-3 text-left ${
                    parking.id === selectedId ? "border-hazard bg-asphalt" : "border-line bg-asphalt/40"
                  }`}
                >
                  <span className="flex items-start justify-between gap-2">
                    <span className="font-bold">{parking.name}</span>
                    <DangerBadge level={parking.danger_level} />
                  </span>
                  <span className="mt-2 flex flex-wrap gap-1">
                    {parking.trap_types.map((trap) => (
                      <TrapBadge key={trap} trap={trap} />
                    ))}
                  </span>
                  {parking.quoted_text ? <ReviewQuote text={parking.quoted_text} compact /> : null}
                  <span className="mt-2 block break-words text-xs leading-relaxed text-muted">
                    {parking.distance_m != null ? `${formatDistance(parking.distance_m)} / ` : ""}
                    <DamageAmount damage={parking.estimated_damage} traps={parking.trap_types} variant="inline" />
                  </span>
                  {source === "supabase" ? <PublicEstimateSourceNote parking={parking} compact /> : null}
                </button>
              </li>
            ))}
          </ul>
          {visible.length === 0 ? <p className="mt-4 text-sm text-muted">条件に合う地点がありません。</p> : null}
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          <div className="flex min-w-0 items-center gap-2 overflow-x-auto whitespace-nowrap">
            <div className="hidden min-w-[10rem] flex-1 sm:flex">
              <SearchField query={query} onQueryChange={setQuery} />
            </div>
            {TRAP_TYPES.map((trap) => (
              <button
                key={trap}
                type="button"
                aria-pressed={traps.includes(trap)}
                onClick={() => toggleTrap(trap)}
                className={`shrink-0 rounded-full px-3 py-1 text-xs ${
                  traps.includes(trap) ? "bg-hazard text-ink" : "border border-line"
                }`}
              >
                {TRAP_META[trap].short}
              </button>
            ))}
            {hasFilter ? (
              <button
                type="button"
                onClick={() => {
                  setDanger([]);
                  setTraps([]);
                }}
                className="shrink-0 rounded-full border border-line px-3 py-1 text-xs text-muted"
              >
                条件を消す
              </button>
            ) : null}
            <p className="shrink-0 text-sm text-muted">{loading ? "読み込み中…" : `${visible.length}件`}</p>
          </div>
          {!loading && base.length > 0 && visible.length === 0 ? (
            <p className="text-sm text-muted">条件に合う地点がありません。</p>
          ) : null}
          {message ? <p className="text-sm text-blast">{message}</p> : null}
          <div className="grid min-w-0 gap-3 min-[900px]:grid-cols-[1fr_24rem] min-[900px]:items-stretch">
            <div className="relative h-[68svh] min-h-[380px] min-w-0 overflow-hidden rounded-3xl border border-line min-[900px]:h-[min(82vh,calc(100svh-8rem))] min-[900px]:min-h-[420px]">
              {/* 地点の取得を待たずに地図を作り始める。データは届いてから印として足す。 */}
              {mapReady ? (
                <MapCanvas parkings={mapParkings} selectedId={selected?.id ?? null} initialView={startView} focus={focus} onSelect={setSelectedId} />
              ) : (
                <div className="h-full w-full bg-asphalt" />
              )}
              {loading ? (
                <p className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-full bg-white/95 px-3 py-1 text-xs font-bold text-ink shadow">
                  地点を読み込み中…
                </p>
              ) : locating ? (
                <p className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-full bg-white/95 px-3 py-1 text-xs font-bold text-ink shadow">
                  現在地を確認しています…
                </p>
              ) : null}
              {!loading && !home ? (
                <p className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-full bg-white/95 px-3 py-1 text-xs font-bold text-ink shadow">
                  地点がありません
                </p>
              ) : null}
              <button
                type="button"
                onClick={locate}
                className="absolute bottom-3 right-3 z-10 grid h-11 w-11 place-items-center rounded-full bg-hazard text-ink shadow"
                aria-label="現在地"
              >
                <LocateFixed size={18} aria-hidden="true" />
              </button>
              <div className="absolute bottom-3 left-3 flex max-w-[75%] flex-wrap gap-2 text-[11px] text-ink">
                {([1, 2, 3] as DangerLevel[]).map((level) => {
                  const active = danger.includes(level);
                  return (
                    <button
                      key={level}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleDanger(level)}
                      className={`rounded-full px-2 py-1 shadow ${
                        active ? "bg-ink text-paper" : "bg-white/95"
                      }`}
                    >
                      <span
                        className="mr-1 inline-block h-2 w-2 rounded-full"
                        style={{ background: DANGER_META[level].pin }}
                      />
                      {DANGER_META[level].label}
                    </button>
                  );
                })}
              </div>
            </div>
            <aside className="min-h-0 min-[900px]:h-[min(82vh,calc(100svh-8rem))] min-[900px]:min-h-[420px]">
              {selected ? (
                <article className="rounded-3xl border border-line bg-asphalt p-4 min-[900px]:flex min-[900px]:h-full min-[900px]:flex-col min-[900px]:overflow-y-auto">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <DangerBadge level={selected.danger_level} />
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <h3 className="min-w-0 break-words font-display text-2xl">{selected.name}</h3>
                        <GoogleMapsLink
                          lat={selected.latitude}
                          lng={selected.longitude}
                          name={selected.name}
                          address={selected.address}
                        />
                      </div>
                      <p className="mt-1 break-words text-xs text-muted">{selected.address}</p>
                    </div>
                    {hasBillableDamage(selected.estimated_damage) && !selectedCaution ? (
                      <DamageAmount damage={selected.estimated_damage} traps={selected.trap_types} variant="compact" />
                    ) : null}
                  </div>
                  {selected.trap_types.length > 0 ? (
                    <div className="mt-3 flex flex-wrap gap-1">
                      {selected.trap_types.map((trap) => (
                        <TrapBadge key={trap} trap={trap} />
                      ))}
                    </div>
                  ) : null}
                  {source === "supabase" ? <PublicEstimateSourceNote parking={selected} /> : null}
                  {selectedCaution ? (
                    <div className="mt-3">
                      <CautionCallout note={missingDamageNote(selected.trap_types)} amounts={selectedCaution} />
                    </div>
                  ) : hasBillableDamage(selected.estimated_damage) ? null : (
                    <DamageAmount damage={selected.estimated_damage} traps={selected.trap_types} />
                  )}
                  {selected.summary_warning ? (
                    <p className="mt-3 text-sm leading-relaxed">{selected.summary_warning}</p>
                  ) : null}
                  <span className="mt-4 flex flex-wrap gap-2">
                    <Link href={`/parking/${selected.id}`} className="inline-flex rounded-full bg-hazard px-4 py-2 text-sm font-bold text-ink">
                      詳しく見る
                    </Link>
                    <Link href={`/p/${selected.id}`} className="hidden rounded-full border border-line px-4 py-2 text-sm">
                      シェア用ページ
                    </Link>
                  </span>
                </article>
              ) : (
                <p className="rounded-2xl border border-line px-4 py-3 text-sm text-muted min-[900px]:flex min-[900px]:h-full min-[900px]:items-center">
                  印を選ぶと、注記がここに出ます。
                </p>
              )}
            </aside>
          </div>
        </div>
      </div>
    </section>
  );
}
