"""Language-model providers.

The guide asks the model for one JSON object (see mnemo.py). Using plain JSON rather than each vendor's
native tool-calling keeps both providers interchangeable; every requested action is validated by the
server and again by the browser before anything happens.

Configuration (.env in backend/):
    LLM_PROVIDER=gemini | anthropic | none     (optional; default: first provider with a key)
    GEMINI_API_KEY=...        GEMINI_MODEL=gemini-2.5-flash
    ANTHROPIC_API_KEY=...     ANTHROPIC_MODEL=claude-opus-5-5
"""

from __future__ import annotations

import json
import logging
import os
import re

log = logging.getLogger("humanity2046.llm")


class LLMError(RuntimeError):
    pass


def _parse_json(text: str) -> dict:
    text = text.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text)
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        m = re.search(r"\{.*\}", text, re.S)
        if m:
            return json.loads(m.group(0))
        raise LLMError("The model did not return JSON")


class Provider:
    name = "none"
    model = ""

    def complete_json(self, system: str, user: str) -> dict:  # pragma: no cover - interface
        raise NotImplementedError


class GeminiProvider(Provider):
    name = "gemini"

    def __init__(self, api_key: str) -> None:
        from google import genai

        self.client = genai.Client(api_key=api_key)
        self.model = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")

    def complete_json(self, system: str, user: str) -> dict:
        from google.genai import types

        resp = self.client.models.generate_content(
            model=self.model,
            contents=user,
            config=types.GenerateContentConfig(
                system_instruction=system,
                response_mime_type="application/json",
                temperature=0.3,
                max_output_tokens=900,
            ),
        )
        return _parse_json(resp.text or "")


class AnthropicProvider(Provider):
    name = "anthropic"

    def __init__(self, api_key: str) -> None:
        import anthropic

        self.client = anthropic.Anthropic(api_key=api_key)
        self.model = os.getenv("ANTHROPIC_MODEL", "claude-opus-5-5")

    def complete_json(self, system: str, user: str) -> dict:
        resp = self.client.messages.create(
            model=self.model,
            max_tokens=900,
            system=system,
            messages=[{"role": "user", "content": user}],
        )
        text = "".join(block.text for block in resp.content if getattr(block, "type", "") == "text")
        return _parse_json(text)


def make_provider() -> Provider | None:
    choice = os.getenv("LLM_PROVIDER", "").strip().lower()
    gemini_key = os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY")
    anthropic_key = os.getenv("ANTHROPIC_API_KEY")
    order = {"gemini": ["gemini"], "anthropic": ["anthropic"], "claude": ["anthropic"], "none": []}.get(choice, ["gemini", "anthropic"])
    for name in order:
        try:
            if name == "gemini" and gemini_key:
                return GeminiProvider(gemini_key)
            if name == "anthropic" and anthropic_key:
                return AnthropicProvider(anthropic_key)
        except Exception as exc:  # missing package or bad configuration
            log.warning("LLM provider %s unavailable: %s", name, exc)
    return None
