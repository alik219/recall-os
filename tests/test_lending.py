import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from recall import lending  # noqa: E402

RULES = {r["rule_id"]: r for r in json.loads((Path(__file__).parent.parent / "data" / "lenders.json").read_text())["rules"]}


def f(attr, value, valid_from="2024-01-01", fresh="fresh"):
    return {"attribute": attr, "value": value, "valid_from": valid_from, "freshness": fresh}


ELENA_STALE = [f("employment_status", "partner", "2019-01-01"), f("annual_income", 420000), f("monthly_debt_payments", 6500),
               f("credit_score", 792), f("liquid_assets", 720000)]
ELENA_NOW = [f("employment_status", "self_employed", "2026-07-01"), f("annual_income", 300000, "2026-07-01"),
             f("monthly_debt_payments", 8100), f("credit_score", 785), f("liquid_assets", 690000)]


def fake_fetch(states):
    def fetch(client_id, today, known_at):
        return states[known_at]
    return fetch


def test_elena_mortgage_flips_on_employment():
    today, intake = "2026-11-14", "2024-12-05"
    stale_k = lending.known_at_for("stale", today, intake)
    fetch = fake_fetch({intake: ELENA_STALE, stale_k: ELENA_STALE, today: ELENA_NOW})
    out = lending.explain(fetch, RULES["MHB-MTG"], "c2", today, intake)
    assert out["states"]["stale"]["decision"]["outcome"] == "Approved"
    assert out["states"]["corrected"]["decision"]["outcome"] == "Conditional"
    assert [c["attribute"] for c in out["causal_facts"]] == ["employment_status"]


def test_missing_fact_needs_info():
    res = lending.decide(RULES["MHB-PLC"], [f("credit_score", 724)], "2026-11-14")
    assert res["outcome"] == "Needs info"


def test_student_plc():
    facts = [f("employment_status", "student"), f("annual_income", 14000), f("monthly_debt_payments", 0), f("credit_score", 690)]
    assert lending.decide(RULES["MHB-PLC"], facts, "2026-11-14")["outcome"] == "Declined"
    assert lending.decide(RULES["GRC-PLC"], facts, "2026-11-14")["outcome"] == "Conditional"
