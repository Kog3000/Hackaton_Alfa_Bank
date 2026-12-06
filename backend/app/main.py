"""HTTP API. Сервер не хранит состояние: процесс и сценарий приходят в каждом запросе."""

import json
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles

from .analysis import POLICIES, TECHNOLOGIES, analyze
from .calculator import evaluate
from .graph import edges, to_mermaid
from .report import build_report
from .validation import InputError, validate_process, validate_scenario

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
DIST = ROOT.parent / "frontend" / "dist"
EXAMPLES = ("P001", "P002", "P003")

app = FastAPI(title="AI Process Architect")
app.add_middleware(GZipMiddleware, minimum_size=1024)


@app.exception_handler(InputError)
def input_error(_: Request, error: InputError):
    return JSONResponse({"detail": str(error)}, status_code=422)


@app.exception_handler(RequestValidationError)
def bad_request(_: Request, __: RequestValidationError):
    return JSONResponse({"detail": "Некорректный JSON в запросе."}, status_code=422)


def _unique_keys(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise InputError(f"Ключ «{key}» повторяется в одном объекте.")
        result[key] = value
    return result


async def _json_body(request: Request):
    media_type = request.headers.get("content-type", "").partition(";")[0].strip().lower()
    if media_type and media_type != "application/json" and not media_type.endswith("+json"):
        raise InputError("Ожидается запрос в формате JSON.")
    raw = await request.body()
    try:
        return json.loads(raw.decode("utf-8-sig"), object_pairs_hook=_unique_keys)
    except UnicodeDecodeError as error:
        raise InputError("Тело запроса должно быть в кодировке UTF-8.") from error
    except InputError:
        raise
    except ValueError as error:
        raise InputError(f"Некорректный JSON: {error}") from error


JSON_BODY_DOCS = {"requestBody": {"required": True, "content": {"application/json": {"schema": {}}}}}


def _read(name):
    return json.loads((DATA / name).read_text("utf-8-sig"))


def _checked_pair(body):
    if not isinstance(body, dict) or "process" not in body or "scenario" not in body:
        raise InputError("Ожидаются поля process и scenario.")
    process, scenario = body["process"], body["scenario"]
    validate_process(process)
    validate_scenario(process, scenario)
    return process, scenario


@app.get("/api/meta")
def meta():
    return {"technologies": TECHNOLOGIES, "policies": POLICIES}


@app.get("/api/examples")
def examples():
    return [{"id": key, "name": _read(f"{key}.json")["name"]} for key in EXAMPLES]


@app.get("/api/examples/{example_id}")
def example(example_id: str):
    if example_id not in EXAMPLES:
        raise HTTPException(404, "Пример не найден.")
    scenario = _read("scenario_P001_to_be.json") if example_id == "P001" else None
    return {"process": _read(f"{example_id}.json"), "scenario": scenario}


def _describe_process(process):
    validate_process(process)
    return {"process": process, "edges": edges(process), "analysis": analyze(process)}


def _evaluate(process, scenario):
    result = evaluate(process, scenario)
    result["mermaid"] = to_mermaid(process, result["steps"])
    return result


@app.get("/api/startup")
def startup():
    initial = example(EXAMPLES[0])
    process = initial["process"]
    return {
        "meta": meta(),
        "examples": examples(),
        "example_id": EXAMPLES[0],
        "loaded": _describe_process(process),
        "result": _evaluate(process, {"step_overrides": []}),
        "teaching": initial["scenario"],
    }


@app.post("/api/process", openapi_extra=JSON_BODY_DOCS)
def load_process(process: Any = Depends(_json_body)):
    return _describe_process(process)


@app.post("/api/evaluate", openapi_extra=JSON_BODY_DOCS)
def evaluate_scenario(body: Any = Depends(_json_body)):
    process, scenario = _checked_pair(body)
    return _evaluate(process, scenario)


@app.post("/api/report", response_class=PlainTextResponse, openapi_extra=JSON_BODY_DOCS)
def report(body: Any = Depends(_json_body)):
    process, scenario = _checked_pair(body)
    return PlainTextResponse(build_report(process, scenario), media_type="text/markdown; charset=utf-8")


if DIST.is_dir():
    app.mount("/", StaticFiles(directory=DIST, html=True), name="frontend")
