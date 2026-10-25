"use client";

import { useMemo, useState } from "react";
import { formatSignedYen, formatYen } from "@/lib/format";
import { simulate } from "@/lib/simulate";
import { TRAP_META } from "@/lib/traps";
import { TRAP_TYPES, type RatePreset, type TrapType } from "@/lib/types";

const DEFAULT_FORM = {
  entryAt: "2026-10-23T22:00",
  exitAt: "2026-10-24T10:00",
  unitMinutes: 20,
  unitPrice: 200,
  capAmount: 1200,
  trapTypes: ["RESET_AT_MIDNIGHT", "SPECIFIC_DAY_EXCLUDED"] as TrapType[],
  isReentry: false,
  isCapBay: true,
};

function initialForm(preset: RatePreset | null | undefined, traps: TrapType[] | undefined) {
  return {
    entryAt: preset?.entryAt ?? DEFAULT_FORM.entryAt,
    exitAt: preset?.exitAt ?? DEFAULT_FORM.exitAt,
    unitMinutes: preset?.unitMinutes ?? DEFAULT_FORM.unitMinutes,
    unitPrice: preset?.unitPrice ?? DEFAULT_FORM.unitPrice,
    capAmount: preset?.capAmount ?? DEFAULT_FORM.capAmount,
    trapTypes: traps && traps.length > 0 ? traps : DEFAULT_FORM.trapTypes,
    isReentry: preset?.isReentry ?? false,
    isCapBay: preset?.isCapBay ?? true,
  };
}

export function Simulator({
  parkingName,
  preset,
  initialTraps,
}: {
  parkingName?: string;
  preset?: RatePreset | null;
  initialTraps?: TrapType[];
}) {
  const [form, setForm] = useState(() => initialForm(preset, initialTraps));
  const outcome = useMemo(() => simulate(form), [form]);

  function toggleTrap(trap: TrapType) {
    setForm((current) => ({
      ...current,
      trapTypes: current.trapTypes.includes(trap)
        ? current.trapTypes.filter((item) => item !== trap)
        : [...current.trapTypes, trap],
    }));
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="rounded-full border border-line px-3 py-1 text-xs"
            onClick={() =>
              setForm((current) => ({
                ...current,
                entryAt: "2026-10-23T10:00",
                exitAt: "2026-10-23T13:00",
                isReentry: false,
                isCapBay: true,
              }))
            }
          >
            平日3時間
          </button>
          <button
            type="button"
            className="rounded-full border border-line px-3 py-1 text-xs"
            onClick={() =>
              setForm((current) => ({
                ...current,
                entryAt: "2026-10-23T22:00",
                exitAt: "2026-10-24T10:00",
                isReentry: false,
              }))
            }
          >
            金曜22時→土曜10時
          </button>
          <button
            type="button"
            className="rounded-full border border-line px-3 py-1 text-xs"
            onClick={() =>
              setForm((current) => ({
                ...current,
                entryAt: "2026-10-25T10:00",
                exitAt: "2026-10-25T18:00",
                isReentry: false,
              }))
            }
          >
            日曜の日中
          </button>
          {preset ? (
            <button
              type="button"
              className="rounded-full bg-paper px-3 py-1 text-xs font-bold text-ink"
              onClick={() => setForm(initialForm(preset, initialTraps))}
            >
              {preset.scenarioLabel}
            </button>
          ) : null}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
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
          <label className="text-sm">
            単位時間
            <select
              value={form.unitMinutes}
              onChange={(event) => setForm({ ...form, unitMinutes: Number(event.target.value) })}
              className="mt-1 w-full rounded-xl border border-line bg-asphalt px-3 py-2"
            >
              {[10, 15, 20, 30, 60].map((minutes) => (
                <option key={minutes} value={minutes}>
                  {minutes}分
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            単位料金（円）
            <input
              type="number"
              min={1}
              value={form.unitPrice}
              onChange={(event) => setForm({ ...form, unitPrice: Number(event.target.value) })}
              className="mt-1 w-full rounded-xl border border-line bg-asphalt px-3 py-2"
            />
          </label>
          <label className="text-sm sm:col-span-2">
            看板の最大料金（円）
            <input
              type="number"
              min={1}
              value={form.capAmount}
              onChange={(event) => setForm({ ...form, capAmount: Number(event.target.value) })}
              className="mt-1 w-full rounded-xl border border-line bg-asphalt px-3 py-2"
            />
          </label>
        </div>
        <fieldset>
          <legend className="text-sm font-bold">適用する注記</legend>
          <div className="mt-2 grid gap-2">
            {TRAP_TYPES.map((trap) => (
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
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={form.isReentry}
            onChange={(event) => setForm({ ...form, isReentry: event.target.checked })}
          />
          再入庫した（1回限り上限が外れる前提）
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={form.isCapBay}
            onChange={(event) => setForm({ ...form, isCapBay: event.target.checked })}
          />
          上限対象の車室に停めた
        </label>
      </div>
      <div aria-live="polite" className="rounded-3xl bg-paper p-5 text-ink shadow-2xl">
        <p className="text-center text-[11px] tracking-[0.28em]">BAKUPAKU</p>
        <h3 className="mt-2 text-center font-display text-3xl">{parkingName ?? "料金の比較"}</h3>
        {!outcome.ok ? (
          <p className="mt-6 text-sm text-blast">{outcome.error}</p>
        ) : (
          <>
            <dl className="mt-6 space-y-3 text-sm">
              <div className="flex items-end justify-between gap-3 border-b border-dashed border-ink/20 pb-2">
                <dt>大きい文字だけ信じた場合</dt>
                <dd className="font-bold">{formatYen(outcome.result.expectedAmount)}</dd>
              </div>
              <div className="flex items-end justify-between gap-3 border-b border-dashed border-ink/20 pb-2">
                <dt>注記を適用した場合</dt>
                <dd className="font-display text-3xl">{formatYen(outcome.result.actualAmount)}</dd>
              </div>
              <div className="flex items-end justify-between gap-3">
                <dt>差額</dt>
                <dd className={`font-display text-4xl ${outcome.result.delta > 0 ? "text-blast" : "text-ok"}`}>
                  {formatSignedYen(outcome.result.delta)}
                </dd>
              </div>
            </dl>
            <p className="mt-4 text-sm leading-relaxed">
              {outcome.result.delta > 0
                ? `注記どおりだと、大きい文字より${formatYen(outcome.result.delta)}高くなります。`
                : "この条件なら、大きい文字の最大料金を超えません。"}
            </p>
            <table className="mt-4 w-full text-left text-xs">
              <thead>
                <tr className="border-b border-ink/15">
                  <th className="py-1 font-medium">区間</th>
                  <th className="py-1 font-medium">時間料金</th>
                  <th className="py-1 font-medium">上限</th>
                </tr>
              </thead>
              <tbody>
                {outcome.result.slices.map((slice) => (
                  <tr key={`${slice.date}-${slice.start}`} className="border-b border-ink/10">
                    <td className="py-2 pr-2">
                      {slice.date.slice(5)}（{slice.weekday}） {slice.start}–{slice.end}
                      <span className="block text-[10px] text-ink/60">{slice.reason}</span>
                    </td>
                    <td className="py-2">{formatYen(slice.rawAmount)}</td>
                    <td className="py-2">{slice.capEligible ? "対象" : "対象外"}</td>
                  </tr>
                ))}
                {outcome.result.capAdjustment !== 0 ? (
                  <tr>
                    <td className="py-2">最大料金の適用</td>
                    <td className="py-2">{formatSignedYen(outcome.result.capAdjustment)}</td>
                    <td />
                  </tr>
                ) : null}
              </tbody>
            </table>
            <ul className="mt-4 space-y-1 text-[11px] leading-relaxed text-ink/70">
              {outcome.result.rules.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
