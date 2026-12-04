"""Mnémo, the museum's guide: retrieval-augmented answers and validated museum actions."""

from __future__ import annotations

import logging
import re
from typing import Any, Literal

from pydantic import BaseModel, Field

from .data import FIRST_YEAR, LAST_YEAR, THEMES, Collection, Exhibit
from .llm import Provider
from .retrieval import Retriever

log = logging.getLogger("humanity2046.mnemo")

ROOMS = ["hall", *THEMES.keys()]

TOOLS: dict[str, str] = {
    "change_theme": "args {theme_id}: one of " + ", ".join(THEMES) + " — enter that world",
    "change_year": f"args {{year}}: integer {FIRST_YEAR}-{LAST_YEAR} — travel to that year",
    "show_exhibition": "args {exhibition_id}: an id from RECORDS — open its exhibition panel",
    "explain_exhibition": "args {exhibition_id}: an id from RECORDS — open it and explain it",
    "show_scientist": "args {person_id}: a person id from PEOPLE — show their exhibitions",
    "open_timeline": "no args — focus the timeline",
    "navigate_to_room": "args {room_id}: one of " + ", ".join(ROOMS),
    "start_quiz": "no args — ask the visitor a question about the current world",
    "show_next_exhibition": "no args — open the next exhibition in the current world",
    "mute_voice": "no args — stop speaking aloud (subtitles stay)",
    "resume_voice": "no args — speak aloud again",
}


# ---------------------------------------------------------------------- API models
class Turn(BaseModel):
    role: Literal["visitor", "mnemo"]
    text: str = Field(max_length=2000)


class ChatContext(BaseModel):
    year: int = FIRST_YEAR
    location: str = "hall"
    exhibit_id: str | None = None
    language: Literal["en", "fr"] = "en"


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=1000)
    context: ChatContext = ChatContext()
    history: list[Turn] = Field(default_factory=list, max_length=12)


class Action(BaseModel):
    tool: str
    args: dict[str, Any] = Field(default_factory=dict)


class Source(BaseModel):
    id: str
    title: str
    year: int
    label: str
    url: str | None = None


class ChatResponse(BaseModel):
    reply: str
    actions: list[Action] = Field(default_factory=list)
    sources: list[Source] = Field(default_factory=list)
    mode: Literal["llm", "retrieval"]
    uncertain: bool = False


class ExplainRequest(BaseModel):
    exhibition_id: str
    language: Literal["en", "fr"] = "en"


# ---------------------------------------------------------------------- validation
def validate_action(a: dict, collection: Collection) -> Action | None:
    """Accept only known tools with well-formed arguments that reference existing things."""
    if not isinstance(a, dict):
        return None
    tool = a.get("tool")
    args = a.get("args") or {}
    if tool not in TOOLS or not isinstance(args, dict):
        return None
    if tool == "change_theme":
        t = args.get("theme_id")
        return Action(tool=tool, args={"theme_id": t}) if t in THEMES else None
    if tool == "change_year":
        try:
            y = int(args.get("year"))
        except (TypeError, ValueError):
            return None
        return Action(tool=tool, args={"year": y}) if FIRST_YEAR <= y <= LAST_YEAR else None
    if tool in ("show_exhibition", "explain_exhibition"):
        i = args.get("exhibition_id")
        return Action(tool=tool, args={"exhibition_id": i}) if isinstance(i, str) and collection.get(i) else None
    if tool == "show_scientist":
        p = args.get("person_id")
        return Action(tool=tool, args={"person_id": p}) if isinstance(p, str) and p in collection.people() else None
    if tool == "navigate_to_room":
        r = args.get("room_id")
        return Action(tool=tool, args={"room_id": r}) if r in ROOMS else None
    return Action(tool=tool, args={})


def source_of(e: Exhibit) -> Source:
    return Source(id=e.id, title=e.title, year=e.year, label=e.label, url=None if e.fictional else e.source_url)


# ---------------------------------------------------------------------- composition without an LLM
T = {
    "en": {
        "none": "I could not find this in the museum's records, so I will not guess. Ask me about an exhibition, a year or one of the six worlds.",
        "imagined": "This is an imagined scenario written for the museum, not something that has happened.",
        "pending": "This record is still awaiting curator review.",
        "impact": "Impact",
        "source": "Source",
        "also": "Also in the collection",
        "year_list": "In {year}{scope}, the museum holds: {items}.",
        "year_none": "The museum has no exhibition for {year}{scope} yet.",
    },
    "fr": {
        "none": "Je ne trouve pas cela dans les archives du musée, donc je ne vais pas inventer. Interrogez-moi sur une exposition, une année ou l'un des six mondes.",
        "imagined": "Il s'agit d'un scénario imaginé pour le musée, pas d'un événement réel.",
        "pending": "Cette fiche attend encore la validation d'un conservateur.",
        "impact": "Impact",
        "source": "Source",
        "also": "Aussi dans la collection",
        "year_list": "En {year}{scope}, le musée présente : {items}.",
        "year_none": "Le musée n'a pas encore d'exposition pour {year}{scope}.",
    },
}


def describe(e: Exhibit, lang: str) -> str:
    t = T[lang]
    parts = [f"{e.title} ({e.year}). {e.description}", f"{t['impact']}: {e.impact}"]
    if e.fictional:
        parts.insert(0, t["imagined"])
    else:
        if e.source_name:
            parts.append(f"{t['source']}: {e.source_name}.")
        if e.validation != "approved":
            parts.append(t["pending"])
    return " ".join(parts)


YEAR_RE = re.compile(r"\b(20[0-4]\d)\b")


def years_in(text: str) -> list[int]:
    return [int(y) for y in YEAR_RE.findall(text) if FIRST_YEAR <= int(y) <= LAST_YEAR]


# Words that point at the thing in front of the visitor ("who invented this?", "c'est quoi, ça ?").
DEICTIC_RE = re.compile(r"\b(this|that|it|here|ceci|cela|[çc]a|cette|celle-ci|celui-ci|ici)\b", re.IGNORECASE)


def is_deictic(text: str) -> bool:
    return bool(DEICTIC_RE.search(text))


class Mnemo:
    def __init__(self, collection: Collection, retriever: Retriever, provider: Provider | None) -> None:
        self.collection = collection
        self.retriever = retriever
        self.provider = provider

    # ------------------------------------------------------------------ retrieval
    def gather(self, req: ChatRequest) -> list[Exhibit]:
        ctx = req.context
        theme = ctx.location if ctx.location in THEMES else None
        hits = [h.exhibit for h in self.retriever.search(req.message, k=5, theme=theme, year=ctx.year)]
        # "What happened in 2012?" → the records of that year are the evidence.
        for y in years_in(req.message):
            for e in self.collection.query(theme=theme, year=y) or self.collection.query(year=y):
                if e not in hits:
                    hits.insert(0, e)
        # Deictic questions ("who invented this?") refer to the exhibit in front of the visitor.
        # Only when the question points at it: an open exhibition must not hijack unrelated questions.
        current = self.collection.get(ctx.exhibit_id) if ctx.exhibit_id else None
        if current and current not in hits and is_deictic(req.message):
            hits.insert(0, current)
        return hits[:8]

    # ------------------------------------------------------------------ answers
    def chat(self, req: ChatRequest) -> ChatResponse:
        records = self.gather(req)
        if self.provider:
            try:
                return self._llm_answer(req, records)
            except Exception as exc:
                log.warning("LLM answer failed, falling back to retrieval: %s", exc)
        return self._retrieval_answer(req, records)

    def explain(self, req: ExplainRequest) -> ChatResponse:
        e = self.collection.get(req.exhibition_id)
        if not e:
            return ChatResponse(reply=T[req.language]["none"], mode="retrieval", uncertain=True)
        question = (
            f"Explain the exhibition {e.id} to a museum visitor: what it is, why it matters, who was involved."
            if req.language == "en"
            else f"Explique l'exposition {e.id} à un visiteur : ce que c'est, pourquoi c'est important, qui y a participé."
        )
        chat_req = ChatRequest(message=question, context=ChatContext(year=e.year, location=e.theme, exhibit_id=e.id, language=req.language))
        related = [r for r in (self.collection.get(i) for i in e.related) if r][:3]
        if self.provider:
            try:
                return self._llm_answer(chat_req, [e, *related])
            except Exception as exc:
                log.warning("LLM explanation failed, falling back: %s", exc)
        return ChatResponse(reply=describe(e, req.language), sources=[source_of(e)], mode="retrieval")

    def _retrieval_answer(self, req: ChatRequest, records: list[Exhibit]) -> ChatResponse:
        lang = req.context.language
        t = T[lang]
        ys = years_in(req.message)
        theme = req.context.location if req.context.location in THEMES else None
        if ys and not self._names_a_record(req.message, records):
            y = ys[0]
            items = self.collection.query(theme=theme, year=y) or self.collection.query(year=y)
            scope = f" ({THEMES[theme]})" if theme and self.collection.query(theme=theme, year=y) else ""
            if not items:
                return ChatResponse(reply=t["year_none"].format(year=y, scope=scope), actions=[Action(tool="change_year", args={"year": y})], mode="retrieval")
            listing = "; ".join(f"{e.title}{' (' + ('imaginé' if lang == 'fr' else 'imagined') + ')' if e.fictional else ''}" for e in items[:5])
            return ChatResponse(
                reply=t["year_list"].format(year=y, scope=scope, items=listing),
                actions=[Action(tool="change_year", args={"year": y})],
                sources=[source_of(e) for e in items[:5]],
                mode="retrieval",
            )
        if not records:
            return ChatResponse(reply=t["none"], mode="retrieval", uncertain=True)
        lead = records[0]
        reply = describe(lead, lang)
        others = [e for e in records[1:3]]
        if others:
            reply += f" {t['also']}: " + "; ".join(f"{e.title} ({e.year})" for e in others) + "."
        return ChatResponse(
            reply=reply,
            actions=[Action(tool="show_exhibition", args={"exhibition_id": lead.id})] if req.context.exhibit_id != lead.id else [],
            sources=[source_of(e) for e in [lead, *others]],
            mode="retrieval",
        )

    @staticmethod
    def _names_a_record(message: str, records: list[Exhibit]) -> bool:
        m = message.lower()
        return any(w in m for e in records for w in re.findall(r"[a-z0-9-]{5,}", e.title.lower()) if w not in {"first", "becomes", "global", "world"})

    def _llm_answer(self, req: ChatRequest, records: list[Exhibit]) -> ChatResponse:
        assert self.provider
        ctx = req.context
        current = self.collection.get(ctx.exhibit_id) if ctx.exhibit_id else None
        people = self.collection.people()
        mentioned_people = {pid: p["name"] for pid, p in people.items() if any(r.id in p["exhibits"] for r in records)}
        language = "French" if ctx.language == "fr" else "English"
        system = f"""You are Mnémo, the robotic owl archivist and guide of HUMANITY 2046, a museum of human progress from 2006 to 2046.

Rules you must never break:
1. Answer only from RECORDS. If they do not contain the answer, say so plainly. Never guess and never invent dates, names, numbers, quotations or references.
2. Put the id of every record you rely on in "cited_ids".
3. Records labelled FUTURE SCENARIO or FICTIONAL INNOVATION are imagined. Whenever you mention one, say clearly that it is imagined. Never present it as a fact.
4. Records labelled "HISTORY · PENDING CURATOR REVIEW" are documented history whose details a curator has not checked yet. If the visitor asks how reliable something is, say so.
5. Set "uncertain" to true when the records only partly answer the question.
6. Be warm, clear and brief: two to four sentences for a general audience. Reply in {language}. Records are written in English; translate them faithfully if needed.
7. You can move the visit forward with these museum actions, and only these:
{chr(10).join(f'   - {k}: {v}' for k, v in TOOLS.items())}
   Propose an action only when the visitor asks to go somewhere or to see something, or when opening a record clearly helps. Never more than two actions.
8. Respond with one JSON object and nothing else:
{{"reply": "...", "cited_ids": ["..."], "actions": [{{"tool": "...", "args": {{}}}}], "uncertain": false}}"""
        history = "\n".join(f"{t.role.upper()}: {t.text}" for t in req.history[-6:])
        user = f"""CONTEXT
year selected: {ctx.year}
visitor location: {THEMES.get(ctx.location, 'Main Hall')}
exhibition in front of the visitor: {f'[{current.id}] {current.title}' if current else 'none'}

RECORDS
{chr(10).join(r.as_context() for r in records) if records else '(no matching record)'}

PEOPLE (person_id: name)
{chr(10).join(f'{k}: {v}' for k, v in mentioned_people.items()) or '(none)'}

CONVERSATION SO FAR
{history or '(start)'}

VISITOR: {req.message}"""
        out = self.provider.complete_json(system, user)
        reply = str(out.get("reply", "")).strip()
        if not reply:
            raise ValueError("empty reply")
        allowed = {r.id for r in records}
        cited = [i for i in out.get("cited_ids", []) if isinstance(i, str) and i in allowed]
        actions = [a for a in (validate_action(x, self.collection) for x in (out.get("actions") or [])[:2]) if a]
        uncertain = bool(out.get("uncertain")) or (not cited and bool(records))
        return ChatResponse(
            reply=reply[:1500],
            actions=actions,
            sources=[source_of(self.collection.by_id[i]) for i in cited],
            mode="llm",
            uncertain=uncertain,
        )
