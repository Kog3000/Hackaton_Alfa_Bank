"""Граф процесса на NetworkX: проверка линейности и экспорт в Mermaid."""

import networkx as nx


def build_graph(process):
    graph = nx.DiGraph()
    graph.add_nodes_from(step["step_id"] for step in process["steps"])
    graph.add_edges_from((step["step_id"], target) for step in process["steps"] for target in step["next_steps"])
    return graph


def graph_problem(process):
    """Текст логической ошибки или None, если граф — линейная цепочка в порядке массива."""
    steps = process["steps"]
    ids = [step["step_id"] for step in steps]
    duplicates = sorted({step_id for step_id in ids if ids.count(step_id) > 1})
    if duplicates:
        return f"Идентификаторы этапов повторяются: {', '.join(duplicates)}."

    for step in steps:
        unknown = [target for target in step["next_steps"] if target not in ids]
        if unknown:
            return f"Этап «{step['name']}» ссылается на несуществующий этап «{unknown[0]}»."

    graph = build_graph(process)
    if not nx.is_directed_acyclic_graph(graph):
        cycle = [edge[0] for edge in nx.find_cycle(graph)]
        return f"В процессе есть цикл: {' → '.join(cycle + cycle[:1])}. Поддерживаются только линейные процессы."

    for index, step in enumerate(steps):
        expected = ids[index + 1 : index + 2]
        if step["next_steps"] != expected:
            wanted = f"[{expected[0]}]" if expected else "[] (это последний этап)"
            return f"Нарушена линейная последовательность: у этапа «{step['name']}» next_steps должен быть {wanted}."
    return None


def edges(process):
    return [{"source": source, "target": target} for source, target in build_graph(process).edges]


def _label(text):
    return " ".join(str(text).split()).replace('"', "#quot;").replace("<", "#lt;").replace(">", "#gt;")


def to_mermaid(process, step_times):
    """Mermaid-схема. step_times — список {processing_min, waiting_min, technology} по этапам."""
    keys = {step["step_id"]: f"n{index + 1}" for index, step in enumerate(process["steps"])}
    lines = ["flowchart TD"]
    for step, times in zip(process["steps"], step_times):
        label = (
            f"{_label(step['name'])}<br/>{_label(step['role'])}<br/>"
            f"работа {times['processing_min']:g} мин, ожидание {times['waiting_min']:g} мин"
        )
        if times.get("technology"):
            label += f"<br/>{times['technology']}"
        lines.append(f'    {keys[step["step_id"]]}["{label}"]')
    lines += [f"    {keys[edge['source']]} --> {keys[edge['target']]}" for edge in edges(process)]
    return "\n".join(lines)
