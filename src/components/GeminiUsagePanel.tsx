"use client";

import { useEffect, useState } from "react";
import { formatYen } from "@/lib/format";
import { geminiSourceLabel } from "@/lib/gemini-usage-labels";
import type { GeminiUsageSummary } from "@/lib/gemini-usage";

function formatDay(day: string): string {
  const [y, m, d] = day.split("-");
  if (!y || !m || !d) return day;
  return `${Number(m)}/${Number(d)}（${y}）`;
}

function formatUsd(value: number): string {
  if (value < 0.01 && value > 0) return `$${value.toFixed(4)}`;
  return `$${value.toFixed(2)}`;
}

function CostCard({
  title,
  amountJpy,
  sub,
  emphasis,
}: {
  title: string;
  amountJpy: number;
  sub: string;
  emphasis?: boolean;
}) {
  return (
    <div className={`rounded-2xl border p-4 ${emphasis ? "border-hazard bg-hazard/10" : "border-line bg-panel"}`}>
      <p className="text-xs font-bold tracking-wide text-muted">{title}</p>
      <p className={`mt-2 tabular-nums ${emphasis ? "font-display text-3xl" : "text-2xl font-bold"}`}>{formatYen(amountJpy)}</p>
      <p className="mt-1 text-xs text-muted">{sub}</p>
    </div>
  );
}

function SourceTable({
  title,
  rows,
  emptyMessage,
}: {
  title: string;
  rows: GeminiUsageSummary["by_source_month"];
  emptyMessage: string;
}) {
  return (
    <div className="overflow-x-auto rounded-3xl border border-line bg-panel">
      <div className="border-b border-line px-4 py-3">
        <h3 className="font-bold">{title}</h3>
      </div>
      <table className="min-w-full text-left text-sm">
        <thead>
          <tr className="border-b border-line text-muted">
            <th className="px-4 py-3 font-bold">用途</th>
            <th className="px-4 py-3 font-bold text-right">API回数</th>
            <th className="px-4 py-3 font-bold text-right">概算（円）</th>
            <th className="px-4 py-3 font-bold text-right">割合</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={4} className="px-4 py-6 text-center text-muted">
                {emptyMessage}
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={row.source} className="border-b border-line last:border-0">
                <td className="px-4 py-3 align-top">{row.label}</td>
                <td className="whitespace-nowrap px-4 py-3 text-right align-top tabular-nums">{row.call_count}</td>
                <td className="whitespace-nowrap px-4 py-3 text-right align-top tabular-nums font-bold">
                  {formatYen(row.estimated_jpy)}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-right align-top tabular-nums text-muted">
                  {row.share_percent}%
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

export function GeminiUsagePanel() {
  const [data, setData] = useState<GeminiUsageSummary | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/admin/gemini-usage?days=31");
        const body = (await response.json()) as GeminiUsageSummary & { error?: string };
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
        <h2 className="font-display text-2xl">Gemini API コスト（概算）</h2>
        <p className="mt-2 text-sm text-muted">{data.note}</p>
        <p className="mt-1 text-xs text-muted">{data.pricing_note}</p>
        {!data.available ? <p className="mt-4 text-sm text-amber-800">{data.note}</p> : null}
      </div>

      {data.available ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <CostCard
              title="今日（日本時間）"
              amountJpy={data.today.estimated_jpy}
              sub={`${data.today.call_count} 回 · ${formatUsd(data.today.estimated_usd)}`}
            />
            <CostCard
              title={`今月（${data.month.label}）`}
              amountJpy={data.month.estimated_jpy}
              sub={`${data.month.call_count} 回 · 今日まで ${data.month.day_of_month}/${data.month.days_in_month} 日`}
              emphasis
            />
            <CostCard
              title="今月の見込み（単純 extrapolation）"
              amountJpy={data.month.projected_jpy}
              sub="今月の実績 ÷ 経過日数 × 月末日数"
            />
            <CostCard
              title={`直近 ${data.days} 日`}
              amountJpy={data.total_jpy}
              sub={`${formatUsd(data.total_usd)} · 1ドル=${data.rate_usd_jpy}円`}
            />
          </div>

          <SourceTable
            title={`${data.month.label}の内訳（何がいくら）`}
            rows={data.by_source_month}
            emptyMessage="今月の記録はまだありません。"
          />

          <SourceTable
            title={`直近 ${data.days} 日の内訳`}
            rows={data.by_source_period}
            emptyMessage="この期間の記録はまだありません。"
          />

          <div className="overflow-x-auto rounded-3xl border border-line bg-panel">
            <div className="border-b border-line px-4 py-3">
              <h3 className="font-bold">日別</h3>
            </div>
            <table className="min-w-full text-left text-sm">
              <thead>
                <tr className="border-b border-line text-muted">
                  <th className="px-4 py-3 font-bold">日（日本時間）</th>
                  <th className="px-4 py-3 font-bold text-right">API回数</th>
                  <th className="px-4 py-3 font-bold text-right">概算（円）</th>
                  <th className="px-4 py-3 font-bold">内訳</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-6 text-center text-muted">
                      直近の日別記録はありません。
                    </td>
                  </tr>
                ) : (
                  data.rows.map((row) => {
                    const breakdown = Object.entries(row.by_source)
                      .sort((a, b) => b[1].estimated_jpy - a[1].estimated_jpy)
                      .map(
                        ([source, stats]) =>
                          `${geminiSourceLabel(source)} ${stats.call_count}回 ${formatYen(stats.estimated_jpy)}`,
                      )
                      .join(" / ");
                    return (
                      <tr key={row.day} className="border-b border-line last:border-0">
                        <td className="whitespace-nowrap px-4 py-3 align-top tabular-nums">{formatDay(row.day)}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-right align-top tabular-nums">{row.call_count}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-right align-top tabular-nums font-bold">
                          {formatYen(row.estimated_jpy)}
                        </td>
                        <td className="px-4 py-3 align-top text-muted">{breakdown || "—"}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </section>
  );
}
