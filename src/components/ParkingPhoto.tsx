import Image from "next/image";

export function ParkingPhoto({ src, postedLabel }: { src: string; postedLabel?: string | null }) {
  const photo = <ParkingPhotoImage src={src} />;
  if (!postedLabel) return photo;
  return (
    <>
      {photo}
      <p className="mt-2 text-xs text-muted">
        写真の投稿時期: {postedLabel}（現地の看板が変わっている場合があります。入庫前に必ず現地で確認してください）
      </p>
    </>
  );
}

function ParkingPhotoImage({ src }: { src: string }) {
  const remote = /^https:\/\/([a-z0-9-]+\.)*googleusercontent\.com\//i.test(src);
  if (!remote) {
    return (
      // data URL のサンプル看板は最適化の対象外。
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} alt="看板の写真" className="mt-6 max-h-72 w-full rounded-2xl border border-line object-contain" />
    );
  }

  return (
    <Image
      src={src}
      alt="看板・精算機の写真"
      width={1200}
      height={800}
      sizes="(min-width: 1024px) 720px, 100vw"
      className="mt-6 h-auto max-h-80 w-full rounded-2xl border border-line bg-asphalt object-contain"
    />
  );
}
