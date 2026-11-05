import { GoogleGenAI } from "@google/genai";
import { normalizeKanbanModel, type KanbanOcrResult } from "@/lib/kanban-ocr";
import type { GeminiUsageSource } from "@/lib/gemini-usage-labels";
import { recordGeminiUsage } from "@/lib/gemini-usage";
import { TRAP_TYPES } from "@/lib/types";

const DEFAULT_MODEL = "gemini-2.5-flash";

const SYSTEM_INSTRUCTION = `あなたはコインパーキング看板の転記係です。画像に写っている文字だけを根拠にしてください。読めない文字は推測で補わないでください。
運営者や施設を、詐欺、悪質、ぼったくりなどと評価しないでください。書くのは看板の表記と、その表記を文字どおり適用した料金差だけです。

detected_traps には、画像にその条件の表記があるものだけを入れてください。
- SPECIFIC_DAY_EXCLUDED: 土日祝、特定日、イベント日、平日限定など、一部の日は最大料金が適用されない
- NO_REPEAT_CAP: 最大料金は入庫後24時間または当日に1回限りで、再入庫や繰り返しでは適用されない
- RESET_AT_MIDNIGHT: 当日24時、0時、日付の変更で料金または最大料金がリセットされる
- BAY_LIMITED_CAP: 最大料金が特定の車室番号や一部の車室だけに限られる

danger_level は次のとおりです。
- 1: 上限が外れる条件が1つ。該当する注記が無いときも1
- 2: 条件が2つ。または特定日除外、1回限り上限が単独で、時間料金が大きく乗りうるとき
- 3: 条件が3つ以上。または当日24時リセットと特定日除外が同時にあるとき

summary_warning は看板の注記を客観的に1〜2文で書き、「注記」という語を含めてください。
quoted_text は根拠になった注記の原文抜粋です。
parking_name は看板に書かれた施設名だけです。個人名、電話番号、読めない名称は空文字にしてください。
unit_minutes は 10、15、20、30、60 のいずれか。unit_price_yen はその単位料金、cap_yen は大きい文字の最大料金です。画像から確定できない項目は null にしてください。
estimated_damage_yen は、金曜22:00に入庫し土曜10:00に出庫した場合の差額です。差額は、注記どおりの支払額から、最大料金が滞在全体に1回だけ効くと期待した額を引いた値です。NO_REPEAT_CAP があるときは再入庫、BAY_LIMITED_CAP があるときは上限対象外の車室として計算してください。計算できないときは 0 です。
confidence は 0 から 1 です。小さい文字が不鮮明なら下げてください。`;

const RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    detected_traps: {
      type: "array",
      items: { type: "string", enum: [...TRAP_TYPES] },
    },
    danger_level: { type: "integer", minimum: 1, maximum: 3 },
    summary_warning: { type: "string" },
    quoted_text: { type: "string" },
    estimated_damage_yen: { type: "integer", minimum: 0 },
    confidence: { type: "number", minimum: 0, maximum: 1 },
    unit_minutes: { type: ["integer", "null"] },
    unit_price_yen: { type: ["integer", "null"] },
    cap_yen: { type: ["integer", "null"] },
    parking_name: { type: "string" },
  },
  required: [
    "detected_traps",
    "danger_level",
    "summary_warning",
    "quoted_text",
    "estimated_damage_yen",
    "confidence",
  ],
} as const;

export function hasGeminiKey(): boolean {
  return Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
}

export function geminiFailureMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (/API key|API_KEY|permission|unauth|401|403/i.test(message)) return "Gemini APIキーが無効です。";
  if (/not found|404/i.test(message) && /model/i.test(message)) {
    return "指定したGeminiモデルを利用できません。GEMINI_MODELを確認してください。";
  }
  if (/timeout|aborted|deadline/i.test(message)) return "看板の読み取りがタイムアウトしました。";
  if (/402|RESOURCE_EXHAUSTED|credits? are depleted|quota|billing|prepay/i.test(message)) {
    return "いま看板を読み取れません。少し時間をおいてから、もう一度送ってください。";
  }
  return "看板画像を読み取れませんでした。";
}

export async function readKanbanWithGemini(
  input: {
    base64: string;
    mimeType: string;
    text?: string;
  },
  options?: { source?: GeminiUsageSource },
): Promise<KanbanOcrResult> {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) throw new Error("missing api key");

  const hint = input.text?.trim()
    ? `\n投稿者が写し取ったメモです。画像と食い違うときは画像を優先してください。\n${input.text.trim().slice(0, 2000)}`
    : "";
  const ai = new GoogleGenAI({ apiKey });
  const model = process.env.GEMINI_MODEL || DEFAULT_MODEL;
  const response = await ai.models.generateContent({
    model,
    contents: [
      { inlineData: { mimeType: input.mimeType, data: input.base64 } },
      { text: `このコインパーキングの看板を読み、指定のJSONだけを返してください。${hint}` },
    ],
    config: {
      systemInstruction: SYSTEM_INSTRUCTION,
      temperature: 0,
      seed: 7,
      // gemini-2.5 系は「考える」トークンも出力枠を使う。枠が小さいと JSON が途中で切れて読めなくなる。
      maxOutputTokens: 8192,
      thinkingConfig: { thinkingBudget: 1024 },
      responseMimeType: "application/json",
      responseJsonSchema: RESPONSE_SCHEMA,
      abortSignal: AbortSignal.timeout(30_000),
    },
  });

  void recordGeminiUsage({
    source: options?.source ?? "admin_kanban",
    model,
    usageMetadata: response.usageMetadata,
  });

  const text = response.text?.trim();
  if (!text) throw new Error("empty response");
  if (response.candidates?.[0]?.finishReason === "MAX_TOKENS") {
    console.error("[gemini-kanban] 出力が上限で途切れました", JSON.stringify(response.usageMetadata ?? {}));
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("invalid json");
  }

  const normalized = normalizeKanbanModel(parsed, input.text ?? "");
  if ("error" in normalized) throw new Error(normalized.error);
  return normalized;
}
