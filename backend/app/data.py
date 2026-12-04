"""Exhibition records: loading, normalisation and lookup.

Mirrors frontend/src/data/DataService.ts so that the guide and the 3D museum always agree on what
exists, how it is labelled, and what is withheld.
"""

from __future__ import annotations

import json
import re
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parents[2] / "data"

THEMES = {
    "health": "Health & Medicine",
    "ai": "Artificial Intelligence",
    "energy": "Energy & Climate",
    "digital": "Digital World",
    "space": "Space & Exploration",
    "humanity": "Humanity & Society",
}
FIRST_YEAR, LAST_YEAR, LAST_HISTORICAL_YEAR = 2006, 2046, 2026


def slugify(text: str) -> str:
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


@dataclass
class Exhibit:
    id: str
    title: str
    theme: str
    year: int
    status: str  # historical | future_scenario | fiction
    type: str
    description: str
    impact: str
    people: list[str]
    source_name: str | None
    source_url: str | None
    validation: str  # approved | review_required | fiction
    confidence_note: str
    basis: list[str] = field(default_factory=list)
    related: list[str] = field(default_factory=list)

    @property
    def label(self) -> str:
        if self.status == "fiction":
            return "FICTIONAL INNOVATION"
        if self.status == "future_scenario":
            return "FUTURE SCENARIO"
        return "VERIFIED HISTORY" if self.validation == "approved" else "HISTORY · PENDING CURATOR REVIEW"

    @property
    def fictional(self) -> bool:
        return self.status != "historical"

    def public(self) -> dict:
        return {
            "id": self.id,
            "title": self.title,
            "theme": self.theme,
            "year": self.year,
            "status": self.status,
            "label": self.label,
            "type": self.type,
            "description": self.description,
            "impact": self.impact,
            "people": self.people,
            "source": {"name": self.source_name, "url": self.source_url} if self.source_url and not self.fictional else None,
            "validation": self.validation,
            "basis": self.basis,
            "related": self.related,
        }

    def as_context(self) -> str:
        """Compact, citation-ready text for the language model."""
        lines = [
            f"[{self.id}] {self.title}",
            f"year: {self.year} | world: {THEMES[self.theme]} | label: {self.label}",
            f"description: {self.description}",
            f"impact: {self.impact}",
        ]
        if self.people:
            lines.append(f"people/organisations: {'; '.join(self.people)}")
        if self.fictional:
            lines.append("source: none (imagined scenario" + (f", extrapolated from {', '.join(self.basis)}" if self.basis else "") + ")")
        elif self.source_url:
            lines.append(f"source: {self.source_name} — {self.source_url}")
        if self.confidence_note and self.confidence_note != "source-linked":
            lines.append(f"curator note: {self.confidence_note}")
        return "\n".join(lines)

    def search_text(self) -> str:
        return " ".join(
            [self.title, self.title, self.title, " ".join(self.people) * 2, self.description, self.impact, self.type.replace("_", " "), str(self.year), THEMES[self.theme]]
        )


class Collection:
    def __init__(self, data_dir: Path = DATA_DIR) -> None:
        self.data_dir = data_dir
        self.by_id: dict[str, Exhibit] = {}
        self.withheld: dict[str, str] = {}
        self.load()

    def load(self) -> None:
        relations = json.loads((self.data_dir / "relations.json").read_text(encoding="utf-8"))
        self.withheld = dict(relations.get("withheld", {}))
        records: list[Exhibit] = []
        for fname in ("humanity2046_dataset_v1.json", "future_scenarios.json"):
            path = self.data_dir / fname
            if not path.exists():
                continue
            for r in json.loads(path.read_text(encoding="utf-8"))["records"]:
                e = self._normalise(r)
                if e:
                    records.append(e)
        approved = self.data_dir / "approved"
        if approved.exists():
            for path in sorted(approved.glob("*.json")):
                e = self._normalise(json.loads(path.read_text(encoding="utf-8")))
                if e:
                    records.append(e)
        self.by_id = {e.id: e for e in records}
        for g in relations.get("related_groups", []):
            for i in g["ids"]:
                if i in self.by_id:
                    self.by_id[i].related += [o for o in g["ids"] if o != i and o not in self.by_id[i].related]
        for e in records:
            for b in e.basis:
                if b not in e.related:
                    e.related.append(b)
                if b in self.by_id and e.id not in self.by_id[b].related:
                    self.by_id[b].related.append(e.id)

    @staticmethod
    def _normalise(r: dict) -> Exhibit | None:
        theme, status, year = r.get("theme"), r.get("status"), r.get("year")
        if theme not in THEMES or status not in ("historical", "future_scenario", "fiction") or not isinstance(year, int):
            return None
        if status == "historical" and year > LAST_HISTORICAL_YEAR:
            return None  # the future can never be presented as history
        src = r.get("source") or {}
        return Exhibit(
            id=r["id"],
            title=r["title"],
            theme=theme,
            year=year,
            status=status,
            type=r.get("type", ""),
            description=r.get("description", ""),
            impact=r.get("impact", ""),
            people=list(r.get("people_or_organizations") or []),
            source_name=src.get("name"),
            source_url=src.get("url"),
            validation="fiction" if status != "historical" else ("approved" if r.get("validation_status") == "approved" else "review_required"),
            confidence_note=r.get("confidence_note", ""),
            basis=list(r.get("basis") or []),
        )

    # ------------------------------------------------------------------ queries
    def public(self) -> list[Exhibit]:
        return sorted((e for i, e in self.by_id.items() if i not in self.withheld), key=lambda e: (e.year, e.id))

    def get(self, exhibit_id: str) -> Exhibit | None:
        return None if exhibit_id in self.withheld else self.by_id.get(exhibit_id)

    def query(self, theme: str | None = None, year: int | None = None) -> list[Exhibit]:
        return [e for e in self.public() if (theme is None or e.theme == theme) and (year is None or e.year == year)]

    def people(self) -> dict[str, dict]:
        """People and organisations index: slug → {name, exhibits}. Generic collective entries are skipped."""
        out: dict[str, dict] = {}
        for e in self.public():
            for name in e.people:
                if name.lower().startswith(("imagined", "fictional")):
                    continue
                pid = slugify(name)
                out.setdefault(pid, {"id": pid, "name": name, "exhibits": []})["exhibits"].append(e.id)
        return out
