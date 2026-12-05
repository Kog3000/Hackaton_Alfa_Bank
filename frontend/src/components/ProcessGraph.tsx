import { Fragment } from "react";
import { format } from "../api";
import type { Evaluation, Loaded } from "../types";

interface Props {
  loaded: Loaded;
  result: Evaluation;
  selected: string;
  onSelect: (stepId: string) => void;
}

const states = [
  ["as", "As-Is", "As-Is — сейчас"],
  ["to", "To-Be", "To-Be — сценарий"],
] as const;

export default function ProcessGraph({ loaded, result, selected, onSelect }: Props) {
  const sources = new Set(loaded.edges.map(edge => edge.source));
  return (
    <div className="process-grid">
      {states.map(([side, , title]) => <h2 key={side}>{title}</h2>)}
      {loaded.process.steps.map((step, index) => {
        const after = result.steps[index];
        const advice = loaded.analysis.steps[index];
        const changed = after.processing_min !== step.processing_min || after.waiting_min !== step.waiting_min;
        const active = step.step_id === selected;
        return (
          <Fragment key={step.step_id}>
            {states.map(([side, label]) => {
              const time = side === "as" ? step : after;
              const flagged = side === "as" && advice.signals.length > 0;
              const style = flagged ? " flagged" : side === "to" && changed ? " changed" : "";
              return (
                <div key={side} className={`process-node${sources.has(step.step_id) ? " connects" : ""}`}>
                  <button type="button" className={`process-stage${style}${active ? " selected" : ""}`}
                    aria-label={`${label}, этап ${index + 1}: ${step.name}. Работа ${format(time.processing_min)} мин, ожидание ${format(time.waiting_min)} мин${flagged ? `. Сигнал: ${advice.problem}` : ""}`}
                    aria-pressed={active} onClick={() => onSelect(step.step_id)}>
                    <span>{index + 1}. {step.name}</span>
                    <small>Работа {format(time.processing_min)} · ожидание {format(time.waiting_min)} мин</small>
                  </button>
                </div>
              );
            })}
          </Fragment>
        );
      })}
    </div>
  );
}
