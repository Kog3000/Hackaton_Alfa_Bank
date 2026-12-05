import { useState, type FormEvent, type Ref } from "react";
import { format } from "../api";
import { decisionOf, draftFrom, timeIsSet, type Draft, type Kind, type Mode, type TimeDraft } from "../status";
import type { Advice, Meta, Override, Step } from "../types";

const LABELS: Record<Kind, string> = { processing: "Активная работа", waiting: "Ожидание" };
const KINDS: Kind[] = ["processing", "waiting"];

interface Props {
  step: Step;
  number: number;
  total: number;
  advice: Advice;
  change: Override | undefined;
  draft: Draft | undefined;
  applied: boolean;
  meta: Meta;
  headingRef: Ref<HTMLHeadingElement>;
  onDraft: (draft: Draft) => void;
  onDiscard: () => void;
  onSave: (override: Override) => Promise<string | null>;
  onRemove: () => Promise<string | null>;
  onStep: (offset: number) => void;
  onBack: () => void;
}

/** Компонент пересоздаётся (key) при смене этапа; черновик хранится выше и переживает это. */
export default function StepPanel({
  step, number, advice, change, draft, applied, meta,
  headingRef, onDraft, onDiscard, onSave, onRemove
}: Props) {
  const [error, setError] = useState<string | null>(null);
  const current = draft ?? draftFrom(step, advice, change);
  const { technology, rationale, control, times } = current;

  const automated = technology !== "none" && technology !== "manual";
  const needsReview = step.automation_policy === "human_review" && automated;
  const options = Object.entries(meta.technologies).filter(
    ([key]) => step.automation_policy !== "manual_only" || key === "manual" || key === "none",
  );
  const edit = (patch: Partial<Draft>) => onDraft({ ...current, ...patch });
  const editTime = (kind: Kind, patch: Partial<TimeDraft>) =>
    edit({ times: { ...times, [kind]: { ...times[kind], ...patch } } });
  const decision = decisionOf(advice, change);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const override: Override = { step_id: step.step_id, technology, rationale: rationale.trim() };
    for (const kind of KINDS) {
      const { mode, value, assumption } = times[kind];
      if (mode === "same") continue;
      if (value.trim() === "") return setError(`${LABELS[kind]}: введите значение.`);
      override[`${kind}_${mode}`] = Number(value);
      override[`${kind}_assumption`] = assumption.trim();
    }
    if (needsReview) override.human_control = control.trim();
    setError(await onSave(override));
  }

  async function accept() {
    const override: Override = {
      ...(change ?? { step_id: step.step_id }),
      step_id: step.step_id,
      technology: advice.technology,
      rationale: advice.reason,
      human_control: advice.human_control || undefined,
    };
    setError(await onSave(override));
  }

  return (
    <section className="panel step-panel" aria-labelledby="step-title">
      <h2 id="step-title" ref={headingRef} tabIndex={-1}>{number}. {step.name}</h2>
      <p className="policy">{meta.policies[step.automation_policy]}</p>

      <section aria-label="Рекомендация" className={`advice ${advice.verdict}`}>
        <h3 className="problem">{advice.verdict === "keep" && <span aria-hidden="true">✓ </span>}{advice.problem}</h3>
        <div className="facts">
          <h3>Факты</h3>
          <p>Работа: {format(step.processing_min)} мин</p>
          <p>Ожидание: {format(step.waiting_min)} мин</p>
        </div>
        <div className="proposal">
          <h3>Предложения</h3>
          <p>{advice.verdict !== "keep" && <b>{meta.technologies[advice.technology]}. </b>}{advice.reason}</p>
        </div>
        {advice.verdict !== "keep" && (
          decision === "accepted"
            ? <p className="accepted">Рекомендация принята{!timeIsSet(change) && ". Задайте новое время ниже, чтобы увидеть эффект"}.</p>
            : <button type="button" className="primary" onClick={accept}>
                {decision === "custom" ? "Заменить на рекомендацию" : "Принять рекомендацию"}
              </button>
        )}
        <details className="advice-details">
          <summary>Обоснование анализа</summary>
          {step.description && <p className="muted">{step.description}</p>}
          <dl>
            <dt>Факты</dt>
            <dd><ul>{advice.facts.map(fact => <li key={fact}>{fact}</li>)}</ul></dd>
            {advice.signals.length > 0 && (
              <><dt>Сигналы</dt><dd><ul>{advice.signals.map(item => <li key={item}>{item}</li>)}</ul></dd></>
            )}
            <dt>Ограничения и риски</dt><dd>{advice.limitations}</dd>
            {advice.human_control && <><dt>Контроль</dt><dd>{advice.human_control}</dd></>}
            <dt>Эффект (допущение)</dt><dd>{advice.effect_hypothesis}</dd>
          </dl>
          {advice.alternative && (
            <details><summary>Альтернатива</summary><p>{advice.alternative}</p></details>
          )}
        </details>
      </section>

      <form onSubmit={submit} noValidate>
        <h3>Параметры To-Be</h3>
        <label>Технология
          <div className="select-wrapper">
            <select value={technology} onChange={event => edit({ technology: event.target.value })}>
              {options.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            <span className="select-arrow" />
          </div>
        </label>
        <label>Обоснование
          <textarea rows={3} value={rationale} onChange={event => edit({ rationale: event.target.value })} />
        </label>
        {KINDS.map(kind => {
          const { mode, value, assumption } = times[kind];
          const source = step[`${kind}_min`];
          return (
            <fieldset key={kind}>
              <legend>{LABELS[kind]}, As-Is {format(source)} мин</legend>
              <div className="pair">
                <div className="select-wrapper">
                  <select
                    aria-label={`${LABELS[kind]}: способ задания`}
                    value={mode}
                    onChange={event => {
                      const next = event.target.value as Mode;
                      editTime(kind, { mode: next, value: next === "factor" ? "1" : String(source) });
                    }}
                  >
                    <option value="same">Как в As-Is</option>
                    <option value="min">Минуты</option>
                    <option value="factor">Множитель</option>
                  </select>
                  <span className="select-arrow" />
                </div>
                <input
                  type="number" min="0" step="any" inputMode="decimal"
                  aria-label={`${LABELS[kind]}: значение`}
                  disabled={mode === "same"}
                  value={value}
                  onChange={event => editTime(kind, { value: event.target.value })}
                />
              </div>
              {mode === "factor" && value.trim() !== "" && Number(value) >= 0 && (
                <p className="muted">{format(source)} × {format(Number(value))} = {format(source * Number(value))} мин</p>
              )}
              {mode !== "same" && (
                <label>Допущение: почему время изменится
                  <textarea rows={2} value={assumption} onChange={event => editTime(kind, { assumption: event.target.value })} />
                </label>
              )}
            </fieldset>
          );
        })}
        {needsReview && (
          <label>Кто и как проверяет результат
            <textarea rows={2} value={control} onChange={event => edit({ control: event.target.value })} />
          </label>
        )}
        <div className="form-footer">
          {error && <p className="error" role="alert">{error}</p>}
          {!error && draft && <p className="muted" role="status">Есть неприменённые изменения.</p>}
          {!error && !draft && applied && <p className="notice" role="status">Применено к сценарию.</p>}
          <div className="actions">
            <button type="submit" className="primary">Сохранить</button>
            <button type="button" disabled={!draft && !change} onClick={async () => {
              if (draft) { onDiscard(); setError(null); }
              else setError(await onRemove());
            }}>Сбросить</button>
            {draft && change && <button type="button" onClick={async () => setError(await onRemove())}>Убрать изменения этапа</button>}
          </div>
        </div>
      </form>
      {/* <div className="step-nav">
        <button type="button" className="back" onClick={onBack}>К схеме</button>
        <button type="button" disabled={number === 1} onClick={() => onStep(-1)}>Предыдущий этап</button>
        <button type="button" disabled={number === total} onClick={() => onStep(1)}>Следующий этап</button>
      </div> */}
    </section>
  );
}
