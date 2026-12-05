import { useEffect, useState } from "react";
import { api, format } from "../api";
import { signature } from "../status";
import type { Context, Evaluation, Process, Scenario, Totals } from "../types";

interface Props {
  process: Process;
  context: Context | undefined;
  current: Scenario;
  asIs: Totals;
  variants: Scenario[];
  onOpen: (variant: Scenario) => void;
  onDelete: (index: number) => void;
}

const COLUMNS: [keyof Totals, string][] = [
  ["cycle_minutes", "Цикл, мин"],
  ["active_minutes", "Работа, мин"],
  ["waiting_minutes", "Ожидание, мин"],
  ["monthly_labor_hours", "Труд, ч/мес"],
  ["monthly_labor_cost_rub", "Стоимость, ₽/мес"],
];

/** What-if: все варианты пересчитываются при одинаковых текущих объёме и ставке. */
export default function Variants({ process, context, current, asIs, variants, onOpen, onDelete }: Props) {
  const [rows, setRows] = useState<Evaluation[]>([]);
  const [error, setError] = useState("");
  const open = signature(current);

  useEffect(() => {
    let stale = false;
    Promise.all(variants.map(variant => api.evaluate(process, { ...variant, comparison_context: context ?? {} })))
      .then(results => { if (!stale) { setRows(results); setError(""); } })
      .catch((reason: Error) => { if (!stale) setError(reason.message); });
    return () => { stale = true; };
  }, [process, context, variants]);

  return (
    <section className="panel" aria-labelledby="variants-title">
      <h2 id="variants-title">Сравнение вариантов</h2>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="table-scroll">
        <table className="variants">
          <thead>
            <tr>
              <th>Вариант</th>
              {COLUMNS.map(([key, label]) => <th key={key}>{label}</th>)}
              <th>Экономия, ₽/мес</th>
              <th>Этапов с решением</th>
              <th><span className="sr-only">Действия</span></th>
            </tr>
          </thead>
          <tbody>
            <tr className="baseline">
              <th scope="row">As-Is, как сейчас</th>
              {COLUMNS.map(([key, label]) => <td key={key} data-label={label}>{format(asIs[key])}</td>)}
              <td data-label="Экономия, ₽/мес">0</td>
              <td data-label="Этапов с решением">0</td>
              <td />
            </tr>
            {variants.map((variant, index) => {
              const row = rows.length === variants.length ? rows[index] : undefined;
              return (
                <tr key={variant.scenario_id}>
                  <th scope="row">{variant.name}{signature(variant) === open && <span className="tag">открыт</span>}</th>
                  {COLUMNS.map(([key, label]) => (
                    <td key={key} data-label={label}>{row ? format(row.to_be[key]) : "…"}</td>
                  ))}
                  <td data-label="Экономия, ₽/мес">{row ? format(row.delta.gross_labor_saving_rub_per_month) : "…"}</td>
                  <td data-label="Этапов с решением">{variant.step_overrides.length}</td>
                  <td className="row-actions">
                    <button type="button" aria-label={`Открыть ${variant.name}`} onClick={() => onOpen(variant)}>Открыть</button>
                    <button type="button" aria-label={`Удалить ${variant.name}`} onClick={() => onDelete(index)}>Удалить</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
