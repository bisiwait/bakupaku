"use client";

import { useEffect, useState } from "react";
import type { KanbanOcrResult } from "@/lib/kanban-ocr";
import { TRAP_META } from "@/lib/traps";
import type { TrapType } from "@/lib/types";

export function DamageReportForm({ initialParkingId }: { initialParkingId: string }) {
  const [previewUrl, setPreviewUrl] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [analysis, setAnalysis] = useState<KanbanOcrResult | null>(null);
  const [accepted, setAccepted] = useState(false);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  async function sendPhoto(file: File) {
    setError("");
    setAccepted(false);
    setAnalysis(null);
    setPreviewUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      return URL.createObjectURL(file);
    });
    setPending(true);
    const body = new FormData();
    body.set("photo", file);
    if (initialParkingId) body.set("parkingId", initialParkingId);
    try {
      const response = await fetch("/api/parking-reports", { method: "POST", body });
      const payload = (await response.json()) as {
        error?: string;
        analysis?: KanbanOcrResult | null;
        analysis_error?: string | null;
      };
      if (!response.ok) {
        setError(payload.error ?? "写真を送れませんでした。");
        return;
      }
      setAnalysis(payload.analysis ?? null);
      if (!payload.analysis && payload.analysis_error) setError(payload.analysis_error);
      setAccepted(true);
    } catch {
      setError("写真を送れませんでした。");
    } finally {
      setPending(false);
    }
  }

  const traps = analysis?.detected_traps ?? [];

  return (
    <div className="rounded-3xl border border-line bg-panel p-5">
      <label className="flex cursor-pointer flex-col items-center rounded-2xl border border-dashed border-line px-4 py-10 text-center">
        <span className="font-display text-3xl">{pending ? "看板を読み取っています…" : "看板を撮って送る"}</span>
        <span className="mt-2 text-sm text-muted">写真を選ぶと、書かれている条件を読み取ります。</span>
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          capture="environment"
          disabled={pending}
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void sendPhoto(file);
          }}
        />
      </label>
      {previewUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={previewUrl} alt="送った看板写真" className="mt-4 max-h-72 w-full rounded-2xl border border-line object-contain" />
      ) : null}
      {accepted ? (
        <div className="mt-4">
          <h2 className="font-display text-2xl">報告を受け付けました</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">確認が終わるまで、地図の駐車場には出ません。</p>
          {analysis ? (
            <div className="mt-3 text-sm leading-relaxed">
              {traps.length > 0 ? (
                <p>{traps.map((trap) => TRAP_META[trap as TrapType]?.name ?? trap).join("、")}</p>
              ) : (
                <p>上限が外れる注記は、この写真からは見つかりませんでした。</p>
              )}
              <p className="mt-2">{analysis.summary_warning}</p>
            </div>
          ) : (
            <p className="mt-3 text-sm text-muted">写真は保存しました。看板の文字は、確認のときに見ます。</p>
          )}
        </div>
      ) : null}
      {error ? <p className="mt-4 text-sm text-blast">{error}</p> : null}
    </div>
  );
}
