"""Pre-qualification, counterfactual replay and ablation attribution.

The lending side never touches the facts collection directly: it receives facts from recall-mcp
(through `fetch(client_id, today, known_at)`), so every read is access-checked and logged there.
"""
from __future__ import annotations

from datetime import datetime, timedelta
from typing import Callable

from . import rules

Fetch = Callable[[str, str, str], list[dict]]  # (client_id, today, known_at) -> facts

MODES = {
    "none": "Without memory: only the onboarding intake form",
    "stale": "Stale memory: what we believed 6 months ago, never re-checked",
    "corrected": "Governed memory: current facts, stale ones excluded",
}


def _d(s: str) -> datetime:
    return datetime.fromisoformat(s[:10])


def known_at_for(mode: str, today: str, intake: str) -> str:
    if mode == "none":
        return intake
    if mode == "stale":
        return (_d(today) - timedelta(days=183)).date().isoformat()
    return today


def facts_for(fetch: Fetch, client_id: str, mode: str, today: str, intake: str) -> list[dict]:
    facts = fetch(client_id, today, known_at_for(mode, today, intake))
    if mode == "corrected":
        facts = [f for f in facts if f["freshness"] == "fresh"]
    return facts


def decide(rule_doc: dict, facts: list[dict], today: str, override: dict | None = None, drop: str | None = None) -> dict:
    by = {f["attribute"]: f for f in facts}
    values = {a: f["value"] for a, f in by.items()}
    meta = {a: {"valid_from": f["valid_from"]} for a, f in by.items()}
    if override:
        for a, f in override.items():
            values[a] = f["value"]
            meta[a] = {"valid_from": f["valid_from"]}
    if drop:
        values.pop(drop, None)
    res = rules.evaluate(rule_doc, rules.derive(values, _d(today), meta))
    used = rules.attributes_behind(rule_doc)
    res["facts_used"] = [by[a] for a in sorted(used) if a in by and a != drop]
    return res


def prequalify(fetch: Fetch, rule_docs: list[dict], client_id: str, today: str, intake: str, mode: str = "corrected") -> list[dict]:
    facts = facts_for(fetch, client_id, mode, today, intake)
    return [decide(r, facts, today) for r in rule_docs]


def explain(fetch: Fetch, rule_doc: dict, client_id: str, today: str, intake: str) -> dict:
    """Counterfactual replay over the three memory states + ablation on the governed decision."""
    states = {m: facts_for(fetch, client_id, m, today, intake) for m in MODES}
    decisions = {m: decide(rule_doc, states[m], today) for m in MODES}
    final = decisions["corrected"]["outcome"]
    stale_by = {f["attribute"]: f for f in states["stale"]}
    cur_by = {f["attribute"]: f for f in states["corrected"]}
    ablations = []
    for attr in sorted(rules.attributes_behind(rule_doc)):
        cur, old = cur_by.get(attr), stale_by.get(attr)
        if cur:  # remove this memory entirely
            out = decide(rule_doc, states["corrected"], today, drop=attr)["outcome"]
            ablations.append({"attribute": attr, "test": "remove", "fact": cur, "outcome": out, "flips": out != final})
        if old and (not cur or str(old["value"]) != str(cur["value"])):  # roll this memory back to the stale belief
            out = decide(rule_doc, states["corrected"], today, override={attr: old})["outcome"]
            ablations.append({"attribute": attr, "test": "revert", "fact": cur, "reverted_to": old,
                              "outcome": out, "flips": out != final})
    causal = [a for a in ablations if a["test"] == "revert" and a["flips"]]
    return {
        "client_id": client_id, "lender": rule_doc["lender"], "product": rule_doc["product"],
        "rule_id": rule_doc["rule_id"], "version": rule_doc["version"], "today": today,
        "states": {m: {"label": MODES[m], "decision": decisions[m]} for m in MODES},
        "ablations": ablations,
        "causal_facts": causal,
        "memory_changed_decision": decisions["corrected"]["outcome"] != decisions["none"]["outcome"]
        or decisions["corrected"]["outcome"] != decisions["stale"]["outcome"],
    }
