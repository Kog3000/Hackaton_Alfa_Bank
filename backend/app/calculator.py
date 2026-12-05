"""Детерминированный калькулятор по CALCULATION_RULES.md. Входные данные не изменяются."""

from math import fsum


def time_for(step, change, kind):
    """Время этапа в сценарии. Множитель всегда применяется к исходному As-Is."""
    if change:
        if f"{kind}_min" in change:
            return change[f"{kind}_min"]
        if f"{kind}_factor" in change:
            return step[f"{kind}_min"] * change[f"{kind}_factor"]
    return step[f"{kind}_min"]


def _totals(steps, changes, volume, rate):
    active = fsum(time_for(step, changes.get(step["step_id"]), "processing") for step in steps)
    waiting = fsum(time_for(step, changes.get(step["step_id"]), "waiting") for step in steps)
    hours = volume * active / 60
    return {
        "active_minutes": active,
        "waiting_minutes": waiting,
        "cycle_minutes": active + waiting,
        "monthly_labor_hours": hours,
        "monthly_labor_cost_rub": hours * rate,
    }


def _reduction(before, after):
    return (before - after) / before * 100 if before > 0 else None


def evaluate(process, scenario):
    context = scenario.get("comparison_context", {})
    volume = context.get("monthly_volume", process["monthly_volume"])
    rate = context.get("hourly_cost_rub", process["hourly_cost_rub"])
    changes = {change["step_id"]: change for change in scenario["step_overrides"]}

    as_is = _totals(process["steps"], {}, volume, rate)
    to_be = _totals(process["steps"], changes, volume, rate)

    return {
        "context": {"monthly_volume": volume, "hourly_cost_rub": rate, "overridden": bool(context)},
        "as_is": as_is,
        "to_be": to_be,
        "delta": {
            "active_saved_per_case_min": as_is["active_minutes"] - to_be["active_minutes"],
            "cycle_saved_per_case_min": as_is["cycle_minutes"] - to_be["cycle_minutes"],
            "monthly_labor_hours_saved": as_is["monthly_labor_hours"] - to_be["monthly_labor_hours"],
            "gross_labor_saving_rub_per_month": as_is["monthly_labor_cost_rub"] - to_be["monthly_labor_cost_rub"],
            "active_reduction_percent": _reduction(as_is["active_minutes"], to_be["active_minutes"]),
            "cycle_reduction_percent": _reduction(as_is["cycle_minutes"], to_be["cycle_minutes"]),
        },
        "steps": [
            {
                "step_id": step["step_id"],
                "processing_min": time_for(step, changes.get(step["step_id"]), "processing"),
                "waiting_min": time_for(step, changes.get(step["step_id"]), "waiting"),
                "technology": changes.get(step["step_id"], {}).get("technology"),
            }
            for step in process["steps"]
        ],
    }
