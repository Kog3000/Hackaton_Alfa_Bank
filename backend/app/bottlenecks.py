"""Find bottleneck signals in an already validated As-Is process."""

import argparse
import json
import sys
from pathlib import Path


MIN_WAITING_MINUTES = 30
MIN_WAITING_SHARE = 0.15
MIN_PROCESSING_MINUTES = 10
MIN_PROCESSING_SHARE = 0.15
MIN_ERROR_RATE = 0.05


def analyze_bottlenecks(process: dict) -> dict:
    """Return JSON-serializable findings keyed by the original step IDs."""
    steps = process["steps"]
    total_waiting_min = sum(step["waiting_min"] for step in steps)
    total_processing_min = sum(step["processing_min"] for step in steps)
    findings = []

    for step in steps:
        signals = []
        waiting_min = step["waiting_min"]
        processing_min = step["processing_min"]
        waiting_share = waiting_min / total_waiting_min if total_waiting_min else 0
        processing_share = (
            processing_min / total_processing_min if total_processing_min else 0
        )
        error_rate = step.get("error_rate")

        if waiting_min >= MIN_WAITING_MINUTES and waiting_share >= MIN_WAITING_SHARE:
            signals.append({
                "type": "long_wait",
                "minutes": waiting_min,
                "share": waiting_share,
            })

        if (
            processing_min >= MIN_PROCESSING_MINUTES
            and processing_share >= MIN_PROCESSING_SHARE
        ):
            signals.append({
                "type": "high_processing_time",
                "minutes": processing_min,
                "share": processing_share,
            })

        if error_rate is not None and error_rate >= MIN_ERROR_RATE:
            signals.append({"type": "high_error_rate", "error_rate": error_rate})

        if signals:
            findings.append({
                "step_id": step["step_id"],
                "name": step["name"],
                "action_type": step["action_type"],
                "automation_policy": step["automation_policy"],
                "signals": signals,
            })

    return {
        "process_id": process["process_id"],
        "thresholds": {
            "waiting_min": MIN_WAITING_MINUTES,
            "waiting_share": MIN_WAITING_SHARE,
            "processing_min": MIN_PROCESSING_MINUTES,
            "processing_share": MIN_PROCESSING_SHARE,
            "error_rate": MIN_ERROR_RATE,
        },
        "findings": findings,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Анализ узких мест процесса As-Is")
    parser.add_argument("file", help="Путь к проверенному JSON или - для stdin")
    args = parser.parse_args()

    try:
        if args.file == "-":
            process = json.load(sys.stdin)
        else:
            with Path(args.file).open(encoding="utf-8") as source:
                process = json.load(source)
        result = analyze_bottlenecks(process)
    except (OSError, ValueError, KeyError, TypeError) as error:
        parser.exit(2, f"Нужен корректный As-Is JSON. Ошибка: {error}\n")

    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
