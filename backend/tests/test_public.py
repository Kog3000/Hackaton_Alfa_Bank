"""Публичные тесты приёмки P01–P16 из TESTS_PUBLIC.md и несколько дополнительных проверок."""

import copy
import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.bottlenecks import analyze_bottlenecks
from app.main import app

client = TestClient(app)
ROOT = Path(__file__).resolve().parent.parent
EXPECTED = json.loads((ROOT / "tests" / "expected_public_metrics.json").read_text("utf-8"))


def load(name):
    return json.loads((ROOT / "data" / name).read_text("utf-8-sig"))


@pytest.fixture
def p1():
    return load("P001.json")


@pytest.fixture
def s1():
    return load("scenario_P001_to_be.json")


def scenario(process, *overrides, **extra):
    return {"scenario_id": "t", "process_id": process["process_id"], "name": "t",
            "step_overrides": list(overrides), **extra}


def change(step_id="s1", technology="manual", **extra):
    return {"step_id": step_id, "technology": technology, "rationale": "тест", **extra}


def run(process, to_be):
    response = client.post("/api/evaluate", json={"process": process, "scenario": to_be})
    assert response.status_code == 200, response.json()
    return response.json()


def rejected(process, to_be=None):
    if to_be is None:
        response = client.post("/api/process", json=process)
    else:
        response = client.post("/api/evaluate", json={"process": process, "scenario": to_be})
    assert response.status_code == 422, response.json()
    return response.json()["detail"]


def assert_metrics(actual, key):
    for name, value in EXPECTED[key].items():
        assert actual[name] == pytest.approx(value, abs=0.01), name


def test_startup_matches_initial_process_and_empty_scenario(p1, s1):
    response = client.get("/api/startup")
    assert response.status_code == 200
    initial = response.json()
    assert initial["example_id"] == p1["process_id"]
    assert initial["teaching"] == s1
    assert initial["meta"] == client.get("/api/meta").json()
    assert initial["examples"] == client.get("/api/examples").json()
    assert initial["loaded"] == client.post("/api/process", json=p1).json()
    assert initial["result"] == run(p1, scenario(p1))


def test_p01_import_builds_graph(p1):
    body = client.post("/api/process", json=p1).json()
    assert len(body["process"]["steps"]) == 6
    assert len(body["edges"]) == 5


def test_p02_p03_metrics_and_graph_unchanged(p1, s1):
    original = copy.deepcopy(p1)
    result = run(p1, s1)
    assert_metrics(result["as_is"], "P001_as_is")
    assert_metrics(result["to_be"], "P001_to_be")
    assert_metrics(result["delta"], "P001_delta")
    assert [step["step_id"] for step in result["steps"]] == [step["step_id"] for step in p1["steps"]]
    assert p1 == original


def test_p04_volume_context(p1, s1):
    base = run(p1, s1)
    doubled = run(p1, {**s1, "comparison_context": {"monthly_volume": 2000}})
    for state in ("as_is", "to_be"):
        assert doubled[state]["monthly_labor_hours"] == pytest.approx(2 * base[state]["monthly_labor_hours"])
        assert doubled[state]["monthly_labor_cost_rub"] == pytest.approx(2 * base[state]["monthly_labor_cost_rub"])
        assert doubled[state]["cycle_minutes"] == base[state]["cycle_minutes"]


def test_p05_rate_context(p1, s1):
    base = run(p1, s1)
    raised = run(p1, {**s1, "comparison_context": {"hourly_cost_rub": 1500}})
    for state in ("as_is", "to_be"):
        assert raised[state]["monthly_labor_cost_rub"] == pytest.approx(1.25 * base[state]["monthly_labor_cost_rub"])
        assert raised[state]["cycle_minutes"] == base[state]["cycle_minutes"]


def test_p06_negative_time(p1):
    p1["steps"][0]["processing_min"] = -1
    assert "processing_min" in rejected(p1)


def test_p07_unknown_link(p1):
    p1["steps"][0]["next_steps"] = ["nope"]
    assert "nope" in rejected(p1)


@pytest.mark.parametrize("name,key", [("P002", "P002_as_is"), ("P003", "P003_as_is")])
def test_p08_other_processes(name, key):
    process = load(f"{name}.json")
    assert_metrics(run(process, scenario(process))["as_is"], key)


def test_p09_optimized_process_needs_no_change():
    analysis = client.post("/api/process", json=load("P003.json")).json()["analysis"]
    assert all(item["verdict"] == "keep" for item in analysis["steps"])
    assert "не менять" in analysis["conclusion"]


def test_p10_manual_only(p1):
    assert "вручную" in rejected(p1, scenario(p1, change("s4", "llm_assistant")))
    assert "вручную" in rejected(
        p1, scenario(p1, change("s4", processing_factor=0.5, processing_assumption="x"))
    )
    run(p1, scenario(p1, change("s4", waiting_min=30, waiting_assumption="новый регламент")))
    analysis = client.post("/api/process", json=p1).json()["analysis"]["steps"]
    for step, item in zip(p1["steps"], analysis):
        if step["automation_policy"] == "manual_only":
            assert item["technology"] in ("manual", "none")


def test_p11_value_and_factor_together(p1):
    both = change(processing_min=3, processing_factor=0.5, processing_assumption="x")
    assert "не оба" in rejected(p1, scenario(p1, both))


def test_p12_factor_applies_to_original(p1):
    to_be = scenario(p1, change("s2", processing_factor=0.5, processing_assumption="x"))
    assert run(p1, to_be)["steps"][1]["processing_min"] == 9
    assert run(p1, to_be)["steps"][1]["processing_min"] == 9


def test_p13_bad_references(p1):
    assert "неизвестный" in rejected(p1, scenario(p1, change("s99")))
    assert "дважды" in rejected(p1, scenario(p1, change(), change()))
    assert "P999" in rejected(p1, {**scenario(p1), "process_id": "P999"})


def test_p14_human_review_needs_control(p1):
    assert "human_control" in rejected(p1, scenario(p1, change("s2", "llm_assistant")))
    run(p1, scenario(p1, change("s2", "llm_assistant", human_control="Специалист подтверждает")))


def test_p15_waiting_needs_own_assumption(p1):
    only_processing = change(waiting_min=1, processing_min=3, processing_assumption="x")
    assert "ожидания" in rejected(p1, scenario(p1, only_processing))


def test_p16_reset_restores_as_is(p1, s1):
    run(p1, s1)
    result = run(p1, scenario(p1))
    assert result["as_is"] == result["to_be"]


def test_every_recommendation_passes_scenario_rules():
    """Принятая рекомендация не должна нарушать ограничения ни на одном примере."""
    for name in ("P001", "P002", "P003"):
        process = load(f"{name}.json")
        analysis = client.post("/api/process", json=process).json()["analysis"]["steps"]
        overrides = []
        for item in analysis:
            override = change(item["step_id"], item["technology"])
            if item["human_control"]:
                override["human_control"] = item["human_control"]
            overrides.append(override)
        run(process, scenario(process, *overrides))


def test_analysis_depends_on_data_not_on_ids(p1):
    renamed = {**p1, "process_id": "NEW", "name": "Новый процесс"}
    first = client.post("/api/process", json=p1).json()["analysis"]
    second = client.post("/api/process", json=renamed).json()["analysis"]
    assert first == second


@pytest.mark.parametrize("name,flagged", [
    ("P001", {"s2", "s3", "s4", "s5"}),
    ("P002", {"s1", "s2", "s3", "s4"}),
    ("P003", set()),
])
def test_signals_come_from_bottlenecks(name, flagged):
    process = load(f"{name}.json")
    analysis = client.post("/api/process", json=process).json()["analysis"]
    found = analyze_bottlenecks(process)
    assert {item["step_id"] for item in analysis["steps"] if item["signals"]} == flagged
    assert {finding["step_id"] for finding in found["findings"]} == flagged
    assert analysis["thresholds"] == found["thresholds"]


def test_cycle_and_duplicates_are_explained(p1):
    looped = copy.deepcopy(p1)
    looped["steps"][-1]["next_steps"] = ["s1"]
    assert "цикл" in rejected(looped)
    p1["steps"][1]["step_id"] = "s1"
    assert "повторяются" in rejected(p1)


@pytest.mark.parametrize("raw", ["{", '{"monthly_volume": NaN}', "[]", "null"])
def test_garbage_input(raw):
    response = client.post("/api/process", content=raw, headers={"content-type": "application/json"})
    assert response.status_code == 422


def test_huge_numbers_are_rejected(p1):
    p1["monthly_volume"] = 10**400
    assert "большое" in rejected(p1)


def test_zero_times_give_undefined_percent(p1):
    for step in p1["steps"]:
        step["processing_min"] = step["waiting_min"] = 0
    delta = run(p1, scenario(p1))["delta"]
    assert delta["active_reduction_percent"] is None
    assert delta["cycle_reduction_percent"] is None


def test_report_marks_hypotheses(p1, s1):
    text = client.post("/api/report", json={"process": p1, "scenario": s1}).text
    assert "не ROI" in text and "гипотезы" in text and "```mermaid" in text


def test_large_finite_volume_is_valid(p1):
    p1["monthly_volume"] = 10**12 + 1
    assert client.post("/api/process", json=p1).status_code == 200
    assert run(p1, scenario(p1))["context"]["monthly_volume"] == 10**12 + 1


def test_overflow_in_derived_value(p1):
    p1["steps"][0]["processing_min"] = 1e307
    assert "конечным" in rejected(p1)


def test_required_and_invalid_fields_reported_together(p1):
    del p1["steps"][0]["role"]
    del p1["steps"][0]["step_id"]
    p1["steps"][1]["error_rate"] = 2
    detail = rejected(p1)
    assert all(field in detail for field in ("step_id", "role", "error_rate"))
    assert detail.count("отсутствуют обязательные поля") == 1


@pytest.mark.parametrize("route", ["/api/process", "/api/evaluate", "/api/report"])
def test_raw_json_keeps_duplicate_keys_and_invalid_utf8_out(route):
    headers = {"content-type": "application/json"}
    for body, detail in [(b'{"x":{"n":1,"n":2}}', "повторяется"), (b'{"name":"\xff"}', "UTF-8")]:
        response = client.post(route, content=body, headers=headers)
        assert response.status_code == 422
        assert detail in response.json()["detail"]
