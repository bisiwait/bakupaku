import { connection } from "next/server";
import { formatYen } from "@/lib/format";
import { listApprovedReports } from "@/lib/parking-reports";
import { TRAP_META } from "@/lib/traps";
import type { TrapType } from "@/lib/types";

function trapLabel(value: string | null): string {
  if (!value || !(value in TRAP_META)) return "";
  return TRAP_META[value as TrapType].name;
}

export async function ApprovedReports() {
  await connection();
  const listed = await listApprovedReports();
  const reports = listed.ok ? listed.reports : [];

  return (
    <section className="mt-10">
      <h2 className="font-display text-3xl">確認済みの報告</h2>
      {!listed.ok || reports.length === 0 ? (
        <p className="mt-3 text-sm text-muted">確認済みの報告はまだありません。</p>
      ) : (
        <ul className="mt-4 grid gap-4">
          {reports.map((report) => (
            <li key={report.id} className="rounded-3xl border border-line p-4">
              <p className="font-bold">{report.parking_name}</p>
              <p className="mt-1 text-sm text-muted">
                {trapLabel(report.trap_type)}
                {report.damage_amount > 0 ? ` ${formatYen(report.damage_amount)}` : ""}
              </p>
              {report.comment ? <p className="mt-2 text-sm leading-relaxed">{report.comment}</p> : null}
              {report.photo_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={report.photo_url} alt="" className="mt-3 max-h-56 rounded-xl border border-line object-contain" />
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
