import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { getParkingDetail } from "@/lib/repository";

export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await context.params;
  const detail = await getParkingDetail(id);

  if (detail.status === "missing") {
    return Response.json({ error: "地点が見つかりません。" }, { status: 404 });
  }
  if (detail.status === "error") {
    return Response.json({ error: detail.message }, { status: 503 });
  }

  return Response.json(
    { source: detail.source, parking: detail.parking, reports: detail.reports },
    { headers: { "Cache-Control": "no-store" } },
  );
}
