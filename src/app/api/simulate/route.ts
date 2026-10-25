import type { NextRequest } from "next/server";
import { simulate } from "@/lib/simulate";
import { parseSimulateBody } from "@/lib/validators";

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "JSONとして読めませんでした。" }, { status: 400 });
  }

  const parsed = parseSimulateBody(body);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });

  const outcome = simulate(parsed.value);
  if (!outcome.ok) return Response.json({ error: outcome.error }, { status: 400 });

  return Response.json(outcome.result);
}
