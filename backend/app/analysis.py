"""Объяснимый анализ на правилах (без LLM). Работает по полям любого процесса, не по его идентификатору."""

from .bottlenecks import analyze_bottlenecks

TECHNOLOGIES = {
    "none": "Без изменений",
    "manual": "Ручная работа",
    "rules_api": "Правила и API",
    "rpa": "RPA",
    "classic_ml": "Классическое ML",
    "ocr_llm_human_review": "OCR / LLM с проверкой",
    "llm_assistant": "LLM-помощник",
    "template_automation": "Автоматизация по шаблону",
}

POLICIES = {
    "allow": "Автоматизация допустима",
    "human_review": "Нужна проверка человеком",
    "manual_only": "Только вручную",
}

ACTION_TYPES = {
    "data_entry": "ввод данных",
    "document_analysis": "разбор документов",
    "rule_check": "проверка по правилам",
    "data_lookup": "поиск данных",
    "expert_judgment": "экспертная оценка",
    "approval": "согласование",
    "notification": "уведомление",
    "reporting": "подготовка отчёта",
    "other": "другое",
}

# action_type -> (технология, аргументы, альтернатива, ограничения)
MATCHES = {
    "data_entry": (
        "rules_api",
        "Ввод повторяющихся полей детерминирован: передача через API и проверки форматов надёжнее ИИ.",
        "RPA, если у системы нет API.",
        "Нужны структурированный вход и доступ к API. Исключения разбирает сотрудник.",
    ),
    "data_lookup": (
        "rules_api",
        "Сбор из известных источников по фиксированным запросам не требует ИИ.",
        "RPA, если у источника есть только пользовательский интерфейс.",
        "Зависит от доступности и качества данных источников.",
    ),
    "rule_check": (
        "rules_api",
        "Проверка по чётким правилам: детерминированная логика воспроизводима и проверяема, LLM не нужна.",
        "Ручная проверка для случаев вне правил.",
        "Правила надо поддерживать и сверять на контрольных примерах.",
    ),
    "document_analysis": (
        "ocr_llm_human_review",
        "Документы неоднородны по формату: OCR и LLM извлекают поля, человек сверяет их с оригиналом.",
        "Правила и API, если данные уже приходят структурированными.",
        "Возможны ошибки распознавания и выдуманные значения; нужна проверка и защита данных.",
    ),
    "reporting": (
        "llm_assistant",
        "Подготовка текста — языковая задача: LLM делает черновик, цифры берутся из источников.",
        "Шаблон с подстановкой значений, если комментарии однотипны.",
        "LLM может исказить числа и причины отклонений; текст проверяет аналитик.",
    ),
    "notification": (
        "template_automation",
        "Однотипное сообщение отправляется по шаблону детерминированно.",
        "Оставить вручную, если тексты индивидуальны.",
        "Нужен контроль получателя, статуса доставки и содержимого шаблона.",
    ),
}

UNSTRUCTURED_HINTS = ("скан", "бумаж", "письм", "свободн", "рукопис")


def _number(value):
    text = f"{round(value, 2):,.2f}".rstrip("0").rstrip(".")
    return text.replace(",", "\u00a0").replace(".", ",")


def _match(step, volume):
    action = step["action_type"]
    description = step.get("description", "").lower()
    if action == "data_entry" and any(hint in description for hint in UNSTRUCTURED_HINTS):
        return MATCHES["document_analysis"]
    if action == "expert_judgment":
        if volume >= 500:
            return (
                "classic_ml",
                "Решение остаётся за экспертом; при большом объёме модель может ранжировать заявки по приоритету.",
                "LLM-помощник для подготовки материалов, если нет размеченной истории решений.",
                "Нужны размеченные исторические данные, оценка качества и контроль смещений. Без них не внедрять.",
            )
        return (
            "llm_assistant",
            "Помощник готовит сводку материалов, а решение принимает эксперт.",
            "Оставить вручную.",
            "Сводка может упустить важное; эксперт сверяет её с первоисточниками.",
        )
    return MATCHES.get(action)


def _analyze_step(step, volume, found):
    """found — сигналы этапа из bottlenecks.py: {тип: данные}."""
    processing, waiting = step["processing_min"], step["waiting_min"]
    errors = step.get("error_rate")
    hours = volume * processing / 60
    policy = step["automation_policy"]

    problems, signals = [], []
    queue = "long_wait" in found
    if queue:
        problems.append("Долгое ожидание")
        signals.append(f"ожидание {_number(waiting)} мин — {_number(found['long_wait']['share'] * 100)}% всего ожидания")
    if "high_processing_time" in found:
        problems.append("Много активной работы")
        share = found["high_processing_time"]["share"]
        signals.append(f"активная работа {_number(processing)} мин — {_number(share * 100)}% всей активной работы")
    if "high_error_rate" in found:
        problems.append("Высокая доля ошибок")
        signals.append(f"доля ошибок {_number(errors * 100)}%")
    effort = "high_processing_time" in found or "high_error_rate" in found

    facts = [
        f"работа {_number(processing)} мин, ожидание {_number(waiting)} мин",
        f"{_number(hours)} ч/мес",
        f"ошибки: {_number(errors * 100) + '%' if errors is not None else 'нет данных'}",
        f"тип: {ACTION_TYPES.get(step['action_type'], step['action_type'])}",
        f"политика: {POLICIES[policy].lower()}",
    ]
    result = {
        "step_id": step["step_id"],
        "verdict": "keep",
        "problem": "; ".join(problems).capitalize() or "Существенных проблем не видно",
        "signals": signals,
        "facts": facts,
        "technology": "manual" if policy == "manual_only" else "none",
        "reason": "Показатели ниже порогов: менять этап незачем.",
        "alternative": "",
        "limitations": "Вывод сделан только по полям JSON и опубликованным порогам.",
        "human_control": "",
        "effect_hypothesis": "Изменение времени не предполагается.",
    }
    if not signals:
        return result

    if policy == "manual_only":
        result["reason"] = "Выполнение этапа по политике остаётся за человеком; автоматизация не предлагается."
        result["limitations"] = "Активное время нельзя сокращать за счёт технологии."
    elif step["role"].strip().lower() == "сервис":
        result["reason"] = "Этап уже выполняет сервис: сначала проверьте его настройки и причины задержек."
    elif effort:
        match = _match(step, volume)
        if match:
            technology, reason, alternative, limitations = match
            result.update(
                verdict="automate", technology=technology, reason=reason,
                alternative=alternative, limitations=limitations,
            )
            result["effect_hypothesis"] = (
                "Гипотеза: может сократить активное время. Величину задаёт пользователь; "
                "ожидание от этого автоматически не уменьшается."
            )
            if policy == "human_review":
                result["human_control"] = (
                    f"{step['role']} проверяет результат по исходным данным и подтверждает его "
                    "до перехода к следующему этапу."
                )
        else:
            result["reason"] = "Тип операции не позволяет обосновать технологию: нужно уточнить описание этапа."

    if queue:
        if result["verdict"] == "keep":
            result["verdict"] = "organize"
        result["reason"] += (
            " Против очереди: окна обработки, срок ответа (SLA), напоминания и замещение — это изменение регламента."
        )
        queue_hypothesis = "Гипотеза об ожидании: организационные меры могут сократить очередь; задаётся отдельно."
        if result["verdict"] == "organize":
            result["effect_hypothesis"] = queue_hypothesis
        else:
            result["effect_hypothesis"] += " " + queue_hypothesis
    return result


def analyze(process):
    volume = process["monthly_volume"]
    bottlenecks = analyze_bottlenecks(process)
    found = {
        finding["step_id"]: {signal["type"]: signal for signal in finding["signals"]}
        for finding in bottlenecks["findings"]
    }
    items = [_analyze_step(step, volume, found.get(step["step_id"], {})) for step in process["steps"]]

    flagged = [item for item in items if item["signals"]]
    actionable = [item for item in items if item["verdict"] != "keep"]
    if actionable:
        conclusion = f"Этапов с предложениями: {len(actionable)} из {len(items)}."
    elif flagged:
        conclusion = (
            "Сигналы есть, но по ограничениям и данным оснований менять технологии нет. "
            "Это допустимый вывод."
        )
    else:
        conclusion = (
            "Существенных проблем по заданным порогам не найдено. "
            "Процесс можно не менять."
        )
    return {"conclusion": conclusion, "steps": items, "thresholds": bottlenecks["thresholds"], "mode": "rules"}
