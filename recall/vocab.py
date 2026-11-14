"""The fact vocabulary: every attribute the agent may remember, its category and how long it stays fresh."""

# attribute -> (category, kind, description)
ATTRIBUTES = {
    "employment_status": ("employment", "enum", "one of: student, unemployed, employed, partner, self_employed, business_owner"),
    "employer": ("employment", "text", "employer or firm name"),
    "annual_income": ("income", "number", "gross personal annual income in CAD"),
    "monthly_debt_payments": ("debt", "number", "total monthly payments on all debts in CAD"),
    "total_debt": ("debt", "number", "total outstanding personal debt in CAD"),
    "credit_score": ("credit", "number", "credit score 300-900"),
    "net_worth": ("assets", "number", "personal net worth in CAD"),
    "liquid_assets": ("assets", "number", "cash and liquid investments in CAD"),
    "business_annual_revenue": ("business", "number", "business annual revenue in CAD"),
    "business_founded": ("business", "date", "date the business was founded, YYYY-MM-DD"),
    "risk_tolerance": ("preference", "enum", "one of: low, moderate, high"),
    "investment_preferences": ("preference", "text", "stated investment preferences or exclusions"),
    "goal": ("goal", "text", "the client's current main financial goal"),
}

# Days a fact stays fresh after it was last confirmed. None = valid until superseded.
SHELF_LIFE_DAYS = {
    "employment": 365,
    "income": 365,
    "debt": 180,
    "credit": 180,
    "assets": 365,
    "business": 365,
    "preference": None,
    "goal": 540,
}


# Per-attribute overrides: facts that never go stale.
ATTRIBUTE_SHELF_LIFE = {"business_founded": None}


def shelf_life(attribute: str, category: str):
    if attribute in ATTRIBUTE_SHELF_LIFE:
        return ATTRIBUTE_SHELF_LIFE[attribute]
    return SHELF_LIFE_DAYS[category]


def category(attribute: str) -> str:
    return ATTRIBUTES[attribute][0]


def describe() -> str:
    return "\n".join(f"- {a} ({k}): {d}" for a, (_, k, d) in ATTRIBUTES.items())
