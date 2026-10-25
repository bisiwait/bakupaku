import Link from "next/link";

export function RemovalLink({ name, id }: { name: string; id: string }) {
  const params = new URLSearchParams({ name, url: `/p/${id}` });
  return (
    <p className="mt-10 text-center text-xs text-muted">
      <Link href={`/contact?${params.toString()}`} className="underline decoration-line underline-offset-4 hover:text-paper">
        看板表記の変更・削除申請はこちら
      </Link>
    </p>
  );
}
