import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { createParking, listParkings } from "@/lib/repository";
import { parseNewParking, parseParkingQuery } from "@/lib/validators";

export async function GET(request: NextRequest) {
  await connection();
  const parsed = parseParkingQuery(request.nextUrl.searchParams);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const result = await listParkings(parsed.value);

  if (result.source === "error") {
    return Response.json({ error: result.message }, { status: 503 });
  }

  // 一覧は全員に同じ内容なので、CDN に60秒置く。初回表示のたびに DB へ取りに行くと、
  // スマホの回線では地図の表示まで数秒余計にかかるため。非公開にした駐車場は、最長でも数分で消える。
  return Response.json(result, {
    headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120" },
  });
}

export async function POST(request: NextRequest) {
  const body = await readJson(request);
  if (!body.ok) return body.response;

  const parsed = parseNewParking(body.value);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });

  const created = await createParking(parsed.value);
  if (!created.ok) return Response.json({ error: created.error }, { status: created.status });

  return Response.json({ parking: created.parking }, { status: 201 });
}

async function readJson(
  request: NextRequest,
): Promise<{ ok: true; value: unknown } | { ok: false; response: Response }> {
  try {
    return { ok: true, value: await request.json() };
  } catch {
    return { ok: false, response: Response.json({ error: "JSONとして読めませんでした。" }, { status: 400 }) };
  }
}
