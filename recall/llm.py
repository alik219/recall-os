"""Thin OpenAI-compatible wrapper (OpenAI or Gemini), traced with LangSmith when LANGSMITH_TRACING=true.

Falls back across models when one hits a rate limit or daily quota, so a free-tier key keeps working.
"""
import json
import time

from . import config

try:
    from langsmith import traceable
except Exception:  # pragma: no cover
    def traceable(*a, **k):
        return (lambda f: f) if not (a and callable(a[0])) else a[0]


def client():
    from openai import OpenAI

    if not config.OPENAI_API_KEY:
        raise RuntimeError("No LLM key set in .env")
    c = OpenAI(api_key=config.OPENAI_API_KEY, base_url=config.OPENAI_BASE_URL, max_retries=0, timeout=60)
    try:
        from langsmith.wrappers import wrap_openai

        if config.env("LANGSMITH_TRACING").lower() == "true":
            c = wrap_openai(c)
    except Exception:
        pass
    return c


def models() -> list[str]:
    """Primary model first, then fallbacks (Gemini free tier has small per-model daily quotas)."""
    fallbacks = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemma-4-31b-it"] if config.GEMINI_API_KEY else []
    return [config.OPENAI_MODEL] + [m for m in fallbacks if m != config.OPENAI_MODEL]


_cooldown: dict[str, float] = {}


def complete(**kwargs):
    """chat.completions.create with model fallback. Pass everything except `model`."""
    from openai import APIStatusError, RateLimitError

    last = None
    for m in models():
        if time.time() < _cooldown.get(m, 0):
            continue
        for attempt in range(3):
            try:
                return client().chat.completions.create(model=m, **kwargs)
            except RateLimitError as e:
                last = e
                body = str(getattr(e, "body", "")).lower()
                if "per day" in body or "perday" in body:  # daily quota: skip this model for a while
                    _cooldown[m] = time.time() + 300
                    break
                time.sleep(4 * (attempt + 1))  # per-minute limit: wait and retry the same model
            except APIStatusError as e:  # 503 overloaded / 404 unknown model: try the next one
                if e.status_code in (404, 500, 503):
                    _cooldown[m] = time.time() + 60
                    last = e
                    break
                raise
    raise last or RuntimeError("no LLM model available")


@traceable(name="llm_text")
def text(system: str, user: str, temperature: float = 0.3) -> str:
    r = complete(temperature=temperature,
                 messages=[{"role": "system", "content": system}, {"role": "user", "content": user}])
    return r.choices[0].message.content or ""


@traceable(name="llm_json")
def as_json(system: str, user: str, temperature: float = 0.0) -> dict:
    r = complete(temperature=temperature, response_format={"type": "json_object"},
                 messages=[{"role": "system", "content": system}, {"role": "user", "content": user}])
    raw = (r.choices[0].message.content or "{}").strip()
    if raw.startswith("```"):  # some models wrap JSON in a code fence
        raw = raw.strip("`").removeprefix("json").strip()
    return json.loads(raw)


def available() -> bool:
    return bool(config.OPENAI_API_KEY)
