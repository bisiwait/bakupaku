export const TRAP_TYPES = [
  "RESET_AT_MIDNIGHT",
  "SPECIFIC_DAY_EXCLUDED",
  "NO_REPEAT_CAP",
  "BAY_LIMITED_CAP",
] as const;

export type TrapType = (typeof TRAP_TYPES)[number];

export type DangerLevel = 1 | 2 | 3;

export type RatePreset = {
  unitMinutes: number;
  unitPrice: number;
  capAmount: number;
  entryAt: string;
  exitAt: string;
  isReentry: boolean;
  isCapBay: boolean;
  scenarioLabel: string;
};

export type Parking = {
  id: string;
  name: string;
  address: string | null;
  operator_name: string | null;
  latitude: number;
  longitude: number;
  danger_level: DangerLevel;
  trap_types: TrapType[];
  summary_warning: string;
  quoted_text: string | null;
  photo_url: string | null;
  // 看板写真の投稿月（例: 2026年8月）。Google マップから自動で集めた写真のときだけ入る。
  photo_posted_label?: string | null;
  estimated_damage: number | null;
  /** 試算・注記の根拠（sign_data_source 列）。公開地図でも表示する。 */
  sign_data_source?: string | null;
  /** 看板画像 OCR 完了日時。列未設定時の推定にも使う。 */
  signboard_read_at?: string | null;
  /** 管理用看板画像が登録されているか（ストレージパスは公開しない）。 */
  has_signboard_image?: boolean;
  created_at: string;
  preset: RatePreset | null;
  report_count: number;
  distance_m: number | null;
};

export type TrapReport = {
  id: string;
  parking_id: string;
  trap_types: TrapType[];
  actual_paid_amount: number | null;
  comment: string;
  photo_url: string;
  is_approved: boolean;
  created_at: string;
};

export type ParkingQuery = {
  lat?: number;
  lng?: number;
  radius?: number;
  danger?: DangerLevel[];
  traps?: TrapType[];
  q?: string;
};

export type DataSource = "seed" | "supabase";

export type ParkingListResult =
  | { source: DataSource; parkings: Parking[] }
  | { source: "error"; message: string };

export type SimulateInput = {
  entryAt: string;
  exitAt: string;
  unitMinutes: number;
  unitPrice: number;
  capAmount: number;
  trapTypes: TrapType[];
  isReentry: boolean;
  isCapBay: boolean;
};

export type DaySlice = {
  date: string;
  weekday: string;
  start: string;
  end: string;
  minutes: number;
  units: number | null;
  rawAmount: number;
  chargedAmount: number;
  capEligible: boolean;
  reason: string;
};

export type SimulateResult = {
  expectedAmount: number;
  actualAmount: number;
  delta: number;
  damage: number;
  totalMinutes: number;
  singleStayRaw: number;
  slices: DaySlice[];
  capAdjustment: number;
  billing: "per_day" | "single_stay";
  rules: string[];
};

export type SimOutcome =
  | { ok: true; result: SimulateResult }
  | { ok: false; error: string };
