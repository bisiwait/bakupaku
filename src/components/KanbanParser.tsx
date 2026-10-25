"use client";

import { useState } from "react";
import { DangerBadge, TrapBadge } from "@/components/TrapBadge";
import { formatYen } from "@/lib/format";
import type { DangerLevel, TrapType } from "@/lib/types";

type ApplyPayload = {
  trapTypes: TrapType[];
  summary: string;
  dangerLevel: DangerLevel;
};

type OcrResult = {
  detected_traps: TrapType[];
  danger_level: DangerLevel;
  summary_warning: string;
  quoted_text: string;
  estimated_damage_yen: number;
  confidence: number;
  source?: "gemini" | "keyword";
  estimate_note?: string;
};

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("read"));
    reader.readAsDataURL(file);
  });
}

export function KanbanParser({ onApply }: { onApply: (payload: ApplyPayload) => void }) {
  const [text, setText] = useState("");
  const [imageDataUrl, setImageDataUrl] = useState("");
  const [fileName, setFileName] = useState("");
  const [result, setResult] = useState<OcrResult | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function run() {
    setPending(true);
    setError("");
    setResult(null);
    try {
      const response = await fetch("/api/parse-kanban", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, imageDataUrl: imageDataUrl || undefined }),
      });
      const body = (await response.json()) as OcrResult & { error?: string };
      if (!response.ok || !body.detected_traps || !body.summary_warning) {
        setError(body.error ?? "読み取れませんでした。");
        return;
      }
      setResult(body);
      onApply({
        trapTypes: body.detected_traps,
        summary: body.summary_warning,
        dangerLevel: body.danger_level,
      });
    } catch {
      setError("読み取りに失敗しました。");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="rounded-3xl border border-line bg-panel p-5">
      <h2 className="font-display text-2xl">看板を読み取る</h2>
      <p className="mt-2 text-sm leading-relaxed text-muted">
        写真を選ぶと、小さい注記から例外条件と料金差の下書きを作ります。文字だけの貼り付けもできます。結果は看板の原文と照合してください。
      </p>
      <textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        rows={4}
        placeholder="例: 最大料金1,200円。ただし平日8:00〜20:00の入庫に限る。土日祝は適用外。翌日0時で区切る。"
        className="mt-3 w-full rounded-2xl border border-line bg-asphalt px-3 py-2 text-sm"
      />
      <label className="mt-3 block text-sm">
        看板の画像（JPEG / PNG / WebP、4MB以下）
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          className="mt-1 block w-full text-sm"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (!file) {
              setImageDataUrl("");
              setFileName("");
              return;
            }
            if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type)) {
              setError("画像は JPEG、PNG、WebP、GIF のいずれかにしてください。");
              return;
            }
            if (file.size > MAX_IMAGE_BYTES) {
              setError("画像は4MB以下にしてください。");
              return;
            }
            void readFile(file)
              .then((dataUrl) => {
                setImageDataUrl(dataUrl);
                setFileName(file.name);
                setError("");
              })
              .catch(() => setError("画像を読み込めませんでした。"));
          }}
        />
      </label>
      {fileName ? <p className="mt-1 text-xs text-muted">{fileName}</p> : null}
      <button
        type="button"
        onClick={() => void run()}
        disabled={pending}
        className="mt-3 rounded-full bg-hazard px-4 py-2 text-sm font-bold text-ink disabled:opacity-60"
      >
        {pending ? "読み取り中…" : imageDataUrl ? "看板を読み取る" : "注記を分類"}
      </button>
      {result ? (
        <div className="mt-4 space-y-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <DangerBadge level={result.danger_level} />
            {result.detected_traps.map((trap) => (
              <TrapBadge key={trap} trap={trap} />
            ))}
            <span className="text-xs text-muted">
              {result.source === "gemini" ? "画像から読み取り" : "貼り付けた文字から分類"} / 確信度{" "}
              {Math.round(result.confidence * 100)}%
            </span>
          </div>
          <p>{result.summary_warning}</p>
          {result.quoted_text ? (
            <blockquote className="border-l-2 border-hazard pl-3 text-muted">{result.quoted_text}</blockquote>
          ) : null}
          <p>試算の差額: {formatYen(result.estimated_damage_yen)}</p>
          {result.estimate_note ? <p className="text-xs leading-relaxed text-muted">{result.estimate_note}</p> : null}
        </div>
      ) : null}
      {error ? <p className="mt-3 text-sm text-blast">{error}</p> : null}
    </div>
  );
}
