"""Markdown-отчёт: факты, предложения и допущения разделены."""

from .analysis import TECHNOLOGIES, analyze
from .calculator import evaluate
from .graph import to_mermaid

METRICS = (
    ("active_minutes", "Активная работа, мин"),
    ("waiting_minutes", "Ожидание, мин"),
    ("cycle_minutes", "Полный цикл, мин"),
    ("monthly_labor_hours", "Трудозатраты, ч/мес"),
    ("monthly_labor_cost_rub", "Стоимость труда, ₽/мес"),
)


def _cell(value):
    return " ".join(str(value).split()).replace("|", "\\|")


def build_report(process, scenario):
    result = evaluate(process, scenario)
    analysis = analyze(process)
    context = result["context"]
    names = {step["step_id"]: step["name"] for step in process["steps"]}

    lines = [
        f"# {_cell(process['name'])}",
        "",
        f"Объём: {context['monthly_volume']} в месяц. Ставка: {context['hourly_cost_rub']:g} ₽/час."
        + (" Включены сценарные условия." if context["overridden"] else ""),
        "",
        "## KPI",
        "",
        "| Показатель | As-Is | To-Be |",
        "|---|---:|---:|",
    ]
    lines += [f"| {label} | {result['as_is'][key]:.2f} | {result['to_be'][key]:.2f} |" for key, label in METRICS]
    lines += [
        "",
        f"Условная валовая экономия: {result['delta']['gross_labor_saving_rub_per_month']:.2f} ₽/мес. "
        "Это не ROI: расходы на внедрение и сопровождение не учтены.",
        "",
        "## Анализ (по правилам, без LLM)",
        "",
        analysis["conclusion"],
        "",
    ]
    for item in analysis["steps"]:
        lines += [
            f"### {_cell(names[item['step_id']])}",
            "",
            f"- Проблема: {item['problem']}",
            f"- Факты: {_cell('; '.join(item['facts']))}",
            f"- Предложение: {TECHNOLOGIES[item['technology']]}. {_cell(item['reason'])}",
            f"- Ограничения: {item['limitations']}",
            f"- Эффект (допущение): {item['effect_hypothesis']}",
            "",
        ]
    lines += ["## Допущения сценария To-Be (гипотезы, не подтверждённый эффект)", ""]
    if not scenario["step_overrides"]:
        lines.append("Изменения не заданы.")
    for change in scenario["step_overrides"]:
        lines.append(f"- **{_cell(names[change['step_id']])}** — {TECHNOLOGIES[change['technology']]}. {_cell(change['rationale'])}")
        for field, label in (
            ("processing_assumption", "Работа"),
            ("waiting_assumption", "Ожидание"),
            ("human_control", "Контроль"),
        ):
            if change.get(field):
                lines.append(f"  - {label}: {_cell(change[field])}")
    lines += ["", "## Схема To-Be", "", "```mermaid", to_mermaid(process, result["steps"]), "```", ""]
    return "\n".join(lines)
