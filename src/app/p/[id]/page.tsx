import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ParkingSheet } from "@/components/ParkingSheet";
import { getParkingDetail } from "@/lib/repository";
import { parkingShareDescription, parkingShareTitle } from "@/lib/share-copy";

type ShareParams = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: ShareParams): Promise<Metadata> {
  await connection();
  const { id } = await params;
  const detail = await getParkingDetail(id);
  if (detail.status !== "ok") {
    return { title: { absolute: "地点が見つかりません | バクパク" } };
  }

  const title = parkingShareTitle(detail.parking.name, detail.parking.estimated_damage, detail.parking.trap_types);
  const description = parkingShareDescription(detail.parking.summary_warning, detail.parking.quoted_text);
  const image = `/api/og?id=${encodeURIComponent(id)}`;

  return {
    title: { absolute: title },
    description,
    openGraph: {
      title,
      description,
      type: "article",
      locale: "ja_JP",
      images: [{ url: image, width: 1200, height: 630, alt: title }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [image],
    },
  };
}

async function SharePage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const detail = await getParkingDetail(id);
  if (detail.status === "missing") notFound();
  if (detail.status === "error") throw new Error(detail.message);
  return <ParkingSheet parking={detail.parking} source={detail.source} />;
}

export default function Page({ params }: ShareParams) {
  return (
    <Suspense fallback={<p className="mx-auto max-w-3xl px-4 py-16 text-muted">看板を読み込んでいます…</p>}>
      <SharePage params={params} />
    </Suspense>
  );
}
