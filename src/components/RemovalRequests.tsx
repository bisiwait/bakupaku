"use client";

import { useCallback, useEffect, useState } from "react";
import { APPLICANT_ROLES, REMOVAL_REASONS } from "@/lib/removal-request";
import { REPLY_TEMPLATES } from "@/lib/removal-templates";

type Candidate = { id: string; name: string; address: string | null; is_active: boolean };

type RemovalRequest = {
  id: string;
  applicant_role: string;
  parking_name: string;
  parking_url: string | null;
  email: string;
  reason: string;
  detail: string;
  status: "pending" | "resolved" | "rejected";
  parking_id: string | null;
  created_at: string;
  resolved_at: string | null;
  // 対応メモ。add_removal_note.sql が未実行の環境では undefined。
  admin_note?: string | null;
  candidates: Candidate[];
};

type Status = RemovalRequest["status"];
type Action = "unpublish" | "resolve" | "reject" | "reopen";

const STATUS_TABS: Array<[Status, string]> = [
  ["pending", "未対応"],
  ["resolved", "対応済み"],
  ["rejected", "却下"],
];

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

function labelOf(list: ReadonlyArray<{ value: string; label: string }>, value: string): string {
  return list.find((item) => item.value === value)?.label ?? value;
}

function RemovalCard({
  item,
  onChanged,
}: {
  item: RemovalRequest;
  onChanged: (id: string) => void;
}) {
  const [selected, setSelected] = useState(item.candidates[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [candidates, setCandidates] = useState(item.candidates);
  const [note, setNote] = useState(item.admin_note ?? "");
  const [templateId, setTemplateId] = useState<(typeof REPLY_TEMPLATES)[number]["id"]>(REPLY_TEMPLATES[0].id);
  const [copied, setCopied] = useState(false);
  const template = REPLY_TEMPLATES.find((entry) => entry.id === templateId) ?? REPLY_TEMPLATES[0];
  const chosen = candidates.find((candidate) => candidate.id === selected) ?? null;
  const replyName = (chosen?.name ?? item.parking_name).trim() || item.parking_name;
  const replyText = `件名: ${template.subject(replyName)}\n\n${template.body(replyName)}`;

  async function copyReply() {
    try {
      await navigator.clipboard.writeText(replyText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setError("コピーできませんでした。下の文面を選んでコピーしてください。");
    }
  }

  async function act(action: Action) {
    if (action === "unpublish") {
      if (!chosen) {
        setError("非公開にする駐車場を選んでください。");
        return;
      }
      if (!window.confirm(`「${chosen.name}」を地図から非公開にします。よろしいですか？\n（データは消さず、あとで再公開できます）`)) return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/removals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          request_id: item.id,
          action,
          parking_id: action === "unpublish" ? selected : undefined,
          // 未対応のカードでは、メモを一緒に保存する。
          note: item.status === "pending" && action !== "reopen" ? note : undefined,
        }),
      });
      const body = (await response.json()) as { error?: string; note_saved?: boolean | null };
      if (!response.ok) {
        setError(body.error ?? "処理できませんでした。");
        return;
      }
      if (body.note_saved === false) {
        window.alert("申請は処理しましたが、対応メモは保存できませんでした。supabase/migrations/add_removal_note.sql を SQL Editor で実行してください。");
      }
      onChanged(item.id);
    } catch {
      setError("処理できませんでした。");
    } finally {
      setBusy(false);
    }
  }

  async function republish(id: string) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/visibility", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ parking_id: id, is_active: true }),
      });
      const body = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(body.error ?? "再公開できませんでした。");
        return;
      }
      setCandidates((current) => current.map((candidate) => (candidate.id === id ? { ...candidate, is_active: true } : candidate)));
    } catch {
      setError("再公開できませんでした。");
    } finally {
      setBusy(false);
    }
  }

  const safeUrl = item.parking_url && /^https?:\/\/\S+$/i.test(item.parking_url) ? item.parking_url : null;

  return (
    <article className="rounded-3xl border border-line bg-panel p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="break-words font-bold">{item.parking_name}</h3>
        <span className="text-xs text-muted">{formatWhen(item.created_at)}</span>
      </div>
      <p className="mt-2 flex flex-wrap gap-2 text-xs">
        <span className="rounded-full border border-line px-2.5 py-1">{labelOf(APPLICANT_ROLES, item.applicant_role)}</span>
        <span className="rounded-full border border-line px-2.5 py-1">{labelOf(REMOVAL_REASONS, item.reason)}</span>
      </p>
      <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed">{item.detail}</p>
      <p className="mt-2 break-all text-xs text-muted">
        連絡先: <a className="text-hazard" href={`mailto:${item.email}`}>{item.email}</a>
        {safeUrl ? (
          <>
            {" / "}
            <a className="text-hazard" href={safeUrl} target="_blank" rel="noreferrer">
              申請に書かれたURL
            </a>
          </>
        ) : null}
      </p>

      <div className="mt-4">
        <p className="text-xs font-bold text-muted">対象の駐車場</p>
        {candidates.length === 0 ? (
          <p className="mt-1 text-sm text-muted">名前が近い駐車場は見つかりませんでした。「登録済みパーキング管理」で探して、公開状態の列から切り替えてください。</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {candidates.map((candidate) => (
              <li key={candidate.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-line px-3 py-2 text-sm">
                {item.status === "pending" ? (
                  <input
                    type="radio"
                    name={`candidate-${item.id}`}
                    checked={selected === candidate.id}
                    onChange={() => setSelected(candidate.id)}
                    aria-label={`${candidate.name} を対象にする`}
                  />
                ) : null}
                <span className="min-w-0 flex-1">
                  <span className="block break-words font-bold">{candidate.name}</span>
                  {candidate.address ? <span className="block break-words text-xs text-muted">{candidate.address}</span> : null}
                </span>
                <span
                  className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold ${
                    candidate.is_active ? "bg-emerald-600 text-white" : "bg-zinc-600 text-white"
                  }`}
                >
                  {candidate.is_active ? "公開中" : "非公開"}
                </span>
                <a className="text-xs text-hazard" href={`/parking/${candidate.id}`} target="_blank" rel="noreferrer">
                  ページ
                </a>
                {item.status !== "pending" && !candidate.is_active ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void republish(candidate.id)}
                    className="whitespace-nowrap rounded-full border border-line px-3 py-1 text-xs font-bold disabled:opacity-50"
                  >
                    再公開
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>

      {item.status === "pending" ? (
        <div className="mt-4 space-y-3">
          <label className="block text-xs font-bold text-muted">
            対応メモ（却下の理由、訂正した内容、返信した日など。公開されません）
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={3}
              maxLength={2000}
              placeholder="例: 根拠なしのため却下。定型文を送付（10/26）"
              className="mt-1 w-full rounded-xl border border-line bg-asphalt px-3 py-2 text-sm font-normal text-paper"
            />
          </label>
          <details className="rounded-2xl border border-line p-3">
            <summary className="cursor-pointer text-xs font-bold text-muted">返信の定型文（コピー・メール作成）</summary>
            <div className="mt-3 space-y-2 text-sm">
              <label className="block text-xs">
                使う文面
                <select
                  value={templateId}
                  onChange={(event) => setTemplateId(event.target.value as typeof templateId)}
                  className="mt-1 w-full rounded-xl border border-line bg-asphalt px-3 py-2 text-sm"
                >
                  {REPLY_TEMPLATES.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.label}
                    </option>
                  ))}
                </select>
              </label>
              <p className="text-xs text-muted">{template.when}</p>
              <textarea
                readOnly
                value={replyText}
                rows={8}
                className="w-full rounded-xl border border-line bg-asphalt px-3 py-2 text-xs leading-relaxed"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void copyReply()}
                  className="rounded-full border border-line px-4 py-1.5 text-xs font-bold"
                >
                  {copied ? "コピーしました" : "文面をコピー"}
                </button>
                <a
                  className="rounded-full border border-line px-4 py-1.5 text-xs font-bold"
                  href={`mailto:${item.email}?subject=${encodeURIComponent(template.subject(replyName))}&body=${encodeURIComponent(template.body(replyName))}`}
                >
                  メールを作成
                </a>
              </div>
            </div>
          </details>
        </div>
      ) : item.admin_note ? (
        <p className="mt-4 whitespace-pre-wrap break-words rounded-2xl border border-line px-3 py-2 text-xs leading-relaxed">
          <span className="font-bold text-muted">対応メモ: </span>
          {item.admin_note}
        </p>
      ) : null}
      {error ? <p className="mt-3 text-sm text-blast">{error}</p> : null}
      <div className="mt-4 flex flex-wrap gap-2">
        {item.status === "pending" ? (
          <>
            <button
              type="button"
              disabled={busy || !chosen || !chosen.is_active}
              onClick={() => void act("unpublish")}
              className="rounded-full bg-emerald-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
              title={chosen && !chosen.is_active ? "すでに非公開です" : undefined}
            >
              非公開にして対応済み
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void act("resolve")}
              className="rounded-full border border-line px-4 py-2 text-sm font-bold disabled:opacity-50"
            >
              非公開にせず対応済み
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void act("reject")}
              className="rounded-full bg-zinc-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
            >
              却下
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => void act("reopen")}
            className="rounded-full border border-line px-4 py-2 text-sm font-bold disabled:opacity-50"
          >
            未対応に戻す
          </button>
        )}
      </div>
      {item.resolved_at ? <p className="mt-2 text-xs text-muted">処理日時: {formatWhen(item.resolved_at)}</p> : null}
    </article>
  );
}

export function RemovalRequests({ onPendingCount }: { onPendingCount?: (count: number) => void }) {
  const [status, setStatus] = useState<Status>("pending");
  const [items, setItems] = useState<RemovalRequest[] | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(
    async (next: Status) => {
      try {
        const response = await fetch(`/api/admin?tab=removals&status=${next}`);
        const body = (await response.json()) as { requests?: RemovalRequest[]; pending_count?: number; error?: string };
        if (!response.ok || !body.requests) {
          setError(body.error ?? "削除申請を読めませんでした。");
          setItems([]);
          return;
        }
        setItems(body.requests);
        if (typeof body.pending_count === "number") onPendingCount?.(body.pending_count);
      } catch {
        setError("削除申請を読めませんでした。");
        setItems([]);
      }
    },
    [onPendingCount],
  );

  useEffect(() => {
    void (async () => {
      await load("pending");
    })();
    // 初回だけ読む。切り替えは changeStatus から。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function changeStatus(next: Status) {
    setStatus(next);
    setItems(null);
    setError("");
    void load(next);
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {STATUS_TABS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => changeStatus(value)}
            className={`rounded-full px-4 py-1.5 text-sm font-bold ${status === value ? "bg-hazard text-ink" : "border border-line"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {error ? <p className="text-sm leading-relaxed text-blast">{error}</p> : null}
      {items === null ? <p className="text-sm text-muted">読み込んでいます…</p> : null}
      {items !== null && items.length === 0 && !error ? (
        <p className="text-sm text-muted">{status === "pending" ? "未対応の申請はありません。" : "該当する申請はありません。"}</p>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-2">
        {(items ?? []).map((item) => (
          <RemovalCard
            key={item.id}
            item={item}
            onChanged={(id) => {
              setItems((current) => (current ?? []).filter((entry) => entry.id !== id));
              void load(status);
            }}
          />
        ))}
      </div>
    </section>
  );
}
