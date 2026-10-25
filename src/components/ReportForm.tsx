"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { KanbanParser } from "@/components/KanbanParser";
import { TRAP_META } from "@/lib/traps";
import { TRAP_TYPES, type DangerLevel, type Parking, type TrapType } from "@/lib/types";

const EMPTY_PARKING = {
  name: "",
  address: "",
  operatorName: "",
  latitude: "35.681236",
  longitude: "139.767125",
  dangerLevel: 2 as DangerLevel,
  summaryWarning: "",
};

export function ReportForm({ initialParkingId }: { initialParkingId: string }) {
  const [parkings, setParkings] = useState<Parking[]>([]);
  const [parkingId, setParkingId] = useState(initialParkingId);
  const [parking, setParking] = useState(EMPTY_PARKING);
  const [trapTypes, setTrapTypes] = useState<TrapType[]>([]);
  const [amount, setAmount] = useState("");
  const [comment, setComment] = useState("");
  const [photoUrl, setPhotoUrl] = useState("");
  const [factual, setFactual] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [createdId, setCreatedId] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    fetch("/api/parkings")
      .then(async (response) => {
        const body = (await response.json()) as { parkings?: Parking[] };
        if (ignore || !body.parkings) return;
        setParkings(body.parkings);
        const found = body.parkings.find((item) => item.id === initialParkingId);
        if (found) setTrapTypes(found.trap_types);
      })
      .catch(() => {
        if (!ignore) setError("地点一覧を取得できませんでした。");
      });
    return () => {
      ignore = true;
    };
  }, [initialParkingId]);

  function toggleTrap(trap: TrapType) {
    setTrapTypes((current) =>
      current.includes(trap) ? current.filter((item) => item !== trap) : [...current, trap],
    );
  }

  async function readPhoto(file: File) {
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setError("画像はPNG、JPEG、WebPにしてください。");
      return;
    }
    if (file.size > 300_000) {
      setError("画像は300KB以下にしてください。大きい場合はhttpsのURLを貼ってください。");
      return;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("read"));
      reader.readAsDataURL(file);
    });
    setPhotoUrl(dataUrl);
    setError("");
  }

  async function submit() {
    setPending(true);
    setError("");
    const creating = parkingId === "__new";
    const payload = {
      factual,
      trapTypes,
      comment,
      photoUrl,
      actualPaidAmount: amount === "" ? null : Number(amount),
      parkingId: creating ? null : parkingId,
      parking: creating
        ? {
            ...parking,
            latitude: Number(parking.latitude),
            longitude: Number(parking.longitude),
            trapTypes,
            summaryWarning: parking.summaryWarning,
          }
        : null,
    };

    try {
      const response = await fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await response.json()) as { error?: string; parking?: Parking };
      if (!response.ok || !body.parking) {
        setError(body.error ?? "投稿できませんでした。");
        return;
      }
      setCreatedId(body.parking.id);
    } catch {
      setError("投稿できませんでした。");
    } finally {
      setPending(false);
    }
  }

  if (createdId) {
    return (
      <div className="rounded-3xl border border-line bg-panel p-6">
        <h2 className="font-display text-3xl">表記メモを受け付けました</h2>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          看板の転記として保存しました。運営者への評価としては扱いません。
        </p>
        <Link href={`/parking/${createdId}`} className="mt-5 inline-flex rounded-full bg-hazard px-4 py-2 font-bold text-ink">
          地点を見る
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <KanbanParser
        onApply={({ trapTypes: nextTraps, summary, dangerLevel }) => {
          setTrapTypes(nextTraps);
          setParking((current) => ({
            ...current,
            dangerLevel,
            summaryWarning: current.summaryWarning || summary,
          }));
          setComment((current) => current || summary);
        }}
      />
      <form
        className="space-y-4 rounded-3xl border border-line bg-panel p-5"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <label className="block text-sm">
          地点
          <select
            value={parkingId}
            onChange={(event) => {
              const next = event.target.value;
              setParkingId(next);
              const found = parkings.find((item) => item.id === next);
              if (found) setTrapTypes(found.trap_types);
            }}
            className="mt-1 w-full rounded-xl border border-line bg-asphalt px-3 py-2"
          >
            <option value="">選択してください</option>
            <option value="__new">新しい地点を登録する</option>
            {parkings.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        {parkingId === "__new" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm sm:col-span-2">
              地点名
              <input
                value={parking.name}
                onChange={(event) => setParking({ ...parking, name: event.target.value })}
                className="mt-1 w-full rounded-xl border border-line bg-asphalt px-3 py-2"
              />
            </label>
            <label className="text-sm sm:col-span-2">
              住所
              <input
                value={parking.address}
                onChange={(event) => setParking({ ...parking, address: event.target.value })}
                className="mt-1 w-full rounded-xl border border-line bg-asphalt px-3 py-2"
              />
            </label>
            <label className="text-sm sm:col-span-2">
              看板に書かれた運営名（任意）
              <input
                value={parking.operatorName}
                onChange={(event) => setParking({ ...parking, operatorName: event.target.value })}
                className="mt-1 w-full rounded-xl border border-line bg-asphalt px-3 py-2"
              />
            </label>
            <label className="text-sm">
              緯度
              <input
                value={parking.latitude}
                onChange={(event) => setParking({ ...parking, latitude: event.target.value })}
                className="mt-1 w-full rounded-xl border border-line bg-asphalt px-3 py-2"
              />
            </label>
            <label className="text-sm">
              経度
              <input
                value={parking.longitude}
                onChange={(event) => setParking({ ...parking, longitude: event.target.value })}
                className="mt-1 w-full rounded-xl border border-line bg-asphalt px-3 py-2"
              />
            </label>
            <label className="text-sm">
              表示上のリスク
              <select
                value={parking.dangerLevel}
                onChange={(event) =>
                  setParking({ ...parking, dangerLevel: Number(event.target.value) as DangerLevel })
                }
                className="mt-1 w-full rounded-xl border border-line bg-asphalt px-3 py-2"
              >
                <option value={1}>1 注意</option>
                <option value={2}>2 警戒</option>
                <option value={3}>3 上限適用外リスク</option>
              </select>
            </label>
            <label className="text-sm sm:col-span-2">
              看板の注記
              <textarea
                value={parking.summaryWarning}
                onChange={(event) => setParking({ ...parking, summaryWarning: event.target.value })}
                rows={4}
                className="mt-1 w-full rounded-xl border border-line bg-asphalt px-3 py-2"
              />
            </label>
            <div className="sm:col-span-2">
              <button
                type="button"
                className="text-sm text-hazard"
                onClick={() => {
                  if (!navigator.geolocation) return;
                  navigator.geolocation.getCurrentPosition((position) => {
                    setParking((current) => ({
                      ...current,
                      latitude: position.coords.latitude.toFixed(6),
                      longitude: position.coords.longitude.toFixed(6),
                    }));
                  });
                }}
              >
                現在地を緯度経度に入れる
              </button>
            </div>
          </div>
        ) : null}
        <fieldset>
          <legend className="text-sm font-bold">例外条件</legend>
          <div className="mt-2 grid gap-2">
            {TRAP_TYPES.map((trap) => (
              <label key={trap} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={trapTypes.includes(trap)} onChange={() => toggleTrap(trap)} />
                {TRAP_META[trap].name}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="block text-sm">
          支払額（任意、円）
          <input
            type="number"
            min={0}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            className="mt-1 w-full rounded-xl border border-line bg-asphalt px-3 py-2"
          />
        </label>
        <label className="block text-sm">
          看板に何と書いてあり、いくらだったか
          <textarea
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            rows={5}
            placeholder="看板の注記に「土日祝は最大料金適用外」とありました。土曜に4時間停めて4,800円でした。"
            className="mt-1 w-full rounded-xl border border-line bg-asphalt px-3 py-2"
          />
        </label>
        <label className="block text-sm">
          写真のhttps URL
          <input
            value={photoUrl.startsWith("data:") ? "" : photoUrl}
            onChange={(event) => setPhotoUrl(event.target.value)}
            placeholder="https://"
            className="mt-1 w-full rounded-xl border border-line bg-asphalt px-3 py-2"
          />
        </label>
        <label className="block text-sm">
          または画像ファイル（300KB以下）
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="mt-1 block w-full text-sm"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void readPhoto(file);
            }}
          />
        </label>
        {photoUrl.startsWith("data:") ? <p className="text-xs text-muted">画像を添付しました。</p> : null}
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={factual} onChange={(event) => setFactual(event.target.checked)} className="mt-1" />
          運営者への評価ではなく、看板に書かれていた条件、または実際の請求額を書いています。
        </label>
        {error ? <p className="text-sm text-blast">{error}</p> : null}
        <button
          type="submit"
          disabled={pending || !factual || !parkingId}
          className="rounded-full bg-hazard px-5 py-3 font-bold text-ink disabled:opacity-50"
        >
          {pending ? "送信中…" : "表記メモを送る"}
        </button>
      </form>
    </div>
  );
}
