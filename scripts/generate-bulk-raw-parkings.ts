import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseKanbanText } from "../src/lib/parse-kanban";
import type { TrapType } from "../src/lib/types";

type Kind = "rail" | "tourist" | "event" | "airport" | "downtown";
type Hub = {
  label: string;
  prefecture: string;
  locality: string;
  lat: number;
  lng: number;
  kind: Kind;
};
type RawParking = {
  name: string;
  address: string;
  lat: number;
  lng: number;
  raw_review: string;
  quoted_text_candidate: string;
  operator: string;
};

const PREFECTURES = [
  "北海道",
  "青森県",
  "岩手県",
  "宮城県",
  "秋田県",
  "山形県",
  "福島県",
  "茨城県",
  "栃木県",
  "群馬県",
  "埼玉県",
  "千葉県",
  "東京都",
  "神奈川県",
  "新潟県",
  "富山県",
  "石川県",
  "福井県",
  "山梨県",
  "長野県",
  "岐阜県",
  "静岡県",
  "愛知県",
  "三重県",
  "滋賀県",
  "京都府",
  "大阪府",
  "兵庫県",
  "奈良県",
  "和歌山県",
  "鳥取県",
  "島根県",
  "岡山県",
  "広島県",
  "山口県",
  "徳島県",
  "香川県",
  "愛媛県",
  "高知県",
  "福岡県",
  "佐賀県",
  "長崎県",
  "熊本県",
  "大分県",
  "宮崎県",
  "鹿児島県",
  "沖縄県",
] as const;

const OUTPUT = resolve(process.cwd(), "data/raw-parkings.json");
const TARGET = 1080;

const QUOTE: Record<TrapType, string> = {
  SPECIFIC_DAY_EXCLUDED: "土日祝・特定日は最大料金の適用はございません。",
  NO_REPEAT_CAP: "最大料金は入庫後24時間につき1回限りです。再入庫は通常料金です。",
  RESET_AT_MIDNIGHT: "当日24時まで最大料金を適用し、翌日0時で区切ります。",
  BAY_LIMITED_CAP: "最大料金の適用は1番・2番車室のみです。その他の車室は時間料金です。",
};

const EVENT_QUOTE = "イベント開催日・特定日は最大料金の適用はございません。";

const RATES: Record<Kind, { minutes: 10 | 15 | 20 | 30 | 60; price: number; cap: number }[]> = {
  rail: [
    { minutes: 20, price: 300, cap: 1200 },
    { minutes: 30, price: 400, cap: 1500 },
  ],
  airport: [
    { minutes: 60, price: 400, cap: 1800 },
    { minutes: 20, price: 300, cap: 1500 },
  ],
  tourist: [
    { minutes: 20, price: 200, cap: 1000 },
    { minutes: 15, price: 200, cap: 900 },
  ],
  event: [
    { minutes: 15, price: 300, cap: 1300 },
    { minutes: 20, price: 400, cap: 1600 },
  ],
  downtown: [
    { minutes: 20, price: 200, cap: 800 },
    { minutes: 10, price: 200, cap: 1000 },
  ],
};

const DIRECTIONS = ["東", "西", "南", "北", "東口", "西口"];

function hub(label: string, prefecture: string, locality: string, lat: number, lng: number, kind: Kind): Hub {
  return { label, prefecture, locality, lat, lng, kind };
}

const HUBS: Hub[] = [
  hub("東京駅", "東京都", "千代田区丸の内", 35.6812, 139.7671, "rail"),
  hub("品川駅", "東京都", "港区高輪", 35.6284, 139.7388, "rail"),
  hub("上野駅", "東京都", "台東区上野", 35.7138, 139.7774, "rail"),
  hub("新宿駅", "東京都", "新宿区新宿", 35.6906, 139.7006, "rail"),
  hub("東京駅日本橋", "東京都", "中央区日本橋", 35.683, 139.7745, "rail"),
  hub("渋谷駅", "東京都", "渋谷区道玄坂", 35.658, 139.7016, "downtown"),
  hub("池袋駅", "東京都", "豊島区南池袋", 35.7295, 139.7109, "downtown"),
  hub("歌舞伎町", "東京都", "新宿区歌舞伎町", 35.6938, 139.7034, "downtown"),
  hub("浅草雷門", "東京都", "台東区浅草", 35.711, 139.7963, "tourist"),
  hub("東京ドーム周辺", "東京都", "文京区後楽", 35.7056, 139.7519, "event"),
  hub("神宮球場前", "東京都", "新宿区霞ヶ丘町", 35.6745, 139.717, "event"),
  hub("味の素競技場前", "東京都", "調布市西町", 35.6644, 139.5273, "event"),
  hub("羽田空港", "東京都", "大田区羽田空港", 35.5494, 139.7798, "airport"),
  hub("立川駅", "東京都", "立川市曙町", 35.698, 139.4138, "rail"),
  hub("八王子駅", "東京都", "八王子市旭町", 35.6556, 139.3389, "rail"),
  hub("町田駅", "東京都", "町田市原町田", 35.542, 139.445, "downtown"),

  hub("横浜駅", "神奈川県", "横浜市西区高島", 35.4658, 139.622, "rail"),
  hub("川崎駅", "神奈川県", "川崎市川崎区駅前本町", 35.5312, 139.697, "rail"),
  hub("大船駅", "神奈川県", "鎌倉市大船", 35.3535, 139.5312, "rail"),
  hub("鎌倉小町", "神奈川県", "鎌倉市小町", 35.3192, 139.5506, "tourist"),
  hub("箱根湯本", "神奈川県", "足柄下郡箱根町湯本", 35.2328, 139.1044, "tourist"),
  hub("横浜スタジアム前", "神奈川県", "横浜市中区横浜公園", 35.4433, 139.6401, "event"),
  hub("新横浜競技場前", "神奈川県", "横浜市港北区小机町", 35.51, 139.6064, "event"),
  hub("藤沢駅", "神奈川県", "藤沢市南藤沢", 35.3388, 139.487, "downtown"),

  hub("大宮駅", "埼玉県", "さいたま市大宮区錦町", 35.9063, 139.6234, "rail"),
  hub("浦和駅", "埼玉県", "さいたま市浦和区高砂", 35.858, 139.657, "rail"),
  hub("川越駅", "埼玉県", "川越市脇田町", 35.908, 139.483, "tourist"),
  hub("所沢球場前", "埼玉県", "所沢市山口", 35.7684, 139.4206, "event"),

  hub("千葉駅", "千葉県", "千葉市中央区新千葉", 35.6131, 140.1132, "rail"),
  hub("船橋駅", "千葉県", "船橋市本町", 35.7016, 139.985, "rail"),
  hub("柏駅", "千葉県", "柏市末広町", 35.862, 139.971, "downtown"),
  hub("成田空港", "千葉県", "成田市古込", 35.772, 140.3929, "airport"),

  hub("水戸駅", "茨城県", "水戸市宮町", 36.3708, 140.4762, "rail"),
  hub("つくば駅", "茨城県", "つくば市吾妻", 36.0825, 140.111, "downtown"),
  hub("宇都宮駅", "栃木県", "宇都宮市川向町", 36.559, 139.8984, "rail"),
  hub("日光東照宮前", "栃木県", "日光市山内", 36.758, 139.599, "tourist"),
  hub("高崎駅", "群馬県", "高崎市八島町", 36.3222, 139.0124, "rail"),
  hub("前橋駅", "群馬県", "前橋市表町", 36.3831, 139.0727, "rail"),
  hub("草津温泉", "群馬県", "吾妻郡草津町草津", 36.6228, 138.5966, "tourist"),
  hub("伊香保温泉", "群馬県", "渋川市伊香保", 36.4944, 138.915, "tourist"),

  hub("仙台駅", "宮城県", "仙台市青葉区中央", 38.2601, 140.882, "rail"),
  hub("仙台一番町", "宮城県", "仙台市青葉区一番町", 38.2625, 140.871, "downtown"),
  hub("松島海岸", "宮城県", "宮城郡松島町松島", 38.368, 141.061, "tourist"),
  hub("宮城野原前", "宮城県", "仙台市宮城野区宮城野", 38.2567, 140.9025, "event"),
  hub("仙台空港", "宮城県", "名取市下増田", 38.1394, 140.9169, "airport"),
  hub("盛岡駅", "岩手県", "盛岡市盛岡駅前通", 39.7016, 141.1366, "rail"),
  hub("秋田駅", "秋田県", "秋田市中通", 39.7169, 140.1294, "rail"),
  hub("山形駅", "山形県", "山形市香澄町", 38.2486, 140.3272, "rail"),
  hub("銀山温泉", "山形県", "尾花沢市銀山新畑", 38.571, 140.528, "tourist"),
  hub("福島駅", "福島県", "福島市栄町", 37.7547, 140.4592, "rail"),
  hub("郡山駅", "福島県", "郡山市燧田", 37.3984, 140.3884, "rail"),
  hub("会津若松駅", "福島県", "会津若松市駅前町", 37.508, 139.931, "tourist"),
  hub("新青森駅", "青森県", "青森市石江", 40.8276, 140.6934, "rail"),
  hub("八戸駅", "青森県", "八戸市尻内町", 40.5094, 141.4306, "rail"),
  hub("青森駅", "青森県", "青森市柳川", 40.8286, 140.7346, "downtown"),

  hub("札幌駅", "北海道", "札幌市北区北6条西", 43.0686, 141.3507, "rail"),
  hub("すすきの", "北海道", "札幌市中央区南4条西", 43.055, 141.353, "downtown"),
  hub("大通", "北海道", "札幌市中央区大通西", 43.059, 141.355, "downtown"),
  hub("札幌ドーム前", "北海道", "札幌市豊平区羊ケ丘", 43.015, 141.4094, "event"),
  hub("新千歳空港", "北海道", "千歳市美々", 42.7752, 141.6923, "airport"),
  hub("函館駅", "北海道", "函館市若松町", 41.7737, 140.7264, "rail"),
  hub("函館元町", "北海道", "函館市元町", 41.762, 140.712, "tourist"),
  hub("小樽運河", "北海道", "小樽市港町", 43.197, 140.994, "tourist"),
  hub("旭川駅", "北海道", "旭川市宮下通", 43.763, 142.365, "rail"),

  hub("新潟駅", "新潟県", "新潟市中央区花園", 37.9122, 139.0618, "rail"),
  hub("新潟空港", "新潟県", "新潟市東区松浜", 37.9558, 139.1114, "airport"),
  hub("富山駅", "富山県", "富山市明輪町", 36.7014, 137.213, "rail"),
  hub("金沢駅", "石川県", "金沢市木ノ新保", 36.5781, 136.648, "rail"),
  hub("金沢香林坊", "石川県", "金沢市香林坊", 36.562, 136.655, "downtown"),
  hub("兼六園前", "石川県", "金沢市兼六町", 36.562, 136.662, "tourist"),
  hub("小松空港", "石川県", "小松市浮柳町", 36.3946, 136.4066, "airport"),
  hub("福井駅", "福井県", "福井市中央", 36.0621, 136.2232, "rail"),

  hub("甲府駅", "山梨県", "甲府市丸の内", 35.6667, 138.5689, "rail"),
  hub("河口湖", "山梨県", "南都留郡富士河口湖町船津", 35.498, 138.768, "tourist"),
  hub("長野駅", "長野県", "長野市南千歳", 36.6431, 138.1887, "rail"),
  hub("軽井沢駅", "長野県", "北佐久郡軽井沢町軽井沢", 36.3428, 138.635, "tourist"),
  hub("松本駅", "長野県", "松本市深志", 36.2306, 137.9644, "rail"),
  hub("岐阜駅", "岐阜県", "岐阜市橋本町", 35.4094, 136.7564, "rail"),
  hub("高山駅", "岐阜県", "高山市昭和町", 36.1408, 137.2522, "tourist"),
  hub("白川郷", "岐阜県", "大野郡白川村荻町", 36.257, 136.906, "tourist"),
  hub("下呂温泉", "岐阜県", "下呂市湯之島", 35.806, 137.244, "tourist"),

  hub("静岡駅", "静岡県", "静岡市葵区黒金町", 34.9716, 138.3888, "rail"),
  hub("浜松駅", "静岡県", "浜松市中央区砂山町", 34.7036, 137.7347, "rail"),
  hub("熱海駅", "静岡県", "熱海市田原本町", 35.1036, 139.0778, "tourist"),
  hub("沼津駅", "静岡県", "沼津市大手町", 35.103, 138.863, "rail"),

  hub("名古屋駅", "愛知県", "名古屋市中村区名駅", 35.1709, 136.8815, "rail"),
  hub("名古屋栄", "愛知県", "名古屋市中区栄", 35.168, 136.908, "downtown"),
  hub("金山駅", "愛知県", "名古屋市中区金山", 35.143, 136.901, "rail"),
  hub("名古屋ドーム前", "愛知県", "名古屋市東区大幸南", 35.1858, 136.9474, "event"),
  hub("中部国際空港", "愛知県", "常滑市セントレア", 34.8584, 136.8054, "airport"),
  hub("犬山城前", "愛知県", "犬山市犬山", 35.388, 136.939, "tourist"),
  hub("豊橋駅", "愛知県", "豊橋市花田町", 34.7628, 137.3916, "rail"),

  hub("伊勢神宮前", "三重県", "伊勢市宇治館町", 34.455, 136.7258, "tourist"),
  hub("津駅", "三重県", "津市羽所町", 34.7336, 136.5104, "rail"),
  hub("四日市駅", "三重県", "四日市市本町", 34.964, 136.629, "rail"),

  hub("京都駅", "京都府", "京都市下京区東塩小路町", 34.9858, 135.7588, "rail"),
  hub("京都祇園", "京都府", "京都市東山区祇園町", 35.0037, 135.7751, "tourist"),
  hub("清水寺前", "京都府", "京都市東山区清水", 34.9949, 135.785, "tourist"),
  hub("嵐山", "京都府", "京都市右京区嵯峨天龍寺", 35.0094, 135.6784, "tourist"),
  hub("亀岡競技場前", "京都府", "亀岡市追分町", 35.0164, 135.585, "event"),
  hub("大津駅", "滋賀県", "大津市春日町", 35.0031, 135.8676, "rail"),

  hub("新大阪駅", "大阪府", "大阪市淀川区西中島", 34.7335, 135.5002, "rail"),
  hub("大阪駅", "大阪府", "大阪市北区梅田", 34.7024, 135.4959, "rail"),
  hub("難波", "大阪府", "大阪市中央区難波", 34.6659, 135.5013, "downtown"),
  hub("大阪ドーム前", "大阪府", "大阪市西区千代崎", 34.6694, 135.4761, "event"),
  hub("天王寺", "大阪府", "大阪市天王寺区悲田院町", 34.647, 135.514, "downtown"),
  hub("関西国際空港", "大阪府", "泉南郡田尻町泉州空港中", 34.4347, 135.244, "airport"),

  hub("神戸三宮", "兵庫県", "神戸市中央区三宮町", 34.6951, 135.1956, "downtown"),
  hub("姫路駅", "兵庫県", "姫路市駅前町", 34.8276, 134.6908, "rail"),
  hub("甲子園前", "兵庫県", "西宮市甲子園町", 34.7214, 135.3617, "event"),
  hub("御崎公園前", "兵庫県", "神戸市兵庫区御崎町", 34.6569, 135.1694, "event"),
  hub("有馬温泉", "兵庫県", "神戸市北区有馬町", 34.797, 135.248, "tourist"),
  hub("伊丹空港", "兵庫県", "伊丹市小坂", 34.7855, 135.4382, "airport"),

  hub("奈良公園", "奈良県", "奈良市登大路町", 34.6851, 135.843, "tourist"),
  hub("近鉄奈良駅", "奈良県", "奈良市東向中町", 34.684, 135.829, "rail"),
  hub("和歌山駅", "和歌山県", "和歌山市美園町", 34.2322, 135.1916, "rail"),
  hub("白浜", "和歌山県", "西牟婁郡白浜町堅田", 33.678, 135.337, "tourist"),

  hub("鳥取駅", "鳥取県", "鳥取市東品治町", 35.4944, 134.2261, "rail"),
  hub("城崎温泉", "兵庫県", "豊岡市城崎町湯島", 35.6236, 134.8144, "tourist"),
  hub("出雲大社前", "島根県", "出雲市大社町杵築東", 35.402, 132.6854, "tourist"),
  hub("松江駅", "島根県", "松江市朝日町", 35.456, 133.0636, "rail"),
  hub("岡山駅", "岡山県", "岡山市北区駅元町", 34.6664, 133.9183, "rail"),
  hub("倉敷美観", "岡山県", "倉敷市中央", 34.596, 133.771, "tourist"),
  hub("広島駅", "広島県", "広島市南区松原町", 34.3977, 132.4753, "rail"),
  hub("紙屋町", "広島県", "広島市中区紙屋町", 34.395, 132.455, "downtown"),
  hub("宮島口", "広島県", "廿日市市宮島口", 34.312, 132.302, "tourist"),
  hub("広島東競技場前", "広島県", "広島市南区南蟹屋", 34.3936, 132.4536, "event"),
  hub("広島空港", "広島県", "三原市本郷町善入寺", 34.4361, 132.9194, "airport"),
  hub("新山口駅", "山口県", "山口市小郡平成", 34.0044, 131.3972, "rail"),
  hub("下関駅", "山口県", "下関市竹崎町", 33.95, 130.923, "rail"),

  hub("高松駅", "香川県", "高松市浜ノ町", 34.3506, 134.0466, "rail"),
  hub("徳島駅", "徳島県", "徳島市寺島本町", 34.0744, 134.5511, "rail"),
  hub("松山駅", "愛媛県", "松山市南江戸", 33.8404, 132.752, "rail"),
  hub("道後温泉", "愛媛県", "松山市道後湯之町", 33.852, 132.786, "tourist"),
  hub("松山空港", "愛媛県", "松山市南吉田町", 33.8272, 132.6997, "airport"),
  hub("高知駅", "高知県", "高知市栄田町", 33.5668, 133.5438, "rail"),

  hub("博多駅", "福岡県", "福岡市博多区博多駅中央街", 33.5897, 130.4207, "rail"),
  hub("天神", "福岡県", "福岡市中央区天神", 33.5902, 130.399, "downtown"),
  hub("中洲", "福岡県", "福岡市博多区中洲", 33.593, 130.406, "downtown"),
  hub("太宰府", "福岡県", "太宰府市宰府", 33.5194, 130.5353, "tourist"),
  hub("福岡ドーム前", "福岡県", "福岡市中央区地行浜", 33.5954, 130.3621, "event"),
  hub("福岡空港", "福岡県", "福岡市博多区大字青木", 33.5859, 130.451, "airport"),
  hub("小倉駅", "福岡県", "北九州市小倉北区浅野", 33.8867, 130.8828, "rail"),
  hub("久留米駅", "福岡県", "久留米市城南町", 33.32, 130.51, "rail"),
  hub("佐賀駅", "佐賀県", "佐賀市駅前中央", 33.2642, 130.297, "rail"),
  hub("長崎駅", "長崎県", "長崎市尾上町", 32.7529, 129.8707, "rail"),
  hub("長崎駅西", "長崎県", "長崎市元船町", 32.748, 129.865, "event"),
  hub("熊本駅", "熊本県", "熊本市西区春日", 32.7898, 130.6889, "rail"),
  hub("阿蘇", "熊本県", "阿蘇市黒川", 32.8844, 131.0806, "tourist"),
  hub("熊本空港", "熊本県", "上益城郡益城町大字小谷", 32.8373, 130.855, "airport"),
  hub("大分駅", "大分県", "大分市要町", 33.2328, 131.6067, "rail"),
  hub("別府温泉", "大分県", "別府市北浜", 33.2794, 131.5006, "tourist"),
  hub("由布院", "大分県", "由布市湯布院町川上", 33.2664, 131.3556, "tourist"),
  hub("宮崎駅", "宮崎県", "宮崎市錦町", 31.9156, 131.4321, "rail"),
  hub("鹿児島中央駅", "鹿児島県", "鹿児島市中央町", 31.5836, 130.5419, "rail"),
  hub("桜島港", "鹿児島県", "鹿児島市桜島横山町", 31.5858, 130.6572, "tourist"),
  hub("鹿児島空港", "鹿児島県", "霧島市溝辺町麓", 31.8034, 130.719, "airport"),

  hub("那覇国際通り", "沖縄県", "那覇市牧志", 26.215, 127.688, "tourist"),
  hub("那覇空港", "沖縄県", "那覇市鏡水", 26.1958, 127.6458, "airport"),
  hub("首里城前", "沖縄県", "那覇市首里金城町", 26.217, 127.7195, "tourist"),
  hub("おもろまち駅", "沖縄県", "那覇市おもろまち", 26.224, 127.695, "rail"),
];

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function offsetPoint(lat: number, lng: number, rand: () => number): { lat: number; lng: number } {
  const distance = 100 + rand() * 700;
  const bearing = rand() * Math.PI * 2;
  const latRad = (lat * Math.PI) / 180;
  const dLat = (distance * Math.cos(bearing)) / 111_320;
  const dLng = (distance * Math.sin(bearing)) / (111_320 * Math.cos(latRad));
  return {
    lat: Math.round((lat + dLat) * 1e6) / 1e6,
    lng: Math.round((lng + dLng) * 1e6) / 1e6,
  };
}

function trapsFor(kind: Kind, rand: () => number): TrapType[] {
  const primary: Record<Kind, TrapType> = {
    tourist: "SPECIFIC_DAY_EXCLUDED",
    event: "SPECIFIC_DAY_EXCLUDED",
    rail: "NO_REPEAT_CAP",
    airport: "NO_REPEAT_CAP",
    downtown: "RESET_AT_MIDNIGHT",
  };
  const traps: TrapType[] = [primary[kind]];
  const roll = rand();
  if (kind === "tourist" && roll < 0.4) traps.push("RESET_AT_MIDNIGHT");
  else if (kind === "tourist" && roll < 0.55) traps.push("BAY_LIMITED_CAP");
  else if (kind === "event" && roll < 0.35) traps.push("RESET_AT_MIDNIGHT");
  else if (kind === "rail" && roll < 0.22) traps.push("RESET_AT_MIDNIGHT");
  else if (kind === "rail" && roll < 0.34) traps.push("BAY_LIMITED_CAP");
  else if (kind === "airport" && roll < 0.2) traps.push("BAY_LIMITED_CAP");
  else if (kind === "downtown" && roll < 0.3) traps.push("SPECIFIC_DAY_EXCLUDED");
  else if (kind === "downtown" && roll < 0.45) traps.push("BAY_LIMITED_CAP");
  if (traps.length === 2 && rand() < 0.15 && !traps.includes("NO_REPEAT_CAP") && !traps.includes("BAY_LIMITED_CAP")) {
    traps.push("BAY_LIMITED_CAP");
  }
  return traps;
}

function quoteFor(kind: Kind, traps: TrapType[]): string {
  return traps
    .map((trap) => (trap === "SPECIFIC_DAY_EXCLUDED" && kind === "event" ? EVENT_QUOTE : QUOTE[trap]))
    .join("");
}

function parkingName(label: string, index: number): string {
  const direction = DIRECTIONS[index % DIRECTIONS.length];
  const style = index % 3;
  if (style === 0) return `${label}第${index}（架空例）`;
  if (style === 1) return `${label}${direction}第${index}（架空例）`;
  return `${label}${direction}パーク${index}（架空例）`;
}

function countsPerHub(rand: () => number): number[] {
  const counts = HUBS.map(() => 5 + Math.floor(rand() * 3));
  let total = counts.reduce((sum, count) => sum + count, 0);
  let cursor = 0;
  while (total < TARGET) {
    const index = cursor % counts.length;
    if (counts[index] < 10) {
      counts[index] += 1;
      total += 1;
    }
    cursor += 1;
    if (cursor > counts.length * 12) break;
  }
  return counts;
}

function build(): RawParking[] {
  const rand = mulberry32(20261022);
  const counts = countsPerHub(rand);
  const rows: RawParking[] = [];
  const names = new Set<string>();
  const points = new Set<string>();

  HUBS.forEach((place, hubIndex) => {
    for (let index = 1; index <= counts[hubIndex]; index += 1) {
      const traps = trapsFor(place.kind, rand);
      const quote = quoteFor(place.kind, traps);
      const parsed = parseKanbanText(quote, false);
      if (!parsed.ok) throw new Error(`${place.label} の注記を分類できません。${parsed.error}`);
      const missing = traps.filter((trap) => !parsed.trapTypes.includes(trap));
      const extra = parsed.trapTypes.filter((trap) => !traps.includes(trap));
      if (missing.length > 0 || extra.length > 0) {
        throw new Error(
          `${place.label} の注記分類が一致しません。期待 ${traps.join(",")} / 結果 ${parsed.trapTypes.join(",")} / ${quote}`,
        );
      }

      const rate = RATES[place.kind][index % RATES[place.kind].length];
      let point = offsetPoint(place.lat, place.lng, rand);
      let guard = 0;
      while (points.has(`${point.lat},${point.lng}`) && guard < 5) {
        point = offsetPoint(place.lat, place.lng, rand);
        guard += 1;
      }
      if (point.lat < 24 || point.lat > 46 || point.lng < 122 || point.lng > 154) {
        throw new Error(`${place.label} の偏移後座標が日本の範囲外です。`);
      }
      points.add(`${point.lat},${point.lng}`);

      const name = parkingName(place.label, index);
      if (names.has(name) || name.length > 80) throw new Error(`地点名が重複するか長すぎます: ${name}`);
      names.add(name);

      rows.push({
        name,
        address: `${place.prefecture}${place.locality}（架空のサンプル地点。実在の区画ではありません）`,
        lat: point.lat,
        lng: point.lng,
        raw_review: `時間料金は${rate.minutes}分${rate.price}円。最大料金${rate.cap}円。`,
        quoted_text_candidate: quote,
        operator: "架空例",
      });
    }
  });

  return rows;
}

function main() {
  const seenPrefectures = new Set(HUBS.map((place) => place.prefecture));
  const missing = PREFECTURES.filter((prefecture) => !seenPrefectures.has(prefecture));
  if (missing.length > 0) throw new Error(`拠点が無い都道府県: ${missing.join("、")}`);
  const unknown = [...seenPrefectures].filter(
    (prefecture) => !PREFECTURES.includes(prefecture as (typeof PREFECTURES)[number]),
  );
  if (unknown.length > 0) throw new Error(`都道府県名が不正です: ${unknown.join("、")}`);
  const labels = new Set<string>();
  for (const place of HUBS) {
    if (labels.has(place.label)) throw new Error(`拠点名が重複しています: ${place.label}`);
    labels.add(place.label);
  }

  const rows = build();
  if (rows.length < 1000) throw new Error(`生成件数が1000件未満です: ${rows.length}`);

  const trapCounts: Record<TrapType, number> = {
    SPECIFIC_DAY_EXCLUDED: 0,
    NO_REPEAT_CAP: 0,
    RESET_AT_MIDNIGHT: 0,
    BAY_LIMITED_CAP: 0,
  };
  const kindCounts: Record<Kind, number> = { rail: 0, tourist: 0, event: 0, airport: 0, downtown: 0 };
  for (const row of rows) {
    const parsed = parseKanbanText(row.quoted_text_candidate, false);
    if (!parsed.ok) throw new Error(parsed.error);
    for (const trap of parsed.trapTypes) trapCounts[trap] += 1;
    const place = HUBS.filter((hub) => row.name.startsWith(hub.label)).sort((a, b) => b.label.length - a.label.length)[0];
    if (!place) throw new Error(`拠点を特定できません: ${row.name}`);
    kindCounts[place.kind] += 1;
  }

  mkdirSync(dirname(OUTPUT), { recursive: true });
  writeFileSync(OUTPUT, `${JSON.stringify(rows, null, 2)}\n`, "utf8");

  console.log(`拠点: ${HUBS.length}（47都道府県）`);
  console.log(`生成件数: ${rows.length}`);
  console.log("エリア内訳:");
  console.log(`  新幹線・ターミナル: ${kindCounts.rail}`);
  console.log(`  観光地: ${kindCounts.tourist}`);
  console.log(`  競技場・イベント会場周辺: ${kindCounts.event}`);
  console.log(`  空港: ${kindCounts.airport}`);
  console.log(`  繁華街・駅前: ${kindCounts.downtown}`);
  console.log("注記に含まれるトラップ:");
  console.log(`  SPECIFIC_DAY_EXCLUDED: ${trapCounts.SPECIFIC_DAY_EXCLUDED}`);
  console.log(`  NO_REPEAT_CAP: ${trapCounts.NO_REPEAT_CAP}`);
  console.log(`  RESET_AT_MIDNIGHT: ${trapCounts.RESET_AT_MIDNIGHT}`);
  console.log(`  BAY_LIMITED_CAP: ${trapCounts.BAY_LIMITED_CAP}`);
  console.log(`書き出し: ${OUTPUT}`);
}

main();
