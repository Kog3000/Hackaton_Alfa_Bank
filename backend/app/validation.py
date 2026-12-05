"""Проверка процесса и сценария: официальные JSON Schema + логические правила кейса."""

import json
import math
import sys
from pathlib import Path

from jsonschema import Draft202012Validator

from .calculator import evaluate, time_for
from .graph import graph_problem

SCHEMAS = Path(__file__).resolve().parent.parent / "schemas"
PROCESS_SCHEMA = Draft202012Validator(json.loads((SCHEMAS / "process.schema.json").read_text("utf-8")))
SCENARIO_SCHEMA = Draft202012Validator(json.loads((SCHEMAS / "to_be.schema.json").read_text("utf-8")))

TYPE_NAMES = {"object": "объект", "array": "список", "string": "строка", "number": "число", "integer": "целое число"}
AUTOMATION_FREE = {"manual", "none"}


class InputError(ValueError):
    """Ошибка входных данных с понятным пользователю текстом."""


def _check_numbers(value, path="JSON"):
    if isinstance(value, dict):
        for key, item in value.items():
            _check_numbers(item, f"{path}.{key}")
    elif isinstance(value, list):
        for index, item in enumerate(value):
            _check_numbers(item, f"{path}[{index + 1}]")
    elif isinstance(value, (int, float)) and not isinstance(value, bool):
        if isinstance(value, float) and not math.isfinite(value):
            raise InputError(f"{path}: число должно быть конечным.")
        if abs(value) > sys.float_info.max:
            raise InputError(f"{path}: слишком большое значение.")


FIELD_NAMES = {
    "process_id": "код процесса",
    "name": "название",
    "monthly_volume": "объём в месяц",
    "hourly_cost_rub": "ставка, ₽/час",
    "steps": "этапы",
    "step_id": "код этапа",
    "role": "роль",
    "action_type": "тип действия",
    "processing_min": "активная работа, мин",
    "waiting_min": "ожидание, мин",
    "processing_factor": "множитель активной работы",
    "waiting_factor": "множитель ожидания",
    "processing_assumption": "допущение об активной работе",
    "waiting_assumption": "допущение об ожидании",
    "error_rate": "доля ошибок",
    "automation_policy": "политика автоматизации",
    "next_steps": "следующие этапы",
    "step_overrides": "изменения",
    "technology": "технология",
    "rationale": "обоснование",
    "human_control": "проверка человеком",
    "comparison_context": "условия сравнения",
    "scenario_id": "код сценария",
}


def _field(name):
    """Понятное название поля; имя из JSON остаётся в скобках, чтобы его было легко найти в файле."""
    return f"{FIELD_NAMES[name]} ({name})" if name in FIELD_NAMES else str(name)


def _location(root, error):
    parts = [root]
    path = list(error.absolute_path)
    for position, item in enumerate(path):
        if isinstance(item, int):
            noun = {"steps": "этап", "step_overrides": "изменение", "next_steps": "связь"}.get(path[position - 1], "элемент")
            parts[-1] = f"{noun} {item + 1}"
        else:
            parts.append(_field(item))
    return " → ".join(parts)


def _message(root, error):
    where = _location(root, error)
    rule, expected = error.validator, error.validator_value
    if rule == "required":
        missing = [f"«{_field(name)}»" for name in expected if name not in error.instance]
        label = "отсутствует обязательное поле" if len(missing) == 1 else "отсутствуют обязательные поля"
        return f"{where}: {label} {', '.join(missing)}."
    if rule == "additionalProperties":
        extra = sorted(set(error.instance) - set(error.schema.get("properties", {})))
        return f"{where}: неизвестные поля: {', '.join(extra)}."
    if rule == "type":
        return f"{where}: неверный тип, ожидается {TYPE_NAMES.get(expected, expected)}."
    if rule == "enum":
        return f"{where}: недопустимое значение «{error.instance}». Допустимо: {', '.join(expected)}."
    if rule == "minimum":
        return f"{where}: значение {error.instance} меньше минимального {expected}."
    if rule == "maximum":
        return f"{where}: значение {error.instance} больше максимального {expected}."
    if rule == "minLength":
        return f"{where}: значение не должно быть пустым."
    if rule == "minItems":
        return f"{where}: нужно не меньше {expected} элементов."
    if rule == "maxItems":
        return f"{where}: допустимо не больше {expected} элементов."
    if rule == "uniqueItems":
        return f"{where}: значения повторяются."
    return f"{where}: {error.message}"


def _check_schema(validator, value, root):
    messages = []
    for error in validator.iter_errors(value):
        message = _message(root, error)
        if message in messages:
            continue
        if len(messages) == 5:
            messages.append("Показаны первые пять ошибок.")
            break
        messages.append(message)
    if messages:
        raise InputError(" ".join(messages))


def validate_process(process):
    _check_numbers(process)
    _check_schema(PROCESS_SCHEMA, process, "Процесс")
    if not process["name"].strip():
        raise InputError("Процесс: название не должно быть пустым.")
    for index, step in enumerate(process["steps"]):
        for field in ("step_id", "name", "role"):
            if not step[field].strip():
                raise InputError(f"Этап {index + 1}: поле «{_field(field)}» не должно быть пустым.")
    problem = graph_problem(process)
    if problem:
        raise InputError(problem)
    _check_calculation(process, {"step_overrides": []})


def _check_both_modes(process, scenario):
    """Понятное сообщение до проверки схемы: прямое значение и множитель вместе запрещены."""
    names = {step["step_id"]: step["name"] for step in process["steps"]}
    overrides = scenario.get("step_overrides") if isinstance(scenario, dict) else None
    for change in overrides if isinstance(overrides, list) else []:
        if not isinstance(change, dict):
            continue
        stage = names.get(str(change.get("step_id")), change.get("step_id"))
        for kind, label in (("processing", "активной работы"), ("waiting", "ожидания")):
            has_value = f"{kind}_min" in change or f"{kind}_factor" in change
            if f"{kind}_min" in change and f"{kind}_factor" in change:
                raise InputError(
                    f"Этап «{stage}»: для {label} укажите либо {kind}_min, либо {kind}_factor, но не оба."
                )
            if has_value and not str(change.get(f"{kind}_assumption", "")).strip():
                raise InputError(f"Этап «{stage}»: объясните допущение об изменении {label}.")


def validate_scenario(process, scenario):
    """Процесс должен быть проверен заранее."""
    _check_numbers(scenario)
    _check_both_modes(process, scenario)
    _check_schema(SCENARIO_SCHEMA, scenario, "Сценарий")
    if scenario["process_id"] != process["process_id"]:
        raise InputError(
            f"Сценарий относится к процессу «{scenario['process_id']}», а загружен «{process['process_id']}»."
        )

    steps = {step["step_id"]: step for step in process["steps"]}
    seen = set()
    for change in scenario["step_overrides"]:
        step = steps.get(change["step_id"])
        if step is None:
            raise InputError(f"В сценарии указан неизвестный этап «{change['step_id']}».")
        if step["step_id"] in seen:
            raise InputError(f"Этап «{step['name']}» указан в сценарии дважды.")
        seen.add(step["step_id"])

        for field in ("rationale", "processing_assumption", "waiting_assumption"):
            if field in change and not change[field].strip():
                raise InputError(f"Этап «{step['name']}»: заполните поле «{_field(field)}».")

        automated = change["technology"] not in AUTOMATION_FREE
        policy = step["automation_policy"]
        if policy == "manual_only":
            if automated:
                raise InputError(
                    f"Этап «{step['name']}» выполняется только вручную: допустимы технологии manual или none."
                )
            if time_for(step, change, "processing") < step["processing_min"]:
                raise InputError(
                    f"Этап «{step['name']}» выполняется только вручную: активное время сокращать нельзя. "
                    "Можно отдельно обосновать сокращение ожидания."
                )
        if policy == "human_review" and automated and not change.get("human_control", "").strip():
            raise InputError(f"Этап «{step['name']}»: укажите, кто и как проверяет результат (human_control).")

    _check_calculation(process, scenario)


def _check_calculation(process, scenario):
    try:
        result = evaluate(process, scenario)
    except OverflowError as error:
        raise InputError("Значения слишком велики для расчёта.") from error
    _check_numbers(result, "Расчёт")
