import type { NextRequest } from "next/server";
import { geminiFailureMessage, hasGeminiKey, readKanbanWithGemini } from "@/lib/gemini-kanban";
import { kanbanFromText, type KanbanOcrResult } from "@/lib/kanban-ocr";

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_TEXT = 2000;

type ImagePayload = { mimeType: string; base64: string };

type ParseInput =
  | { ok: true; text: string; image: ImagePayload | null }
  | { ok: false; status: number; error: string };

function jsonError(error: string, status: number) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

function jsonResult(result: KanbanOcrResult) {
  return Response.json(result, { headers: { "Cache-Control": "no-store" } });
}

function canonicalMime(value: string): string | null {
  const mime = value.toLowerCase().split(";")[0]?.trim() ?? "";
  if (mime === "image/jpg" || mime === "image/jpeg") return "image/jpeg";
  if (mime === "image/png" || mime === "image/webp" || mime === "image/gif") return mime;
  return null;
}

function byteLength(base64: string): number {
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return Math.floor((base64.length * 3) / 4) - padding;
}

function decodeImage(raw: string, mimeHint: string): ParseInput | ImagePayload {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, status: 400, error: "画像が空です。" };

  const dataUrl = trimmed.match(/^data:([^;,]+);base64,([A-Za-z0-9+/=\s]+)$/);
  const mimeSource = dataUrl ? dataUrl[1] : mimeHint;
  const base64 = (dataUrl ? dataUrl[2] : trimmed).replace(/\s/g, "");
  const mimeType = canonicalMime(mimeSource);
  if (!mimeType) {
    return { ok: false, status: 415, error: "画像は JPEG、PNG、WebP、GIF のいずれかにしてください。" };
  }
  if (!dataUrl && !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    return { ok: false, status: 400, error: "画像は data URL か Base64 で送ってください。" };
  }
  if (base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    return { ok: false, status: 400, error: "画像のBase64を読めませんでした。" };
  }

  const bytes = byteLength(base64);
  if (bytes < 32) return { ok: false, status: 400, error: "画像データが短すぎます。" };
  if (bytes > MAX_IMAGE_BYTES) return { ok: false, status: 413, error: "画像は4MB以下にしてください。" };
  return { mimeType, base64 };
}

function asText(value: unknown): string {
  return typeof value === "string" ? value.trim().slice(0, MAX_TEXT) : "";
}

async function readJson(request: NextRequest): Promise<ParseInput> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return { ok: false, status: 400, error: "JSONとして読めませんでした。" };
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, status: 400, error: "形式が不正です。" };
  }

  const record = body as Record<string, unknown>;
  const text = asText(record.text);
  const mimeHint = asText(record.mimeType || record.mime_type);
  const imageField = [record.imageDataUrl, record.imageBase64, record.image_base64, record.image].find(
    (value) => typeof value === "string" && value.trim().length > 0,
  );

  if (typeof imageField !== "string") return { ok: true, text, image: null };

  const image = decodeImage(imageField, mimeHint);
  if ("ok" in image) return image;
  return { ok: true, text, image };
}

async function readForm(request: NextRequest): Promise<ParseInput> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return { ok: false, status: 400, error: "フォームを読めませんでした。" };
  }

  const text = asText(form.get("text"));
  const file = form.get("image") ?? form.get("file") ?? form.get("photo");
  if (!(file instanceof File) || file.size === 0) return { ok: true, text, image: null };
  if (file.size > MAX_IMAGE_BYTES) return { ok: false, status: 413, error: "画像は4MB以下にしてください。" };

  const mimeType = canonicalMime(file.type || asText(form.get("mimeType")));
  if (!mimeType) {
    return { ok: false, status: 415, error: "画像は JPEG、PNG、WebP、GIF のいずれかにしてください。" };
  }

  const base64 = Buffer.from(await file.arrayBuffer()).toString("base64");
  if (byteLength(base64) < 32) return { ok: false, status: 400, error: "画像データが短すぎます。" };
  return { ok: true, text, image: { mimeType, base64 } };
}

export async function POST(request: NextRequest) {
  const contentType = request.headers.get("content-type") ?? "";
  const input = contentType.includes("multipart/form-data") ? await readForm(request) : await readJson(request);
  if (!input.ok) return jsonError(input.error, input.status);

  if (input.image) {
    if (!hasGeminiKey()) {
      if (input.text.length >= 4) {
        const fallback = kanbanFromText(
          input.text,
          "画像は未読です。GEMINI_API_KEY が無いため、貼り付けた注記だけを見ています。",
        );
        if ("error" in fallback) return jsonError(fallback.error, 400);
        return jsonResult(fallback);
      }
      return jsonError("画像の読み取りには GEMINI_API_KEY が必要です。", 503);
    }

    try {
      return jsonResult(await readKanbanWithGemini({ ...input.image, text: input.text }));
    } catch (error) {
      // 利用者向けの文は一般的なままにして、原因は運用ログに残す。
      console.error("[parse-kanban] 読み取りに失敗", error instanceof Error ? error.message : error);
      return jsonError(geminiFailureMessage(error), 502);
    }
  }

  const parsed = kanbanFromText(input.text);
  if ("error" in parsed) return jsonError(parsed.error, 400);
  return jsonResult(parsed);
}
