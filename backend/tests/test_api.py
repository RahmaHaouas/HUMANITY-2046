"""Backend tests. Run from backend/:  .venv/Scripts/python tests/test_api.py   (or with pytest)

A fake language model is used, so no API key or network is needed.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ["DISABLE_CHROMA"] = "1"
os.environ["LLM_PROVIDER"] = "none"

from fastapi.testclient import TestClient  # noqa: E402

from app import main  # noqa: E402
from app.llm import Provider  # noqa: E402
from app.mnemo import Mnemo, validate_action  # noqa: E402

client = TestClient(main.app)


def chat(message: str, **ctx) -> dict:
    r = client.post("/api/mnemo/chat", json={"message": message, "context": ctx})
    assert r.status_code == 200, r.text
    return r.json()


# ------------------------------------------------------------------ data
def test_health_and_counts():
    h = client.get("/api/health").json()
    assert h["records"] == 89  # 60 seed − 1 withheld + 30 future
    assert h["withheld"] == ["AI-010"]
    assert h["llm"] is None


def test_filter_by_theme_and_year():
    rows = client.get("/api/exhibits", params={"theme": "ai", "year": 2012}).json()
    assert [r["id"] for r in rows] == ["AI-002"]
    assert client.get("/api/exhibits", params={"theme": "nope"}).status_code == 400
    assert client.get("/api/exhibits/AI-010").status_code == 404


def test_labels_never_mix_history_and_fiction():
    for r in client.get("/api/exhibits").json():
        if r["year"] > 2026:
            assert r["status"] != "historical" and r["source"] is None
            assert r["label"] in ("FUTURE SCENARIO", "FICTIONAL INNOVATION")
        else:
            assert r["label"] == "HISTORY · PENDING CURATOR REVIEW"


# ------------------------------------------------------------------ retrieval-only answers
def test_retrieval_answer_cites_the_record():
    a = chat("Who discovered CRISPR?")
    assert a["mode"] == "retrieval"
    # Both CRISPR records are relevant (2012 discovery, 2023 first therapy); the discovery must be cited.
    assert "HEA-002" in [s["id"] for s in a["sources"]]
    assert "CRISPR" in a["reply"]


def test_unknown_topic_is_not_invented():
    a = chat("What is the best pizza topping?")
    assert a["sources"] == [] and a["uncertain"] is True


def test_year_question_lists_that_year_and_offers_travel():
    a = chat("What happened in 2016?", location="ai")
    assert any(s["id"] == "AI-003" for s in a["sources"])
    assert a["actions"][0] == {"tool": "change_year", "args": {"year": 2016}}


def test_future_answer_says_imagined():
    a = chat("Tell me about the circular grid", location="energy")
    assert a["sources"][0]["id"] == "FUT-ENE-005"
    assert "imagined" in a["reply"].lower()
    assert a["sources"][0]["url"] is None


def test_french_reply():
    a = chat("Que s'est-il passé en 2019 ?", language="fr")
    assert a["reply"].startswith("En 2019")


def test_explain_endpoint():
    r = client.post("/api/mnemo/explain", json={"exhibition_id": "SPA-004"}).json()
    assert "black hole" in r["reply"].lower() and r["sources"][0]["id"] == "SPA-004"


# ------------------------------------------------------------------ tool validation
def test_action_validation():
    c = main.collection
    assert validate_action({"tool": "change_year", "args": {"year": 2031}}, c)
    assert not validate_action({"tool": "change_year", "args": {"year": 1999}}, c)
    assert not validate_action({"tool": "change_theme", "args": {"theme_id": "sports"}}, c)
    assert not validate_action({"tool": "delete_museum", "args": {}}, c)
    assert not validate_action({"tool": "show_exhibition", "args": {"exhibition_id": "AI-010"}}, c)  # withheld
    assert validate_action({"tool": "show_scientist", "args": {"person_id": "jennifer-doudna"}}, c)
    assert not validate_action("change_year", c)


# ------------------------------------------------------------------ LLM path with a fake model
class FakeLLM(Provider):
    name = "fake"
    model = "fake-1"

    def __init__(self, out: dict):
        self.out = out
        self.last_user = ""

    def complete_json(self, system: str, user: str) -> dict:
        assert "Answer only from RECORDS" in system
        self.last_user = user
        return self.out


def test_llm_output_is_sanitised():
    fake = FakeLLM(
        {
            "reply": "AlexNet won ImageNet 2012.",
            "cited_ids": ["AI-002", "MADE-UP-1"],
            "actions": [{"tool": "change_year", "args": {"year": 2012}}, {"tool": "rm_rf", "args": {}}],
            "uncertain": False,
        }
    )
    m = Mnemo(main.collection, main.retriever, fake)
    from app.mnemo import ChatRequest

    r = m.chat(ChatRequest(message="Tell me about AlexNet", context={"location": "ai", "year": 2012}))
    assert r.mode == "llm"
    assert [s.id for s in r.sources] == ["AI-002"]  # invented id dropped
    assert [a.tool for a in r.actions] == ["change_year"]  # unknown tool dropped
    assert "[AI-002]" in fake.last_user  # the record was given as evidence


def test_llm_failure_falls_back_to_records():
    class Broken(Provider):
        name = "broken"

        def complete_json(self, system, user):
            raise RuntimeError("network down")

    from app.mnemo import ChatRequest

    r = Mnemo(main.collection, main.retriever, Broken()).chat(ChatRequest(message="Kepler exoplanets"))
    assert r.mode == "retrieval" and r.sources[0].id == "SPA-002"


def test_open_exhibit_does_not_hijack_unrelated_questions():
    ctx = {"year": 2012, "location": "health", "exhibit_id": "HEA-002", "language": "en"}
    off = chat("What is the recipe for pancakes?", **ctx)
    assert off["sources"] == [] and off["uncertain"], off
    on = chat("Who worked on this?", **ctx)
    assert on["sources"] and on["sources"][0]["id"] == "HEA-002", on


if __name__ == "__main__":
    failed = 0
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            try:
                fn()
                print(f"PASS  {name}")
            except Exception as exc:  # noqa: BLE001
                failed += 1
                print(f"FAIL  {name}: {exc!r}")
    print(f"\n{'all passed' if not failed else f'{failed} failed'}")
    sys.exit(1 if failed else 0)
