import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { inJapan } from "@/lib/geo";

const USER_AGENT = "bakupaku-map/1.0 (https://bakupaku.vercel.app; contact via site)";
const MIN_INTERVAL_MS = 1100;
const cache = new Map<string, { at: number; body: PlaceBody | null }>();
let lastCall = 0;

type PlaceBody = {
  lat: number;
  lng: number;
  bounds: { west: number; south: number; east: number; north: number } | null;
  label: string;
};

type NominatimHit = {
  lat?: string;
  lon?: string;
  boundingbox?: string[];
  display_name?: string;
  addresstype?: string;
  type?: string;
};

function jsonError(error: string, status: number) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

function asBounds(box: string[] | undefined): PlaceBody["bounds"] {
  if (!box || box.length < 4) return null;
  const south = Number(box[0]);
  const north = Number(box[1]);
  const west = Number(box[2]);
  const east = Number(box[3]);
  if (![south, north, west, east].every(Number.isFinite)) return null;
  if (north - south > 5 || east - west > 5) return null;
  return { west, south, east, north };
}

async function waitForNominatim() {
  const wait = lastCall + MIN_INTERVAL_MS - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastCall = Date.now();
}

export async function GET(request: NextRequest) {
  await connection();
  const raw = request.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (raw.length < 2 || raw.length > 40) {
    return jsonError("地名は2文字以上で入力してください。", 400);
  }

  const key = raw.toLocaleLowerCase("ja-JP");
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < 24 * 60 * 60 * 1000) {
    if (!cached.body) return jsonError("その地名は見つかりませんでした。", 404);
    return Response.json(cached.body, { headers: { "Cache-Control": "public, s-maxage=86400" } });
  }

  await waitForNominatim();
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", raw);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", "1");
  url.searchParams.set("countrycodes", "jp");
  url.searchParams.set("accept-language", "ja");

  let hits: NominatimHit[] = [];
  try {
    const response = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return jsonError("地名を調べられませんでした。", 502);
    hits = (await response.json()) as NominatimHit[];
  } catch {
    return jsonError("地名を調べられませんでした。", 502);
  }

  const hit = hits[0];
  const lat = Number(hit?.lat);
  const lng = Number(hit?.lon);
  if (!hit || !Number.isFinite(lat) || !Number.isFinite(lng) || !inJapan(lat, lng)) {
    cache.set(key, { at: Date.now(), body: null });
    return jsonError("その地名は見つかりませんでした。", 404);
  }
  if (hit.addresstype === "country" || hit.type === "country") {
    cache.set(key, { at: Date.now(), body: null });
    return jsonError("その地名は見つかりませんでした。", 404);
  }

  const body: PlaceBody = {
    lat,
    lng,
    bounds: asBounds(hit.boundingbox),
    label: typeof hit.display_name === "string" ? hit.display_name.slice(0, 80) : raw,
  };
  cache.set(key, { at: Date.now(), body });
  return Response.json(body, { headers: { "Cache-Control": "public, s-maxage=86400" } });
}
