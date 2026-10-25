import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { analyzeReportImage, readReportPhoto } from "@/lib/parking-reports";

function jsonError(error: string, status: number) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  await connection();
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError("フォームを読めませんでした。", 400);
  }

  const image = await readReportPhoto(form);
  if (!image.ok) return jsonError(image.error, 400);

  const read = await analyzeReportImage(image.value);
  if (!read.ok) return jsonError(read.error, read.status);

  const trap = read.analysis.detected_traps[0] ?? null;
  return Response.json(
    {
      trap_type: trap,
      summary_warning: read.analysis.summary_warning,
      quoted_text: read.analysis.quoted_text,
      estimated_damage_yen: read.analysis.estimated_damage_yen,
      detected_traps: read.analysis.detected_traps,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
