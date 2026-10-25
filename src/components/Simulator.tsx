"use client";

import { useMemo, useState, type ReactNode } from "react";
import { formatSignedYen, formatYen } from "@/lib/format";
import { simulate } from "@/lib/simulate";
import { TRAP_META } from "@/lib/traps";
import { TRAP_TYPES, type RatePreset, type TrapType } from "@/lib/types";

type SignRates = { unitMinutes: number; unitPrice: number; capAmount: number };

type FormState = {
  entryAt: string;
  exitAt: string;
  unitMinutes: number | null;
  unitPrice: number | null;
  capAmount: number | null;
  trapTypes: TrapType[];
  isReentry: boolean;
  isCapBay: boolean;
};

type Stay = { id: string; label: string; entryAt: string; exitAt: string };

// 停め方の見本。日付は曜日を固定するための試算用で、駐車場の事実ではない。
const STAYS: Stay[] = [
  { id: "short", label: "平日の昼 3時間", entryAt: "2026-10-23T10:00", exitAt: "2026-10-23T13:00" },
  { id: "night", label: "金曜の夜から朝まで", entryAt: "2026-10-23T22:00", exitAt: "2026-10-24T10:00" },
  { id: "sunday", label: "日曜の日中", entryAt: "2026-10-25T10:00", exitAt: "2026-10-25T18:00" },
  { id: "fullday", label: "丸1日", entryAt: "2026-10-23T10:00", exitAt: "2026-10-24T10:00" },
];

const DEFAULT_STAY = STAYS[1];

const TRAP_WHEN: Record<TrapType, string> = {
  RESET_AT_MIDNIGHT: "効く場面：日付（0時）をまたいで停めたとき",
  SPECIFIC_DAY_EXCLUDED: "効く場面：土日祝や、対象外の時間帯に停めたとき",
  NO_REPEAT_CAP: "効く場面：いったん出庫して、同じ日にもう一度入庫したとき",
  BAY_LIMITED_CAP: "効く場面：最大料金の対象外の車室に停めたとき",
};

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

function formatMoment(value: string): string | null {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return `${Number(match[2])}/${Number(match[3])}（${WEEKDAYS[date.getDay()]}）${match[4]}:${match[5]}`;
}

function formatStay(entryAt: string, exitAt: string): string | null {
  const from = formatMoment(entryAt);
  const to = formatMoment(exitAt);
  if (!from || !to) return null;
  const minutes = Math.round((new Date(exitAt).getTime() - new Date(entryAt).getTime()) / 60000);
  if (!Number.isFinite(minutes) || minutes <= 0) return `${from} → ${to}`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const length = hours > 0 ? `${hours}時間${rest > 0 ? `${rest}分` : ""}` : `${rest}分`;
  return `${from} → ${to}（${length}）`;
}

function initialForm(
  preset: RatePreset | null | undefined,
  traps: TrapType[] | undefined,
  signRates: SignRates | null | undefined,
): FormState {
  const rates = preset ?? signRates ?? null;
  return {
    entryAt: preset?.entryAt ?? DEFAULT_STAY.entryAt,
    exitAt: preset?.exitAt ?? DEFAULT_STAY.exitAt,
    unitMinutes: rates?.unitMinutes ?? null,
    unitPrice: rates?.unitPrice ?? null,
    capAmount: rates?.capAmount ?? null,
    // この地点で読み取れた注記だけを入れる。無い地点に、ありもしない注記を足さない。
    trapTypes: traps ?? [],
    isReentry: preset?.isReentry ?? false,
    isCapBay: preset?.isCapBay ?? true,
  };
}

function Step({ number, title, children }: { number: number; title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line p-4">
      <h3 className="flex items-center gap-2 text-sm font-bold">
        <span
          aria-hidden="true"
          className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-paper text-xs text-ink"
        >
          {number}
        </span>
        {title}
      </h3>
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  );
}

export function Simulator({
  parkingName,
  preset,
  initialTraps,
  signRates,
}: {
  parkingName?: string;
  preset?: RatePreset | null;
  initialTraps?: TrapType[];
  /** 看板の転記文から読み取れた時間料金・最大料金。preset が無いときに使う。 */
  signRates?: SignRates | null;
}) {
  const [form, setForm] = useState(() => initialForm(preset, initialTraps, signRates));
  const outcome = useMemo(
    () =>
      form.unitMinutes != null && form.unitPrice != null && form.capAmount != null
        ? simulate({ ...form, unitMinutes: form.unitMinutes, unitPrice: form.unitPrice, capAmount: form.capAmount })
        : null,
    [form],
  );

  const stays: Stay[] = preset
    ? [...STAYS, { id: "preset", label: preset.scenarioLabel, entryAt: preset.entryAt, exitAt: preset.exitAt }]
    : STAYS;
  const activeStay = stays.find((stay) => stay.entryAt === form.entryAt && stay.exitAt === form.exitAt);
  const stayText = formatStay(form.entryAt, form.exitAt);

  const detected = initialTraps ?? [];
  const others = TRAP_TYPES.filter((trap) => !detected.includes(trap));
  const askReentry = form.trapTypes.includes("NO_REPEAT_CAP");
  const askBay = form.trapTypes.includes("BAY_LIMITED_CAP");

  const rateNote = preset
    ? "この地点の登録済みの料金です。"
    : signRates
      ? "この地点の転記（看板の記載・投稿の文）から読み取った料金です。実際の看板と照合してください。"
      : "この地点の料金はまだ読み取れていません。看板の写真を見て、料金を入れてください。";

  function toggleTrap(trap: TrapType) {
    setForm((current) => ({
      ...current,
      trapTypes: current.trapTypes.includes(trap)
        ? current.trapTypes.filter((item) => item !== trap)
        : [...current.trapTypes, trap],
    }));
  }

  function numberOrNull(value: string): number | null {
    return value === "" ? null : Number(value);
  }

  function renderTrap(trap: TrapType) {
    return (
      <label key={trap} className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          checked={form.trapTypes.includes(trap)}
          onChange={() => toggleTrap(trap)}
          className="mt-1"
        />
        <span>
          {TRAP_META[trap].name}
          <span className="block text-xs text-muted">{TRAP_META[trap].description}</span>
          <span className="block text-xs text-muted">{TRAP_WHEN[trap]}</span>
        </span>
      </label>
    );
  }

  const result = outcome && outcome.ok ? outcome.result : null;
  const noTraps = form.trapTypes.length === 0;

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="space-y-4">
        <Step number={1} title="どんな停め方をしますか">
          <div className="flex flex-wrap gap-2">
            {stays.map((stay) => {
              const active = activeStay?.id === stay.id;
              return (
                <button
                  key={stay.id}
                  type="button"
                  aria-pressed={active}
                  className={`rounded-full border px-3 py-1.5 text-sm ${
                    active ? "border-paper bg-paper font-bold text-ink" : "border-line"
                  }`}
                  onClick={() => setForm((current) => ({ ...current, entryAt: stay.entryAt, exitAt: stay.exitAt }))}
                >
                  {stay.label}
                </button>
              );
            })}
          </div>
          {stayText ? <p className="text-xs text-muted">{stayText}</p> : null}
          <details className="text-sm">
            <summary className="cursor-pointer text-xs text-muted">日時を細かく指定する</summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="text-sm">
                入庫
                <input
                  type="datetime-local"
                  value={form.entryAt}
                  onChange={(event) => setForm({ ...form, entryAt: event.target.value })}
                  className="mt-1 w-full rounded-xl border border-line bg-asphalt px-3 py-2"
                />
              </label>
              <label className="text-sm">
                出庫
                <input
                  type="datetime-local"
                  value={form.exitAt}
                  onChange={(event) => setForm({ ...form, exitAt: event.target.value })}
                  className="mt-1 w-full rounded-xl border border-line bg-asphalt px-3 py-2"
                />
              </label>
            </div>
          </details>
        </Step>

        <Step number={2} title="看板に書かれた料金">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <select
              aria-label="何分ごとの料金か"
              value={form.unitMinutes ?? ""}
              onChange={(event) => setForm({ ...form, unitMinutes: numberOrNull(event.target.value) })}
              className="rounded-xl border border-line bg-asphalt px-3 py-2"
            >
              {form.unitMinutes == null ? <option value="">選ぶ</option> : null}
              {[10, 15, 20, 30, 60].map((minutes) => (
                <option key={minutes} value={minutes}>
                  {minutes}分
                </option>
              ))}
            </select>
            <span>ごとに</span>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              aria-label="時間料金（円）"
              value={form.unitPrice ?? ""}
              placeholder="200"
              onChange={(event) => setForm({ ...form, unitPrice: numberOrNull(event.target.value) })}
              className="w-24 rounded-xl border border-line bg-asphalt px-3 py-2"
            />
            <span>円</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span>大きく書かれた最大料金</span>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              aria-label="看板の最大料金（円）"
              value={form.capAmount ?? ""}
              placeholder="1200"
              onChange={(event) => setForm({ ...form, capAmount: numberOrNull(event.target.value) })}
              className="w-28 rounded-xl border border-line bg-asphalt px-3 py-2"
            />
            <span>円</span>
          </div>
          <p className="text-xs leading-relaxed text-muted">{rateNote}</p>
        </Step>

        <Step number={3} title="看板の小さい注記">
          {detected.length > 0 ? (
            <div className="grid gap-3">{detected.map(renderTrap)}</div>
          ) : (
            <p className="text-sm leading-relaxed">
              この地点では、最大料金が外れる注記はまだ読み取れていません。
            </p>
          )}
          {others.length > 0 ? (
            <details className="text-sm">
              <summary className="cursor-pointer text-xs text-muted">
                {detected.length > 0 ? "ほかの注記も仮定して試す" : "看板に注記があれば選ぶ"}
              </summary>
              <div className="mt-3 grid gap-3">{others.map(renderTrap)}</div>
            </details>
          ) : null}
          {askReentry ? (
            <label className="flex items-start gap-2 rounded-xl bg-asphalt p-3 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={form.isReentry}
                onChange={(event) => setForm({ ...form, isReentry: event.target.checked })}
              />
              <span>
                いったん出庫して、同じ日にもう一度入庫した
                <span className="block text-xs text-muted">「1回限り上限」は、2回目以降の入庫には効きません。</span>
              </span>
            </label>
          ) : null}
          {askBay ? (
            <label className="flex items-start gap-2 rounded-xl bg-asphalt p-3 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={form.isCapBay}
                onChange={(event) => setForm({ ...form, isCapBay: event.target.checked })}
              />
              <span>
                停めた車室は、最大料金の対象だった
                <span className="block text-xs text-muted">番号や屋根の有無で分かれます。外すと、対象外の車室として計算します。</span>
              </span>
            </label>
          ) : null}
        </Step>
      </div>

      <div aria-live="polite" className="self-start rounded-3xl bg-paper p-5 text-ink shadow-2xl">
        <p className="text-center text-[11px] tracking-[0.28em]">BAKUPAKU</p>
        <h3 className="mt-2 text-center font-display text-3xl">{parkingName ?? "料金の比較"}</h3>
        {outcome === null ? (
          <p className="mt-6 text-sm leading-relaxed">
            左の「② 看板に書かれた料金」を入れると、ここに結果が出ます。
          </p>
        ) : !outcome.ok ? (
          <p className="mt-6 text-sm text-blast">{outcome.error}</p>
        ) : result ? (
          <>
            {stayText ? <p className="mt-4 text-center text-xs text-ink/70">{stayText}</p> : null}
            <p className="mt-4 text-center text-sm">
              {noTraps ? "注記を選んでいないので、料金は" : result.delta > 0 ? "注記を含めると、支払う額は" : "注記を含めても、支払う額は"}
            </p>
            <p className={`text-center font-display text-5xl ${result.delta > 0 ? "text-blast" : ""}`}>
              {formatYen(result.actualAmount)}
            </p>
            <p className="mt-3 text-center text-sm leading-relaxed">
              {result.delta > 0
                ? `大きい文字どおりなら${formatYen(result.expectedAmount)}。差額は${formatSignedYen(result.delta)}です。`
                : `大きい文字の最大料金（${formatYen(result.expectedAmount)}）を超えません。`}
            </p>
            <details className="mt-5 text-sm">
              <summary className="cursor-pointer text-xs font-bold">計算の内訳を見る</summary>
              <dl className="mt-3 space-y-2 text-sm">
                <div className="flex items-end justify-between gap-3 border-b border-dashed border-ink/20 pb-2">
                  <dt>大きい文字だけ信じた場合</dt>
                  <dd className="font-bold">{formatYen(result.expectedAmount)}</dd>
                </div>
                <div className="flex items-end justify-between gap-3 border-b border-dashed border-ink/20 pb-2">
                  <dt>注記を適用した場合</dt>
                  <dd className="font-bold">{formatYen(result.actualAmount)}</dd>
                </div>
                <div className="flex items-end justify-between gap-3">
                  <dt>差額</dt>
                  <dd className={`font-bold ${result.delta > 0 ? "text-blast" : "text-ok"}`}>
                    {formatSignedYen(result.delta)}
                  </dd>
                </div>
              </dl>
              <table className="mt-4 w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-ink/15">
                    <th className="py-1 font-medium">区間</th>
                    <th className="py-1 font-medium">時間料金</th>
                    <th className="py-1 font-medium">上限</th>
                  </tr>
                </thead>
                <tbody>
                  {result.slices.map((slice) => (
                    <tr key={`${slice.date}-${slice.start}`} className="border-b border-ink/10">
                      <td className="py-2 pr-2">
                        {slice.date.slice(5)}（{slice.weekday}） {slice.start}–{slice.end}
                        <span className="block text-[10px] text-ink/60">{slice.reason}</span>
                      </td>
                      <td className="py-2">{formatYen(slice.rawAmount)}</td>
                      <td className="py-2">{slice.capEligible ? "対象" : "対象外"}</td>
                    </tr>
                  ))}
                  {result.capAdjustment !== 0 ? (
                    <tr>
                      <td className="py-2">最大料金の適用</td>
                      <td className="py-2">{formatSignedYen(result.capAdjustment)}</td>
                      <td />
                    </tr>
                  ) : null}
                </tbody>
              </table>
              <ul className="mt-4 space-y-1 text-[11px] leading-relaxed text-ink/70">
                {result.rules.map((rule) => (
                  <li key={rule}>{rule}</li>
                ))}
              </ul>
            </details>
          </>
        ) : null}
      </div>
    </div>
  );
}
