export type Policy = "allow" | "human_review" | "manual_only";
export type Kind = "processing" | "waiting";

export interface Step {
  step_id: string;
  name: string;
  role: string;
  action_type: string;
  processing_min: number;
  waiting_min: number;
  error_rate?: number;
  automation_policy: Policy;
  next_steps: string[];
  description?: string;
}

export interface Process {
  process_id: string;
  name: string;
  description?: string;
  monthly_volume: number;
  hourly_cost_rub: number;
  steps: Step[];
}

export interface Override {
  step_id: string;
  technology: string;
  rationale: string;
  processing_min?: number;
  processing_factor?: number;
  waiting_min?: number;
  waiting_factor?: number;
  processing_assumption?: string;
  waiting_assumption?: string;
  human_control?: string;
}

export interface Context {
  monthly_volume?: number;
  hourly_cost_rub?: number;
}

export interface Scenario {
  scenario_id: string;
  process_id: string;
  name: string;
  note?: string;
  comparison_context?: Context;
  step_overrides: Override[];
}

export interface Advice {
  step_id: string;
  verdict: "automate" | "organize" | "keep";
  problem: string;
  signals: string[];
  facts: string[];
  technology: string;
  reason: string;
  alternative: string;
  limitations: string;
  human_control: string;
  effect_hypothesis: string;
}

export interface Loaded {
  process: Process;
  edges: { source: string; target: string }[];
  analysis: { conclusion: string; steps: Advice[]; thresholds: Record<string, number>; mode: string };
}

export interface Totals {
  active_minutes: number;
  waiting_minutes: number;
  cycle_minutes: number;
  monthly_labor_hours: number;
  monthly_labor_cost_rub: number;
}

export interface Evaluation {
  context: { monthly_volume: number; hourly_cost_rub: number; overridden: boolean };
  as_is: Totals;
  to_be: Totals;
  delta: {
    monthly_labor_hours_saved: number;
    gross_labor_saving_rub_per_month: number;
    active_reduction_percent: number | null;
    cycle_reduction_percent: number | null;
  };
  steps: { step_id: string; processing_min: number; waiting_min: number; technology: string | null }[];
  mermaid: string;
}

export interface Meta {
  technologies: Record<string, string>;
  policies: Record<Policy, string>;
}

export const emptyScenario = (process: Process): Scenario => ({
  scenario_id: "local",
  process_id: process.process_id,
  name: "Мой сценарий To-Be",
  step_overrides: [],
});
