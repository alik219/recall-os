"""Hash-chained, append-only access ledger. Never stores memory content, only who/what/why."""
import hashlib
import json
import threading
from datetime import datetime, timezone

from pymongo import ReturnDocument

from .db import db

GENESIS = "0" * 64


def _canon(entry: dict) -> str:
    body = {k: v for k, v in entry.items() if k not in ("_id", "hash")}
    return json.dumps(body, sort_keys=True, default=str)


_lock = threading.Lock()  # recall-mcp is the single writer; serialize so each entry links to the previous one


def append(actor: str, role: str, action: str, *, client_id: str | None = None, targets=None,
           purpose: str = "", allowed: bool = True, reason: str = "", meta: dict | None = None) -> dict:
    with _lock:
        return _append(actor, role, action, client_id=client_id, targets=targets, purpose=purpose,
                       allowed=allowed, reason=reason, meta=meta)


def _append(actor, role, action, *, client_id, targets, purpose, allowed, reason, meta) -> dict:
    d = db()
    seq = d.counters.find_one_and_update(
        {"_id": "ledger"}, {"$inc": {"seq": 1}}, upsert=True, return_document=ReturnDocument.AFTER
    )["seq"]
    prev = d.access_ledger.find_one({"seq": seq - 1}, {"hash": 1})
    entry = {
        "seq": seq,
        "ts": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
        "actor": actor,
        "role": role,
        "action": action,
        "client_id": client_id,
        "targets": [str(t) for t in (targets or [])],
        "purpose": purpose,
        "allowed": allowed,
        "reason": reason,
        "meta": meta or {},
        "prev_hash": prev["hash"] if prev else GENESIS,
    }
    entry["hash"] = hashlib.sha256((entry["prev_hash"] + _canon(entry)).encode()).hexdigest()
    d.access_ledger.insert_one(dict(entry))
    return entry


def verify() -> dict:
    prev_hash = GENESIS
    n = 0
    for e in db().access_ledger.find({}, sort=[("seq", 1)]):
        n += 1
        expect = hashlib.sha256((e["prev_hash"] + _canon(e)).encode()).hexdigest()
        if e["prev_hash"] != prev_hash or e["hash"] != expect:
            return {"ok": False, "broken_at_seq": e["seq"], "checked": n}
        prev_hash = e["hash"]
    return {"ok": True, "checked": n, "head": prev_hash}


def recent(limit: int = 100, client_id: str | None = None) -> list[dict]:
    q = {"client_id": client_id} if client_id else {}
    return [{k: v for k, v in e.items() if k != "_id"} for e in db().access_ledger.find(q, sort=[("seq", -1)], limit=limit)]
