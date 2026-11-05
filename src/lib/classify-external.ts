import { assessDanger, estimateCarelessDamage, extractRates } from "@/lib/kanban-ocr";
import { estimateDamageFromText } from "@/lib/estimate-damage-from-text";
import { recordGeminiUsage } from "@/lib/gemini-usage";
import { parseKanbanText } from "@/lib/parse-kanban";
import { TRAP_META } from "@/lib/traps";
import type { DangerLevel, TrapType } from "@/lib/types";

export type RawParking = {
  name: string;
  address?: string;
  lat: number;
  lng: number;
  raw_review?: string;
  quoted_text_candidate?: string;
  operator?: string;
};

export type ClassifiedParking = {
  name: string;
  address: string | null;
  operator_name: string | null;
  latitude: number;
  longitude: number;
  danger_level: DangerLevel;
  trap_types: TrapType[];
  summary_warning: string;
  quoted_text: string | null;
  estimated_damage: number;
};

const SLUR = /ぼったくり|ぼったく|詐欺|悪質|悪徳|極悪/;

function clean(value: string | undefined, max: number): string {
  return (value ?? "").replace(new RegExp(SLUR.source, "g"), "").replace(/\s+/g, " ").trim().slice(0, max);
}

export function classifyByRules(raw: RawParking): { ok: true; value: ClassifiedParking } | { ok: false; error: string } {
  const name = clean(raw.name, 80);
  if (name.length < 1) return { ok: false, error: "地点名が空です。" };
  if (!Number.isFinite(raw.lat) || !Number.isFinite(raw.lng)) return { ok: false, error: `${name} の座標が不正です。` };
  if (raw.lat < 24 || raw.lat > 46 || raw.lng < 122 || raw.lng > 154) {
    return { ok: false, error: `${name} の座標が日本の範囲外です。` };
  }

  const quote = clean(raw.quoted_text_candidate, 400);
  const review = clean(raw.raw_review, 800);
  const source = [quote, review].filter(Boolean).join("\n");
  const parsed = source.length >= 4 ? parseKanbanText(source, false) : { ok: true as const, trapTypes: [] as TrapType[], summary: "" };
  if (!parsed.ok) return { ok: false, error: parsed.error };

  const traps = parsed.trapTypes;
  const rates = extractRates({ text: source });
  const damage = estimateDamageFromText(source, traps);
  const condition =
    traps.length > 0
      ? `読み取った条件: ${traps.map((trap) => TRAP_META[trap].name).join("、")}。`
      : "例外条件のキーワードは見つかりませんでした。";
  const priceText = rates ? `時間料金は${rates.unitMinutes}分${rates.unitPrice}円、最大料金は${rates.capAmount}円という記載です。` : "";
  const quoteText = quote ? `注記の候補: 「${quote}」。` : "看板の引用候補はありません。";
  const summary = `【クチコミ等テキスト・看板OCR未確認】${quoteText}${condition}${priceText}看板の原文と照合してください。`.slice(
    0,
    500,
  );

  return {
    ok: true,
    value: {
      name,
      address: clean(raw.address, 160) || null,
      operator_name: clean(raw.operator, 100) || null,
      latitude: raw.lat,
      longitude: raw.lng,
      danger_level: assessDanger(traps, 2),
      trap_types: traps,
      summary_warning: summary.length >= 10 ? summary : "注記の原文と照合してください。例外条件は読み取れませんでした。",
      quoted_text: quote || null,
      estimated_damage: damage,
    },
  };
}

export async function classifyRawParking(
  raw: RawParking,
  options: { useGemini?: boolean } = {},
): Promise<{ ok: true; value: ClassifiedParking; source: "rules" | "gemini" } | { ok: false; error: string }> {
  const ruled = classifyByRules(raw);
  if (!ruled.ok) return ruled;
  if (options.useGemini !== true) {
    return { ...ruled, source: "rules" };
  }

  try {
    const refined = await classifyWithGemini(raw, ruled.value);
    return { ok: true, value: refined, source: "gemini" };
  } catch {
    return { ...ruled, source: "rules" };
  }
}

async function classifyWithGemini(raw: RawParking, fallback: ClassifiedParking): Promise<ClassifiedParking> {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) return fallback;

  const { GoogleGenAI } = await import("@google/genai");
  const ai = new GoogleGenAI({ apiKey });
  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const response = await ai.models.generateContent({
    model,
    contents: `次のコインパーキング情報から、看板の注記として読める事実だけをJSONで返してください。評価語は禁止です。\n${JSON.stringify({
      name: raw.name,
      address: raw.address ?? "",
      raw_review: raw.raw_review ?? "",
      quoted_text_candidate: raw.quoted_text_candidate ?? "",
    })}`,
    config: {
      systemInstruction:
        "あなたは看板の転記係です。SPECIFIC_DAY_EXCLUDED、NO_REPEAT_CAP、RESET_AT_MIDNIGHT、BAY_LIMITED_CAP のうち、文面にあるものだけを detected_traps に入れてください。summary_warning は注記の客観的な要約です。quoted_text は注記の抜粋です。unit_minutes は 10、15、20、30、60 か null。運営者を悪く言わないでください。",
      temperature: 0,
      responseMimeType: "application/json",
      responseJsonSchema: {
        type: "object",
        properties: {
          detected_traps: { type: "array", items: { type: "string" } },
          summary_warning: { type: "string" },
          quoted_text: { type: "string" },
          unit_minutes: { type: ["integer", "null"] },
          unit_price_yen: { type: ["integer", "null"] },
          cap_yen: { type: ["integer", "null"] },
        },
        required: ["detected_traps", "summary_warning", "quoted_text"],
      },
      abortSignal: AbortSignal.timeout(30_000),
    },
  });

  void recordGeminiUsage({ source: "classify_external", model, usageMetadata: response.usageMetadata });

  const text = response.text?.trim();
  if (!text) return fallback;
  const parsed = JSON.parse(text) as Record<string, unknown>;
  const merged = classifyByRules({
    ...raw,
    quoted_text_candidate: typeof parsed.quoted_text === "string" && parsed.quoted_text.trim() ? parsed.quoted_text : raw.quoted_text_candidate,
    raw_review: [raw.raw_review, typeof parsed.summary_warning === "string" ? parsed.summary_warning : ""].filter(Boolean).join("\n"),
  });
  if (!merged.ok) return fallback;

  const rates = extractRates({
    text: `${raw.quoted_text_candidate ?? ""}\n${raw.raw_review ?? ""}`,
    unitMinutes: parsed.unit_minutes,
    unitPrice: parsed.unit_price_yen,
    capAmount: parsed.cap_yen,
  });
  const simulated = rates ? estimateCarelessDamage(merged.value.trap_types, rates) : null;
  const summary = clean(typeof parsed.summary_warning === "string" ? parsed.summary_warning : "", 500);

  return {
    ...merged.value,
    summary_warning: summary.length >= 10 && !SLUR.test(summary) ? summary : merged.value.summary_warning,
    estimated_damage: simulated ? simulated.damage : merged.value.estimated_damage,
  };
}

function selfCheck(): string[] {
  const errors: string[] = [];
  const sample = classifyByRules({
    name: "テスト",
    lat: 35.6,
    lng: 139.7,
    quoted_text_candidate: "土日祝は最大料金の適用なし。日付をまたぐ場合は翌日0時で区切る。",
  });
  if (!sample.ok || !sample.value.trap_types.includes("SPECIFIC_DAY_EXCLUDED")) errors.push("rules traps");
  if (!sample.ok || !sample.value.summary_warning.includes("看板OCR未確認")) errors.push("rules label");
  return errors;
}

const selfErrors = selfCheck();
if (selfErrors.length > 0) {
  throw new Error(`classify-external の自己検証に失敗しました。\n${selfErrors.join("\n")}`);
}
