import { connection } from "next/server";
import { isHoneypot, parseRemovalRequest } from "@/lib/removal-request";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export async function POST(request: Request) {
  await connection();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "JSONとして読めませんでした。" }, { status: 400 });
  }

  if (isHoneypot(body)) return Response.json({ ok: true });

  const parsed = parseRemovalRequest(body);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return Response.json({ error: "受付先が設定されていません。しばらくしてから再度お試しください。" }, { status: 503 });
  }

  const { applicantRole, parkingName, parkingUrl, email, reason, detail } = parsed.value;
  const inserted = await supabase.from("removal_requests").insert({
    applicant_role: applicantRole,
    parking_name: parkingName,
    parking_url: parkingUrl,
    email,
    reason,
    detail,
  });

  if (inserted.error) {
    console.error("removal request insert failed", inserted.error.code);
    return Response.json({ error: "申請を保存できませんでした。時間をおいて再度お試しください。" }, { status: 503 });
  }

  return Response.json({ ok: true }, { status: 201 });
}
