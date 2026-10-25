import { readFile } from "node:fs/promises";
import { connection } from "next/server";
import { basicAuthResponse, isBasicAuthorized } from "@/lib/basic-auth";

const RUNS_PATH = "data/scrape-runs.json";
const GITHUB_FILE = "https://api.github.com/repos/bisiwait/bakupaku/contents/data/scrape-runs.json?ref=main";

export type ScrapeRun = {
  ran_at: string;
  weekday: string;
  areas: number;
  added: number;
  total: number;
  all_areas: boolean;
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
      },
    ];
  });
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

export async function GET(request: Request) {
  await connection();
  if (!isBasicAuthorized(request.headers.get("authorization"))) return basicAuthResponse();

  const github = await readGithubRuns();
  const runs = github ?? (await readLocalRuns()) ?? [];
  return Response.json({ runs }, { headers: { "Cache-Control": "no-store" } });
}
