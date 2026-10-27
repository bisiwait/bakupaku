import { readFile } from "node:fs/promises";
import { connection } from "next/server";
import { adminDenied } from "@/lib/admin-guard";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

const RUNS_PATH = "data/scrape-runs.json";
const ROTATION_PATH = "data/scrape-rotation.json";
const GITHUB_FILE = "https://api.github.com/repos/bisiwait/bakupaku/contents/data/scrape-runs.json?ref=main";

export type ScrapeRotation = {
  week_labels: string[];
  weekdays: string[];
  areas_per_day: number;
  current_week: string;
  current_weekday: string;
  weeks: Record<string, string[][]>;
};

export type ScrapeRun = {
  ran_at: string;
  weekday: string;
  areas: number;
  added: number;
  total: number;
  all_areas: boolean;
  week_set?: string;
};

export type ScrapeLog = {
  id: string;
  target_area: string;
  total_found: number;
  new_added: number;
  status: string;
  error_message: string | null;
  created_at: string;
};

function asRuns(value: unknown): ScrapeRun[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (typeof item !== "object" || item === null) return [];
    const row = item as Record<string, unknown>;
    if (typeof row.ran_at !== "string" || typeof row.weekday !== "string") return [];
    const added = Number(row.added);
    const total = Number(row.total);
    const areas = Number(row.areas);
    if (!Number.isInteger(added) || !Number.isInteger(total) || !Number.isInteger(areas)) return [];
    return [
      {
        ran_at: row.ran_at,
        weekday: row.weekday,
        areas,
        added,
        total,
        all_areas: row.all_areas === true,
        week_set: typeof row.week_set === "string" && row.week_set.trim() ? row.week_set.trim() : undefined,
      },
    ];
  });
}

function jstParts(now = new Date()): { weekdayIndex: number; isoWeek: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tokyo",
    weekday: "short",
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(now);
  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  const day = Number(parts.find((part) => part.type === "day")?.value);
  const weekdayLabel = parts.find((part) => part.type === "weekday")?.value ?? "Mon";
  const weekdayIndex = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(weekdayLabel);
  const utc = new Date(Date.UTC(year, month - 1, day));
  const isoDay = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - isoDay);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const isoWeek = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return { weekdayIndex: weekdayIndex === 0 ? 6 : weekdayIndex - 1, isoWeek };
}

function asRotation(value: unknown): ScrapeRotation | null {
  if (typeof value !== "object" || value === null) return null;
  const row = value as Record<string, unknown>;
  const weeksRaw = row.weeks;
  if (typeof weeksRaw !== "object" || weeksRaw === null) return null;
  const weeks: Record<string, string[][]> = {};
  for (const [label, days] of Object.entries(weeksRaw)) {
    if (!Array.isArray(days)) return null;
    weeks[label] = days.map((day) => (Array.isArray(day) ? day.map((item) => String(item)) : []));
  }
  const weekdays = Array.isArray(row.weekdays) ? row.weekdays.map((item) => String(item)) : ["月", "火", "水", "木", "金", "土", "日"];
  const weekLabels = Array.isArray(row.week_labels) ? row.week_labels.map((item) => String(item)) : Object.keys(weeks);
  const { weekdayIndex, isoWeek } = jstParts();
  return {
    week_labels: weekLabels,
    weekdays,
    areas_per_day: Number(row.areas_per_day) || weeks[weekLabels[0]]?.[0]?.length || 0,
    current_week: weekLabels[isoWeek % 2] ?? weekLabels[0] ?? "A",
    current_weekday: weekdays[weekdayIndex] ?? weekdays[0] ?? "月",
    weeks,
  };
}

async function readLocalRotation(): Promise<ScrapeRotation | null> {
  try {
    return asRotation(JSON.parse(await readFile(ROTATION_PATH, "utf8")));
  } catch {
    return null;
  }
}

async function readLocalRuns(): Promise<ScrapeRun[] | null> {
  try {
    return asRuns(JSON.parse(await readFile(RUNS_PATH, "utf8")));
  } catch {
    return null;
  }
}

async function readGithubRuns(): Promise<ScrapeRun[] | null> {
  const token = process.env.GITHUB_REPO_TOKEN;
  if (!token) return null;
  const response = await fetch(GITHUB_FILE, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github.raw",
      "User-Agent": "bakupaku-admin",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    cache: "no-store",
  });
  if (response.status === 404) return [];
  if (!response.ok) return null;
  return asRuns(await response.json());
}

export async function GET() {
  await connection();
  const denied = await adminDenied();
  if (denied) return denied;

  const github = await readGithubRuns();
  const runs = github ?? (await readLocalRuns()) ?? [];

  // エリアごとの実行ログ。scrape_logs が無い（SQL 未実行）ときは logs_available を false で返す。
  let logs: ScrapeLog[] = [];
  let logsAvailable = false;
  const admin = getSupabaseAdmin();
  if (admin) {
    const listed = await admin
      .from("scrape_logs")
      .select("id, target_area, total_found, new_added, status, error_message, created_at")
      .order("created_at", { ascending: false })
      .limit(200);
    if (!listed.error) {
      logsAvailable = true;
      logs = (listed.data ?? []).map((row) => ({
        id: String(row.id),
        target_area: typeof row.target_area === "string" ? row.target_area : "",
        total_found: Number(row.total_found) || 0,
        new_added: Number(row.new_added) || 0,
        status: typeof row.status === "string" ? row.status : "success",
        error_message: typeof row.error_message === "string" ? row.error_message : null,
        created_at: String(row.created_at),
      }));
    }
  }
  const rotation = await readLocalRotation();
  return Response.json({ runs, logs, logs_available: logsAvailable, rotation }, { headers: { "Cache-Control": "no-store" } });
}
