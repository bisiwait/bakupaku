import { assessDanger, estimateCarelessDamage } from "@/lib/kanban-ocr";
import type { Parking, RatePreset, TrapType } from "@/lib/types";

/** 看板の引用と料金差を持つ、全国向けの架空シード。実在施設の評価ではない。 */
export type ParkingSeed = {
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  danger_level: 1 | 2 | 3;
  trap_types: TrapType[];
  summary_warning: string;
  quoted_text: string;
  estimated_damage: number;
  photo_url?: string;
};

export type NationalParkingRow = ParkingSeed & {
  id: string;
  operator_name: string;
};

const ENTRY = "2026-10-23T22:00";
const EXIT = "2026-10-24T10:00";
const SCENARIO = "金曜22時から土曜10時";

type Draft = {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  trap_types: TrapType[];
  quoted_text: string;
  unitMinutes: number;
  unitPrice: number;
  capAmount: number;
};

const DRAFTS: Draft[] = [
  {
    id: "c3000001-0000-4000-8000-000000000001",
    name: "浅草雷門前第3（架空例）",
    address: "東京都台東区浅草（架空のサンプル地点。実在の区画ではありません）",
    latitude: 35.7141,
    longitude: 139.7952,
    trap_types: ["RESET_AT_MIDNIGHT", "SPECIFIC_DAY_EXCLUDED"],
    quoted_text: "※土日祝・特定日は最大料金の適用はございません。日付をまたぐ場合は当日24時で区切ります。",
    unitMinutes: 20,
    unitPrice: 300,
    capAmount: 1000,
  },
  {
    id: "c3000001-0000-4000-8000-000000000002",
    name: "京都祇園四条第2（架空例）",
    address: "京都府京都市東山区祇園町（架空のサンプル地点。実在の区画ではありません）",
    latitude: 35.003,
    longitude: 135.7764,
    trap_types: ["RESET_AT_MIDNIGHT", "SPECIFIC_DAY_EXCLUDED", "NO_REPEAT_CAP"],
    quoted_text: "最大料金は平日の初回入庫に限ります。土日祝は適用外。当日24時でリセット。再入庫は通常料金。",
    unitMinutes: 20,
    unitPrice: 200,
    capAmount: 800,
  },
  {
    id: "c3000001-0000-4000-8000-000000000003",
    name: "東京ドーム裏第1（架空例）",
    address: "東京都文京区後楽（架空のサンプル地点。実在の区画ではありません）",
    latitude: 35.7066,
    longitude: 139.7534,
    trap_types: ["SPECIFIC_DAY_EXCLUDED", "RESET_AT_MIDNIGHT"],
    quoted_text: "※イベント開催日・土日祝は最大料金の適用はございません。当日24時を過ぎると翌日分を別計算します。",
    unitMinutes: 30,
    unitPrice: 400,
    capAmount: 1500,
  },
  {
    id: "c3000001-0000-4000-8000-000000000004",
    name: "新大阪駅北第4（架空例）",
    address: "大阪府大阪市淀川区西中島（架空のサンプル地点。実在の区画ではありません）",
    latitude: 34.7326,
    longitude: 135.5016,
    trap_types: ["RESET_AT_MIDNIGHT", "NO_REPEAT_CAP"],
    quoted_text: "最大料金は入庫後24時間につき1回限り。当日24時で料金を区切ります。再入庫は時間料金。",
    unitMinutes: 20,
    unitPrice: 300,
    capAmount: 1200,
  },
  {
    id: "c3000001-0000-4000-8000-000000000005",
    name: "博多駅筑紫口第2（架空例）",
    address: "福岡県福岡市博多区博多駅中央街（架空のサンプル地点。実在の区画ではありません）",
    latitude: 33.5889,
    longitude: 130.4193,
    trap_types: ["RESET_AT_MIDNIGHT", "SPECIFIC_DAY_EXCLUDED"],
    quoted_text: "※土日祝は最大料金適用外。深夜0時で当日分を締め切り、翌日分を加算します。",
    unitMinutes: 15,
    unitPrice: 200,
    capAmount: 1100,
  },
  {
    id: "c3000001-0000-4000-8000-000000000006",
    name: "札幌すすきの南（架空例）",
    address: "北海道札幌市中央区南四条西（架空のサンプル地点。実在の区画ではありません）",
    latitude: 43.0547,
    longitude: 141.3548,
    trap_types: ["RESET_AT_MIDNIGHT"],
    quoted_text: "最大料金は当日24時まで。24時を過ぎた分は改めて最大料金の対象になります。",
    unitMinutes: 60,
    unitPrice: 400,
    capAmount: 1500,
  },
  {
    id: "c3000001-0000-4000-8000-000000000007",
    name: "仙台駅東口第3（架空例）",
    address: "宮城県仙台市宮城野区榴岡（架空のサンプル地点。実在の区画ではありません）",
    latitude: 38.2593,
    longitude: 140.8836,
    trap_types: ["SPECIFIC_DAY_EXCLUDED"],
    quoted_text: "※土曜・日曜・祝日は最大料金の適用はございません。時間料金にて精算します。",
    unitMinutes: 20,
    unitPrice: 200,
    capAmount: 900,
  },
  {
    id: "c3000001-0000-4000-8000-000000000008",
    name: "名古屋栄久屋第2（架空例）",
    address: "愛知県名古屋市中区栄（架空のサンプル地点。実在の区画ではありません）",
    latitude: 35.1693,
    longitude: 136.9099,
    trap_types: ["RESET_AT_MIDNIGHT", "SPECIFIC_DAY_EXCLUDED", "NO_REPEAT_CAP"],
    quoted_text: "最大料金は平日の最初の1回だけ。土日祝は適用外。当日24時でリセット。再入庫は通常料金。",
    unitMinutes: 15,
    unitPrice: 300,
    capAmount: 1300,
  },
  {
    id: "c3000001-0000-4000-8000-000000000009",
    name: "大阪道頓堀東（架空例）",
    address: "大阪府大阪市中央区道頓堀（架空のサンプル地点。実在の区画ではありません）",
    latitude: 34.6695,
    longitude: 135.5026,
    trap_types: ["SPECIFIC_DAY_EXCLUDED", "BAY_LIMITED_CAP"],
    quoted_text: "最大料金は1番から6番車室の平日のみ。土日祝、および7番以降の車室は時間料金です。",
    unitMinutes: 15,
    unitPrice: 200,
    capAmount: 1000,
  },
  {
    id: "c3000001-0000-4000-8000-00000000000a",
    name: "神戸三宮西第1（架空例）",
    address: "兵庫県神戸市中央区三宮町（架空のサンプル地点。実在の区画ではありません）",
    latitude: 34.6943,
    longitude: 135.1969,
    trap_types: ["NO_REPEAT_CAP"],
    quoted_text: "最大料金は入庫後24時間につき1回限りです。出庫後の再入庫には適用しません。",
    unitMinutes: 20,
    unitPrice: 200,
    capAmount: 800,
  },
  {
    id: "c3000001-0000-4000-8000-00000000000b",
    name: "広島紙屋町第3（架空例）",
    address: "広島県広島市中区紙屋町（架空のサンプル地点。実在の区画ではありません）",
    latitude: 34.3947,
    longitude: 132.4566,
    trap_types: ["RESET_AT_MIDNIGHT", "SPECIFIC_DAY_EXCLUDED"],
    quoted_text: "※土日祝は最大料金適用外。当日24時で料金計算を区切ります。",
    unitMinutes: 30,
    unitPrice: 200,
    capAmount: 900,
  },
  {
    id: "c3000001-0000-4000-8000-00000000000c",
    name: "福岡天神西通り（架空例）",
    address: "福岡県福岡市中央区天神（架空のサンプル地点。実在の区画ではありません）",
    latitude: 33.591,
    longitude: 130.3977,
    trap_types: ["BAY_LIMITED_CAP", "SPECIFIC_DAY_EXCLUDED"],
    quoted_text: "最大料金は屋根付き車室かつ平日に限ります。特定日と屋根なし車室は時間料金です。",
    unitMinutes: 20,
    unitPrice: 200,
    capAmount: 1000,
  },
  {
    id: "c3000001-0000-4000-8000-00000000000d",
    name: "那覇国際通り第2（架空例）",
    address: "沖縄県那覇市牧志（架空のサンプル地点。実在の区画ではありません）",
    latitude: 26.2154,
    longitude: 127.6893,
    trap_types: ["SPECIFIC_DAY_EXCLUDED"],
    quoted_text: "※土日祝・特定日は最大料金の適用はございません。",
    unitMinutes: 30,
    unitPrice: 200,
    capAmount: 700,
  },
  {
    id: "c3000001-0000-4000-8000-00000000000e",
    name: "横浜中華街第5（架空例）",
    address: "神奈川県横浜市中区山下町（架空のサンプル地点。実在の区画ではありません）",
    latitude: 35.4416,
    longitude: 139.6472,
    trap_types: ["RESET_AT_MIDNIGHT", "NO_REPEAT_CAP"],
    quoted_text: "最大料金は当日1回限り。24時でリセットし、再入庫は通常料金となります。",
    unitMinutes: 15,
    unitPrice: 200,
    capAmount: 1200,
  },
  {
    id: "c3000001-0000-4000-8000-00000000000f",
    name: "鎌倉小町通り（架空例）",
    address: "神奈川県鎌倉市小町（架空のサンプル地点。実在の区画ではありません）",
    latitude: 35.3206,
    longitude: 139.5524,
    trap_types: ["RESET_AT_MIDNIGHT", "SPECIFIC_DAY_EXCLUDED"],
    quoted_text: "平日8:00〜20:00の入庫に限り最大料金を適用。土日祝は適用外。翌日0時で区切ります。",
    unitMinutes: 20,
    unitPrice: 300,
    capAmount: 1500,
  },
  {
    id: "c3000001-0000-4000-8000-000000000010",
    name: "奈良公園口第1（架空例）",
    address: "奈良県奈良市春日野町（架空のサンプル地点。実在の区画ではありません）",
    latitude: 34.6843,
    longitude: 135.8443,
    trap_types: ["SPECIFIC_DAY_EXCLUDED"],
    quoted_text: "最大料金は月曜から金曜の入庫に限ります。土日祝は時間料金のみです。",
    unitMinutes: 60,
    unitPrice: 400,
    capAmount: 1600,
  },
  {
    id: "c3000001-0000-4000-8000-000000000011",
    name: "金沢香林坊第3（架空例）",
    address: "石川県金沢市香林坊（架空のサンプル地点。実在の区画ではありません）",
    latitude: 36.5611,
    longitude: 136.6578,
    trap_types: ["BAY_LIMITED_CAP"],
    quoted_text: "最大料金は1番・2番車室のみ。その他の車室は時間料金となります。",
    unitMinutes: 30,
    unitPrice: 200,
    capAmount: 1100,
  },
  {
    id: "c3000001-0000-4000-8000-000000000012",
    name: "大阪梅田東第2（架空例）",
    address: "大阪府大阪市北区角田町（架空のサンプル地点。実在の区画ではありません）",
    latitude: 34.7016,
    longitude: 135.4972,
    trap_types: ["RESET_AT_MIDNIGHT", "SPECIFIC_DAY_EXCLUDED", "NO_REPEAT_CAP", "BAY_LIMITED_CAP"],
    quoted_text: "最大料金は平日・初回・1〜8番車室に限る。土日祝は適用外。当日24時で区切る。再入庫は通常料金。",
    unitMinutes: 15,
    unitPrice: 200,
    capAmount: 1300,
  },
];

function placeholderPhoto(name: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360"><rect width="640" height="360" fill="#f3efe4"/><rect x="20" y="20" width="600" height="320" fill="none" stroke="#1c1915" stroke-width="4"/><text x="320" y="150" text-anchor="middle" font-size="22" font-family="sans-serif" fill="#1c1915">${name}</text><text x="320" y="210" text-anchor="middle" font-size="16" fill="#ff3b30">SAMPLE / 実在の看板ではありません</text></svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

function summaryFor(draft: Draft): string {
  return `大きい表示は「最大料金 ${draft.capAmount.toLocaleString("ja-JP")}円」。注記に「${draft.quoted_text}」とある架空のサンプル表記。時間料金は${draft.unitMinutes}分${draft.unitPrice.toLocaleString("ja-JP")}円という前提。`;
}

function presetFor(draft: Draft): RatePreset {
  return {
    unitMinutes: draft.unitMinutes,
    unitPrice: draft.unitPrice,
    capAmount: draft.capAmount,
    entryAt: ENTRY,
    exitAt: EXIT,
    isReentry: draft.trap_types.includes("NO_REPEAT_CAP"),
    isCapBay: !draft.trap_types.includes("BAY_LIMITED_CAP"),
    scenarioLabel: SCENARIO,
  };
}

function build() {
  const seeds: ParkingSeed[] = [];
  const rows: NationalParkingRow[] = [];
  const parkings: Parking[] = [];
  const presets: Record<string, RatePreset> = {};

  for (const draft of DRAFTS) {
    const rates = {
      unitMinutes: draft.unitMinutes,
      unitPrice: draft.unitPrice,
      capAmount: draft.capAmount,
    };
    const result = estimateCarelessDamage(draft.trap_types, rates);
    if (!result || result.damage <= 0) {
      throw new Error(`${draft.name} の金曜深夜の差額を計算できませんでした。`);
    }

    const summary = summaryFor(draft);
    const danger = assessDanger(draft.trap_types, 2);
    const photo = placeholderPhoto(draft.name);
    const seed: ParkingSeed = {
      name: draft.name,
      address: draft.address,
      latitude: draft.latitude,
      longitude: draft.longitude,
      danger_level: danger,
      trap_types: draft.trap_types,
      summary_warning: summary,
      quoted_text: draft.quoted_text,
      estimated_damage: result.damage,
      photo_url: photo,
    };
    const preset = presetFor(draft);
    seeds.push(seed);
    rows.push({ ...seed, id: draft.id, operator_name: "架空例" });
    presets[draft.id] = preset;
    parkings.push({
      id: draft.id,
      name: seed.name,
      address: seed.address,
      operator_name: "架空例",
      latitude: seed.latitude,
      longitude: seed.longitude,
      danger_level: danger,
      trap_types: draft.trap_types,
      summary_warning: summary,
      quoted_text: draft.quoted_text,
      photo_url: photo,
      estimated_damage: result.damage,
      created_at: "2026-10-01T01:00:00.000Z",
      preset,
      report_count: 0,
      distance_m: null,
    });
  }

  return { seeds, rows, parkings, presets };
}

const built = build();

export const NATIONAL_SEEDS: ParkingSeed[] = built.seeds;
export const NATIONAL_UPSERT_ROWS: NationalParkingRow[] = built.rows;
export const NATIONAL_PARKINGS: Parking[] = built.parkings;
export const NATIONAL_PRESETS: Record<string, RatePreset> = built.presets;

function runNationalSeedCheck(): string[] {
  const errors: string[] = [];
  if (NATIONAL_SEEDS.length < 18) errors.push("全国サンプルが18件未満です。");
  const ids = new Set<string>();
  for (const row of NATIONAL_UPSERT_ROWS) {
    if (ids.has(row.id)) errors.push(`IDが重複しています: ${row.id}`);
    ids.add(row.id);
    if (!row.name.includes("架空")) errors.push(`${row.name} に架空である表示がありません。`);
    if (row.name.length > 80) errors.push(`${row.name} が80文字を超えています。`);
    if (row.summary_warning.length < 10 || row.summary_warning.length > 500) {
      errors.push(`${row.name} の注記要約が10〜500文字ではありません。`);
    }
    if (row.quoted_text.length < 8) errors.push(`${row.name} の引用が短すぎます。`);
    if (row.latitude < 24 || row.latitude > 46 || row.longitude < 122 || row.longitude > 154) {
      errors.push(`${row.name} の座標が日本の範囲外です。`);
    }
    if (/ぼったくり|詐欺|悪質|悪徳|極悪|リパーク|タイムズ|三井/.test(`${row.name}${row.summary_warning}${row.quoted_text}`)) {
      errors.push(`${row.name} に評価語か実在ブランド名があります。`);
    }
  }
  return errors;
}

const nationalSeedErrors = runNationalSeedCheck();
if (nationalSeedErrors.length > 0) {
  throw new Error(`全国サンプルの自己検証に失敗しました。\n${nationalSeedErrors.join("\n")}`);
}
