import { GoogleGenAI } from "@google/genai";
import { recordGeminiUsage } from "@/lib/gemini-usage";

// 管理画面からの再解析で、保存済みの看板写真を Gemini Vision で読む処理。
// 公開の投稿受付（/api/report）では呼ばない。

const MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";

export const REPORT_TRAP_TYPES = [
  "SPECIFIC_DAY_EXCLUDED",
  "NO_REPEAT_CAP",
  "RESET_AT_MIDNIGHT",
  "ROOM_LIMITED",
  "OTHER_RESTRICTION",
  "NONE",
] as const;

const SLUR = /ぼったくり|ぼったく|詐欺|悪質|悪徳|極悪/g;

const SYSTEM_INSTRUCTION = `あなたはコインパーキング看板の転記係です。画像に写っている文字だけを根拠にしてください。読めない文字は推測で補わないでください。運営者や施設を、詐欺、悪質、ぼったくりなどと評価しないでください。Markdownや説明文は付けず、指定したJSONだけを返してください。

- parking_name: 看板の駐車場名またはブランド名。特定できないときは「名称不明パーキング」。
- trap_type: 主なリスク種別。次のいずれか1つ。
  SPECIFIC_DAY_EXCLUDED: 特定日、土日祝、イベント日などは最大料金が適用されない
  NO_REPEAT_CAP: 最大料金は入庫後または当日に1回限り
  RESET_AT_MIDNIGHT: 当日24時、0時、日付の変更で料金が区切られる
  ROOM_LIMITED: 最大料金が一部の車室だけ
  OTHER_RESTRICTION: 上記以外で、最大料金が外れる注記がある
  NONE: 該当する注記が読めない
- sign_notes: 看板の隅や下部にある小さい注記、除外条件の書き起こし。無ければ空文字。
- estimated_damage: 注記を見落とすと、金曜22時に入庫し土曜10時に出庫した場合に増える差額。円の整数。算出できないときは0。
- summary: ドライバー向けの注意。看板の事実だけを40文字以内。`;

const RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    parking_name: { type: "string" },
    trap_type: { type: "string", enum: [...REPORT_TRAP_TYPES] },
    sign_notes: { type: "string" },
    estimated_damage: { type: "integer" },
    summary: { type: "string" },
  },
  required: ["parking_name", "trap_type", "sign_notes", "estimated_damage", "summary"],
} as const;

export type SignReading = {
  parking_name: string;
  trap_type: (typeof REPORT_TRAP_TYPES)[number];
  sign_notes: string;
  estimated_damage: number;
  summary: string;
};

function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.replace(SLUR, "").replace(/\s+/g, " ").trim().slice(0, max);
}

function parseModelJson(text: string): unknown {
  const fenced = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  try {
    return JSON.parse(fenced);
  } catch (error) {
    const start = fenced.indexOf("{");
    const end = fenced.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(fenced.slice(start, end + 1));
    throw error;
  }
}

function normalizeReading(raw: unknown): SignReading {
  const record = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const trap = REPORT_TRAP_TYPES.find((item) => item === record.trap_type) ?? "NONE";
  const damage = Number(record.estimated_damage);
  const name = cleanText(record.parking_name, 120);
  return {
    parking_name: name || "名称不明パーキング",
    trap_type: trap,
    sign_notes: cleanText(record.sign_notes, 2000),
    estimated_damage: Number.isInteger(damage) && damage > 0 ? Math.min(damage, 1_000_000) : 0,
    summary: cleanText(record.summary, 40),
  };
}

export async function readSign(base64: string, mimeType: string): Promise<SignReading> {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY が未設定です。");
  const ai = new GoogleGenAI({ apiKey });
  const response = await ai.models.generateContent({
    model: MODEL,
    contents: [
      { inlineData: { mimeType, data: base64 } },
      { text: "この看板画像から、指定スキーマのJSONだけを返してください。" },
    ],
    config: {
      systemInstruction: SYSTEM_INSTRUCTION,
      temperature: 0.1,
      // gemini-2.5 系は「考える」トークンも出力枠を使う。枠が小さいと JSON が途中で切れて読めなくなる。
      maxOutputTokens: 8192,
      thinkingConfig: { thinkingBudget: 1024 },
      responseMimeType: "application/json",
      responseJsonSchema: RESPONSE_SCHEMA,
      abortSignal: AbortSignal.timeout(30_000),
    },
  });
  void recordGeminiUsage({ source: "admin_report", model: MODEL, usageMetadata: response.usageMetadata });
  const text = response.text?.trim();
  if (!text) throw new Error("Geminiの応答が空です。");
  return normalizeReading(parseModelJson(text));
}
