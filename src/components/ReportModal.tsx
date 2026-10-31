"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Images } from "lucide-react";
import { MiniMapPicker } from "@/components/MiniMapPicker";
import { compressReportPhoto } from "@/lib/compress-report-photo";
import { readExifGps, type GpsPoint } from "@/lib/exif-gps";
import { inJapan } from "@/lib/geo";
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

function usablePoint(point: GpsPoint | null): GpsPoint | null {
  if (!point || !inJapan(point.lat, point.lng)) return null;
  return point;
}

async function readPhotoGps(file: File): Promise<GpsPoint | null> {
  try {
    return usablePoint(readExifGps(new Uint8Array(await file.arrayBuffer())));
  } catch {
    return null;
  }
}

function captureFileName(file: File): string {
  const stamp = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })
    .format(new Date())
    .replace(/[: ]/g, "-");
  const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  return `bakupaku-kanban-${stamp}.${ext}`;
}

/** カメラ撮影はブラウザがアルバムに残さないことが多いので、撮った原版を端末へ保存する。 */
function saveCaptureToDevice(file: File) {
  try {
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = captureFileName(file);
    link.rel = "noopener";
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    window.setTimeout(() => {
      link.remove();
      URL.revokeObjectURL(url);
    }, 2_000);
  } catch (error) {
    console.warn("[report] 端末への保存に失敗しました。", error);
  }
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
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pickPoint, setPickPoint] = useState<GpsPoint | null>(null);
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

  useEffect(() => {
    if (!pendingFile || coords) return;
    let cancelled = false;
    void requestCoords().then((point) => {
      if (!cancelled && point) setCoords(point);
    });
    return () => {
      cancelled = true;
    };
  }, [pendingFile, coords]);

  if (!open) return null;

  async function uploadPhoto(file: File, place: GpsPoint | null) {
    const photo = await compressReportPhoto(file);
    if (photo.size > 3.5 * 1024 * 1024 || !/^image\/(jpeg|png|webp|gif)$/i.test(photo.type)) {
      setError("この写真は送れません。JPEG などで選び直すか、黄色いボタンから撮り直してください。");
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
    setPendingFile(null);
    setPickPoint(null);
    setReading(payload.reading ?? null);
  }

  async function sendPhoto(file: File, source: "camera" | "gallery") {
    setError("");
    setReading(null);
    setPendingFile(null);
    setPickPoint(null);
    setPreviewUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      return URL.createObjectURL(file);
    });
    setPending(true);
    try {
      if (parkingId) {
        await uploadPhoto(file, usablePoint(coords));
        return;
      }

      const photoGps = await readPhotoGps(file);
      if (photoGps) {
        await uploadPhoto(file, photoGps);
        return;
      }

      if (source === "camera") {
        const here = usablePoint(coords) ?? usablePoint(await requestCoords());
        if (here) {
          setCoords(here);
          await uploadPhoto(file, here);
          return;
        }
      }

      setPendingFile(file);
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
        {parkingId
          ? "地図で選んだ駐車場の場所を使います。"
          : pendingFile
            ? "写真に撮影場所が入っていません。いまいる場所の周辺です。駐車場の位置を地図で指定してください。"
            : locating
              ? "いまいる場所を確認しています…"
              : "現地で送るか、帰宅してからアルバムで送れます。写真に場所があればそれを使います。"}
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
          if (file) {
            saveCaptureToDevice(file);
            void sendPhoto(file, "camera");
          }
        }}
      />
      <input
        ref={galleryInput}
        type="file"
        accept="image/*"
        disabled={pending}
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void sendPhoto(file, "gallery");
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
        <span className="mt-2 text-sm font-bold">カメラが開きます。撮った写真はこの端末にも残します</span>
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
        カメラアプリで位置情報をオンにして撮ると、自宅からでも駐車場の場所で送れます。場所が入っていない写真は、地図で指定します。
      </p>
      {previewUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={previewUrl}
          alt="送った看板写真"
          className={`mt-4 w-full rounded-2xl border border-line object-contain ${pendingFile ? "max-h-40" : "max-h-72"}`}
        />
      ) : null}
      {pendingFile && !reading ? (
        <div className="mt-4">
          <MiniMapPicker
            lat={pickPoint?.lat ?? null}
            lng={pickPoint?.lng ?? null}
            startLat={coords?.lat ?? null}
            startLng={coords?.lng ?? null}
            heightClass="h-80 sm:h-96"
            onChange={(lat, lng) => setPickPoint({ lat, lng })}
          />
          <button
            type="button"
            disabled={pending || !pickPoint}
            onClick={() => {
              const place = usablePoint(pickPoint);
              if (!place) {
                setError("日本国内の位置を指定してください。");
                return;
              }
              setPending(true);
              setError("");
              void uploadPhoto(pendingFile, place).finally(() => setPending(false));
            }}
            className="mt-3 w-full rounded-full bg-hazard px-4 py-3 font-bold text-ink disabled:opacity-50"
          >
            {pending ? "看板を読み取っています…" : "この位置で送る"}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              setPendingFile(null);
              setPickPoint(null);
              setPreviewUrl((current) => {
                if (current) URL.revokeObjectURL(current);
                return "";
              });
            }}
            className="mt-2 w-full rounded-full border border-line px-4 py-2 text-sm font-bold disabled:opacity-50"
          >
            写真を選び直す
          </button>
        </div>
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
