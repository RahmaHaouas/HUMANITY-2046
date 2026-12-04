"""Retrieval over the museum's records.

Two retrievers, fused with reciprocal-rank fusion:
* BM25 (pure Python, always available, exact on names, years and acronyms such as "CRISPR");
* ChromaDB with its default sentence-embedding model (semantic matches such as "gene scissors" → CRISPR).

ChromaDB needs to download a small embedding model the first time. It is started in a background
thread; until it is ready, or if it cannot start (offline machine), BM25 alone is used and /api/health
says so.
"""

from __future__ import annotations

import logging
import math
import re
import threading
import unicodedata
from collections import Counter
from dataclasses import dataclass

from .data import Collection, Exhibit

log = logging.getLogger("humanity2046.retrieval")

STOPWORDS = set(
    """a an the of and or to in on at for by with from is are was were be been it its this that these those what which who whom
    how when where why do does did can could would should will about tell me us please show explain give more than into
    le la les un une des du de et ou en au aux pour par avec dans sur est sont etait qui que quoi quel quelle quels quelles
    comment quand ou pourquoi moi nous peux peut dis montre explique plus ce cet cette ces il elle ils elles""".split()
)


def tokenize(text: str) -> list[str]:
    text = unicodedata.normalize("NFKD", text.lower()).encode("ascii", "ignore").decode()
    return [t for t in re.findall(r"[a-z0-9]+", text) if t not in STOPWORDS and (len(t) > 1 or t.isdigit())]


@dataclass
class Hit:
    exhibit: Exhibit
    score: float


class BM25:
    def __init__(self, docs: list[Exhibit], k1: float = 1.4, b: float = 0.7) -> None:
        self.docs = docs
        self.k1, self.b = k1, b
        self.tfs = [Counter(tokenize(d.search_text())) for d in docs]
        self.lens = [sum(tf.values()) for tf in self.tfs]
        self.avg = sum(self.lens) / max(1, len(self.lens))
        df: Counter[str] = Counter()
        for tf in self.tfs:
            df.update(tf.keys())
        n = len(docs)
        self.idf = {t: math.log(1 + (n - f + 0.5) / (f + 0.5)) for t, f in df.items()}

    def search(self, query: str, k: int = 8) -> list[Hit]:
        q = tokenize(query)
        scores = []
        for i, tf in enumerate(self.tfs):
            s = 0.0
            for t in q:
                if t in tf:
                    f = tf[t]
                    s += self.idf[t] * f * (self.k1 + 1) / (f + self.k1 * (1 - self.b + self.b * self.lens[i] / self.avg))
            if s > 0:
                scores.append(Hit(self.docs[i], s))
        return sorted(scores, key=lambda h: -h.score)[:k]


class ChromaIndex:
    """In-memory Chroma collection, built in a background thread."""

    def __init__(self, docs: list[Exhibit]) -> None:
        self.ready = False
        self.error: str | None = None
        self._col = None
        self._docs = {d.id: d for d in docs}
        threading.Thread(target=self._build, args=(docs,), daemon=True).start()

    def _build(self, docs: list[Exhibit]) -> None:
        try:
            import chromadb

            client = chromadb.EphemeralClient()
            col = client.get_or_create_collection("exhibits", metadata={"hnsw:space": "cosine"})
            col.add(
                ids=[d.id for d in docs],
                documents=[f"{d.title}. {d.description} {d.impact} People: {', '.join(d.people)}" for d in docs],
                metadatas=[{"theme": d.theme, "year": d.year, "status": d.status} for d in docs],
            )
            self._col = col
            self.ready = True
            log.info("ChromaDB index ready (%d records)", len(docs))
        except Exception as exc:  # offline, missing model, platform issue: BM25 still works
            self.error = f"{type(exc).__name__}: {exc}"[:300]
            log.warning("ChromaDB unavailable, using BM25 only: %s", self.error)

    def search(self, query: str, k: int = 8) -> list[Hit]:
        if not self.ready or self._col is None:
            return []
        res = self._col.query(query_texts=[query], n_results=min(k, len(self._docs)))
        hits = []
        for i, dist in zip(res["ids"][0], res["distances"][0]):
            if i in self._docs:
                hits.append(Hit(self._docs[i], 1 - dist))
        return hits


class Retriever:
    def __init__(self, collection: Collection, use_chroma: bool = True) -> None:
        self.collection = collection
        docs = collection.public()
        self.bm25 = BM25(docs)
        self.chroma = ChromaIndex(docs) if use_chroma else None

    @property
    def mode(self) -> str:
        if self.chroma and self.chroma.ready:
            return "hybrid (BM25 + ChromaDB embeddings)"
        if self.chroma and not self.chroma.error:
            return "BM25 (ChromaDB index still loading)"
        return "BM25"

    def search(self, query: str, k: int = 5, theme: str | None = None, year: int | None = None) -> list[Hit]:
        """Fused ranking with a gentle boost for the visitor's current world and year."""
        lexical = self.bm25.search(query, 12)
        # Only trust semantic matches that are reasonably close.
        semantic = [h for h in (self.chroma.search(query, 12) if self.chroma else []) if h.score >= 0.3]
        fused: dict[str, float] = {}
        best_lex = lexical[0].score if lexical else 0
        for rank, h in enumerate(lexical):
            fused[h.exhibit.id] = fused.get(h.exhibit.id, 0) + 1 / (50 + rank)
        for rank, h in enumerate(semantic):
            fused[h.exhibit.id] = fused.get(h.exhibit.id, 0) + 1 / (50 + rank)
        hits = []
        for eid, s in fused.items():
            e = self.collection.get(eid)
            if not e:
                continue
            if theme and e.theme == theme:
                s *= 1.15
            if year and e.year == year:
                s *= 1.25
            hits.append(Hit(e, s))
        hits.sort(key=lambda h: -h.score)
        # Weak lexical-only evidence is not evidence: avoid answering "tell me about pizza" with a random record.
        if not semantic and best_lex < 1.2:
            return []
        return hits[:k]
