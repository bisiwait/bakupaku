import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { listApprovedReports, parsePhotoReport, readReportPhoto, saveParkingReport } from "@/lib/parking-reports";

function jsonError(error: string, status: number) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET() {
  await connection();
  const listed = await listApprovedReports();
  if (!listed.ok) return jsonError(listed.error, listed.status);
  return Response.json({ reports: listed.reports }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  await connection();
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError("フォームを読めませんでした。", 400);
  }
  const parsed = parsePhotoReport(form);
  if (!parsed.ok) return jsonError(parsed.error, 400);
  const image = await readReportPhoto(form);
  if (!image.ok) return jsonError(image.error, 400);

  const saved = await saveParkingReport(parsed.value.parkingId, image.value);
  if (!saved.ok) return jsonError(saved.error, saved.status);

  return Response.json(
    {
      report: { id: saved.id, status: "pending" },
      analysis: saved.analysis,
      analysis_error: saved.analysisError,
    },
    { status: 201, headers: { "Cache-Control": "no-store" } },
  );
}
