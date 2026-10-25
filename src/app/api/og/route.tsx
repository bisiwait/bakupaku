import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { hasBillableDamage, missingDamageNote } from "@/lib/damage-note";
import { getParkingDetail } from "@/lib/repository";
import { DANGER_META } from "@/lib/traps";

export const size = { width: 1200, height: 630 };

let fontPromise: Promise<Buffer> | null = null;

function loadFont() {
  fontPromise ??= readFile(join(process.cwd(), "assets/ZenKakuGothicNew-Bold.ttf"));
  return fontPromise;
}

function shorten(value: string, max: number) {
  const chars = Array.from(value);
  if (chars.length <= max) return value;
  return `${chars.slice(0, max - 1).join("")}…`;
}

export async function GET(request: NextRequest) {
  await connection();
  const id = request.nextUrl.searchParams.get("id")?.trim() ?? "";
  if (!id) return new Response("id が必要です。", { status: 400 });

  const detail = await getParkingDetail(id);
  const parking = detail.status === "ok" ? detail.parking : null;
  const damageLabel = !parking
    ? "地点が見つかりません"
    : hasBillableDamage(parking.estimated_damage)
      ? `想定差額 +${Math.round(parking.estimated_damage).toLocaleString("ja-JP")}円`
      : missingDamageNote(parking.trap_types);
  const badge = parking ? DANGER_META[parking.danger_level] : null;
  const font = await loadFont();

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "#101114",
          color: "#f3efe4",
          padding: "56px 64px",
          fontFamily: "ZenKaku",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", fontSize: 28, letterSpacing: 6, color: "#ffe14a" }}>バクパク</div>
          {badge ? (
            <div
              style={{
                display: "flex",
                background: badge.pin,
                color: parking?.danger_level === 3 ? "#ffffff" : "#1c1915",
                borderRadius: 999,
                padding: "10px 22px",
                fontSize: 28,
              }}
            >
              {badge.label}
            </div>
          ) : null}
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: parking && parking.name.length > 18 ? 52 : 64, lineHeight: 1.25 }}>
            {shorten(parking?.name ?? "看板の注記", 28)}
          </div>
          <div
            style={{
              display: "flex",
              marginTop: 28,
              fontSize: parking && hasBillableDamage(parking.estimated_damage) ? 84 : 40,
              lineHeight: 1.3,
              color: "#ff3b30",
            }}
          >
            {damageLabel}
          </div>
        </div>
        <div style={{ display: "flex", fontSize: 24, color: "#a6a7b2" }}>
          {parking && hasBillableDamage(parking.estimated_damage) ? "大きい最大料金と、注記どおりの差額" : "時間料金が揃わないため、差額は出していません"}
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [{ name: "ZenKaku", data: font, weight: 700, style: "normal" }],
      headers: { "Cache-Control": "public, max-age=3600" },
      status: parking ? 200 : 404,
    },
  );
}
