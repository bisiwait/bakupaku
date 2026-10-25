export function HowItWorks() {
  const steps = [
    {
      number: "01",
      title: "地図で地点を開く",
      body: "黄は注意、橙は警戒、赤は上限が外れやすい条件が重なっています。",
    },
    {
      number: "02",
      title: "注記の種類を見る",
      body: "表示しているのは看板の転記です。運営者への評価文は載せていません。",
    },
    {
      number: "03",
      title: "入庫と出庫で差額を出す",
      body: "大きい文字だけを信じた額と、注記を適用した額を並べます。",
    },
  ];

  return (
    <section id="how" className="mx-auto max-w-6xl px-4 py-16">
      <h2 className="font-display text-4xl">停める前の3手順</h2>
      <ol className="mt-8 grid gap-4 md:grid-cols-3">
        {steps.map((step) => (
          <li key={step.number} className="rounded-3xl border border-line p-5">
            <p className="font-display text-hazard">{step.number}</p>
            <h3 className="mt-3 text-xl font-bold">{step.title}</h3>
            <p className="mt-2 leading-relaxed text-muted">{step.body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
