"""Образец, который скачивают из интерфейса, должен загружаться без ошибок."""

import json
from pathlib import Path

from app.validation import validate_process

SAMPLE = Path(__file__).resolve().parents[2] / "frontend" / "public" / "sample-process.json"


def test_sample_process_is_valid():
    validate_process(json.loads(SAMPLE.read_text(encoding="utf-8")))
