import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { createReport, getParkingDetail } from "@/lib/repository";
import { parseNewReport } from "@/lib/validators";

export async function GET(request: NextRequest) {
  await connection();
  const parkingId = request.nextUrl.searchParams.get("parkingId");
  if (!parkingId) {
    return Response.json({ error: "地点を指定してください。" }, { status: 400 });
  }

  const detail = await getParkingDetail(parkingId);
  if (detail.status === "missing") {
    return Response.json({ error: "地点が見つかりません。" }, { status: 404 });
  }
  if (detail.status === "error") {
    return Response.json({ error: detail.message }, { status: 503 });
  }

  return Response.json({ reports: detail.reports }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "JSONとして読めませんでした。" }, { status: 400 });
  }

  const parsed = parseNewReport(body);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });

  const created = await createReport(parsed.value);
  if (!created.ok) return Response.json({ error: created.error }, { status: created.status });

  return Response.json({ report: created.report, parking: created.parking }, { status: 201 });
}
