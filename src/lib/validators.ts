import type { DangerLevel, SimulateInput, TrapType } from "@/lib/types";
import { TRAP_TYPES } from "@/lib/types";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const FACT_PATTERN = /看板|料金|円|注記|記載|最大|車室|入庫|出庫|時間|祝|平日|再入|0時|24時|２４時/;

export type NewParkingInput = {
  name: string;
  address: string | null;
  operatorName: string | null;
  latitude: number;
  longitude: number;
  dangerLevel: DangerLevel;
  trapTypes: TrapType[];
  summaryWarning: string;
  estimatedDamage: number | null;
  photoUrl: string | null;
};

export type NewReportInput = {
  parkingId: string | null;
  parking: NewParkingInput | null;
  trapTypes: TrapType[];
  actualPaidAmount: number | null;
  comment: string;
  photoUrl: string;
};

export type Valid<T> = { ok: true; value: T } | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTrap(value: unknown): value is TrapType {
  return typeof value === "string" && (TRAP_TYPES as readonly string[]).includes(value);
}

function uniqueTraps(values: unknown): TrapType[] | null {
  if (!Array.isArray(values) || values.some((value) => !isTrap(value))) return null;
  const seen = new Set<TrapType>();
  const traps: TrapType[] = [];
  for (const value of values) {
    if (!seen.has(value)) {
      seen.add(value);
      traps.push(value);
    }
  }
  return traps;
}

export function isAllowedPhoto(value: string): boolean {
  if (value.length < 8 || value.length > 450_000) return false;
  if (/^https:\/\/\S+$/i.test(value)) return true;
  return /^data:image\/(png|jpeg|jpg|webp|svg\+xml);/i.test(value);
}

function optionalText(value: unknown, max: number): string | null | undefined {
  if (value == null || value === "") return null;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed.length > max) return undefined;
  return trimmed.length === 0 ? null : trimmed;
}

export function parseNewParking(value: unknown): Valid<NewParkingInput> {
  if (!isRecord(value)) return { ok: false, error: "地点の形式が不正です。" };

  const name = typeof value.name === "string" ? value.name.trim() : "";
  if (name.length < 1 || name.length > 80) {
    return { ok: false, error: "地点名は1〜80文字にしてください。" };
  }

  const address = optionalText(value.address, 160);
  const operatorName = optionalText(value.operatorName ?? value.operator_name, 100);
  if (address === undefined || operatorName === undefined) {
    return { ok: false, error: "住所または記載名が長すぎます。" };
  }

  const latitude = Number(value.latitude);
  const longitude = Number(value.longitude);
  if (!Number.isFinite(latitude) || latitude < 24 || latitude > 46) {
    return { ok: false, error: "緯度は日本国内（24〜46）で指定してください。" };
  }
  if (!Number.isFinite(longitude) || longitude < 122 || longitude > 154) {
    return { ok: false, error: "経度は日本国内（122〜154）で指定してください。" };
  }

  const danger = Number(value.dangerLevel ?? value.danger_level);
  if (danger !== 1 && danger !== 2 && danger !== 3) {
    return { ok: false, error: "危険度は1、2、3のいずれかです。" };
  }

  const trapTypes = uniqueTraps(value.trapTypes ?? value.trap_types);
  if (!trapTypes || trapTypes.length < 1) {
    return { ok: false, error: "看板の例外条件を1つ以上選んでください。" };
  }

  const summaryWarning =
    typeof (value.summaryWarning ?? value.summary_warning) === "string"
      ? String(value.summaryWarning ?? value.summary_warning).trim()
      : "";
  if (summaryWarning.length < 10 || summaryWarning.length > 500) {
    return { ok: false, error: "看板の注記は10〜500文字で転記してください。" };
  }

  let estimatedDamage: number | null = null;
  const rawDamage = value.estimatedDamage ?? value.estimated_damage;
  if (rawDamage != null && rawDamage !== "") {
    const damage = Number(rawDamage);
    if (!Number.isInteger(damage) || damage < 0 || damage > 1_000_000) {
      return { ok: false, error: "想定差額は0〜1,000,000円の整数にしてください。" };
    }
    estimatedDamage = damage;
  }

  const rawPhoto = value.photoUrl ?? value.photo_url;
  const photoUrl = rawPhoto == null || rawPhoto === "" ? null : String(rawPhoto);
  if (photoUrl && !isAllowedPhoto(photoUrl)) {
    return { ok: false, error: "画像はhttpsのURLか、300KB程度までの画像データにしてください。" };
  }

  return {
    ok: true,
    value: {
      name,
      address,
      operatorName,
      latitude,
      longitude,
      dangerLevel: danger,
      trapTypes,
      summaryWarning,
      estimatedDamage,
      photoUrl,
    },
  };
}

export function parseNewReport(value: unknown): Valid<NewReportInput> {
  if (!isRecord(value)) return { ok: false, error: "報告の形式が不正です。" };
  if (value.factual !== true) {
    return { ok: false, error: "看板の表記または請求額の事実である確認が必要です。" };
  }

  const trapTypes = uniqueTraps(value.trapTypes ?? value.trap_types);
  if (!trapTypes || trapTypes.length < 1) {
    return { ok: false, error: "報告する例外条件を1つ以上選んでください。" };
  }

  const comment = typeof value.comment === "string" ? value.comment.trim() : "";
  if (comment.length < 10 || comment.length > 800) {
    return { ok: false, error: "コメントは10〜800文字にしてください。" };
  }
  if (!FACT_PATTERN.test(comment)) {
    return { ok: false, error: "看板の表記か、請求額の数字が分かる文にしてください。" };
  }

  const photoUrl = typeof (value.photoUrl ?? value.photo_url) === "string" ? String(value.photoUrl ?? value.photo_url) : "";
  if (!isAllowedPhoto(photoUrl)) {
    return { ok: false, error: "看板の写真（httpsのURL、または300KB程度までの画像）が必要です。" };
  }

  let actualPaidAmount: number | null = null;
  const rawAmount = value.actualPaidAmount ?? value.actual_paid_amount;
  if (rawAmount != null && rawAmount !== "") {
    const amount = Number(rawAmount);
    if (!Number.isInteger(amount) || amount < 0 || amount > 1_000_000) {
      return { ok: false, error: "支払額は0〜1,000,000円の整数にしてください。" };
    }
    actualPaidAmount = amount;
  }

  const rawParkingId = value.parkingId ?? value.parking_id;
  const parkingId = rawParkingId == null || rawParkingId === "" ? null : String(rawParkingId);
  if (parkingId && !UUID_PATTERN.test(parkingId)) {
    return { ok: false, error: "地点IDの形式が不正です。" };
  }

  let parking: NewParkingInput | null = null;
  if (!parkingId) {
    const parsedParking = parseNewParking(value.parking);
    if (!parsedParking.ok) return parsedParking;
    parking = parsedParking.value;
  }

  return {
    ok: true,
    value: { parkingId, parking, trapTypes, actualPaidAmount, comment, photoUrl },
  };
}

export function parseSimulateBody(value: unknown): Valid<SimulateInput> {
  if (!isRecord(value)) return { ok: false, error: "計算条件の形式が不正です。" };

  const trapTypes = uniqueTraps(value.trapTypes ?? value.trap_types ?? []);
  if (!trapTypes) return { ok: false, error: "注記の種類が不正です。" };

  const unitMinutes = Number(value.unitMinutes ?? value.unit_minutes);
  const unitPrice = Number(value.unitPrice ?? value.unit_price);
  const capAmount = Number(value.capAmount ?? value.cap_amount);

  return {
    ok: true,
    value: {
      entryAt: String(value.entryAt ?? value.entry_at ?? ""),
      exitAt: String(value.exitAt ?? value.exit_at ?? ""),
      unitMinutes,
      unitPrice,
      capAmount,
      trapTypes,
      isReentry: Boolean(value.isReentry ?? value.is_reentry),
      isCapBay: (value.isCapBay ?? value.is_cap_bay) !== false,
    },
  };
}

function readNumber(value: string | null): number | undefined {
  if (value == null || value.trim() === "") return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

export function parseParkingQuery(params: URLSearchParams): Valid<import("@/lib/types").ParkingQuery> {
  const lat = readNumber(params.get("lat"));
  const lng = readNumber(params.get("lng"));
  const radius = readNumber(params.get("radius"));
  const query: import("@/lib/types").ParkingQuery = {};

  if (lat != null && lng != null && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
    query.lat = lat;
    query.lng = lng;
    if (radius != null) query.radius = Math.min(50_000, Math.max(200, Math.round(radius)));
  }

  const danger = (params.get("danger") ?? "")
    .split(",")
    .map((item) => Number(item))
    .filter((item): item is DangerLevel => item === 1 || item === 2 || item === 3);
  if (danger.length > 0) query.danger = danger;

  const traps = (params.get("traps") ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter((item): item is TrapType => isTrap(item));
  if (traps.length > 0) query.traps = traps;

  const q = (params.get("q") ?? "").trim();
  if (q) query.q = q.slice(0, 80);

  return { ok: true, value: query };
}
