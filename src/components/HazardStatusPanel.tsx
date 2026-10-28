"use client";

import { useEffect, useState } from "react";

type HazardRow = {
  id: string;
  name: string;
  address: string;
  severity: string;
  hazard_reasons: string[];
  updated_at: string;
  created_at: string;
};

type Loaded = {
  available: boolean;
  total: number;
  high: number;
  medium: number;
  publishedTotal: number | null;
  lastUpdatedAt: string | null;
  recent: HazardRow[];
  error: string;
  loadedAt: number;
};

const STALE_HOURS = 36;
const HOUR_MS = 3_600_000;

function formatWhen(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function ago(from: number, now: number): string {
  const minutes = Math.max(0, Math.round((now - from) / 60_000));
  if (minutes < 60) return `${minutes}分前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}時間前`;
  return `${Math.floor(hours / 24)}日前`;
}

export function HazardStatusPanel() {
  const [data, setData] = useState<Loaded | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/admin/hazard-parkings");
        const body = (await response.json()) as {
          available?: boolean;
          total?: number;
          high?: number;
          medium?: number;
          published_total?: number | null;
          last_updated_at?: string | null;
          recent?: HazardRow[];
          error?: string;
        };
        if (cancelled) return;
        setData({
          available: body.available === true,
          total: Number(body.total) || 0,
          high: Number(body.high) || 0,
          medium: Number(body.medium) || 0,
          publishedTotal: typeof body.published_total === "number" ? body.published_total : null,
          lastUpdatedAt: typeof body.last_updated_at === "string" ? body.last_updated_at : null,
          recent: Array.isArray(body.recent) ? body.recent : [],
          error: body.error ?? (response.ok ? "" : "地雷データを読めませんでした。"),
          loadedAt: Date.now(),
        });
      } catch {
        if (!cancelled) {
          setData({
            available: false,
            total: 0,
            high: 0,
            medium: 0,
            publishedTotal: null,
            lastUpdatedAt: null,
            recent: [],
            error: "地雷データを読めませんでした。",
            loadedAt: Date.now(),
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (data === null) {
    return (
      <section className="rounded-3xl border border-line bg-panel p-5">
        <h2 className="font-display text-2xl">地雷データ</h2>
        <p className="mt-3 text-sm text-muted">読み込んでいます…</p>
      </section>
    );
  }

  const lastAt = data.lastUpdatedAt ? new Date(data.lastUpdatedAt).getTime() : null;
  const staleHours = lastAt == null ? null : (data.loadedAt - lastAt) / HOUR_MS;
  const stale = staleHours != null && staleHours > STALE_HOURS;

  let state: { label: string; tone: string; note: string };
  if (!data.available) {
    state = { label: "未接続", tone: "bg-zinc-600 text-white", note: data.error || "schema.sql の実行後に、ここに件数が残ります。" };
  } else if (stale) {
    state = {
      label: "停止の疑い",
      tone: "bg-blast text-white",
      note: `最後の更新から ${Math.floor(staleHours ?? 0)} 時間たっています。GitHub Actions の「夜の地図巡回」と「地雷パーキングの定期更新」を確認してください。`,
    };
  } else {
    state = {
      label: "自動実行中",
      tone: "bg-emerald-600 text-white",
      note: "毎日 0:00 に16エリア巡回と地雷抽出、3:00 に貯まった候補の再判定が走ります。",
    };
  }

  return (
    <section className="space-y-5 rounded-3xl border border-line bg-panel p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-2xl">地雷データ</h2>
        <span className={`rounded-full px-3 py-1 text-sm font-bold ${state.tone}`}>{state.label}</span>
      </div>
      {data.error ? <p className="text-sm text-blast">{data.error}</p> : null}
      <p className="text-sm leading-relaxed text-muted">{state.note}</p>

      <dl className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-line p-4">
          <dt className="text-xs text-muted">地雷テーブル</dt>
          <dd className="mt-1 text-lg font-bold tabular-nums">{data.available ? `${data.total} 件` : "—"}</dd>
          <dd className="text-xs text-muted">hazard_parkings</dd>
        </div>
        <div className="rounded-2xl border border-line p-4">
          <dt className="text-xs text-muted">HIGH / MEDIUM</dt>
          <dd className="mt-1 text-lg font-bold tabular-nums">
            {data.available ? `${data.high} / ${data.medium}` : "—"}
          </dd>
          <dd className="text-xs text-muted">危険度の内訳</dd>
        </div>
        <div className="rounded-2xl border border-line p-4">
          <dt className="text-xs text-muted">公開地図</dt>
          <dd className="mt-1 text-lg font-bold tabular-nums">
            {data.publishedTotal == null ? "—" : `${data.publishedTotal} 件`}
          </dd>
          <dd className="text-xs text-muted">parkings（公開中）</dd>
        </div>
        <div className="rounded-2xl border border-line p-4">
          <dt className="text-xs text-muted">最終更新</dt>
          <dd className="mt-1 text-lg font-bold">{lastAt == null ? "—" : formatWhen(data.lastUpdatedAt ?? "")}</dd>
          <dd className="text-xs text-muted">{lastAt == null ? "" : ago(lastAt, data.loadedAt)}</dd>
        </div>
      </dl>

      <div>
        <h3 className="text-sm font-bold">直近の地雷（新しい更新順）</h3>
        {!data.available ? (
          <p className="mt-2 text-sm text-muted">テーブルを用意すると、ここに抽出結果が並びます。</p>
        ) : data.recent.length === 0 ? (
          <p className="mt-2 text-sm text-muted">まだ1件もありません。次の巡回から増えます。</p>
        ) : (
          <div className="mt-2 overflow-x-auto rounded-2xl border border-line">
            <table className="w-full min-w-[720px] table-fixed text-left text-sm">
              <colgroup>
                <col className="w-32" />
                <col />
                <col className="w-24" />
                <col />
              </colgroup>
              <thead className="border-b border-line text-muted">
                <tr>
                  <th className="px-3 py-2 font-normal">更新</th>
                  <th className="px-3 py-2 font-normal">駐車場</th>
                  <th className="px-3 py-2 font-normal">危険度</th>
                  <th className="px-3 py-2 font-normal">判定理由</th>
                </tr>
              </thead>
              <tbody>
                {data.recent.map((row) => (
                  <tr key={row.id} className="border-b border-line align-top last:border-0">
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums">{formatWhen(row.updated_at)}</td>
                    <td className="break-words px-3 py-2">
                      <span className="font-bold">{row.name}</span>
                      {row.address ? <span className="mt-1 block text-xs text-muted">{row.address}</span> : null}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold text-white ${
                          row.severity === "HIGH" ? "bg-blast" : "bg-alert text-ink"
                        }`}
                      >
                        {row.severity}
                      </span>
                    </td>
                    <td className="break-words px-3 py-2 text-xs">{row.hazard_reasons.join("、") || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
