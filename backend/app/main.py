"""HUMANITY 2046 backend — exhibition data and the Mnémo guide.

Run from backend/:  .venv/Scripts/python -m uvicorn app.main:app --port 8000 --reload
"""

from __future__ import annotations

import logging
import os
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

load_dotenv(Path(__file__).resolve().parents[1] / ".env")
logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")

from .data import THEMES, Collection  # noqa: E402
from .llm import make_provider  # noqa: E402
from .mnemo import TOOLS, ChatRequest, ChatResponse, ExplainRequest, Mnemo  # noqa: E402
from .retrieval import Retriever  # noqa: E402

collection = Collection()
retriever = Retriever(collection, use_chroma=os.getenv("DISABLE_CHROMA", "") != "1")
provider = make_provider()
mnemo = Mnemo(collection, retriever, provider)

app = FastAPI(title="HUMANITY 2046 API", version="0.5.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(","),
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health() -> dict:
    return {
        "status": "ok",
        "records": len(collection.public()),
        "withheld": list(collection.withheld),
        "retrieval": retriever.mode,
        "retrieval_error": retriever.chroma.error if retriever.chroma else None,
        "llm": {"provider": provider.name, "model": provider.model} if provider else None,
        "tools": list(TOOLS),
    }


@app.get("/api/exhibits")
def exhibits(theme: str | None = Query(None), year: int | None = Query(None)) -> list[dict]:
    if theme is not None and theme not in THEMES:
        raise HTTPException(400, f"Unknown theme. Use one of: {', '.join(THEMES)}")
    return [e.public() for e in collection.query(theme=theme, year=year)]


@app.get("/api/exhibits/{exhibit_id}")
def exhibit(exhibit_id: str) -> dict:
    e = collection.get(exhibit_id)
    if not e:
        raise HTTPException(404, "No public exhibition with this id")
    return e.public()


@app.get("/api/people")
def people() -> list[dict]:
    return sorted(collection.people().values(), key=lambda p: p["name"].lower())


@app.post("/api/mnemo/chat", response_model=ChatResponse)
def mnemo_chat(req: ChatRequest) -> ChatResponse:
    return mnemo.chat(req)


@app.post("/api/mnemo/explain", response_model=ChatResponse)
def mnemo_explain(req: ExplainRequest) -> ChatResponse:
    return mnemo.explain(req)
