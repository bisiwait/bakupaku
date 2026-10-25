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
  const onSelectRef = useRef(onSelect);
  const initialViewRef = useRef(initialView);
  initialViewRef.current = initialView;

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

    (async () => {
      const ml = await import("maplibre-gl");
      if (cancelled) return;
      libRef.current = ml;
      // Turbopack のチャンク横には worker が置かれないため、public の実体を明示する。
      ml.setWorkerUrl("/maplibre-gl-worker.mjs");
      const view = initialViewRef.current;
      map = new ml.Map({
        container,
        center: [view.lng, view.lat],
        zoom: 12,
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
      map.on("load", () => {
        if (!cancelled) setReady(true);
      });
      mapRef.current = map;
      resize.observe(container);
    })();

    return () => {
      cancelled = true;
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
      mapRef.current.fitBounds(
        [
          [west, south],
          [east, north],
        ],
        { padding: 48, maxZoom: 13, duration },
      );
      return;
    }
    mapRef.current.flyTo({ center: [focus.lng, focus.lat], zoom: focus.zoom ?? 14, duration });
  }, [focus, ready]);

  return <div ref={containerRef} className="h-full w-full" />;
}
