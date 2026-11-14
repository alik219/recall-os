"""Deterministic lender-policy engine. Rules are versioned JSON documents in MongoDB; no LLM decides eligibility.

Condition language (small and closed on purpose):
  {"op": ">=", "left": <expr>, "right": <expr>}     ops: >= <= > < == != in not_in
  {"all": [cond, ...]}   {"any": [cond, ...]}
  expr: number | string | list | {"var": "attribute"} | {"ratio": [expr, expr]} | {"mul": [expr, expr]}
Derived variables are computed from facts: monthly_income, dti, employment_years, business_years.
"""
from __future__ import annotations

from datetime import datetime

OUTCOMES = ["Approved", "Conditional", "Needs info", "Declined"]


class Missing(Exception):
    def __init__(self, var):
        self.var = var


def derive(facts: dict, today: datetime, meta: dict | None = None) -> dict:
    """facts: attribute -> value. meta: attribute -> {'valid_from': date str} (for tenure-type variables)."""
    v = dict(facts)
    meta = meta or {}
    try:
        if "annual_income" in v:
            v["monthly_income"] = float(v["annual_income"]) / 12
        if "monthly_income" in v and "monthly_debt_payments" in v and v["monthly_income"]:
            v["dti"] = round(float(v["monthly_debt_payments"]) / v["monthly_income"], 4)
        if "employment_status" in v and meta.get("employment_status", {}).get("valid_from"):
            since = datetime.fromisoformat(meta["employment_status"]["valid_from"])
            v["employment_years"] = round((today - since).days / 365.25, 2)
        if "business_founded" in v:
            v["business_years"] = round((today - datetime.fromisoformat(str(v["business_founded"])[:10])).days / 365.25, 2)
    except (TypeError, ValueError):
        pass
    return v


def _num(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return x


def ev(expr, vars: dict):
    if isinstance(expr, dict):
        if "var" in expr:
            if expr["var"] not in vars or vars[expr["var"]] in (None, ""):
                raise Missing(expr["var"])
            return _num(vars[expr["var"]])
        if "ratio" in expr:
            a, b = (ev(e, vars) for e in expr["ratio"])
            return a / b if b else float("inf")
        if "mul" in expr:
            a, b = (ev(e, vars) for e in expr["mul"])
            return a * b
    return expr


def check(cond: dict, vars: dict) -> bool:
    if "all" in cond:
        return all(check(c, vars) for c in cond["all"])
    if "any" in cond:
        return any(check(c, vars) for c in cond["any"])
    left, right, op = ev(cond["left"], vars), ev(cond["right"], vars), cond["op"]
    return {
        ">=": lambda: left >= right, "<=": lambda: left <= right, ">": lambda: left > right,
        "<": lambda: left < right, "==": lambda: left == right, "!=": lambda: left != right,
        "in": lambda: left in right, "not_in": lambda: left not in right,
    }[op]()


def evaluate(rule_doc: dict, vars: dict) -> dict:
    """rule_doc: {rule_id, version, lender, product, checks: [{id, when, on_fail, reason}]}"""
    failed, missing = [], []
    for c in rule_doc["checks"]:
        try:
            if not check(c["when"], vars):
                failed.append({"check_id": c["id"], "on_fail": c["on_fail"], "reason": c["reason"]})
        except Missing as m:
            missing.append({"check_id": c["id"], "variable": m.var, "reason": f"needs a current value for {m.var}"})
    if any(f["on_fail"] == "decline" for f in failed):
        outcome = "Declined"
    elif missing:
        outcome = "Needs info"
    elif failed:
        outcome = "Conditional"
    else:
        outcome = "Approved"
    return {"lender": rule_doc["lender"], "product": rule_doc["product"], "rule_id": rule_doc["rule_id"],
            "version": rule_doc["version"], "outcome": outcome, "failed": failed, "missing": missing}


def used_variables(rule_doc: dict) -> set[str]:
    out: set[str] = set()

    def walk(x):
        if isinstance(x, dict):
            if "var" in x:
                out.add(x["var"])
            for v in x.values():
                walk(v)
        elif isinstance(x, list):
            for v in x:
                walk(v)

    walk(rule_doc["checks"])
    return out


# Which stored fact attribute feeds each derived variable (for ablation attribution).
DERIVED_FROM = {
    "monthly_income": ["annual_income"],
    "dti": ["annual_income", "monthly_debt_payments"],
    "employment_years": ["employment_status"],
    "business_years": ["business_founded"],
}


def attributes_behind(rule_doc: dict) -> set[str]:
    attrs = set()
    for v in used_variables(rule_doc):
        attrs.update(DERIVED_FROM.get(v, [v]))
    return attrs
