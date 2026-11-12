"use client";

import { useEffect, useRef, useState } from "react";
import type { GeoJSONSource, MapGeoJSONFeature, Map as MapLibreMap, MapMouseEvent } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { AreaFrame } from "@/lib/geo";
import type { Parking } from "@/lib/types";

type MapLibre = typeof import("maplibre-gl");

const SOURCE_ID = "bakupaku-parkings";
const LAYER_CIRCLE = "bakupaku-parking-circles";
const LAYER_LABEL = "bakupaku-parking-labels";

function parkingGeoJson(parkings: Parking[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: parkings.map((parking) => ({
      type: "Feature",
      id: parking.id,
      properties: {
        id: parking.id,
        level: parking.danger_level,
        name: parking.name,
      },
      geometry: {
        type: "Point",
        coordinates: [parking.longitude, parking.latitude],
      },
    })),
  };
}

function installParkingLayers(map: MapLibreMap, onPick: (id: string) => void) {
  if (map.getSource(SOURCE_ID)) return;

  map.addSource(SOURCE_ID, {
    type: "geojson",
    data: { type: "FeatureCollection", features: [] },
    promoteId: "id",
  });

  map.addLayer({
    id: LAYER_CIRCLE,
    type: "circle",
    source: SOURCE_ID,
    paint: {
      "circle-radius": ["case", ["boolean", ["feature-state", "selected"], false], 16, 13],
      "circle-color": ["match", ["get", "level"], 1, "#ffe14a", 2, "#ff7a1a", 3, "#ff3b30", "#ffe14a"],
      "circle-stroke-width": ["case", ["boolean", ["feature-state", "selected"], false], 3, 2],
      "circle-stroke-color": "#101114",
    },
  });

  map.addLayer({
    id: LAYER_LABEL,
    type: "symbol",
    source: SOURCE_ID,
    layout: {
      "text-field": ["to-string", ["get", "level"]],
      "text-size": 12,
      "text-allow-overlap": true,
      "text-ignore-placement": true,
    },
    paint: {
      "text-color": ["case", ["==", ["get", "level"], 3], "#ffffff", "#101114"],
    },
  });

  const pick = (event: MapMouseEvent & { features?: MapGeoJSONFeature[] }) => {
    const id = event.features?.[0]?.properties?.id;
    if (typeof id === "string") onPick(id);
  };

  map.on("click", LAYER_CIRCLE, pick);
  map.on("click", LAYER_LABEL, pick);
  map.on("mouseenter", LAYER_CIRCLE, () => {
    map.getCanvas().style.cursor = "pointer";
  });
  map.on("mouseleave", LAYER_CIRCLE, () => {
    map.getCanvas().style.cursor = "";
  });
}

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
  const prevSelectedRef = useRef<string | null>(null);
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

    let cancelled = false;
    let map: MapLibreMap | null = null;
    const resize = new ResizeObserver(() => map?.resize());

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
        map.on("load", () => {
          if (cancelled || !map) return;
          installParkingLayers(map, (id) => onSelectRef.current(id));
          markLoaded();
          setReady(true);
        });
        map.on("load", markLoaded);
        if (map.loaded()) {
          installParkingLayers(map, (id) => onSelectRef.current(id));
          markLoaded();
          setReady(true);
        }
        mapRef.current = map;
        resize.observe(container);
        const pending = focusRef.current;
        if (pending) {
          map.jumpTo({ center: [pending.lng, pending.lat], zoom: pending.zoom ?? 14 });
        }
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();

    return () => {
      cancelled = true;
      window.clearTimeout(slowTimer);
      resize.disconnect();
      map?.remove();
      mapRef.current = null;
      setReady(false);
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const source = map.getSource(SOURCE_ID) as GeoJSONSource | undefined;
    if (!source) return;
    source.setData(parkingGeoJson(parkings));
  }, [parkings, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const previous = prevSelectedRef.current;
    if (previous) {
      map.removeFeatureState({ source: SOURCE_ID, id: previous }, "selected");
    }
    if (selectedId) {
      map.setFeatureState({ source: SOURCE_ID, id: selectedId }, { selected: true });
    }
    prevSelectedRef.current = selectedId;
  }, [selectedId, parkings, ready]);

  useEffect(() => {
    if (!focus || !mapRef.current || !ready) return;
    const duration = focus.token === 1 ? 0 : 700;
    if (focus.bounds) {
      const { west, south, east, north } = focus.bounds;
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
