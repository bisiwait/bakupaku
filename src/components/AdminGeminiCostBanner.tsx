"use client";

import { useEffect, useState } from "react";
import { formatYen } from "@/lib/format";
import type { GeminiUsageSummary } from "@/lib/gemini-usage";

type Props = {
  onOpenDetail: () => void;
};

export function AdminGeminiCostBanner({ onOpenDetail }: Props) {
  const [summary, setSummary] = useState<Pick<GeminiUsageSummary, "available" | "month" | "today" | "note"> | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/admin/gemini-usage?days=31");
        const body = (await response.json()) as GeminiUsageSummary;
        if (cancelled || !response.ok) return;
        setSummary({
          available: body.available,
          month: body.month,
          today: body.today,
          note: body.note,
        });
      } catch {
        // バナーは静かに失敗
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!summary?.available) return null;

  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-panel px-4 py-3">
      <div className="text-sm">
        <span className="font-bold text-hazard">Gemini 概算コスト</span>
        <span className="mx-2 text-muted">|</span>
        <span>
          今月（{summary.month.label}）{" "}
          <strong className="tabular-nums">{formatYen(summary.month.estimated_jpy)}</strong>
          <span className="ml-2 text-muted tabular-nums">
            見込み {formatYen(summary.month.projected_jpy)}
          </span>
        </span>
        <span className="mx-2 text-muted">·</span>
        <span>
          今日 <strong className="tabular-nums">{formatYen(summary.today.estimated_jpy)}</strong>
          <span className="ml-1 text-muted">（{summary.today.call_count} 回）</span>
        </span>
      </div>
      <button
        type="button"
        onClick={onOpenDetail}
        className="rounded-full border border-line px-3 py-1.5 text-xs font-bold hover:bg-hazard/10"
      >
        内訳を見る
      </button>
    </div>
  );
}
