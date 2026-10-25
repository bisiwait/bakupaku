"use client";

import { useEffect, useState } from "react";
import { formatYen } from "@/lib/format";
import { TRAP_META } from "@/lib/traps";
import type { TrapType } from "@/lib/types";

type ParkingReportRow = {
  id: string;
  parking_name: string;
  address: string | null;
  damage_amount: number;
  trap_type: string | null;
  comment: string | null;
  created_at: string;
  photo_url: string | null;
  analysis_summary: string | null;
};

const REPORT_TRAP_LABELS: Record<string, string> = {
  ROOM_LIMITED: "車室限定上限",
  OTHER_RESTRICTION: "その他の除外条件",
  NONE: "上限が外れる注記は未検出",
};

function trapLabel(value: string | null): string {
  if (!value || value === "NONE") return "上限が外れる注記は未検出";
  if (value in TRAP_META) return TRAP_META[value as TrapType].name;
  return REPORT_TRAP_LABELS[value] ?? value;
}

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

export function ParkingReportInbox() {
  const [reports, setReports] = useState<ParkingReportRow[] | null>(null);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");

  async function load() {
    const response = await fetch("/api/admin/parking-reports");
    const body = (await response.json()) as { reports?: ParkingReportRow[]; error?: string };
    if (!response.ok || !body.reports) {
      setError(body.error ?? "報告を読めませんでした。");
      setReports([]);
      return;
    }
    setError("");
    setReports(body.reports);
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/admin/parking-reports");
        const body = (await response.json()) as { reports?: ParkingReportRow[]; error?: string };
        if (cancelled) return;
        if (!response.ok || !body.reports) {
          setError(body.error ?? "報告を読めませんでした。");
          setReports([]);
          return;
        }
        setReports(body.reports);
      } catch {
        if (!cancelled) {
          setError("報告を読めませんでした。");
          setReports([]);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function decide(id: string, status: "approved" | "rejected") {
    setBusyId(id);
    setError("");
    try {
      const response = await fetch(`/api/admin/parking-reports/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const body = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(body.error ?? "状態を更新できませんでした。");
        return;
      }
      await load();
    } catch {
      setError("状態を更新できませんでした。");
    } finally {
      setBusyId("");
    }
  }

  return (
    <section className="rounded-3xl border border-line bg-panel p-5">
      <h2 className="font-display text-2xl">現地からの報告</h2>
      <p className="mt-2 text-sm leading-relaxed text-muted">
        確認前の報告です。承認すると投稿ページに出ます。地図の駐車場データは変わりません。
      </p>
      {reports === null ? <p className="mt-3 text-sm text-muted">読み込んでいます…</p> : null}
      {error ? <p className="mt-3 text-sm text-blast">{error}</p> : null}
      {reports !== null && reports.length === 0 && !error ? (
        <p className="mt-3 text-sm text-muted">未確認の報告はありません。</p>
      ) : null}
      <ul className="mt-3 space-y-4">
        {(reports ?? []).map((report) => (
          <li key={report.id} className="rounded-2xl border border-line p-4">
            <p className="font-bold">{report.parking_name}</p>
            <p className="mt-1 text-xs text-muted">
              {formatWhen(report.created_at)} {trapLabel(report.trap_type)}{" "}
              {report.damage_amount > 0 ? formatYen(report.damage_amount) : "支払額の記入なし"}
            </p>
            {report.address ? <p className="mt-1 text-sm">{report.address}</p> : null}
            {report.comment ? <p className="mt-2 text-sm leading-relaxed">{report.comment}</p> : null}
            {report.analysis_summary ? (
              <p className="mt-2 text-sm leading-relaxed text-muted">読み取り: {report.analysis_summary}</p>
            ) : null}
            {report.photo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={report.photo_url} alt="" className="mt-3 max-h-56 rounded-xl border border-line object-contain" />
            ) : null}
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                disabled={busyId === report.id}
                className="rounded-full bg-hazard px-4 py-2 text-sm font-bold text-ink disabled:opacity-50"
                onClick={() => void decide(report.id, "approved")}
              >
                承認
              </button>
              <button
                type="button"
                disabled={busyId === report.id}
                className="rounded-full border border-line px-4 py-2 text-sm font-bold disabled:opacity-50"
                onClick={() => void decide(report.id, "rejected")}
              >
                却下
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
