"""lending-mcp: deterministic lender pre-qualification over MCP.

It has no access to the facts collection. It reads client memory only through recall-mcp, forwarding
the caller's own token, so recall-mcp's access checks and ledger apply to every lending decision.
Run: .venv\\Scripts\\python.exe servers\\lending_mcp.py
"""
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from mcp.server.auth.middleware.auth_context import get_access_token  # noqa: E402
from mcp.server.auth.settings import AuthSettings  # noqa: E402
from mcp.server.mcpserver import MCPServer  # noqa: E402
from mcp.server.mcpserver.exceptions import ToolError  # noqa: E402

from recall import config, lending, mcp_client  # noqa: E402
from recall.auth import JWTVerifier  # noqa: E402
from recall.db import db  # noqa: E402

PORT = 8102
mcp = MCPServer(
    "lending-mcp",
    instructions="Pre-qualify a client for lending products across three fictional lenders, and explain which memory changed a decision.",
    token_verifier=JWTVerifier(),
    auth=AuthSettings(issuer_url="http://127.0.0.1:8100", resource_server_url=f"http://127.0.0.1:{PORT}/mcp"),
)

PRODUCTS = {"mortgage": "Mortgage", "plc": "Personal line of credit", "business_card": "Business credit card"}


def _rules(product: str | None = None, lender: str | None = None) -> list[dict]:
    q = {"active": True}
    if product:
        q["product"] = product
    if lender:
        q["lender"] = lender
    return list(db().lender_rules.find(q, {"_id": 0}, sort=[("product", 1), ("lender", 1)]))


async def _prefetch(client_id: str, today: str, modes) -> tuple[lending.Fetch, str]:
    token = get_access_token().token
    prof = await mcp_client.call(config.RECALL_MCP_URL, token, "client_profile", {"client_id": client_id})
    intake = prof["intake_date"]
    wanted = {lending.known_at_for(m, today, intake): m for m in modes}
    results = await asyncio.gather(*[
        mcp_client.call(config.RECALL_MCP_URL, token, "get_facts", {
            "client_id": client_id, "today": today, "known_at": k, "purpose": f"lending pre-qualification ({m})"})
        for k, m in wanted.items()])
    cache = dict(zip(wanted, results))
    _segment[client_id] = prof["segment"]
    return (lambda cid, t, k: cache[k]), intake


_segment: dict[str, str] = {}
# Which products each client segment is offered.
SEGMENT_PRODUCTS = {"retail": ["mortgage", "plc"], "retail_hnw": ["mortgage", "plc"],
                    "business": ["mortgage", "plc", "business_card"]}


@mcp.tool()
def list_products() -> dict:
    """Lending products and the active, versioned lender rules for each."""
    return {"products": PRODUCTS,
            "rules": [{k: r[k] for k in ("rule_id", "version", "lender", "product")} for r in _rules()]}


@mcp.tool()
async def prequalify(client_id: str, product: str | None = None, today: str | None = None, mode: str = "corrected") -> dict:
    """Pre-qualify a client for one product (or all) at every lender. mode: corrected | stale | none."""
    today = today or config.DEMO_TODAY.isoformat()
    fetch, intake = await _prefetch(client_id, today, [mode])
    allowed = SEGMENT_PRODUCTS.get(_segment.get(client_id, "business"), list(PRODUCTS))
    rules = [r for r in _rules(product) if r["product"] in allowed]
    return {'items': lending.prequalify(fetch, rules, client_id, today, intake, mode)}


@mcp.tool()
async def explain_decision(client_id: str, product: str, lender: str, today: str | None = None) -> dict:
    """Counterfactual replay (no memory / stale memory / governed memory) plus ablation: which fact flipped the decision."""
    today = today or config.DEMO_TODAY.isoformat()
    rules = _rules(product, lender)
    if not rules:
        raise ToolError("no rule for that lender and product")
    fetch, intake = await _prefetch(client_id, today, list(lending.MODES))
    return lending.explain(fetch, rules[0], client_id, today, intake)


if __name__ == "__main__":
    mcp.run("streamable-http", host="127.0.0.1", port=PORT)
