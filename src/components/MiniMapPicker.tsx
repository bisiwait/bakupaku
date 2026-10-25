"use client";

import { useEffect, useRef, useState } from "react";
import type { Map as MapLibreMap, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

type MapLibre = typeof import("maplibre-gl");

const TOKYO = { lat: 35.681, lng: 139.767 };

/** 日本国内の座標か（承認 API の検証と同じ範囲）。 */
export function inJapan(lat: number, lng: number): boolean {
  return lat >= 24 && lat <= 46 && lng >= 122 && lng <= 154;
}

/**
 * 報告の位置を、マーカーのドラッグか地図のクリックで微調整するミニマップ。
 * 座標が無い報告でも、地図をクリックすれば位置を決められる。
 */
export function MiniMapPicker({
  lat,
  lng,
  onChange,
  heightClass = "h-56",
}: {
  lat: number | null;
  lng: number | null;
  onChange: (lat: number, lng: number) => void;
  heightClass?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markerRef = useRef<Marker | null>(null);
  const libRef = useRef<MapLibre | null>(null);
  const onChangeRef = useRef(onChange);
  const initialRef = useRef({ lat, lng });
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  // 地図は1回だけ作る。位置の変化は下の effect でマーカーに反映する。
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    let map: MapLibreMap | null = null;
    const resize = new ResizeObserver(() => map?.resize());

    (async () => {
      try {
        const ml = await import("maplibre-gl");
        if (cancelled) return;
        libRef.current = ml;
        ml.setWorkerUrl("/maplibre-gl-worker.mjs");
        const start = initialRef.current;
        const hasPoint = start.lat != null && start.lng != null;
        map = new ml.Map({
          container,
          center: [hasPoint ? (start.lng as number) : TOKYO.lng, hasPoint ? (start.lat as number) : TOKYO.lat],
          zoom: hasPoint ? 17 : 5,
          minZoom: 4,
          maxZoom: 19,
          attributionControl: false,
          cooperativeGestures: true,
          locale: {
            "CooperativeGesturesHandler.WindowsHelpText": "Ctrlキーを押しながらドラッグすると地図を移動できます。",
            "CooperativeGesturesHandler.MacHelpText": "⌘キーを押しながらドラッグすると地図を移動できます。",
            "CooperativeGesturesHandler.MobileHelpText": "2本の指で地図を操作できます。",
          },
          style: "https://tiles.openfreemap.org/styles/liberty",
        });
        map.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
        map.addControl(new ml.AttributionControl({ compact: true }));
        map.on("click", (event) => {
          onChangeRef.current(event.lngLat.lat, event.lngLat.lng);
        });
        map.on("load", () => {
          if (!cancelled) setReady(true);
        });
        mapRef.current = map;
        resize.observe(container);
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();

    return () => {
      cancelled = true;
      resize.disconnect();
      markerRef.current?.remove();
      markerRef.current = null;
      map?.remove();
      mapRef.current = null;
      setReady(false);
    };
  }, []);

  // 位置が変わったら、マーカーを置く／動かす。
  useEffect(() => {
    const map = mapRef.current;
    const ml = libRef.current;
    if (!map || !ml || !ready) return;
    if (lat == null || lng == null) {
      markerRef.current?.remove();
      markerRef.current = null;
      return;
    }
    if (!markerRef.current) {
      const marker = new ml.Marker({ color: "#ff3b30", draggable: true }).setLngLat([lng, lat]).addTo(map);
      marker.on("dragend", () => {
        const point = marker.getLngLat();
        onChangeRef.current(point.lat, point.lng);
      });
      markerRef.current = marker;
      return;
    }
    const current = markerRef.current.getLngLat();
    if (Math.abs(current.lat - lat) > 1e-9 || Math.abs(current.lng - lng) > 1e-9) {
      markerRef.current.setLngLat([lng, lat]);
    }
  }, [lat, lng, ready]);

  return (
    <div>
      <div className={`relative ${heightClass} overflow-hidden rounded-2xl border border-line`}>
        <div ref={containerRef} className="h-full w-full" />
        {failed ? (
          <p className="absolute inset-0 flex items-center justify-center bg-asphalt p-4 text-center text-sm text-muted">
            地図を読み込めませんでした。
          </p>
        ) : null}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-muted">
        赤いピンをドラッグするか、地図をクリックして位置を直せます。
        {lat != null && lng != null ? (
          <span className="ml-1 tabular-nums">
            現在: {lat.toFixed(6)}, {lng.toFixed(6)}
          </span>
        ) : (
          <span className="ml-1 text-alert">まだ位置がありません。地図をクリックして指定してください。</span>
        )}
      </p>
      {lat != null && lng != null && !inJapan(lat, lng) ? (
        <p className="mt-1 text-xs text-blast">日本国内の位置にしてください。</p>
      ) : null}
    </div>
  );
}
