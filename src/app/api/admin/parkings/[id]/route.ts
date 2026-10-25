import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { basicAuthResponse, isBasicAuthorized } from "@/lib/basic-auth";
import { signDraftFromReading } from "@/lib/kanban-sign";
import { updateParkingSign } from "@/lib/repository";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  await connection();
  if (!isBasicAuthorized(request.headers.get("authorization"))) return basicAuthResponse();

  const { id } = await context.params;
  if (!UUID_PATTERN.test(id)) {
    return Response.json({ error: "地点IDの形式が不正です。" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "JSONとして読めませんでした。" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }

  const reading = typeof body === "object" && body !== null && "reading" in body ? body.reading : body;
  const draft = signDraftFromReading(reading);
  if (!draft.ok) {
    return Response.json({ error: draft.error }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }

  const saved = await updateParkingSign(id, draft.draft);
  if (!saved.ok) {
    return Response.json({ error: saved.error }, { status: saved.status, headers: { "Cache-Control": "no-store" } });
  }

  return Response.json({ parking: saved.parking }, { headers: { "Cache-Control": "no-store" } });
}
