"use client";

import { useState, type FormEvent } from "react";
import { APPLICANT_ROLES, REMOVAL_REASONS, type ApplicantRole, type RemovalReason } from "@/lib/removal-request";

const SUCCESS =
  "申請を受領しました。いただいた根拠を確認し、事実を確認できた内容について、順次、訂正または非公開にします。根拠のないご依頼や確認できない内容には、返信しない場合があります。";

export function ContactForm({ initialName, initialUrl }: { initialName: string; initialUrl: string }) {
  const [applicantRole, setApplicantRole] = useState<ApplicantRole | "">("");
  const [parkingName, setParkingName] = useState(initialName);
  const [parkingUrl, setParkingUrl] = useState(initialUrl);
  const [email, setEmail] = useState("");
  const [reason, setReason] = useState<RemovalReason | "">("");
  const [detail, setDetail] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [website, setWebsite] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          applicantRole,
          parkingName,
          parkingUrl,
          email,
          reason,
          detail,
          website,
        }),
      });
      const body = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(body.error ?? "送信できませんでした。");
        return;
      }
      setDone(true);
    } catch {
      setError("送信できませんでした。通信環境を確認してください。");
    } finally {
      setPending(false);
    }
  }

  if (done) {
    return <p className="mt-8 rounded-2xl border border-hazard/40 bg-hazard/10 px-4 py-3 text-sm leading-relaxed">{SUCCESS}</p>;
  }

  return (
    <form onSubmit={submit} className="mt-8 space-y-4">
      <label className="block text-sm">
        申請者種別
        <select
          required
          value={applicantRole}
          onChange={(event) => setApplicantRole(event.target.value as ApplicantRole)}
          className="mt-1 w-full rounded-xl border border-line bg-asphalt px-3 py-2"
        >
          <option value="">選択してください</option>
          {APPLICANT_ROLES.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm">
        対象パーキング名
        <input
          required
          value={parkingName}
          onChange={(event) => setParkingName(event.target.value)}
          className="mt-1 w-full rounded-xl border border-line bg-asphalt px-3 py-2"
        />
      </label>
      <label className="block text-sm">
        対象ページのURL
        <input
          value={parkingUrl}
          onChange={(event) => setParkingUrl(event.target.value)}
          placeholder="/p/…"
          className="mt-1 w-full rounded-xl border border-line bg-asphalt px-3 py-2"
        />
      </label>
      <label className="block text-sm">
        連絡先メールアドレス
        <input
          required
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          autoComplete="email"
          className="mt-1 w-full rounded-xl border border-line bg-asphalt px-3 py-2"
        />
      </label>
      <label className="block text-sm">
        申請理由
        <select
          required
          value={reason}
          onChange={(event) => setReason(event.target.value as RemovalReason)}
          className="mt-1 w-full rounded-xl border border-line bg-asphalt px-3 py-2"
        >
          <option value="">選択してください</option>
          {REMOVAL_REASONS.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm">
        根拠・修正内容
        <span className="mt-1 block text-xs text-muted">
          事実と、その根拠を書いてください。例: 現在の看板の記載（最大料金の金額、時間料金、注記の文言）、改定した日、公式の料金案内のURL、閉鎖した日。根拠のない削除・変更のご依頼にはお応えできません。
        </span>
        <textarea
          required
          value={detail}
          onChange={(event) => setDetail(event.target.value)}
          rows={6}
          className="mt-1 w-full rounded-xl border border-line bg-asphalt px-3 py-2"
          placeholder="変わった看板の内容、閉鎖の事実、誤っている箇所と正しい内容、根拠のURLなど"
        />
      </label>
      <label className="flex items-start gap-2 text-sm leading-relaxed">
        <input
          type="checkbox"
          required
          checked={agreed}
          onChange={(event) => setAgreed(event.target.checked)}
          className="mt-1"
        />
        <span>上の「掲載内容の訂正・削除申請への対応方針」を読み、根拠のないご依頼には対応されない場合があることを理解しました。</span>
      </label>
      <div hidden aria-hidden="true">
        <label>
          ウェブサイト
          <input value={website} onChange={(event) => setWebsite(event.target.value)} tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      {error ? <p className="text-sm text-blast">{error}</p> : null}
      <button type="submit" disabled={pending} className="rounded-full bg-hazard px-5 py-3 text-sm font-bold text-ink disabled:opacity-60">
        {pending ? "送信しています…" : "申請を送る"}
      </button>
    </form>
  );
}
