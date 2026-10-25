import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { basicAuthResponse, isBasicAuthorized } from "@/lib/basic-auth";
import { fetchSignImage } from "@/lib/fetch-sign-image";
import { geminiFailureMessage, hasGeminiKey, readKanbanWithGemini } from "@/lib/gemini-kanban";

function jsonError(error: string, status: number) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  await connection();
  if (!isBasicAuthorized(request.headers.get("authorization"))) return basicAuthResponse();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("JSONとして読めませんでした。", 400);
  }

  const imageUrl =
    typeof body === "object" && body !== null && "imageUrl" in body && typeof body.imageUrl === "string"
      ? body.imageUrl
      : "";
  const image = await fetchSignImage(imageUrl);
  if (!image.ok) return jsonError(image.error, 400);

  if (!hasGeminiKey()) return jsonError("画像の読み取りには GEMINI_API_KEY が必要です。", 503);

  try {
    const result = await readKanbanWithGemini(image.image);
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return jsonError(geminiFailureMessage(error), 502);
  }
}
