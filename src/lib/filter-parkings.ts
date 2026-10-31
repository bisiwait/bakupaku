import { distanceMeters } from "@/lib/geo";
import type { Parking, ParkingQuery } from "@/lib/types";

function matchesKeyword(parking: Parking, keyword: string): boolean {
  return [parking.name, parking.address, parking.operator_name, parking.summary_warning, parking.quoted_text].some(
    (value) => (value ?? "").toLocaleLowerCase("ja-JP").includes(keyword),
  );
}

export function firstParkingMatch(parkings: Parking[], rawQuery: string): Parking | null {
  const keyword = rawQuery.trim().toLocaleLowerCase("ja-JP");
  if (!keyword) return null;
  const byPlace = parkings.find((parking) =>
    [parking.name, parking.address].some((value) => (value ?? "").toLocaleLowerCase("ja-JP").includes(keyword)),
  );
  if (byPlace) return byPlace;
  return parkings.find((parking) => matchesKeyword(parking, keyword)) ?? null;
}

export function filterParkings(parkings: Parking[], query: ParkingQuery): Parking[] {
  let rows = parkings;

  if (query.danger && query.danger.length > 0) {
    const danger = new Set(query.danger);
    rows = rows.filter((parking) => danger.has(parking.danger_level));
  }

  if (query.traps && query.traps.length > 0) {
    const traps = query.traps;
    rows = rows.filter((parking) => traps.some((trap) => parking.trap_types.includes(trap)));
  }

  const keyword = query.q?.trim().toLocaleLowerCase("ja-JP");
  if (keyword) {
    rows = rows.filter((parking) => matchesKeyword(parking, keyword));
  }

  if (query.lat != null && query.lng != null) {
    const radius = query.radius ?? 4000;
    rows = rows
      .map((parking) => ({
        ...parking,
        distance_m: Math.round(
          distanceMeters(query.lat as number, query.lng as number, parking.latitude, parking.longitude),
        ),
      }))
      .filter((parking) => (parking.distance_m ?? Number.POSITIVE_INFINITY) <= radius)
      .sort((a, b) => (a.distance_m ?? 0) - (b.distance_m ?? 0));
  } else if (rows.some((parking) => parking.distance_m != null)) {
    rows = [...rows].sort((a, b) => (a.distance_m ?? 0) - (b.distance_m ?? 0));
  } else {
    rows = [...rows].sort(
      (a, b) =>
        b.danger_level - a.danger_level ||
        (b.estimated_damage ?? 0) - (a.estimated_damage ?? 0) ||
        a.name.localeCompare(b.name, "ja"),
    );
  }

  return rows.slice(0, 1500);
}
