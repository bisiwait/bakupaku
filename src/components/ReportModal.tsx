"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Images } from "lucide-react";
import { compressReportPhoto } from "@/lib/compress-report-photo";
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

async function errorFromResponse(response: Response): Promise<string> {
  const text = await response.text();
  try {
    const body = JSON.parse(text) as { error?: string };
    if (body.error) return body.error;
  } catch {
    // HTML や空応答
  }
  if (response.status === 413) return "写真が大きすぎます。もう一度撮って送ってください。";
  if (response.status === 502 || response.status === 504) return "看板の読み取りに時間がかかりすぎました。もう一度送ってください。";
  if (response.status >= 500) return "サーバーで読み取りに失敗しました。少し待ってからもう一度送ってください。";
  return "写真を送れませんでした。";
}

export function ReportModal({ open, parkingId = "" }: { open: boolean; parkingId?: string }) {
  const [coords, setCoords] = useState<GpsPoint | null>(null);
  const [locating, setLocating] = useState(true);
  const [previewUrl, setPreviewUrl] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [reading, setReading] = useState<SignReading | null>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);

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
      const original = new Uint8Array(await file.arrayBuffer());
      const exif = readExifGps(original);
      const place = exif ?? coords ?? (await requestCoords());
      if (place) setCoords(place);
      setLocating(false);

      if (!place && !parkingId) {
        setError("位置が分からないと報告できません。現在地を許可するか、現地で撮った写真を送ってください。");
        return;
      }

      const photo = await compressReportPhoto(file);
      if (photo.size > 3.5 * 1024 * 1024) {
        setError("写真を小さくできませんでした。少し離れて撮り直してください。");
        return;
      }
      const body = new FormData();
      body.set("photo", photo);
      if (parkingId) body.set("parkingId", parkingId);
      if (place) {
        body.set("lat", String(place.lat));
        body.set("lng", String(place.lng));
      }
      const response = await fetch("/api/report", { method: "POST", body });
      if (!response.ok) {
        setError(await errorFromResponse(response));
        return;
      }
      const payload = (await response.json()) as { error?: string; reading?: SignReading };
      setReading(payload.reading ?? null);
    } catch (sendError) {
      console.warn("[report] 写真の送信に失敗しました。", sendError);
      setError("写真を送れませんでした。通信状況を確認して、もう一度送ってください。");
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
      <input
        ref={cameraInput}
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
      <input
        ref={galleryInput}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        disabled={pending}
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void sendPhoto(file);
        }}
      />
      <button
        type="button"
        disabled={pending}
        onClick={() => cameraInput.current?.click()}
        className="mt-4 flex w-full flex-col items-center rounded-3xl bg-hazard px-4 py-8 text-ink shadow-[0_7px_0_0_rgb(0_0_0_/_0.28)] transition duration-75 hover:brightness-105 active:translate-y-[5px] active:shadow-none disabled:opacity-50"
      >
        <Camera className="h-14 w-14" strokeWidth={2.2} aria-hidden />
        <span className="mt-3 font-display text-3xl">{pending ? "看板を読み取っています…" : "看板を撮って送る"}</span>
        <span className="mt-2 text-sm font-bold">カメラが開きます</span>
      </button>
      <button
        type="button"
        disabled={pending}
        onClick={() => galleryInput.current?.click()}
        className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl border border-line bg-asphalt px-4 py-3 text-sm font-bold transition duration-75 active:scale-[0.98] active:bg-panel disabled:opacity-50"
      >
        <Images className="h-4 w-4" aria-hidden />
        アルバムから選ぶ
      </button>
      <p className="mt-3 text-sm text-muted">
        アルバムの写真でも送れます。位置は現在地か、写真に付いたGPSが必要です。
      </p>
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
