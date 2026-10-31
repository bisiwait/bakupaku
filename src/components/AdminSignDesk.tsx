"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { GoogleMapsLink } from "@/components/GoogleMapsLink";
import { CautionCallout } from "@/components/CautionCallout";
import { DamageAmount } from "@/components/DamageAmount";
import { DangerBadge, TrapBadge } from "@/components/TrapBadge";
import { readCautionAmounts } from "@/lib/caution-amounts";
import { hasBillableDamage, missingDamageNote } from "@/lib/damage-note";
import { signDraftFromReading } from "@/lib/kanban-sign";
import type { KanbanOcrResult } from "@/lib/kanban-ocr";
import type { Parking } from "@/lib/types";

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("read"));
    reader.readAsDataURL(file);
  });
}

function NotationPreview({
  summary,
  quote,
  damage,
  traps,
  preset,
}: {
  summary: string;
  quote: string | null;
  damage: number | null;
  traps: Parking["trap_types"];
  preset: Parking["preset"];
}) {
  const amounts = readCautionAmounts({ summary, quote, damage, traps, preset });
  return (
    <div>
      {hasBillableDamage(damage) && !amounts ? <DamageAmount damage={damage} traps={traps} variant="compact" /> : null}
      {amounts ? (
        <CautionCallout note={missingDamageNote(traps)} amounts={amounts} />
      ) : hasBillableDamage(damage) ? null : (
        <DamageAmount damage={damage} traps={traps} />
      )}
    </div>
  );
}

export function AdminSignDesk({ onSignboardSaved }: { onSignboardSaved?: () => void } = {}) {
  const [parkings, setParkings] = useState<Parking[]>([]);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [imageDataUrl, setImageDataUrl] = useState("");
  const [fileName, setFileName] = useState("");
  // 保存時に、看板画像としても登録するための元ファイル。
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [saveImage, setSaveImage] = useState(true);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState<KanbanOcrResult | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [readingPending, setReadingPending] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/parkings");
        const body = (await response.json()) as { parkings?: Parking[]; error?: string };
        if (cancelled) return;
        if (!response.ok || !body.parkings) {
          setLoadError(body.error ?? "駐車場を読み込めませんでした。");
          return;
        }
        setParkings(body.parkings);
      } catch {
        if (!cancelled) setLoadError("駐車場を読み込めませんでした。");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const matches = useMemo(() => {
    const keyword = query.trim().toLocaleLowerCase("ja-JP");
    if (!keyword) return [];
    return parkings
      .filter((parking) =>
        [parking.name, parking.address].some((value) => (value ?? "").toLocaleLowerCase("ja-JP").includes(keyword)),
      )
      .slice(0, 20);
  }, [parkings, query]);

  const selected = parkings.find((parking) => parking.id === selectedId) ?? null;
  const draft = reading ? signDraftFromReading(reading) : null;

  function choose(id: string) {
    setSelectedId(id);
    setReading(null);
    setImageDataUrl("");
    setImageFile(null);
    setFileName("");
    if (fileInput.current) fileInput.current.value = "";
    setError("");
    setNotice("");
  }

  function clearFile() {
    setImageDataUrl("");
    setImageFile(null);
    setFileName("");
    setReading(null);
    if (fileInput.current) fileInput.current.value = "";
  }

  // クリックで選んだ画像も、ドラッグ＆ドロップした画像も、ここで同じ検査をする。
  function pickFile(file: File | undefined | null) {
    setReading(null);
    setNotice("");
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type)) {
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
        setImageFile(file);
        setFileName(`${file.name}（${(file.size / 1024 / 1024).toFixed(2)}MB）`);
        setError("");
      })
      .catch(() => setError("画像を読み込めませんでした。"));
  }

  async function readSign() {
    if (!imageDataUrl) {
      setError("看板の写真を選んでください。");
      return;
    }
    setReadingPending(true);
    setError("");
    setNotice("");
    setReading(null);
    try {
      const response = await fetch("/api/parse-kanban", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageDataUrl }),
      });
      const body = (await response.json()) as KanbanOcrResult & { error?: string };
      if (!response.ok || body.source !== "gemini") {
        setError(body.error ?? "看板を読み取れませんでした。");
        return;
      }
      const checked = signDraftFromReading(body);
      if (!checked.ok) {
        setError(checked.error);
        return;
      }
      setReading(body);
    } catch {
      setError("看板を読み取れませんでした。");
    } finally {
      setReadingPending(false);
    }
  }

  async function save() {
    if (!selected || !reading || !draft?.ok) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/admin/parkings/${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reading }),
      });
      const body = (await response.json()) as { parking?: Parking; error?: string };
      const savedParking = body.parking;
      if (!response.ok || !savedParking) {
        setError(body.error ?? "保存できませんでした。");
        return;
      }
      setParkings((current) => current.map((parking) => (parking.id === savedParking.id ? savedParking : parking)));

      // 表記の保存が済んだあと、同じ写真を看板画像としても登録する。
      let imageMessage = "";
      if (saveImage && imageFile) {
        try {
          const form = new FormData();
          form.set("parking_id", savedParking.id);
          form.set("file", imageFile);
          const uploaded = await fetch("/api/admin/signboard", { method: "POST", body: form });
          const result = (await uploaded.json().catch(() => ({}))) as { error?: string };
          // 登録済みパーキング管理タブの一覧と進捗を読み直してもらう。
          if (uploaded.ok) onSignboardSaved?.();
          imageMessage = uploaded.ok
            ? "写真は看板画像としても登録しました。"
            : `ただし、写真は看板画像として登録できませんでした。${result.error ?? ""}`;
        } catch {
          imageMessage = "ただし、写真は看板画像として登録できませんでした。通信を確認してください。";
        }
      }

      setReading(null);
      setImageDataUrl("");
      setImageFile(null);
      setFileName("");
      if (fileInput.current) fileInput.current.value = "";
      setNotice(`保存しました。地図を開き直すと、この駐車場の表記が更新されています。${imageMessage}`);
    } catch {
      setError("保存できませんでした。");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <label className="block text-sm">
        地点名
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="地点名の一部"
          className="mt-1 w-full rounded-2xl border border-line bg-asphalt px-3 py-2 text-sm"
        />
      </label>
      {loading ? <p className="text-sm text-muted">駐車場を読み込んでいます…</p> : null}
      {loadError ? <p className="text-sm text-blast">{loadError}</p> : null}
      {query.trim() && matches.length === 0 && !loading ? (
        <p className="text-sm text-muted">一致する駐車場はありません。</p>
      ) : null}
      {matches.length > 0 ? (
        <ul className="overflow-hidden rounded-2xl border border-line">
          {matches.map((parking) => (
            <li key={parking.id} className={`flex items-start gap-2 border-b border-line px-4 py-3 last:border-b-0 ${parking.id === selectedId ? "bg-hazard/15" : ""}`}>
              <button type="button" onClick={() => choose(parking.id)} className="min-w-0 flex-1 text-left hover:text-hazard">
                <span className="block text-sm font-bold">{parking.name}</span>
                <span className="mt-1 block text-xs text-muted">{parking.address}</span>
              </button>
              <GoogleMapsLink
                lat={parking.latitude}
                lng={parking.longitude}
                name={parking.name}
                address={parking.address}
                className="mt-0.5 shrink-0"
              />
            </li>
          ))}
        </ul>
      ) : null}

      {selected ? (
        <section className="space-y-4 rounded-3xl border border-line bg-panel p-5">
          <div>
            <DangerBadge level={selected.danger_level} />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <h2 className="font-display text-2xl">{selected.name}</h2>
              <GoogleMapsLink lat={selected.latitude} lng={selected.longitude} name={selected.name} address={selected.address} />
            </div>
            <p className="mt-1 text-xs text-muted">{selected.address}</p>
          </div>
          <div>
            <p className="text-xs font-bold text-muted">いまの表記</p>
            <div className="mt-2">
              <NotationPreview
                summary={selected.summary_warning}
                quote={selected.quoted_text}
                damage={selected.estimated_damage}
                traps={selected.trap_types}
                preset={selected.preset}
              />
            </div>
          </div>

          <div>
            <p className="text-sm">料金表の写真をアップロード</p>
            <div
              role="button"
              tabIndex={0}
              aria-label="看板の写真を選ぶ。ドラッグ＆ドロップもできます"
              onClick={() => fileInput.current?.click()}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  fileInput.current?.click();
                }
              }}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                pickFile(event.dataTransfer.files?.[0]);
              }}
              className={`mt-1 grid min-h-40 cursor-pointer place-items-center rounded-2xl border-2 border-dashed p-4 text-center text-sm ${
                dragging ? "border-hazard bg-asphalt" : "border-line"
              }`}
            >
              {imageDataUrl ? (
                // 確認用の表示です。保存するのは、下のチェックを入れたときだけです。
                // eslint-disable-next-line @next/next/no-img-element
                <img src={imageDataUrl} alt="確認中の看板" className="max-h-72 w-full rounded-xl object-contain" />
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
              ref={fileInput}
              type="file"
              accept={IMAGE_TYPES.join(",")}
              className="hidden"
              onChange={(event) => {
                pickFile(event.target.files?.[0]);
                // 同じファイルをもう一度選んでも反応するようにする。
                event.target.value = "";
              }}
            />
            <div className="mt-2 flex flex-wrap items-center gap-3">
              {fileName ? <p className="break-all text-xs text-muted">選択中：{fileName}</p> : null}
              {imageDataUrl ? (
                <button type="button" onClick={clearFile} className="rounded-full border border-line px-3 py-0.5 text-xs font-bold">
                  選び直す
                </button>
              ) : null}
            </div>
            <p className="mt-2 text-xs leading-relaxed text-muted">
              スクリーンショットでも構いません。読み取りに使います。
            </p>
            <label className="mt-2 flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={saveImage}
                onChange={(event) => setSaveImage(event.target.checked)}
              />
              <span>
                保存するとき、この写真を看板画像としても登録する
                <span className="block text-xs text-muted">
                  公開ページにも、この写真が看板として表示されます（すでにある画像は置き換わります）。
                </span>
              </span>
            </label>
          </div>
          <button
            type="button"
            onClick={() => void readSign()}
            disabled={readingPending || !imageDataUrl}
            className="rounded-full bg-hazard px-4 py-2 text-sm font-bold text-ink disabled:opacity-60"
          >
            {readingPending ? "読み取り中…" : "看板を読み取る"}
          </button>

          {draft?.ok ? (
            <div className="space-y-3">
              <p className="text-xs font-bold text-muted">保存後の表記</p>
              <div className="flex flex-wrap gap-2">
                <DangerBadge level={draft.draft.danger_level} />
                {draft.draft.trap_types.map((trap) => (
                  <TrapBadge key={trap} trap={trap} />
                ))}
              </div>
              <NotationPreview
                summary={draft.draft.summary_warning}
                quote={draft.draft.quoted_text}
                damage={draft.draft.estimated_damage}
                traps={draft.draft.trap_types}
                preset={selected.preset}
              />
              {draft.amounts ? null : (
                <p className="text-xs leading-relaxed text-muted">
                  最大料金と、それが外れたときの金額が両方そろわないため、金額の文は出ません。
                </p>
              )}
              <p className="text-sm leading-relaxed">{draft.draft.summary_warning}</p>
              {draft.draft.quoted_text ? (
                <blockquote className="border-l-2 border-hazard pl-3 text-sm text-muted">{draft.draft.quoted_text}</blockquote>
              ) : null}
              <p className="text-xs leading-relaxed text-muted">
                保存すると、この駐車場の注記・条件・金額は、いまの読み取り結果に置き換わります。
              </p>
              <button
                type="button"
                onClick={() => void save()}
                disabled={saving}
                className="rounded-full bg-hazard px-4 py-2 text-sm font-bold text-ink disabled:opacity-60"
              >
                {saving ? "保存中…" : "この内容で保存する"}
              </button>
            </div>
          ) : null}
          {notice ? (
            <p className="text-sm leading-relaxed">
              {notice}{" "}
              <Link href={`/parking/${selected.id}`} className="font-bold text-hazard">
                この駐車場のページを見る
              </Link>
            </p>
          ) : null}
          {error ? <p className="text-sm text-blast">{error}</p> : null}
        </section>
      ) : null}
    </div>
  );
}
