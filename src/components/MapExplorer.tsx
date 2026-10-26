"use client";

import { LocateFixed, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CautionCallout } from "@/components/CautionCallout";
import { DamageAmount } from "@/components/DamageAmount";
import { ReviewQuote } from "@/components/ReviewQuote";
import { MapCanvas } from "@/components/MapCanvas";
import { DangerBadge, TrapBadge } from "@/components/TrapBadge";
import { readCautionAmounts } from "@/lib/caution-amounts";
import { hasBillableDamage, missingDamageNote } from "@/lib/damage-note";
import { filterParkings } from "@/lib/filter-parkings";
import { formatDistance } from "@/lib/format";
import { densestArea, type AreaFrame } from "@/lib/geo";
import type { DangerLevel, Parking, TrapType } from "@/lib/types";
import { DANGER_META, TRAP_META } from "@/lib/traps";
import { TRAP_TYPES } from "@/lib/types";

const TOKYO_STATION = { lat: 35.681236, lng: 139.767125 };
const HOME_LABEL = "地点が集中している地域";
const DEFAULT_RADIUS = 8000;
// 地点が届く前に地図を出すときの初期表示（東京駅まわり）。
const DEFAULT_VIEW: AreaFrame = {
  lat: TOKYO_STATION.lat,
  lng: TOKYO_STATION.lng,
  bounds: { west: 139.65, south: 35.6, east: 139.88, north: 35.76 },
};

type CameraFocus = {
  lat: number;
  lng: number;
  zoom?: number;
  bounds?: AreaFrame["bounds"];
  token: number;
};

type ParkingListResponse = { parkings?: Parking[]; error?: string; source?: "seed" | "supabase" };

function readBrowserLocation(): Promise<{ lat: number; lng: number } | null> {
  if (typeof navigator === "undefined" || !navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({ lat: position.coords.latitude, lng: position.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: false, maximumAge: 300_000, timeout: 20_000 },
    );
  });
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
  const [allLoaded, setAllLoaded] = useState(false);

  useEffect(() => {
    const parkingId = new URLSearchParams(window.location.search).get("parking");
    let cancelled = false;
    const locationPromise = parkingId ? Promise.resolve(null) : readBrowserLocation();
    if (!parkingId) setLocating(true);

    async function loadInitial() {
      try {
        const response = await fetch("/api/parkings");
        const body = (await response.json()) as ParkingListResponse;
        if (cancelled) return;
        if (!response.ok || !body.parkings || !body.source) {
          setMessage(body.error ?? "地点一覧を取得できませんでした。");
          return;
        }
        setBase(body.parkings);
        setSource(body.source);
        setAllLoaded(true);
        setLoading(false);
        const area = densestArea(body.parkings);
        const focused = parkingId ? body.parkings.find((parking) => parking.id === parkingId) : undefined;
        if (focused) {
          setSelectedId(focused.id);
          setOriginLabel("指定した地点");
          setFocus({ lat: focused.latitude, lng: focused.longitude, zoom: 14, token: 1 });
          return;
        }
        const location = await locationPromise;
        if (cancelled) return;
        if (location) {
          setOriginLabel("現在地");
          setFocus({ lat: location.lat, lng: location.lng, zoom: 14, token: Date.now() });
          return;
        }
        if (area) {
          setOriginLabel(HOME_LABEL);
          setFocus({ ...area, token: 1 });
        }
      } catch {
        if (!cancelled) setMessage("地点一覧を取得できませんでした。");
      } finally {
        if (!cancelled) {
          setLoading(false);
          setLocating(false);
        }
      }
    }

    void loadInitial();
    return () => {
      cancelled = true;
    };
  }, []);

  const visible = useMemo(
    () => filterParkings(base, { danger, traps, q: query }),
    [base, danger, traps, query],
  );
  const home = useMemo(() => densestArea(base), [base]);
  const selected = visible.find((parking) => parking.id === selectedId) ?? null;

  async function loadAround(lat: number, lng: number, nextRadius: number, label: string) {
    setLoading(true);
    setMessage("");
    try {
      const response = await fetch(`/api/parkings?lat=${lat}&lng=${lng}&radius=${nextRadius}`);
      const body = (await response.json()) as ParkingListResponse;
      if (!response.ok || !body.parkings || !body.source) {
        setMessage(body.error ?? "周辺の地点を取得できませんでした。");
        return;
      }
      setBase(body.parkings);
      setSource(body.source);
      setAllLoaded(false);
      setOriginLabel(label);
      setFocus({ lat, lng, token: Date.now() });
    } catch {
      setMessage("周辺の地点を取得できませんでした。");
    } finally {
      setLoading(false);
    }
  }

  async function loadAll() {
    setLoading(true);
    setMessage("");
    try {
      const response = await fetch("/api/parkings");
      const body = (await response.json()) as ParkingListResponse;
      if (!response.ok || !body.parkings || !body.source) {
        setMessage(body.error ?? "地点一覧を取得できませんでした。");
        return;
      }
      setBase(body.parkings);
      setSource(body.source);
      setAllLoaded(true);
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
    setMessage("");
    setOriginLabel("現在地");
    setFocus({ lat, lng, zoom: 14, token: Date.now() });
    setLoading(false);
  }

  async function restoreAllThenFocus(lat: number, lng: number) {
    setLoading(true);
    setMessage("");
    try {
      const response = await fetch("/api/parkings");
      const body = (await response.json()) as ParkingListResponse;
      if (!response.ok || !body.parkings || !body.source) {
        setMessage(body.error ?? "地点一覧を取得できませんでした。");
        return;
      }
      setBase(body.parkings);
      setSource(body.source);
      setAllLoaded(true);
      focusHere(lat, lng);
    } catch {
      setMessage("地点一覧を取得できませんでした。");
    } finally {
      setLoading(false);
    }
  }

  function locate() {
    if (!navigator.geolocation) {
      setMessage("このブラウザでは現在地を取得できません。");
      return;
    }
    setLoading(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        if (allLoaded) {
          focusHere(lat, lng);
          return;
        }
        void restoreAllThenFocus(lat, lng);
      },
      () => {
        setLoading(false);
        setMessage("現在地を取得できませんでした。東京駅からの検索も使えます。");
      },
    );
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

  return (
    <section id="map" className="border-y border-line bg-asphalt-2">
      <div className="mx-auto grid max-w-6xl gap-4 px-4 py-3">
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
              placeholder="地点名・住所・注記"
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
              onClick={() => void loadAround(TOKYO_STATION.lat, TOKYO_STATION.lng, radius, "東京駅")}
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
                  const next = Number(event.target.value);
                  setRadius(next);
                  if (focus) void loadAround(focus.lat, focus.lng, next, originLabel ?? "指定地点");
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
                </button>
              </li>
            ))}
          </ul>
          {visible.length === 0 ? <p className="mt-4 text-sm text-muted">条件に合う地点がありません。</p> : null}
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          <p className="text-sm leading-relaxed text-paper/90">
            看板表記の落とし穴にはまらないようにしましょう
          </p>
          <div className="flex gap-2">
            <label className="flex min-w-0 flex-1 items-center gap-2 rounded-full border border-line bg-asphalt px-3 py-2">
              <Search size={16} aria-hidden="true" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="地点名"
                className="w-full bg-transparent text-sm outline-none"
                aria-label="地点を検索"
              />
            </label>
            <button
              type="button"
              onClick={locate}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-hazard text-ink"
              aria-label="現在地"
            >
              <LocateFixed size={16} aria-hidden="true" />
            </button>
          </div>
          {message ? <p className="text-sm text-blast">{message}</p> : null}
          <div className="relative h-[68svh] min-h-[420px] min-w-0 overflow-hidden rounded-3xl border border-line lg:h-[62vh] lg:min-h-[360px]">
            {/* 地点の取得を待たずに地図を作り始める。データは届いてから印として足す。 */}
            <MapCanvas parkings={visible} selectedId={selected?.id ?? null} initialView={home ?? DEFAULT_VIEW} focus={focus} onSelect={setSelectedId} />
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
            <div className="pointer-events-none absolute bottom-3 left-3 flex max-w-[75%] flex-wrap gap-2 text-[11px] text-ink">
              {([1, 2, 3] as DangerLevel[]).map((level) => (
                <span key={level} className="rounded-full bg-white/95 px-2 py-1 shadow">
                  <span
                    className="mr-1 inline-block h-2 w-2 rounded-full"
                    style={{ background: DANGER_META[level].pin }}
                  />
                  {DANGER_META[level].label}
                </span>
              ))}
            </div>
          </div>
          {selected ? (
            <article className="rounded-3xl border border-line bg-asphalt p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <DangerBadge level={selected.danger_level} />
                  <h3 className="mt-2 break-words font-display text-2xl">{selected.name}</h3>
                  <p className="mt-1 break-words text-xs text-muted">{selected.address}</p>
                </div>
                {hasBillableDamage(selected.estimated_damage) && !selectedCaution ? (
                  <DamageAmount damage={selected.estimated_damage} traps={selected.trap_types} variant="compact" />
                ) : null}
              </div>
              {selectedCaution ? (
                <div className="mt-3">
                  <CautionCallout note={missingDamageNote(selected.trap_types)} amounts={selectedCaution} />
                </div>
              ) : hasBillableDamage(selected.estimated_damage) ? null : (
                <DamageAmount damage={selected.estimated_damage} traps={selected.trap_types} />
              )}
              <p className="mt-3 hidden text-sm leading-relaxed">{selected.summary_warning}</p>
              {selected.quoted_text ? (
                <div className="hidden">
                  <ReviewQuote text={selected.quoted_text} />
                </div>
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
            <p className="rounded-2xl border border-line px-4 py-3 text-sm text-muted">印を選ぶと、注記がここに出ます。</p>
          )}
        </div>
      </div>
    </section>
  );
}
