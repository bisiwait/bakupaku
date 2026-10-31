import { connection } from "next/server";
import { adminDenied } from "@/lib/admin-guard";
import { summarizeGeminiUsage } from "@/lib/gemini-usage";

export async function GET(request: Request) {
  await connection();
  const denied = await adminDenied();
  if (denied) return denied;

  const url = new URL(request.url);
  const rawDays = url.searchParams.get("days");
  const parsed = rawDays ? Number(rawDays) : 31;
  const days = Number.isFinite(parsed) && parsed >= 7 && parsed <= 90 ? Math.floor(parsed) : 31;

  const summary = await summarizeGeminiUsage(days);
  return Response.json(summary, { headers: { "Cache-Control": "no-store" } });
}
