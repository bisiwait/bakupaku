"use client";

import { useEffect, useState } from "react";

type ScrapeRun = {
  ran_at: string;
  weekday: string;
  areas: number;
  added: number;
  total: number;
  all_areas: boolean;
};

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

export function ScrapeGrowth() {
  const [runs, setRuns] = useState<ScrapeRun[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/admin/scrape-runs");
        const body = (await response.json()) as { runs?: ScrapeRun[]; error?: string };
        if (cancelled) return;
        if (!response.ok || !body.runs) {
          setError(body.error ?? "巡回記録を読めませんでした。");
          setRuns([]);
          return;
        }
        setRuns(body.runs);
      } catch {
        if (!cancelled) {
          setError("巡回記録を読めませんでした。");
          setRuns([]);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const newestFirst = [...(runs ?? [])].reverse();

  return (
    <section className="rounded-3xl border border-line bg-panel p-5">
      <h2 className="font-display text-2xl">巡回で増えた件数</h2>
      {runs === null ? <p className="mt-3 text-sm text-muted">読み込んでいます…</p> : null}
      {error ? <p className="mt-3 text-sm text-blast">{error}</p> : null}
      {runs !== null && newestFirst.length === 0 && !error ? (
        <p className="mt-3 text-sm leading-relaxed text-muted">
          次の巡回から、その回に増えた件数がここに残ります。地図に出ている駐車場とは別の、収集ファイルの件数です。
        </p>
      ) : null}
      {newestFirst.length > 0 ? (
        <ul className="mt-3 divide-y divide-line">
          {newestFirst.map((run) => (
            <li key={run.ran_at} className="flex flex-wrap items-baseline justify-between gap-2 py-3 text-sm">
              <span>
                {formatWhen(run.ran_at)} {run.weekday}曜日
                <span className="ml-2 text-xs text-muted">{run.all_areas ? "全エリア" : `${run.areas}エリア`}</span>
              </span>
              <span className="font-bold">
                +{run.added}件
                <span className="ml-2 font-normal text-muted">合計 {run.total}件</span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
