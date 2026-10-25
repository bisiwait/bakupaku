"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { CautionCallout } from "@/components/CautionCallout";
import { DamageAmount } from "@/components/DamageAmount";
import { DangerBadge, TrapBadge } from "@/components/TrapBadge";
import { readCautionAmounts } from "@/lib/caution-amounts";
import { hasBillableDamage, missingDamageNote } from "@/lib/damage-note";
import { signDraftFromReading } from "@/lib/kanban-sign";
import { mapPageError } from "@/lib/image-url";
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

export function AdminSignDesk() {
  const [parkings, setParkings] = useState<Parking[]>([]);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [imageDataUrl, setImageDataUrl] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [fileName, setFileName] = useState("");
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
    setImageUrl("");
    setFileName("");
    if (fileInput.current) fileInput.current.value = "";
    setError("");
    setNotice("");
  }

  function clearFile() {
    setImageDataUrl("");
    setFileName("");
    if (fileInput.current) fileInput.current.value = "";
  }

  async function readSign() {
    const url = imageUrl.trim();
    const mapError = url ? mapPageError(url) : null;
    if (mapError) {
      setError(mapError);
      return;
    }
    if (!imageDataUrl && !url) {
      setError("看板の写真を選ぶか、画像のURLを入力してください。");
      return;
    }
    setReadingPending(true);
    setError("");
    setNotice("");
    setReading(null);
    try {
      const response = await fetch(url ? "/api/admin/parse-kanban" : "/api/parse-kanban", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(url ? { imageUrl: url } : { imageDataUrl }),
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
      setReading(null);
      setImageDataUrl("");
      setImageUrl("");
      setFileName("");
      if (fileInput.current) fileInput.current.value = "";
      setNotice("保存しました。地図を開き直すと、この駐車場の表記が更新されています。");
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
            <li key={parking.id} className="border-b border-line last:border-b-0">
              <button
                type="button"
                onClick={() => choose(parking.id)}
                className={`block w-full px-4 py-3 text-left ${parking.id === selectedId ? "bg-hazard/15" : "hover:bg-panel"}`}
              >
                <span className="block text-sm font-bold">{parking.name}</span>
                <span className="mt-1 block text-xs text-muted">{parking.address}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {selected ? (
        <section className="space-y-4 rounded-3xl border border-line bg-panel p-5">
          <div>
            <DangerBadge level={selected.danger_level} />
            <h2 className="mt-2 font-display text-2xl">{selected.name}</h2>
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

          <label className="block text-sm">
            画像のURL（https）
            <input
              type="url"
              inputMode="url"
              value={imageUrl}
              placeholder="https://"
              onChange={(event) => {
                setImageUrl(event.target.value);
                setReading(null);
                setNotice("");
                setError("");
                clearFile();
              }}
              className="mt-1 w-full rounded-2xl border border-line bg-asphalt px-3 py-2 text-sm"
            />
          </label>
          <p className="text-xs leading-relaxed text-muted">
            アドレスバーの地図ページは読めません。写真を開いた画像アドレスか、スクリーンショットのファイルを使ってください。URLもファイルも保存しません。
          </p>
          <label className="block text-sm">
            または料金表の写真（JPEG / PNG / WebP / GIF、4MB以下）
            <input
              ref={fileInput}
              type="file"
              accept={IMAGE_TYPES.join(",")}
              className="mt-1 block w-full text-sm"
              onChange={(event) => {
                const file = event.target.files?.[0];
                setReading(null);
                setNotice("");
                if (!file) {
                  setImageDataUrl("");
                  setFileName("");
                  return;
                }
                setImageUrl("");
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
                    setFileName(file.name);
                    setError("");
                  })
                  .catch(() => setError("画像を読み込めませんでした。"));
              }}
            />
          </label>
          {fileName ? <p className="text-xs text-muted">{fileName}</p> : null}
          {imageDataUrl || (imageUrl.trim() && !mapPageError(imageUrl)) ? (
            // 確認用の表示だけです。URLもファイルもデータベースには保存しません。
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={imageDataUrl || imageUrl.trim()}
              alt="確認中の看板"
              className="max-h-72 rounded-2xl border border-line object-contain"
            />
          ) : null}
          <button
            type="button"
            onClick={() => void readSign()}
            disabled={readingPending || (!imageDataUrl && !imageUrl.trim())}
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
