"use client";

import { useEffect, useRef, useState } from "react";
import type { Map as MapLibreMap, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { AreaFrame } from "@/lib/geo";
import type { Parking } from "@/lib/types";

type MapLibre = typeof import("maplibre-gl");

export function MapCanvas({
  parkings,
  selectedId,
  initialView,
  focus,
  onSelect,
}: {
  parkings: Parking[];
  selectedId: string | null;
  initialView: AreaFrame;
  focus: { lat: number; lng: number; zoom?: number; bounds?: AreaFrame["bounds"]; token: number } | null;
  onSelect: (id: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const libRef = useRef<MapLibre | null>(null);
  const markersRef = useRef<Map<string, Marker>>(new Map());
  const [ready, setReady] = useState(false);
  const [slow, setSlow] = useState(false);
  const [failed, setFailed] = useState(false);
  const onSelectRef = useRef(onSelect);
  const initialViewRef = useRef(initialView);
  const focusRef = useRef(focus);
  initialViewRef.current = initialView;
  focusRef.current = focus;

  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const markers = markersRef.current;
    let cancelled = false;
    let map: MapLibreMap | null = null;
    const resize = new ResizeObserver(() => map?.resize());

    // 地図が読めないまま待つときだけ案内する。読めたあとはツールを止める。
    const slowTimer = window.setTimeout(() => {
      if (!cancelled && !map?.loaded()) setSlow(true);
    }, 15_000);
    const markLoaded = () => {
      if (cancelled) return;
      window.clearTimeout(slowTimer);
      setSlow(false);
    };

    (async () => {
      try {
      const ml = await import("maplibre-gl");
      if (cancelled) return;
      libRef.current = ml;
      // Turbopack のチャンク横には worker が置かれないため、public の実体を明示する。
      ml.setWorkerUrl("/maplibre-gl-worker.mjs");
      const view = initialViewRef.current;
      map = new ml.Map({
        container,
        center: [view.lng, view.lat],
        zoom: 13,
        minZoom: 4,
        maxZoom: 19,
        attributionControl: false,
        cooperativeGestures: !window.matchMedia("(max-width: 899px)").matches,
        locale: {
          "CooperativeGesturesHandler.WindowsHelpText": "Ctrlキーを押しながらドラッグすると地図を移動できます。",
          "CooperativeGesturesHandler.MacHelpText": "⌘キーを押しながらドラッグすると地図を移動できます。",
          "CooperativeGesturesHandler.MobileHelpText": "2本の指で地図を操作できます。",
        },
        style: "https://tiles.openfreemap.org/styles/liberty",
      });
      map.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
      map.addControl(new ml.AttributionControl({ compact: true }));
      map.on("load", markLoaded);
      if (map.loaded()) markLoaded();
      mapRef.current = map;
      resize.observe(container);
      // 印やカメラの操作は、背景の地図タイルの読み込みを待たずにできる。
      // 地点が先に届いても、タイルが遅くても、印はすぐ出す。
      const pending = focusRef.current;
      if (pending) {
        map.jumpTo({ center: [pending.lng, pending.lat], zoom: pending.zoom ?? 14 });
      }
      setReady(true);
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();

    return () => {
      cancelled = true;
      window.clearTimeout(slowTimer);
      resize.disconnect();
      markers.forEach((marker) => marker.remove());
      markers.clear();
      map?.remove();
      mapRef.current = null;
      setReady(false);
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const ml = libRef.current;
    if (!map || !ml || !ready) return;

    markersRef.current.forEach((marker) => marker.remove());
    markersRef.current.clear();

    for (const parking of parkings) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "map-pin";
      if (parking.id === selectedId) button.classList.add("is-selected");
      button.dataset.level = String(parking.danger_level);
      button.textContent = String(parking.danger_level);
      button.title = parking.name;
      button.setAttribute("aria-label", parking.name);
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        onSelectRef.current(parking.id);
      });

      const marker = new ml.Marker({ element: button, anchor: "center" })
        .setLngLat([parking.longitude, parking.latitude])
        .addTo(map);
      if (parking.id === selectedId) button.classList.add("is-selected");
      markersRef.current.set(parking.id, marker);
    }
  }, [parkings, ready, selectedId]);

  useEffect(() => {
    const markers = markersRef.current;
    const apply = () => {
      markers.forEach((marker, id) => {
        marker.getElement().classList.toggle("is-selected", id === selectedId);
      });
    };
    apply();
    const frame = requestAnimationFrame(apply);
    return () => cancelAnimationFrame(frame);
  }, [selectedId, parkings, ready]);

  useEffect(() => {
    if (!focus || !mapRef.current || !ready) return;
    const duration = focus.token === 1 ? 0 : 700;
    if (focus.bounds) {
      const { west, south, east, north } = focus.bounds;
      // 範囲に収まるズームから、さらに1段階寄せる。
      const camera = mapRef.current.cameraForBounds(
        [
          [west, south],
          [east, north],
        ],
        { padding: 48, maxZoom: 13 },
      );
      if (camera && camera.center) {
        const center = camera.center as { lng: number; lat: number } | [number, number];
        mapRef.current.easeTo({
          center,
          zoom: Math.min((camera.zoom ?? 12) + 1, 14),
          duration,
        });
        return;
      }
      mapRef.current.fitBounds(
        [
          [west, south],
          [east, north],
        ],
        { padding: 48, maxZoom: 14, duration },
      );
      return;
    }
    mapRef.current.flyTo({ center: [focus.lng, focus.lat], zoom: focus.zoom ?? 14, duration });
  }, [focus, ready]);

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />
      {failed ? (
        <p className="absolute inset-0 grid place-items-center bg-asphalt p-6 text-center text-sm leading-relaxed text-muted">
          地図を表示できませんでした。ブラウザを最新にするか、別のブラウザで開いてください。
        </p>
      ) : null}
      {slow && !failed ? (
        <p className="pointer-events-none absolute bottom-12 left-1/2 w-[85%] -translate-x-1/2 rounded-2xl bg-white/95 px-3 py-2 text-center text-xs text-ink shadow">
          地図の読み込みに時間がかかっています。電波のよい場所で、ページを開き直してください。
        </p>
      ) : null}
    </div>
  );
}
