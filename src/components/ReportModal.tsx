"use client";

import { useEffect, useState } from "react";
import { readExifGps, type GpsPoint } from "@/lib/exif-gps";
import { TRAP_META } from "@/lib/traps";
import type { TrapType } from "@/lib/types";

const GEO_OPTIONS: PositionOptions = { enableHighAccuracy: true, timeout: 6000, maximumAge: 30000 };

const TRAP_LABELS: Record<string, string> = {
  ROOM_LIMITED: "車室限定上限",
  OTHER_RESTRICTION: "その他の除外条件",
  NONE: "上限が外れる注記は未検出",
};

type SignReading = {
  parking_name: string;
  trap_type: string;
  sign_notes: string;
  estimated_damage: number;
  summary: string;
};

function requestCoords(): Promise<GpsPoint | null> {
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    console.warn("[report] このブラウザでは現在地を取得できません。");
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({ lat: position.coords.latitude, lng: position.coords.longitude }),
      (error) => {
        console.warn("[report] 現在地を取得できませんでした。", error.message);
        resolve(null);
      },
      GEO_OPTIONS,
    );
  });
}

function trapLabel(value: string): string {
  if (value in TRAP_META) return TRAP_META[value as TrapType].name;
  return TRAP_LABELS[value] ?? value;
}

export function ReportModal({ open, parkingId = "" }: { open: boolean; parkingId?: string }) {
  const [coords, setCoords] = useState<GpsPoint | null>(null);
  const [locating, setLocating] = useState(true);
  const [previewUrl, setPreviewUrl] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [reading, setReading] = useState<SignReading | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLocating(true);
    void requestCoords().then((point) => {
      if (cancelled) return;
      if (point) setCoords(point);
      setLocating(false);
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  if (!open) return null;

  async function sendPhoto(file: File) {
    setError("");
    setReading(null);
    setPreviewUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      return URL.createObjectURL(file);
    });
    setPending(true);
    setLocating(true);
    try {
      const exif = readExifGps(new Uint8Array(await file.arrayBuffer()));
      const place = exif ?? coords ?? (await requestCoords());
      if (place) setCoords(place);
      setLocating(false);

      if (!place && !parkingId) {
        setError("位置が分からないと報告できません。現在地を許可するか、現地で撮った写真を送ってください。");
        return;
      }

      const body = new FormData();
      body.set("photo", file);
      if (parkingId) body.set("parkingId", parkingId);
      if (place) {
        body.set("lat", String(place.lat));
        body.set("lng", String(place.lng));
      }
      const response = await fetch("/api/report", { method: "POST", body });
      const payload = (await response.json()) as { error?: string; reading?: SignReading };
      if (!response.ok) {
        setError(payload.error ?? "写真を送れませんでした。");
        return;
      }
      setReading(payload.reading ?? null);
    } catch (sendError) {
      console.warn("[report] 写真の送信に失敗しました。", sendError);
      setError("写真を送れませんでした。");
    } finally {
      setPending(false);
      setLocating(false);
    }
  }

  return (
    <div className="rounded-3xl border border-line bg-panel p-5">
      <p className="text-sm text-muted">
        {locating
          ? "📍 位置情報取得中..."
          : coords
            ? "📍 現在地取得済み"
            : parkingId
              ? "📍 地図の地点を使います"
              : "📍 位置がまだありません。現在地を許可してください"}
      </p>
      <label className="mt-3 flex cursor-pointer flex-col items-center rounded-2xl border border-dashed border-line px-4 py-10 text-center">
        <span className="font-display text-3xl">{pending ? "看板を読み取っています…" : "看板を撮って送る"}</span>
        <span className="mt-2 text-sm text-muted">現地で撮ってください。位置が分からない写真は受け付けません。</span>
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
      {reading ? (
        <div className="mt-4 text-sm leading-relaxed">
          <h2 className="font-display text-2xl">報告を受け付けました</h2>
          <p className="mt-2 text-muted">確認が終わるまで、地図の駐車場には出ません。</p>
          <p className="mt-3 font-bold">{reading.parking_name}</p>
          <p className="mt-1">{trapLabel(reading.trap_type)}</p>
          {reading.summary ? <p className="mt-2">{reading.summary}</p> : null}
          {reading.sign_notes ? <p className="mt-2 text-muted">{reading.sign_notes}</p> : null}
        </div>
      ) : null}
      {error ? <p className="mt-4 text-sm text-blast">{error}</p> : null}
    </div>
  );
}
