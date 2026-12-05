import { useState } from "react";
import { format } from "../api";
import type { Context, Evaluation, Process, Totals } from "../types";

const METRICS: [keyof Totals, string, string][] = [
  ["cycle_minutes", "Полный цикл", "мин"],
  ["active_minutes", "Активная работа", "мин"],
  ["waiting_minutes", "Ожидание", "мин"],
  ["monthly_labor_hours", "Трудозатраты", "ч/мес"],
  ["monthly_labor_cost_rub", "Стоимость труда", "₽/мес"],
];

function MetricValue({ value }: { value: number }) {
  const text = format(value);
  return <b className={text.length >= 8 ? "long-value" : undefined}>{text}</b>;
}

function change(before: number, after: number) {
  const difference = after - before;
  if (Math.abs(difference) < 0.005) return "без изменений";
  return `${difference > 0 ? "+" : "−"}${format(Math.abs(difference))}`;
}

export function Metrics({ result }: { result: Evaluation }) {
  const saving = result.delta.gross_labor_saving_rub_per_month;
  const percent = result.delta.cycle_reduction_percent;
  const savingLabel = saving < 0 ? "Рост затрат на труд" : "Валовая экономия";
  return (
    <section aria-labelledby="metrics-title" className="metrics-block">
      <h2 className="sr-only" id="metrics-title">To-Be по сравнению с As-Is</h2>
      <p className="sr-only" role="status">
        {savingLabel}: {format(Math.abs(saving))} рублей в месяц. Полный цикл To-Be: {format(result.to_be.cycle_minutes)} минут.
      </p>
      <div className="metrics">
        {METRICS.map(([key, label, unit]) => (
          <article key={key} className="metric">
            <h3>{label} ({unit})</h3>
            <p><MetricValue value={result.to_be[key]} /></p>
            {change(result.as_is[key], result.to_be[key]) !== "без изменений" && (
              <small>As-Is {format(result.as_is[key])}, {change(result.as_is[key], result.to_be[key])}</small>
            )}
          </article>
        ))}
        <article className={`metric ${saving > 0 ? "good" : saving < 0 ? "bad" : ""}`}>
          <h3>{savingLabel} (₽/мес)</h3>
          <p><MetricValue value={Math.abs(saving)} /></p>
          {(saving !== 0 || (percent !== null && Math.abs(percent) >= 0.005)) && <small>
            {format(Math.abs(result.delta.monthly_labor_hours_saved))} ч/мес
            {percent !== null && Math.abs(percent) >= 0.005 && `; цикл ${percent >= 0 ? "−" : "+"}${format(Math.abs(percent))}%`}
          </small>}
        </article>
      </div>
    </section>
  );
}

interface ContextProps {
  process: Process;
  context: Context;
  onChange: (context: Context) => Promise<string | null>;
}

/** Пересоздаётся (key) при загрузке процесса или сценария. */
export function ContextForm({ process, context, onChange }: ContextProps) {
  const [volume, setVolume] = useState(String(context.monthly_volume ?? process.monthly_volume));
  const [rate, setRate] = useState(String(context.hourly_cost_rub ?? process.hourly_cost_rub));
  const [error, setError] = useState<string | null>(null);

  async function update(volumeDraft: string, rateDraft: string) {
    setVolume(volumeDraft);
    setRate(rateDraft);
    const nextVolume = Number(volumeDraft);
    const nextRate = Number(rateDraft);
    if (!Number.isInteger(nextVolume) || nextVolume < 1 || rateDraft.trim() === "" || !(nextRate >= 0)) {
      return setError("Укажите целый объём от 1 и ставку от 0. Показатели посчитаны по прежним значениям.");
    }
    const next: Context = {};
    if (nextVolume !== process.monthly_volume) next.monthly_volume = nextVolume;
    if (nextRate !== process.hourly_cost_rub) next.hourly_cost_rub = nextRate;
    setError(await onChange(next));
  }

  const overridden = Object.keys(context).length > 0;
  return (
    <section className="context" aria-label="Условия сравнения">
      <label>Объём в месяц
        <input type="number" min="1" step="1" inputMode="numeric" value={volume} onChange={event => update(event.target.value, rate)} />
      </label>
      <label>Ставка, ₽/час
        <input type="number" min="0" step="any" inputMode="decimal" value={rate} onChange={event => update(volume, event.target.value)} />
      </label>
      {overridden && (
        <button type="button" onClick={() => update(String(process.monthly_volume), String(process.hourly_cost_rub))}>
          Вернуть исходные
        </button>
      )}
      {overridden && <p className="muted">Объём и ставка изменены для обоих сценариев.</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
