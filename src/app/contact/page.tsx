import { Suspense } from "react";
import { ContactForm } from "@/components/ContactForm";
import { CorrectionPolicy } from "@/components/CorrectionPolicy";

export const metadata = {
  title: "削除申請・お問い合わせ",
  description: "看板の変更、閉鎖、事実誤認についての連絡窓口です。",
};

export default function Page({ searchParams }: PageProps<"/contact">) {
  return (
    <article className="mx-auto max-w-3xl px-4 py-12">
      <p className="text-sm font-bold tracking-[0.2em] text-hazard">窓口</p>
      <h1 className="mt-2 font-display text-4xl">看板表記の変更・削除申請</h1>
      <p className="mt-3 text-sm leading-relaxed text-muted">
        駐車場の運営事業者、土地所有者、利用者からの、掲載内容の修正と取り下げの連絡を受け付けます。事実と根拠のあるご連絡のための窓口で、誹謗中傷や営業妨害を目的とした窓口ではありません。
      </p>
      <CorrectionPolicy />
      <Suspense fallback={<p className="mt-8 text-sm text-muted">フォームを準備しています…</p>}>
        <ContactGate searchParams={searchParams} />
      </Suspense>
    </article>
  );
}

async function ContactGate({ searchParams }: { searchParams: Promise<{ name?: string | string[]; url?: string | string[] }> }) {
  const params = await searchParams;
  const name = first(params.name);
  const url = first(params.url);
  return <ContactForm initialName={name} initialUrl={url} />;
}

function first(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  return (raw ?? "").slice(0, 500);
}
