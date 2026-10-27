"use client";

import { useEffect, useState } from "react";

type ScrapeRun = {
  ran_at: string;
  weekday: string;
  areas: number;
  added: number;
  total: number;
  all_areas: boolean;
  week_set?: string;
};

type ScrapeLog = {
  id: string;
  target_area: string;
  total_found: number;
  new_added: number;
  status: string;
  error_message: string | null;
  created_at: string;
};

type ScrapeRotation = {
  week_labels: string[];
  weekdays: string[];
  areas_per_day: number;
  current_week: string;
  current_weekday: string;
  weeks: Record<string, string[][]>;
};

type Loaded = { runs: ScrapeRun[]; logs: ScrapeLog[]; logsAvailable: boolean; loadedAt: number; rotation: ScrapeRotation | null };

// 巡回は毎日1回。これを超えて記録が無ければ止まっている可能性がある。
const STALE_HOURS = 36;
const HOUR_MS = 3_600_000;

function formatWhen(value: string | number): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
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

function isError(status: string): boolean {
  return status !== "success";
}

function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold ${
        isError(status) ? "bg-blast text-white" : "bg-emerald-600 text-white"
      }`}
    >
      {isError(status) ? "失敗" : "成功"}
    </span>
  );
}

export function ScrapeStatusPanel() {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState("");
  const [errorsOnly, setErrorsOnly] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/admin/scrape-runs");
        const body = (await response.json()) as {
          runs?: ScrapeRun[];
          logs?: ScrapeLog[];
          logs_available?: boolean;
          rotation?: ScrapeRotation | null;
          error?: string;
        };
        if (cancelled) return;
        if (!response.ok || !body.runs) {
          setError(body.error ?? "巡回記録を読めませんでした。");
          setData({ runs: [], logs: [], logsAvailable: false, loadedAt: Date.now(), rotation: null });
          return;
        }
        setData({
          runs: body.runs,
          logs: body.logs ?? [],
          logsAvailable: body.logs_available === true,
          loadedAt: Date.now(),
          rotation: body.rotation ?? null,
        });
      } catch {
        if (!cancelled) {
          setError("巡回記録を読めませんでした。");
          setData({ runs: [], logs: [], logsAvailable: false, loadedAt: Date.now(), rotation: null });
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
        <h2 className="font-display text-2xl">巡回ステータス</h2>
        <p className="mt-3 text-sm text-muted">読み込んでいます…</p>
      </section>
    );
  }

  const { runs, logs, logsAvailable, loadedAt, rotation } = data;
  const newestRuns = [...runs].reverse();

  // 最終実行は、収集ファイルの記録とエリア別ログの新しい方を採る。
  const stamps = [
    ...runs.map((run) => new Date(run.ran_at).getTime()),
    ...logs.map((log) => new Date(log.created_at).getTime()),
  ].filter((value) => Number.isFinite(value));
  const lastRunAt = stamps.length > 0 ? Math.max(...stamps) : null;
  const staleHours = lastRunAt == null ? null : (loadedAt - lastRunAt) / HOUR_MS;
  const stale = staleHours != null && staleHours > STALE_HOURS;

  // 直近の1回分（最後のログから12時間以内）に失敗があれば警告する。
  const latestLogAt = logs.length > 0 ? new Date(logs[0].created_at).getTime() : null;
  const latestBatch = latestLogAt == null ? [] : logs.filter((log) => latestLogAt - new Date(log.created_at).getTime() < 12 * HOUR_MS);
  const failedAreas = latestBatch.filter((log) => isError(log.status));

  const lastRun = newestRuns[0] ?? null;
  const weekAgo = loadedAt - 7 * 24 * HOUR_MS;
  const weekAdded = runs.filter((run) => new Date(run.ran_at).getTime() >= weekAgo).reduce((sum, run) => sum + run.added, 0);

  let state: { label: string; tone: string; note: string };
  if (lastRunAt == null) {
    state = { label: "記録なし", tone: "bg-zinc-600 text-white", note: "次の巡回から、実行結果がここに残ります。" };
  } else if (stale) {
    state = {
      label: "停止の疑い",
      tone: "bg-blast text-white",
      note: `最後の記録から ${Math.floor(staleHours ?? 0)} 時間たっています。GitHub Actions の「夜の地図巡回」を確認してください。`,
    };
  } else if (failedAreas.length > 0) {
    state = {
      label: "一部失敗",
      tone: "bg-alert text-ink",
      note: `直近の巡回で ${failedAreas.length} エリアが失敗しました。下のエリア別ログを確認してください。`,
    };
  } else {
    state = { label: "正常", tone: "bg-emerald-600 text-white", note: "毎日の巡回が動いています。" };
  }

  const shownLogs = (errorsOnly ? logs.filter((log) => isError(log.status)) : logs).slice(0, 40);

  return (
    <section className="space-y-5 rounded-3xl border border-line bg-panel p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-2xl">巡回ステータス</h2>
        <span className={`rounded-full px-3 py-1 text-sm font-bold ${state.tone}`}>{state.label}</span>
      </div>
      {error ? <p className="text-sm text-blast">{error}</p> : null}
      <p className="text-sm leading-relaxed text-muted">{state.note}</p>

      <dl className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-line p-4">
          <dt className="text-xs text-muted">最終実行</dt>
          <dd className="mt-1 text-lg font-bold">{lastRunAt == null ? "—" : formatWhen(lastRunAt)}</dd>
          <dd className="text-xs text-muted">{lastRunAt == null ? "" : ago(lastRunAt, loadedAt)}</dd>
        </div>
        <div className="rounded-2xl border border-line p-4">
          <dt className="text-xs text-muted">直近の巡回で増えた件数</dt>
          <dd className="mt-1 text-lg font-bold tabular-nums">{lastRun ? `+${lastRun.added} 件` : "—"}</dd>
          <dd className="text-xs text-muted">{lastRun ? `収集ファイルの合計 ${lastRun.total} 件` : ""}</dd>
        </div>
        <div className="rounded-2xl border border-line p-4">
          <dt className="text-xs text-muted">過去7日で増えた件数</dt>
          <dd className="mt-1 text-lg font-bold tabular-nums">+{weekAdded} 件</dd>
          <dd className="text-xs text-muted">地図の登録数とは別の、収集ファイルの件数です。</dd>
        </div>
      </dl>

      {rotation ? (
        <div>
          <div className="flex flex-wrap items-end justify-between gap-2">
            <h3 className="text-sm font-bold">巡回エリアリスト</h3>
            <p className="text-xs text-muted">
              いまは {rotation.current_week}週・{rotation.current_weekday}曜日 / 1日 {rotation.areas_per_day} エリア
            </p>
          </div>
          <div className="mt-3 grid gap-4 lg:grid-cols-2">
            {rotation.week_labels.map((week) => (
              <section key={week} className="rounded-2xl border border-line p-4">
                <h4 className="font-bold">
                  {week}週
                  {week === rotation.current_week ? <span className="ml-2 text-xs font-normal text-hazard">今週</span> : null}
                </h4>
                <ol className="mt-3 space-y-3">
                  {(rotation.weeks[week] ?? []).map((areas, index) => {
                    const weekday = rotation.weekdays[index] ?? `${index + 1}`;
                    const today = week === rotation.current_week && weekday === rotation.current_weekday;
                    return (
                      <li key={`${week}-${weekday}`} className={today ? "rounded-xl border border-hazard/50 bg-hazard/10 p-3" : ""}>
                        <p className="text-xs text-muted">
                          {weekday}曜日
                          {today ? <span className="ml-2 text-hazard">今日の巡回</span> : null}
                          <span className="ml-2 tabular-nums">{areas.length}件</span>
                        </p>
                        <ul className="mt-1 flex flex-wrap gap-1.5">
                          {areas.map((area) => (
                            <li key={area} className="rounded-full border border-line px-2 py-0.5 text-xs">
                              {area}
                            </li>
                          ))}
                        </ul>
                      </li>
                    );
                  })}
                </ol>
              </section>
            ))}
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted">巡回エリアリストは data/scrape-rotation.json を置くと表示されます。</p>
      )}

      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold">エリア別ログ</h3>
          {logsAvailable ? (
            <label className="flex items-center gap-2 text-xs text-muted">
              <input type="checkbox" checked={errorsOnly} onChange={(event) => setErrorsOnly(event.target.checked)} />
              失敗だけ表示
            </label>
          ) : null}
        </div>
        {!logsAvailable ? (
          <p className="mt-2 text-sm leading-relaxed text-muted">
            エリア別ログはまだありません。supabase/migrations/add_admin_enhancements.sql を実行し、GitHub の Secrets に
            NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY を入れると、次の巡回から残ります。
          </p>
        ) : shownLogs.length === 0 ? (
          <p className="mt-2 text-sm text-muted">{errorsOnly ? "失敗したエリアはありません。" : "ログはまだありません。"}</p>
        ) : (
          <div className="mt-2 overflow-x-auto rounded-2xl border border-line">
            <table className="w-full min-w-[640px] table-fixed text-left text-sm">
              <colgroup>
                <col className="w-32" />
                <col />
                <col className="w-24" />
                <col className="w-24" />
                <col className="w-24" />
              </colgroup>
              <thead className="border-b border-line text-muted">
                <tr>
                  <th className="px-3 py-2 font-normal">実行日時</th>
                  <th className="px-3 py-2 font-normal">エリア</th>
                  <th className="px-3 py-2 text-right font-normal">候補</th>
                  <th className="px-3 py-2 text-right font-normal">追加</th>
                  <th className="px-3 py-2 font-normal">結果</th>
                </tr>
              </thead>
              <tbody>
                {shownLogs.map((log) => (
                  <tr key={log.id} className="border-b border-line align-top last:border-0">
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums">{formatWhen(log.created_at)}</td>
                    <td className="break-words px-3 py-2">
                      {log.target_area}
                      {log.error_message ? <span className="mt-1 block text-xs text-blast">{log.error_message}</span> : null}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{log.total_found}</td>
                    <td className="px-3 py-2 text-right font-bold tabular-nums">+{log.new_added}</td>
                    <td className="px-3 py-2">
                      <StatusBadge status={log.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div>
        <h3 className="text-sm font-bold">巡回で増えた件数（1回ごと）</h3>
        {newestRuns.length === 0 ? (
          <p className="mt-2 text-sm text-muted">まだ記録がありません。</p>
        ) : (
          <ul className="mt-2 divide-y divide-line">
            {newestRuns.slice(0, 14).map((run) => (
              <li key={run.ran_at} className="flex flex-wrap items-baseline justify-between gap-2 py-2 text-sm">
                <span>
                  {formatWhen(run.ran_at)} {run.weekday}曜日
                  <span className="ml-2 text-xs text-muted">
                    {run.all_areas ? "全エリア" : `${run.week_set ? `${run.week_set}週 ` : ""}${run.areas}エリア`}
                  </span>
                </span>
                <span className="font-bold tabular-nums">
                  +{run.added}件
                  <span className="ml-2 font-normal text-muted">合計 {run.total}件</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
