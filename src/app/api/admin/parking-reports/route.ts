import { connection } from "next/server";
import { adminDenied } from "@/lib/admin-guard";
import { listPendingReports } from "@/lib/parking-reports";

export async function GET() {
  await connection();
  const denied = await adminDenied();
  if (denied) return denied;

  const listed = await listPendingReports();
  if (!listed.ok) {
    return Response.json({ error: listed.error }, { status: listed.status, headers: { "Cache-Control": "no-store" } });
  }
  return Response.json({ reports: listed.reports }, { headers: { "Cache-Control": "no-store" } });
}
