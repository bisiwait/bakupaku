const EARTH_RADIUS_M = 6_371_000;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

export function distanceMeters(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number,
): number {
  const phi1 = toRadians(fromLat);
  const phi2 = toRadians(toLat);
  const dPhi = toRadians(toLat - fromLat);
  const dLambda = toRadians(toLng - fromLng);
  const a =
    Math.sin(dPhi / 2) ** 2 +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) ** 2;

  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const CLUSTER_RADIUS_M = 8_000;

export type AreaFrame = {
  lat: number;
  lng: number;
  bounds: { west: number; south: number; east: number; north: number };
};

/** 日本国内の座標か（承認 API の検証と同じ範囲）。 */
export function inJapan(lat: number, lng: number): boolean {
  return lat >= 24 && lat <= 46 && lng >= 122 && lng <= 154;
}

export function densestArea(points: { latitude: number; longitude: number }[]): AreaFrame | null {
  if (points.length === 0) return null;

  let seed = points[0];
  let seedCount = 0;
  for (const point of points) {
    let count = 0;
    for (const other of points) {
      if (distanceMeters(point.latitude, point.longitude, other.latitude, other.longitude) <= CLUSTER_RADIUS_M) count += 1;
    }
    if (count > seedCount) {
      seed = point;
      seedCount = count;
    }
  }

  const cluster = points.filter(
    (point) => distanceMeters(seed.latitude, seed.longitude, point.latitude, point.longitude) <= CLUSTER_RADIUS_M,
  );
  const lat = cluster.reduce((sum, point) => sum + point.latitude, 0) / cluster.length;
  const lng = cluster.reduce((sum, point) => sum + point.longitude, 0) / cluster.length;
  const south = Math.min(...cluster.map((point) => point.latitude));
  const north = Math.max(...cluster.map((point) => point.latitude));
  const west = Math.min(...cluster.map((point) => point.longitude));
  const east = Math.max(...cluster.map((point) => point.longitude));
  const latPad = Math.max((north - south) * 0.2, 0.01);
  const lngPad = Math.max((east - west) * 0.2, 0.01);

  return {
    lat,
    lng,
    bounds: { west: west - lngPad, south: south - latPad, east: east + lngPad, north: north + latPad },
  };
}
