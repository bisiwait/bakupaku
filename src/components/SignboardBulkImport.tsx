"use client";

import { useRef, useState } from "react";

type Candidate = { id: string; name: string };
// photo: Google の写真から看板画像ごと登録する / image: 保存済みの看板画像から料金・注記だけ読み直す。
type Source = "photo" | "image";
type Outcome =
  | "saved"
  | "image_saved_text_failed"
  | "not_sign"
  | "has_image"
  | "no_photo"
  | "fetch_failed"
  | "read_failed";
type Row = { id: string; name: string; outcome: Outcome | "pending" | "running"; message: string };

const OUTCOME_LABEL: Record<Row["outcome"], { label: string; className: string }> = {
  pending: { label: "待機中", className: "bg-zinc-700 text-zinc-200" },
  running: { label: "読み取り中…", className: "bg-sky-900 text-sky-200" },
  saved: { label: "保存した", className: "bg-emerald-100 text-emerald-800" },
  image_saved_text_failed: { label: "画像のみ保存", className: "bg-amber-100 text-amber-800" },
  not_sign: { label: "看板ではなさそう", className: "bg-zinc-600 text-white" },
  has_image: { label: "対象外", className: "bg-zinc-700 text-zinc-200" },
  no_photo: { label: "対象外", className: "bg-zinc-700 text-zinc-200" },
  fetch_failed: { label: "取得できず", className: "bg-red-900 text-red-100" },
  read_failed: { label: "読み取り失敗", className: "bg-red-900 text-red-100" },
};

// Gemini の利用制限に当たりにくいよう、同時に動かすのは2件までにする。
const WORKERS = 2;

/**
 * 管理画面の「Google マップの写真から看板を一括登録」。
 * 写真が取れている駐車場を順に読み取り、看板と判定できたものだけ、看板画像として保存し料金・注記も更新する。
 */
export function SignboardBulkImport({ onFinished }: { onFinished: () => void }) {
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [source, setSource] = useState<Source>("photo");
  const [rereadAll, setRereadAll] = useState(false);
  // false のときは supabase/migrations/add_signboard_read_at.sql が未実行（読み取り済みの印が付けられない）。
  const [readColumn, setReadColumn] = useState(true);
  const stopRef = useRef(false);

  async function loadCandidates() {
    setLoading(true);
    setError("");
    try {
      const query = source === "image" ? `?source=image${rereadAll ? "&scope=all" : ""}` : "";
      const response = await fetch(`/api/admin/signboard-import${query}`);
      const body = (await response.json()) as { candidates?: Candidate[]; read_column?: boolean; error?: string };
      if (!response.ok || !body.candidates) {
        setError(body.error ?? "対象を読めませんでした。");
        return;
      }
      setCandidates(body.candidates);
      setReadColumn(body.read_column !== false);
      setRows([]);
    } catch {
      setError("対象を読めませんでした。");
    } finally {
      setLoading(false);
    }
  }

  function patchRow(id: string, patch: Partial<Row>) {
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  }

  async function run(targets: Candidate[]) {
    if (running || targets.length === 0) return;
    setRunning(true);
    setError("");
    stopRef.current = false;
    setRows((current) => {
      const known = new Set(targets.map((item) => item.id));
      const kept = current.filter((row) => !known.has(row.id));
      return [...kept, ...targets.map((item): Row => ({ id: item.id, name: item.name, outcome: "pending", message: "" }))];
    });

    const queue = [...targets];
    async function worker() {
      while (!stopRef.current) {
        const next = queue.shift();
        if (!next) return;
        patchRow(next.id, { outcome: "running", message: "" });
        try {
          const response = await fetch("/api/admin/signboard-import", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(source === "image" ? { parking_id: next.id, source: "image" } : { parking_id: next.id }),
          });
          const body = (await response.json()) as { outcome?: Outcome; message?: string; error?: string };
          if (!response.ok || !body.outcome) {
            patchRow(next.id, { outcome: "read_failed", message: body.error ?? "処理できませんでした。" });
          } else {
            patchRow(next.id, { outcome: body.outcome, message: body.message ?? "" });
          }
        } catch {
          patchRow(next.id, { outcome: "read_failed", message: "通信に失敗しました。" });
        }
      }
    }
    await Promise.all(Array.from({ length: WORKERS }, () => worker()));

    // 止めたときに残った分は、待機中のままにせず元に戻す。
    setRows((current) => current.map((row) => (row.outcome === "pending" ? { ...row, message: "中止しました。" } : row)));
    setRunning(false);
    onFinished();
  }

  function start() {
    if (!candidates || candidates.length === 0) return;
    const ok = window.confirm(
      source === "image"
        ? `${candidates.length}件の看板画像を読み取ります。\n料金が読めたものは、料金・注記・被害額を読み取り結果で上書きします（画像は変えません）。\n読めなかったものは更新しません。\n\n始めますか？`
        : `${candidates.length}件の写真を読み取ります。\n看板と判定できたものは、看板画像として保存し、料金・注記の表記も読み取り結果で上書きします。\n看板に見えないものは保存しません。\n\n始めますか？`,
    );
    if (ok) void run(candidates);
  }

  const failed = rows.filter((row) => row.outcome === "fetch_failed" || row.outcome === "read_failed");
  const counts = {
    saved: rows.filter((row) => row.outcome === "saved" || row.outcome === "image_saved_text_failed").length,
    notSign: rows.filter((row) => row.outcome === "not_sign").length,
    failed: failed.length,
    done: rows.filter((row) => row.outcome !== "pending" && row.outcome !== "running").length,
  };

  return (
    <details className="rounded-3xl border border-line bg-panel p-4">
      <summary className="cursor-pointer text-sm font-bold">看板の一括読み取り（Google マップの写真／保存済みの看板画像）</summary>
      <div className="mt-3 space-y-3 text-sm">
        <fieldset className="flex flex-wrap gap-4 text-xs" disabled={running}>
          <legend className="sr-only">読み取りの対象</legend>
          <label className="flex items-center gap-1.5">
            <input
              type="radio"
              name="signboard-import-source"
              checked={source === "photo"}
              onChange={() => {
                setSource("photo");
                setCandidates(null);
                setRows([]);
              }}
            />
            Google マップの写真から看板を登録
          </label>
          <label className="flex items-center gap-1.5">
            <input
              type="radio"
              name="signboard-import-source"
              checked={source === "image"}
              onChange={() => {
                setSource("image");
                setCandidates(null);
                setRows([]);
              }}
            />
            保存済みの看板画像から料金・注記を読み直す
          </label>
        </fieldset>
        {source === "image" ? (
          <>
            <p className="text-xs leading-relaxed text-muted">
              看板画像は保存済みでも、料金・注記をまだ読んでいない駐車場を、画像から読み直します。読み終えた駐車場は、画像を差し替えるまで対象に出ません。巡回で新しい画像に変わった駐車場の料金・注記を、最新の看板に合わせるときに使います。画像そのものは変えません。
            </p>
            <label className="flex items-center gap-1.5 text-xs">
              <input
                type="checkbox"
                checked={rereadAll}
                disabled={running}
                onChange={(event) => {
                  setRereadAll(event.target.checked);
                  setCandidates(null);
                }}
              />
              金額がすでに出ているものも含めて、すべて読み直す
            </label>
          </>
        ) : (
          <p className="text-xs leading-relaxed text-muted">
            巡回で取れた写真（クチコミに付いていた写真）を読み取り、看板と判定できたものだけを看板画像として保存します。写真は新しいものとは限りません。
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading || running}
            onClick={() => void loadCandidates()}
            className="rounded-full border border-line px-4 py-1.5 text-xs font-bold disabled:opacity-50"
          >
            {loading ? "確認しています…" : "対象を確認する"}
          </button>
          {candidates ? (
            <>
              <span>
                対象 <strong className="tabular-nums">{candidates.length}</strong> 件（
                {source === "image"
                  ? rereadAll
                    ? "看板画像がある公開中すべて"
                    : readColumn
                      ? "看板画像があり、料金・注記をまだ読んでいない公開中"
                      : "看板画像があり、金額がまだ出ていない公開中"
                  : "写真があり、看板画像が未登録の公開中"}
                ）
              </span>
              <button
                type="button"
                disabled={running || candidates.length === 0}
                onClick={start}
                className="rounded-full bg-hazard px-4 py-1.5 text-xs font-bold text-ink disabled:opacity-50"
              >
                読み取りを始める
              </button>
            </>
          ) : null}
          {running ? (
            <button
              type="button"
              onClick={() => {
                stopRef.current = true;
              }}
              className="rounded-full border border-line px-4 py-1.5 text-xs font-bold"
            >
              中止する
            </button>
          ) : null}
        </div>
        {error ? <p className="text-sm text-blast">{error}</p> : null}

        {rows.length > 0 ? (
          <div className="space-y-2" aria-live="polite">
            <p className="text-xs">
              処理済み {counts.done} / {rows.length} 件　保存 {counts.saved} 件　看板ではなさそう {counts.notSign} 件　失敗 {counts.failed} 件
            </p>
            {!running && failed.length > 0 ? (
              <button
                type="button"
                onClick={() => void run(failed.map((row) => ({ id: row.id, name: row.name })))}
                className="rounded-full border border-line px-4 py-1.5 text-xs font-bold"
              >
                失敗した {failed.length} 件をやり直す
              </button>
            ) : null}
            <ul className="max-h-80 divide-y divide-line overflow-y-auto rounded-2xl border border-line">
              {rows.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${OUTCOME_LABEL[row.outcome].className}`}>
                    {OUTCOME_LABEL[row.outcome].label}
                  </span>
                  <span className="min-w-0 flex-1 break-words">{row.name}</span>
                  {row.message ? <span className="w-full text-xs text-muted sm:w-auto">{row.message}</span> : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </details>
  );
}
