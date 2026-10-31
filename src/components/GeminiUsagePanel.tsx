"use client";

import { useEffect, useState } from "react";
import { formatYen } from "@/lib/format";

type DailyRow = {
  day: string;
  call_count: number;
  prompt_tokens: number;
  output_tokens: number;
  thinking_tokens: number;
  estimated_usd: number;
  estimated_jpy: number;
  by_source: Record<string, { call_count: number; estimated_usd: number }>;
};

type Summary = {
  available: boolean;
  days: number;
  rate_usd_jpy: number;
  rows: DailyRow[];
  total_usd: number;
  total_jpy: number;
  note: string;
};

const SOURCE_LABEL: Record<string, string> = {
  signboard_crawl: "看板巡回",
  admin_kanban: "看板読み取り",
  admin_report: "報告の再解析",
  admin_import: "看板一括読み取り",
  classify_external: "外部取り込み",
};

function formatDay(day: string): string {
  const [y, m, d] = day.split("-");
  if (!y || !m || !d) return day;
  return `${Number(m)}/${Number(d)}（${y}）`;
}

function formatUsd(value: number): string {
  if (value < 0.01 && value > 0) return `$${value.toFixed(4)}`;
  return `$${value.toFixed(2)}`;
}

export function GeminiUsagePanel() {
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/admin/gemini-usage?days=31");
        const body = (await response.json()) as Summary & { error?: string };
        if (cancelled) return;
        if (!response.ok) {
          setError(body.error ?? "利用記録を読めませんでした。");
          setData(null);
          return;
        }
        setData(body);
      } catch {
        if (!cancelled) {
          setError("利用記録を読めませんでした。");
          setData(null);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (data === null && !error) {
    return (
      <section className="rounded-3xl border border-line bg-panel p-5">
        <p className="text-sm text-muted">Gemini の利用記録を読み込んでいます…</p>
      </section>
    );
  }

  if (error) {
    return (
      <section className="rounded-3xl border border-line bg-panel p-5">
        <p className="text-sm text-blast">{error}</p>
      </section>
    );
  }

  if (!data) return null;

  return (
    <section className="space-y-4">
      <div className="rounded-3xl border border-line bg-panel p-5">
        <h2 className="font-display text-2xl">Gemini API 利用（概算）</h2>
        <p className="mt-2 text-sm text-muted">{data.note}</p>
        {data.available ? (
          <p className="mt-4 text-sm">
            直近 {data.days} 日の合計:{" "}
            <span className="font-bold tabular-nums">{formatYen(data.total_jpy)}</span>
            <span className="ml-2 text-muted tabular-nums">（{formatUsd(data.total_usd)}、1ドル={data.rate_usd_jpy}円で換算）</span>
          </p>
        ) : (
          <p className="mt-4 text-sm text-amber-800">{data.note}</p>
        )}
      </div>

      {data.available ? (
        <div className="overflow-x-auto rounded-3xl border border-line bg-panel">
          <table className="min-w-full text-left text-sm">
            <thead>
              <tr className="border-b border-line text-muted">
                <th className="px-4 py-3 font-bold">日（日本時間）</th>
                <th className="px-4 py-3 font-bold text-right">API回数</th>
                <th className="px-4 py-3 font-bold text-right">概算（円）</th>
                <th className="px-4 py-3 font-bold text-right">概算（USD）</th>
                <th className="px-4 py-3 font-bold">内訳</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-muted">
                    この期間の記録はまだありません。記録は API 呼び出しのたびに増えます（この機能を入れたあとの分から）。
                  </td>
                </tr>
              ) : (
                data.rows.map((row) => {
                  const breakdown = Object.entries(row.by_source)
                    .sort((a, b) => b[1].estimated_usd - a[1].estimated_usd)
                    .map(([source, stats]) => `${SOURCE_LABEL[source] ?? source} ${stats.call_count}回 ${formatUsd(stats.estimated_usd)}`)
                    .join(" / ");
                  return (
                    <tr key={row.day} className="border-b border-line last:border-0">
                      <td className="whitespace-nowrap px-4 py-3 align-top tabular-nums">{formatDay(row.day)}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right align-top tabular-nums">{row.call_count}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right align-top tabular-nums font-bold">
                        {formatYen(row.estimated_jpy)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right align-top tabular-nums text-muted">
                        {formatUsd(row.estimated_usd)}
                      </td>
                      <td className="px-4 py-3 align-top text-muted">{breakdown || "—"}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
