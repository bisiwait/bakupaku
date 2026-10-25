import { NATIONAL_PARKINGS, NATIONAL_PRESETS } from "@/lib/national-parkings";
import { simulate } from "@/lib/simulate";
import type { Parking, RatePreset, TrapReport, TrapType } from "@/lib/types";

export const PARKING_IDS = {
  shibuya: "a1000001-0000-4000-8000-000000000001",
  shinjuku: "a1000001-0000-4000-8000-000000000002",
  ikebukuro: "a1000001-0000-4000-8000-000000000003",
  shinagawa: "a1000001-0000-4000-8000-000000000004",
  ueno: "a1000001-0000-4000-8000-000000000005",
  tokyo: "a1000001-0000-4000-8000-000000000006",
  nakameguro: "a1000001-0000-4000-8000-000000000007",
  kichijoji: "a1000001-0000-4000-8000-000000000008",
  akihabara: "a1000001-0000-4000-8000-000000000009",
  roppongi: "a1000001-0000-4000-8000-00000000000a",
  odaiba: "a1000001-0000-4000-8000-00000000000b",
  yokohama: "a1000001-0000-4000-8000-00000000000c",
} as const;

export const PRESETS: Record<string, RatePreset> = {
  [PARKING_IDS.shibuya]: {
    unitMinutes: 20,
    unitPrice: 200,
    capAmount: 1200,
    entryAt: "2026-10-23T22:00",
    exitAt: "2026-10-24T10:00",
    isReentry: false,
    isCapBay: true,
    scenarioLabel: "金曜22時から土曜10時",
  },
  [PARKING_IDS.shinjuku]: {
    unitMinutes: 30,
    unitPrice: 200,
    capAmount: 800,
    entryAt: "2026-10-24T09:00",
    exitAt: "2026-10-24T17:00",
    isReentry: true,
    isCapBay: true,
    scenarioLabel: "再入庫で8時間",
  },
  [PARKING_IDS.ikebukuro]: {
    unitMinutes: 15,
    unitPrice: 200,
    capAmount: 1000,
    entryAt: "2026-10-25T10:00",
    exitAt: "2026-10-25T16:00",
    isReentry: false,
    isCapBay: false,
    scenarioLabel: "日曜、上限対象外の車室で6時間",
  },
  [PARKING_IDS.shinagawa]: {
    unitMinutes: 60,
    unitPrice: 400,
    capAmount: 1500,
    entryAt: "2026-10-23T20:00",
    exitAt: "2026-10-24T08:00",
    isReentry: false,
    isCapBay: true,
    scenarioLabel: "金曜20時から土曜8時",
  },
  [PARKING_IDS.ueno]: {
    unitMinutes: 20,
    unitPrice: 200,
    capAmount: 900,
    entryAt: "2026-10-24T09:00",
    exitAt: "2026-10-24T18:00",
    isReentry: false,
    isCapBay: true,
    scenarioLabel: "土曜の9時間",
  },
  [PARKING_IDS.tokyo]: {
    unitMinutes: 20,
    unitPrice: 300,
    capAmount: 1000,
    entryAt: "2026-10-24T10:00",
    exitAt: "2026-10-24T16:00",
    isReentry: true,
    isCapBay: true,
    scenarioLabel: "再入庫で6時間",
  },
  [PARKING_IDS.nakameguro]: {
    unitMinutes: 30,
    unitPrice: 200,
    capAmount: 1100,
    entryAt: "2026-10-23T10:00",
    exitAt: "2026-10-23T15:00",
    isReentry: false,
    isCapBay: false,
    scenarioLabel: "上限対象外の車室で5時間",
  },
  [PARKING_IDS.kichijoji]: {
    unitMinutes: 20,
    unitPrice: 200,
    capAmount: 700,
    entryAt: "2026-10-23T22:00",
    exitAt: "2026-10-24T12:00",
    isReentry: false,
    isCapBay: true,
    scenarioLabel: "金曜22時から土曜12時",
  },
  [PARKING_IDS.akihabara]: {
    unitMinutes: 30,
    unitPrice: 400,
    capAmount: 1400,
    entryAt: "2026-10-23T18:00",
    exitAt: "2026-10-24T12:00",
    isReentry: false,
    isCapBay: true,
    scenarioLabel: "金曜18時から土曜12時",
  },
  [PARKING_IDS.roppongi]: {
    unitMinutes: 15,
    unitPrice: 200,
    capAmount: 1300,
    entryAt: "2026-10-25T10:00",
    exitAt: "2026-10-25T20:00",
    isReentry: false,
    isCapBay: false,
    scenarioLabel: "日曜、上限対象外の車室で10時間",
  },
  [PARKING_IDS.odaiba]: {
    unitMinutes: 60,
    unitPrice: 500,
    capAmount: 2000,
    entryAt: "2026-10-24T11:00",
    exitAt: "2026-10-24T19:00",
    isReentry: false,
    isCapBay: true,
    scenarioLabel: "土曜の8時間",
  },
  [PARKING_IDS.yokohama]: {
    unitMinutes: 20,
    unitPrice: 300,
    capAmount: 1500,
    entryAt: "2026-10-23T22:00",
    exitAt: "2026-10-24T18:00",
    isReentry: false,
    isCapBay: true,
    scenarioLabel: "金曜22時から土曜18時",
  },
};

type SeedInput = {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  danger_level: 1 | 2 | 3;
  trap_types: TrapType[];
  summary_warning: string;
  created_at: string;
};

function damageFor(id: string, traps: TrapType[]): number | null {
  const preset = PRESETS[id];
  if (!preset) return null;

  const outcome = simulate({
    entryAt: preset.entryAt,
    exitAt: preset.exitAt,
    unitMinutes: preset.unitMinutes,
    unitPrice: preset.unitPrice,
    capAmount: preset.capAmount,
    trapTypes: traps,
    isReentry: preset.isReentry,
    isCapBay: preset.isCapBay,
  });

  return outcome.ok ? outcome.result.damage : null;
}

function samplePhoto(label: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360"><rect width="640" height="360" fill="#f3efe4"/><rect x="20" y="20" width="600" height="320" fill="none" stroke="#1c1915" stroke-width="4"/><text x="320" y="160" text-anchor="middle" font-size="28" font-family="sans-serif" fill="#1c1915">${label}</text><text x="320" y="214" text-anchor="middle" font-size="16" fill="#ff3b30">SAMPLE / 実在の看板ではありません</text></svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

function toParking(input: SeedInput): Parking {
  return {
    ...input,
    operator_name: "架空サンプル",
    photo_url: null,
    quoted_text: null,
    estimated_damage: damageFor(input.id, input.trap_types),
    preset: PRESETS[input.id] ?? null,
    report_count: 0,
    distance_m: null,
  };
}

const SEED_INPUTS: SeedInput[] = [
  {
    id: PARKING_IDS.shibuya,
    name: "渋谷駅前サンプル第3",
    address: "東京都渋谷区道玄坂（架空のサンプル地点）",
    latitude: 35.658,
    longitude: 139.7016,
    danger_level: 3,
    trap_types: ["RESET_AT_MIDNIGHT", "SPECIFIC_DAY_EXCLUDED"],
    summary_warning:
      "大きい表示は「最大料金 1,200円」。注記に「平日8:00〜20:00の入庫に限る。土日祝および時間外の入庫は最大料金の適用なし。日付をまたぐ場合は翌日0時で料金を区切る」とあるサンプル表記。時間料金は20分200円という前提。",
    created_at: "2026-09-01T01:00:00.000Z",
  },
  {
    id: PARKING_IDS.shinjuku,
    name: "新宿三丁目サンプル東",
    address: "東京都新宿区新宿三丁目（架空のサンプル地点）",
    latitude: 35.6909,
    longitude: 139.7048,
    danger_level: 2,
    trap_types: ["NO_REPEAT_CAP"],
    summary_warning:
      "大きい表示は「最大料金 800円」。注記に「当日最初の1回に限る。出庫後の再入庫は通常料金」とあるサンプル表記。時間料金は30分200円という前提。",
    created_at: "2026-09-02T01:00:00.000Z",
  },
  {
    id: PARKING_IDS.ikebukuro,
    name: "池袋西口サンプル第2",
    address: "東京都豊島区西池袋（架空のサンプル地点）",
    latitude: 35.7295,
    longitude: 139.7109,
    danger_level: 3,
    trap_types: ["BAY_LIMITED_CAP", "SPECIFIC_DAY_EXCLUDED"],
    summary_warning:
      "大きい表示は「最大料金 1,000円」。注記に「1〜8番車室のみ。9番以降は時間料金。日曜・祝日は全車室で最大料金の適用なし」とあるサンプル表記。時間料金は15分200円という前提。",
    created_at: "2026-09-03T01:00:00.000Z",
  },
  {
    id: PARKING_IDS.shinagawa,
    name: "品川高輪サンプル南",
    address: "東京都港区高輪（架空のサンプル地点）",
    latitude: 35.6284,
    longitude: 139.7387,
    danger_level: 1,
    trap_types: ["RESET_AT_MIDNIGHT"],
    summary_warning:
      "大きい表示は「最大料金 1,500円」。注記に「0時をまたぐと最大料金を再度適用し、翌日分が加算される」とあるサンプル表記。時間料金は60分400円という前提。",
    created_at: "2026-09-04T01:00:00.000Z",
  },
  {
    id: PARKING_IDS.ueno,
    name: "上野公園口サンプル",
    address: "東京都台東区上野公園（架空のサンプル地点）",
    latitude: 35.7138,
    longitude: 139.777,
    danger_level: 2,
    trap_types: ["SPECIFIC_DAY_EXCLUDED"],
    summary_warning:
      "大きい表示は「最大料金 900円」。注記に「最大料金は月曜から金曜まで。土曜・日曜・祝日は20分200円の時間料金のみ」とあるサンプル表記。",
    created_at: "2026-09-05T01:00:00.000Z",
  },
  {
    id: PARKING_IDS.tokyo,
    name: "東京駅八重洲サンプル",
    address: "東京都中央区八重洲（架空のサンプル地点）",
    latitude: 35.6798,
    longitude: 139.77,
    danger_level: 2,
    trap_types: ["RESET_AT_MIDNIGHT", "NO_REPEAT_CAP"],
    summary_warning:
      "大きい表示は「最大料金 1,000円」。注記に「0時で料金を区切る。最大料金は当日最初の1回に限り、再入庫は通常料金」とあるサンプル表記。時間料金は20分300円という前提。",
    created_at: "2026-09-06T01:00:00.000Z",
  },
  {
    id: PARKING_IDS.nakameguro,
    name: "中目黒駅前サンプル",
    address: "東京都目黒区上目黒（架空のサンプル地点）",
    latitude: 35.6441,
    longitude: 139.6988,
    danger_level: 1,
    trap_types: ["BAY_LIMITED_CAP"],
    summary_warning:
      "大きい表示は「最大料金 1,100円」。注記に「屋根付きの1〜6番車室のみ。それ以外の車室は時間料金」とあるサンプル表記。時間料金は30分200円という前提。",
    created_at: "2026-09-07T01:00:00.000Z",
  },
  {
    id: PARKING_IDS.kichijoji,
    name: "吉祥寺北口サンプル",
    address: "東京都武蔵野市吉祥寺本町（架空のサンプル地点）",
    latitude: 35.7052,
    longitude: 139.5796,
    danger_level: 3,
    trap_types: ["RESET_AT_MIDNIGHT", "SPECIFIC_DAY_EXCLUDED", "NO_REPEAT_CAP"],
    summary_warning:
      "大きい表示は「最大料金 700円」。注記に「平日の初回入庫に限る。土日祝は適用外。0時で区切る。再入庫は通常料金」とあるサンプル表記。時間料金は20分200円という前提。",
    created_at: "2026-09-08T01:00:00.000Z",
  },
  {
    id: PARKING_IDS.akihabara,
    name: "秋葉原中央通りサンプル",
    address: "東京都千代田区外神田（架空のサンプル地点）",
    latitude: 35.6984,
    longitude: 139.7731,
    danger_level: 3,
    trap_types: ["RESET_AT_MIDNIGHT", "SPECIFIC_DAY_EXCLUDED"],
    summary_warning:
      "大きい表示は「最大料金 1,400円」。注記に「平日に限る。土日祝は時間料金。日付をまたぐ場合は0時で区切る」とあるサンプル表記。時間料金は30分400円という前提。",
    created_at: "2026-09-09T01:00:00.000Z",
  },
  {
    id: PARKING_IDS.roppongi,
    name: "六本木交差点サンプル",
    address: "東京都港区六本木（架空のサンプル地点）",
    latitude: 35.6627,
    longitude: 139.7314,
    danger_level: 3,
    trap_types: ["RESET_AT_MIDNIGHT", "SPECIFIC_DAY_EXCLUDED", "NO_REPEAT_CAP", "BAY_LIMITED_CAP"],
    summary_warning:
      "大きい表示は「最大料金 1,300円」。注記に「平日・初回・1〜10番車室に限る。土日祝は適用外。0時で区切る。再入庫と対象外車室は時間料金」とあるサンプル表記。時間料金は15分200円という前提。",
    created_at: "2026-09-10T01:00:00.000Z",
  },
  {
    id: PARKING_IDS.odaiba,
    name: "お台場サンプル海浜",
    address: "東京都港区台場（架空のサンプル地点）",
    latitude: 35.626,
    longitude: 139.7755,
    danger_level: 1,
    trap_types: ["SPECIFIC_DAY_EXCLUDED"],
    summary_warning:
      "大きい表示は「最大料金 2,000円」。注記に「土曜・日曜・祝日は最大料金の適用なし」とあるサンプル表記。時間料金は60分500円という前提。",
    created_at: "2026-09-11T01:00:00.000Z",
  },
  {
    id: PARKING_IDS.yokohama,
    name: "みなとみらいサンプル中央",
    address: "神奈川県横浜市西区みなとみらい（架空のサンプル地点）",
    latitude: 35.4565,
    longitude: 139.632,
    danger_level: 3,
    trap_types: ["RESET_AT_MIDNIGHT", "SPECIFIC_DAY_EXCLUDED"],
    summary_warning:
      "大きい表示は「最大料金 1,500円」。注記に「平日の入庫に限る。土日祝は適用外。0時をまたぐと翌日分を別計算」とあるサンプル表記。時間料金は20分300円という前提。",
    created_at: "2026-09-12T01:00:00.000Z",
  },
];

for (const [id, preset] of Object.entries(NATIONAL_PRESETS)) {
  PRESETS[id] = preset;
}

export const SEED_PARKINGS: Parking[] = [...SEED_INPUTS.map(toParking), ...NATIONAL_PARKINGS];

export const SEED_REPORTS: TrapReport[] = [
  {
    id: "b2000001-0000-4000-8000-000000000001",
    parking_id: PARKING_IDS.shibuya,
    trap_types: ["RESET_AT_MIDNIGHT", "SPECIFIC_DAY_EXCLUDED"],
    actual_paid_amount: 7200,
    comment:
      "2026-10-23 22:00に入庫し、翌10:00に出庫した。大きい表示は最大料金1,200円。注記には平日8:00〜20:00の入庫に限る、土日祝は適用外、0時で区切ると記載されていた。支払額は7,200円。",
    photo_url: samplePhoto("渋谷サンプルの看板メモ"),
    is_approved: true,
    created_at: "2026-10-18T03:00:00.000Z",
  },
  {
    id: "b2000001-0000-4000-8000-000000000002",
    parking_id: PARKING_IDS.ikebukuro,
    trap_types: ["BAY_LIMITED_CAP", "SPECIFIC_DAY_EXCLUDED"],
    actual_paid_amount: 4800,
    comment:
      "日曜に12番車室へ6時間停めた。大きい表示は最大料金1,000円。注記には1〜8番車室のみ、日曜は全車室で最大料金なしと記載されていた。支払額は4,800円。",
    photo_url: samplePhoto("池袋サンプルの看板メモ"),
    is_approved: true,
    created_at: "2026-10-19T03:00:00.000Z",
  },
  {
    id: "b2000001-0000-4000-8000-000000000003",
    parking_id: PARKING_IDS.kichijoji,
    trap_types: ["RESET_AT_MIDNIGHT", "SPECIFIC_DAY_EXCLUDED", "NO_REPEAT_CAP"],
    actual_paid_amount: 7900,
    comment:
      "金曜22:00入庫、土曜12:00出庫。大きい表示は最大料金700円。注記には平日の初回に限る、土日祝は適用外、0時で区切ると記載されていた。支払額は7,900円。",
    photo_url: samplePhoto("吉祥寺サンプルの看板メモ"),
    is_approved: true,
    created_at: "2026-10-20T03:00:00.000Z",
  },
];
