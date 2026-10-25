"use client";

import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";

const MAX_BYTES = 4 * 1024 * 1024;
const ACCEPTED = ["image/jpeg", "image/png", "image/webp", "image/gif"];

export type SignboardSaved = { signboard_image_path: string; signboard_image_url: string | null };

type Props = {
  parkingId: string;
  parkingName: string;
  /** すでに登録されている画像（あれば、新しい画像を選ぶまで表示する）。 */
  currentImageUrl: string | null;
  onClose: () => void;
  onSaved: (parkingId: string, saved: SignboardSaved) => void;
};

function validate(file: File): string | null {
  if (!ACCEPTED.includes(file.type)) return "JPEG・PNG・WebP・GIF の画像を選んでください。";
  if (file.size > MAX_BYTES) return "画像は4MB以下にしてください。";
  if (file.size === 0) return "空のファイルです。";
  return null;
}

export function SignboardUploadModal({ parkingId, parkingName, currentImageUrl, onClose, onSaved }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // プレビュー用のオブジェクトURL。ファイルを替えたとき・閉じたときに必ず解放する。
  const previewUrl = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  // Esc で閉じる（保存中は閉じない）。
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !saving) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [saving, onClose]);

  function pick(candidate: File | undefined | null) {
    if (!candidate || saving) return;
    const problem = validate(candidate);
    if (problem) {
      setError(problem);
      return;
    }
    setError("");
    setFile(candidate);
  }

  function onDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setDragging(false);
    pick(event.dataTransfer.files?.[0]);
  }

  async function save() {
    // 二重送信を防ぐ。
    if (!file || saving) return;
    setSaving(true);
    setError("");
    try {
      const body = new FormData();
      body.set("parking_id", parkingId);
      body.set("file", file);
      const response = await fetch("/api/admin/signboard", { method: "POST", body });
      const data = (await response.json().catch(() => ({}))) as Partial<SignboardSaved> & { error?: string };
      if (!response.ok || !data.signboard_image_path) {
        setError(data.error ?? "画像を保存できませんでした。");
        return;
      }
      onSaved(parkingId, {
        signboard_image_path: data.signboard_image_path,
        signboard_image_url: data.signboard_image_url ?? null,
      });
      onClose();
    } catch {
      setError("通信に失敗しました。接続を確認して、もう一度お試しください。");
    } finally {
      setSaving(false);
    }
  }

  const shown = previewUrl ?? currentImageUrl;

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="signboard-modal-title"
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-line bg-panel p-5 shadow-2xl"
      >
        <h2 id="signboard-modal-title" className="font-display text-2xl">
          {currentImageUrl ? "看板画像を変更" : "看板画像を追加"}
        </h2>
        <p className="mt-1 break-words text-sm text-muted">{parkingName}</p>

        <div
          role="button"
          tabIndex={0}
          aria-label="画像を選ぶ。ドラッグ＆ドロップもできます"
          onClick={() => !saving && inputRef.current?.click()}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              if (!saving) inputRef.current?.click();
            }
          }}
          onDragOver={(event) => {
            event.preventDefault();
            if (!saving) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={`mt-4 grid min-h-48 cursor-pointer place-items-center rounded-2xl border-2 border-dashed p-4 text-center text-sm ${
            dragging ? "border-hazard bg-asphalt" : "border-line"
          } ${saving ? "cursor-not-allowed opacity-60" : ""}`}
        >
          {shown ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shown} alt="看板画像のプレビュー" className="max-h-64 w-full rounded-xl object-contain" />
          ) : (
            <span className="text-muted">
              ここに画像をドラッグ＆ドロップ
              <br />
              またはクリックして選ぶ
              <span className="mt-1 block text-xs">JPEG・PNG・WebP・GIF／4MBまで</span>
            </span>
          )}
        </div>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPTED.join(",")}
          className="hidden"
          onChange={(event) => {
            pick(event.target.files?.[0]);
            // 同じファイルをもう一度選んでも反応するようにする。
            event.target.value = "";
          }}
        />
        {file ? (
          <p className="mt-2 break-all text-xs text-muted">
            選択中：{file.name}（{(file.size / 1024 / 1024).toFixed(2)}MB）
          </p>
        ) : currentImageUrl ? (
          <p className="mt-2 text-xs text-muted">いま登録されている画像です。差し替えるには新しい画像を選んでください。</p>
        ) : null}

        {error ? (
          <p role="alert" className="mt-3 text-sm text-blast">
            {error}
          </p>
        ) : null}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-full border border-line px-4 py-2 text-sm font-bold disabled:opacity-50"
          >
            キャンセル
          </button>
          <button
            type="button"
            disabled={!file || saving}
            onClick={() => void save()}
            className="rounded-full bg-hazard px-5 py-2 text-sm font-bold text-ink disabled:opacity-50"
          >
            {saving ? "保存しています…" : "保存"}
          </button>
        </div>
      </div>
    </div>
  );
}
