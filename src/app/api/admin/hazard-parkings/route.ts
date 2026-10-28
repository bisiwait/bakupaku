import { connection } from "next/server";
import { adminDenied } from "@/lib/admin-guard";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

type HazardRow = {
  id: string;
  name: string;
  address: string;
  severity: string;
  hazard_reasons: string[];
  updated_at: string;
  created_at: string;
};

function asReasons(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item)).filter((item) => item.trim());
}

export async function GET() {
  await connection();
  const denied = await adminDenied();
  if (denied) return denied;

  const admin = getSupabaseAdmin();
  if (!admin) {
    return Response.json({ error: "保存先が設定されていません。" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }

  const listed = await admin
    .from("hazard_parkings")
    .select("id, name, address, severity, hazard_reasons, updated_at, created_at", { count: "exact" })
    .order("updated_at", { ascending: false })
    .limit(40);

  if (listed.error) {
    const missing = /schema cache|does not exist|relation/i.test(listed.error.message);
    return Response.json(
      {
        available: false,
        error: missing
          ? "地雷テーブルがまだありません。schema.sql を SQL Editor で実行してください。"
          : "地雷データを読めませんでした。",
      },
      { status: missing ? 200 : 502, headers: { "Cache-Control": "no-store" } },
    );
  }

  const high = await admin.from("hazard_parkings").select("id", { count: "exact", head: true }).eq("severity", "HIGH");
  const medium = await admin.from("hazard_parkings").select("id", { count: "exact", head: true }).eq("severity", "MEDIUM");
  const published = await admin.from("parkings").select("id", { count: "exact", head: true }).eq("is_active", true);

  const recent: HazardRow[] = (listed.data ?? []).map((row) => ({
    id: String(row.id),
    name: typeof row.name === "string" ? row.name : "",
    address: typeof row.address === "string" ? row.address : "",
    severity: row.severity === "HIGH" ? "HIGH" : "MEDIUM",
    hazard_reasons: asReasons(row.hazard_reasons),
    updated_at: String(row.updated_at ?? ""),
    created_at: String(row.created_at ?? ""),
  }));

  return Response.json(
    {
      available: true,
      total: listed.count ?? recent.length,
      high: high.count ?? 0,
      medium: medium.count ?? 0,
      published_total: published.error ? null : (published.count ?? 0),
      last_updated_at: recent[0]?.updated_at ?? null,
      recent,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
