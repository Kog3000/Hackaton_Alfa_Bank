import type { Advice, Override, Scenario, Step } from "./types";

export type Decision = "keep" | "open" | "accepted" | "custom";
export type Mode = "same" | "min" | "factor";
export type Kind = "processing" | "waiting";

export interface TimeDraft { mode: Mode; value: string; assumption: string }

/** Неприменённые правки этапа. Живут в App, поэтому не теряются при переключении этапов. */
export interface Draft {
  technology: string;
  rationale: string;
  control: string;
  times: Record<Kind, TimeDraft>;
}

export const timeIsSet = (change: Override | undefined) =>
  change !== undefined && [
    change.processing_min, change.processing_factor, change.waiting_min, change.waiting_factor,
  ].some(value => value !== undefined);

export function decisionOf(advice: Advice, change: Override | undefined): Decision {
  if (!change) return advice.verdict === "keep" ? "keep" : "open";
  return change.technology === advice.technology ? "accepted" : "custom";
}

export function statusText(advice: Advice, change: Override | undefined): string {
  const decision = decisionOf(advice, change);
  if (decision === "keep") return "менять не нужно";
  if (decision === "open") return "не рассмотрено";
  const prefix = decision === "accepted" ? "принято" : "своё решение";
  return `${prefix}, ${timeIsSet(change) ? "время задано" : "время не задано"}`;
}

function timeDraft(step: Step, change: Override | undefined, kind: Kind): TimeDraft {
  const factor = change?.[`${kind}_factor`];
  const minutes = change?.[`${kind}_min`];
  const assumption = change?.[`${kind}_assumption`] ?? "";
  if (factor !== undefined) return { mode: "factor", value: String(factor), assumption };
  if (minutes !== undefined) return { mode: "min", value: String(minutes), assumption };
  return { mode: "same", value: String(step[`${kind}_min`]), assumption: "" };
}

export const draftFrom = (step: Step, advice: Advice, change: Override | undefined): Draft => ({
  technology: change?.technology ?? advice.technology,
  rationale: change?.rationale ?? advice.reason,
  control: change?.human_control ?? advice.human_control,
  times: {
    processing: timeDraft(step, change, "processing"),
    waiting: timeDraft(step, change, "waiting"),
  },
});

/** Сравнение решений двух сценариев без учёта порядка этапов и ключей. */
export const signature = (scenario: Scenario) => JSON.stringify(
  [...scenario.step_overrides]
    .sort((a, b) => a.step_id.localeCompare(b.step_id))
    .map(change => Object.entries(change).filter(([, value]) => value !== undefined).sort(([a], [b]) => a.localeCompare(b))),
);
