/**
 * 掲載内容の訂正・削除申請への対応方針。窓口（/contact）と、免責ページ（/legal）で同じ文面を使う。
 * 方針: 事実の訂正には応じ、根拠のない依頼・評価・法的主張には、個別のやり取りに応じない。
 */
export function CorrectionPolicy({ headingLevel = 2 }: { headingLevel?: 2 | 3 }) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <section aria-labelledby="correction-policy" className="mt-8 rounded-3xl border border-line bg-panel p-5 text-sm leading-relaxed">
      <Heading id="correction-policy" className="font-display text-xl">
        掲載内容の訂正・削除申請への対応方針
      </Heading>
      <ul className="mt-3 list-disc space-y-2 pl-5 text-paper/90">
        <li>
          バクパクの掲載は、看板に書かれている内容の客観的な転記と、それをもとにした試算です。運営者や施設への評価・断定は行いません。
        </li>
        <li>
          <strong>訂正に応じるもの:</strong>
          看板の改定、閉鎖、書き写しの誤りなど、<strong>事実と、その根拠</strong>
          （現在の看板の写真、公式の料金案内のURLなど）が確認できるもの。確認でき次第、訂正または非公開にします。
        </li>
        <li>
          <strong>応じないもの:</strong>
          根拠のない削除・変更のご依頼、評価や感情の表明、掲載を止めることだけを目的としたご連絡。返信しない場合があります。
        </li>
        <li>
          法的なご主張を伴うご連絡は、内容を記録のうえ、必要に応じて専門家に確認して対応します。個別のメールや電話でのやり取りには応じません。
        </li>
        <li>確認は受領順に行います。個別のご連絡の期日は、お約束できません。</li>
      </ul>
    </section>
  );
}
