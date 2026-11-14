"""recall-mcp: governed client memory over MCP (streamable HTTP, JWT bearer auth).

The caller's identity comes only from the verified token. Every tool that touches a client goes
through memory.authorize(), which enforces advisor-of-record access and writes the hash-chained ledger.
Run: .venv\\Scripts\\python.exe servers\\recall_mcp.py
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from bson import ObjectId  # noqa: E402
from mcp.server.auth.middleware.auth_context import get_access_token  # noqa: E402
from mcp.server.auth.settings import AuthSettings  # noqa: E402
from mcp.server.mcpserver import MCPServer  # noqa: E402
from mcp.server.mcpserver.exceptions import ToolError  # noqa: E402

from recall import config, ledger, memory  # noqa: E402
from recall.auth import JWTVerifier  # noqa: E402
from recall.db import db  # noqa: E402

PORT = 8101
mcp = MCPServer(
    "recall-mcp",
    instructions="Governed, per-client advisor memory. Identity comes from your token; you can only reach your own clients.",
    token_verifier=JWTVerifier(),
    auth=AuthSettings(issuer_url="http://127.0.0.1:8100", resource_server_url=f"http://127.0.0.1:{PORT}/mcp"),
)


def me() -> dict:
    t = get_access_token()
    if not t:
        raise memory.Denied("no identity")
    return t.claims


def today_or(d):
    return d or config.DEMO_TODAY.isoformat()


@mcp.tool()
def list_my_clients() -> dict:
    """List the clients the signed-in advisor is responsible for."""
    u = me()
    ledger.append(u["sub"], u["role"], "list_clients", purpose="client list")
    return {'items': memory.my_clients(u)}


@mcp.tool()
def client_profile(client_id: str) -> dict:
    """Basic profile of one client: name, segment, advisor, onboarding (intake) date."""
    c = memory.authorize(me(), client_id, "read_profile", "profile", content=False)
    first = db().notes.find_one({"client_id": client_id}, sort=[("meeting_date", 1)])
    return {"id": c["_id"], "name": c["name"], "segment": c["segment"], "advisor_id": c["advisor_id"],
            "headline": c.get("headline", ""), "intake_date": memory.iso(first["meeting_date"]) if first else None}


@mcp.tool()
def get_facts(client_id: str, today: str | None = None, known_at: str | None = None, purpose: str = "advisor review") -> dict:
    """Current facts about a client (bi-temporal: as true on `today`, as believed on `known_at`), with freshness."""
    memory.authorize(me(), client_id, "read_facts", purpose)
    return {'items': memory.belief(client_id, today_or(today), known_at)}


@mcp.tool()
def get_timeline(client_id: str, today: str | None = None) -> dict:
    """Every fact ever recorded for a client, including superseded, pending and forgotten ones."""
    memory.authorize(me(), client_id, "read_timeline", "memory timeline")
    return {'items': memory.timeline(client_id, today_or(today))}


@mcp.tool()
def recall_memory(client_id: str, query: str, k: int = 5, purpose: str = "advisor question") -> dict:
    """Semantic search over ONE client's meeting notes (client_id is a hard pre-filter)."""
    memory.authorize(me(), client_id, "recall", f"{purpose}: {query[:80]}")
    return {'items': memory.recall(client_id, query, k)}


@mcp.tool()
def recent_notes(client_id: str, n: int = 3, before: str | None = None) -> dict:
    """The most recent meeting notes for a client."""
    memory.authorize(me(), client_id, "read_notes", "recent notes")
    return {'items': memory.recent_notes(client_id, n, before)}


@mcp.tool()
def record_meeting(client_id: str, text: str, meeting_date: str | None = None) -> dict:
    """Store post-meeting notes; extracted facts are saved as PENDING with contradictions flagged for review."""
    memory.authorize(me(), client_id, "write_note", "post-meeting write-back")
    return memory.write_back(client_id, text, today_or(meeting_date))


@mcp.tool()
def review_fact(fact_id: str, decision: str, value: str | None = None) -> dict:
    """Approve or reject a pending fact. decision: 'approve' | 'reject'. Approving supersedes the old value."""
    f = db().facts.find_one({"_id": ObjectId(fact_id)})
    if not f:
        raise ToolError("unknown fact")
    memory.authorize(me(), f["client_id"], f"review_fact:{decision}", f"advisor review of {f['attribute']}")
    v = value
    if v is not None:
        try:
            v = float(v) if "." in v else int(v)
        except ValueError:
            pass
    return memory.review(fact_id, decision, v)


@mcp.tool()
def forget_note(note_id: str, reason: str) -> dict:
    """Forget one meeting note and every fact derived from it (cascading correction)."""
    n = db().notes.find_one({"_id": ObjectId(note_id)})
    if not n:
        raise ToolError("unknown note")
    u = me()
    memory.authorize(u, n["client_id"], "forget_note", reason)
    out = memory.forget_note(note_id)
    ledger.append(u["sub"], u["role"], "deletion:note", client_id=n["client_id"],
                  targets=[note_id, *out["facts_forgotten"]], purpose=reason, reason="forget request",
                  meta={"facts_reopened": out["facts_reopened"]})
    return out


@mcp.tool()
def forget_client(client_id: str, reason: str) -> dict:
    """Compliance only: crypto-shred a client (destroy their key, drop embeddings)."""
    u = me()
    if u["role"] != "compliance":
        ledger.append(u["sub"], u["role"], "forget_client", client_id=client_id, purpose=reason, allowed=False,
                      reason="only compliance may crypto-shred a client")
        raise memory.Denied("Only compliance can forget a client. This attempt was logged.")
    out = memory.forget_client(client_id)
    ledger.append(u["sub"], u["role"], "deletion:client", client_id=client_id, purpose=reason,
                  reason="crypto-shred", meta={k: v for k, v in out.items() if k != "client_id"})
    return out


@mcp.tool()
def access_ledger(limit: int = 100, client_id: str | None = None) -> dict:
    """Compliance only: the hash-chained access ledger (no memory content) plus a chain verification."""
    u = me()
    if u["role"] != "compliance":
        ledger.append(u["sub"], u["role"], "read_ledger", allowed=False, reason="compliance only")
        raise memory.Denied("Only compliance can read the access ledger. This attempt was logged.")
    return {"entries": ledger.recent(limit, client_id), "verify": ledger.verify()}


if __name__ == "__main__":
    mcp.run("streamable-http", host="127.0.0.1", port=PORT)
