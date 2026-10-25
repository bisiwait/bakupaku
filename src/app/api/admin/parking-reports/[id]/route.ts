import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { adminDenied } from "@/lib/admin-guard";
import { setReportStatus } from "@/lib/parking-reports";

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  await connection();
  const denied = await adminDenied();
  if (denied) return denied;

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "JSONとして読めませんでした。" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }

  const status = typeof body === "object" && body !== null && "status" in body ? body.status : null;
  if (status !== "approved" && status !== "rejected") {
    return Response.json({ error: "状態は approved か rejected にしてください。" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }

  const updated = await setReportStatus(id, status);
  if (!updated.ok) {
    return Response.json({ error: updated.error }, { status: updated.status, headers: { "Cache-Control": "no-store" } });
  }
  return Response.json({ id, status }, { headers: { "Cache-Control": "no-store" } });
}
