"""Governed client memory: access control, bi-temporal facts, freshness, recall, write-back and forgetting.

Bi-temporal model
-----------------
valid time:       valid_from .. valid_to          (when the fact was true in the world)
transaction time: recorded_at .. superseded_at    (when we believed it)
A superseding fact never overwrites: it closes the old fact (superseded_at, superseded_valid_to), so
belief(today=T, known_at=K) can reconstruct exactly what we believed at time K about time T.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta

from bson import ObjectId

from . import crypto, ledger, llm, vocab
from .db import db
from .embed import cosine, embed

READABLE = ("active", "superseded")


# ---------- helpers ----------

def dt(d) -> datetime:
    if isinstance(d, datetime):
        return d.replace(tzinfo=None)
    if isinstance(d, date):
        return datetime(d.year, d.month, d.day)
    return datetime.fromisoformat(str(d)[:10])


def iso(d) -> str | None:
    return d.date().isoformat() if isinstance(d, datetime) else (d.isoformat() if d else None)


try:  # surfaces the message to MCP callers instead of a generic "Error executing tool"
    from mcp.server.mcpserver.exceptions import ToolError as _Base
except ImportError:  # pragma: no cover
    _Base = PermissionError


class Denied(_Base):
    pass


# ---------- access control ----------

def authorize(user: dict, client_id: str, action: str, purpose: str, *, content: bool = True) -> dict:
    """Pre-filter gate. Every memory read/write goes through here and is written to the ledger."""
    client = db().clients.find_one({"_id": client_id})
    reason = ""
    if not client:
        reason = "unknown client"
    elif user["role"] == "compliance" and content:
        reason = "compliance role cannot read client memory content"
    elif user["role"] == "advisor" and client["advisor_id"] != user["sub"]:
        reason = f"{client['name']} is not a client of {user['name']}"
    elif client.get("shredded") and content:
        reason = "client was crypto-shredded"
    allowed = not reason
    ledger.append(user["sub"], user["role"], action, client_id=client_id, purpose=purpose, allowed=allowed,
                  reason=reason or "advisor of record")
    if not allowed:
        raise Denied(f"Access blocked: {reason}. This attempt was logged.")
    return client


def my_clients(user: dict) -> list[dict]:
    q = {"advisor_id": user["sub"]} if user["role"] == "advisor" else {}
    out = []
    for c in db().clients.find(q, sort=[("_id", 1)]):
        last = db().notes.find_one({"client_id": c["_id"], "status": "active"}, sort=[("meeting_date", -1)])
        out.append({
            "id": c["_id"], "name": c["name"], "segment": c["segment"], "advisor_id": c["advisor_id"],
            "headline": c.get("headline", ""), "shredded": bool(c.get("shredded")),
            "last_meeting": iso(last["meeting_date"]) if last else None,
        })
    return out


# ---------- facts ----------

def _effective_end(f: dict, known_at: datetime):
    if f.get("superseded_at") and f["superseded_at"] <= known_at:
        return f.get("superseded_valid_to")
    return f.get("valid_to")


def _freshness(f: dict, today: datetime, known_at: datetime) -> tuple[str, int, datetime]:
    confirmations = [c for c in f.get("confirmations", [f["recorded_at"]]) if c <= known_at] or [f["recorded_at"]]
    last = max(confirmations)
    age = (today - last).days
    shelf = vocab.shelf_life(f["attribute"], f["category"])
    return ("stale" if shelf is not None and age > shelf else "fresh"), age, last


def _public(f: dict, value, today: datetime, known_at: datetime) -> dict:
    fresh, age, last = _freshness(f, today, known_at)
    end = _effective_end(f, known_at)
    return {
        "id": str(f["_id"]),
        "attribute": f["attribute"],
        "category": f["category"],
        "value": value,
        "valid_from": iso(f["valid_from"]),
        "valid_to": iso(end),
        "recorded_at": iso(f["recorded_at"]),
        "last_confirmed": iso(last),
        "age_days": age,
        "freshness": fresh,
        "status": f["status"],
        "superseded_by": str(f["superseded_by"]) if f.get("superseded_by") else None,
        "source_note_id": str(f["source_note_id"]) if f.get("source_note_id") else None,
        "source_title": f.get("source_title"),
    }


def belief(client_id: str, today, known_at=None) -> list[dict]:
    """Current value of every attribute, as believed at `known_at`, about the world at `today`."""
    today, known_at = dt(today), dt(known_at or today)
    best: dict[str, dict] = {}
    for f in db().facts.find({"client_id": client_id, "status": {"$in": READABLE}, "recorded_at": {"$lte": known_at}}):
        end = _effective_end(f, known_at)
        if f["valid_from"] > today or (end is not None and end <= today):
            continue
        cur = best.get(f["attribute"])
        if cur is None or (f["valid_from"], f["recorded_at"]) > (cur["valid_from"], cur["recorded_at"]):
            best[f["attribute"]] = f
    return [_public(f, crypto.try_decrypt(client_id, f.get("enc")), today, known_at) for f in best.values()]


def timeline(client_id: str, today) -> list[dict]:
    today = dt(today)
    out = []
    for f in db().facts.find({"client_id": client_id, "status": {"$in": [*READABLE, "pending", "forgotten"]}},
                             sort=[("valid_from", 1), ("recorded_at", 1)]):
        out.append(_public(f, crypto.try_decrypt(client_id, f.get("enc"), default="[forgotten]"), today, today))
    return out


# ---------- notes & recall ----------

def add_note(client_id: str, meeting_date, title: str, text: str, source: str = "seed", vector=None) -> ObjectId:
    doc = {
        "client_id": client_id, "meeting_date": dt(meeting_date), "title": title,
        "enc": crypto.encrypt(client_id, text), "embedding": vector or embed([f"{title}\n{text}"])[0],
        "status": "active", "source": source,
    }
    return db().notes.insert_one(doc).inserted_id


def note_text(n: dict) -> str:
    return crypto.try_decrypt(n["client_id"], n.get("enc"), default="[forgotten]")


def recall(client_id: str, query: str, k: int = 5, before=None) -> list[dict]:
    """Semantic recall over one client's meeting notes. client_id is a hard pre-filter set by server code."""
    qv = embed([query], input_type="query")[0]
    flt = {"client_id": client_id, "status": "active"}
    hits: list[dict] = []
    try:
        pipeline = [
            {"$vectorSearch": {"index": "notes_vec", "path": "embedding", "queryVector": qv,
                               "numCandidates": 100, "limit": k, "filter": flt}},
            {"$project": {"embedding": 0, "score": {"$meta": "vectorSearchScore"}}},
        ]
        hits = list(db().notes.aggregate(pipeline))
    except Exception:
        hits = []
    if not hits:  # index still building, or not on Atlas: same filter, scored in Python
        docs = list(db().notes.find(flt))
        for d in docs:
            d["score"] = cosine(qv, d["embedding"])
        hits = sorted(docs, key=lambda d: d["score"], reverse=True)[:k]
    if before:
        hits = [h for h in hits if h["meeting_date"] <= dt(before)]
    return [{"note_id": str(h["_id"]), "date": iso(h["meeting_date"]), "title": h["title"],
             "text": note_text(h), "score": round(float(h.get("score", 0)), 3)} for h in hits]


def recent_notes(client_id: str, n: int = 3, before=None) -> list[dict]:
    q = {"client_id": client_id, "status": "active"}
    if before:
        q["meeting_date"] = {"$lte": dt(before)}
    return [{"note_id": str(d["_id"]), "date": iso(d["meeting_date"]), "title": d["title"], "text": note_text(d)}
            for d in db().notes.find(q, sort=[("meeting_date", -1)], limit=n)]


# ---------- writing facts ----------

def insert_fact(client_id: str, attribute: str, value, valid_from, recorded_at, *, status="active",
                source_note_id=None, source_title=None, confidence=1.0) -> ObjectId:
    doc = {
        "client_id": client_id, "attribute": attribute, "category": vocab.category(attribute),
        "enc": crypto.encrypt(client_id, value), "valid_from": dt(valid_from), "valid_to": None,
        "recorded_at": dt(recorded_at), "confirmations": [dt(recorded_at)], "status": status,
        "source_note_id": source_note_id, "source_title": source_title, "confidence": confidence,
    }
    return db().facts.insert_one(doc).inserted_id


def _current_active(client_id: str, attribute: str):
    return db().facts.find_one({"client_id": client_id, "attribute": attribute, "status": "active"},
                               sort=[("valid_from", -1)])


def commit_fact(fact_id: ObjectId) -> dict:
    """Activate a fact. Same value as the current one = a confirmation; different value = supersede."""
    f = db().facts.find_one({"_id": fact_id})
    cur = _current_active(f["client_id"], f["attribute"])
    if cur and cur["_id"] != f["_id"]:
        same = crypto.try_decrypt(f["client_id"], cur.get("enc")) == crypto.try_decrypt(f["client_id"], f.get("enc"))
        if same:
            db().facts.update_one({"_id": cur["_id"]}, {"$push": {"confirmations": f["recorded_at"]}})
            db().facts.delete_one({"_id": f["_id"]})
            return {"result": "confirmed", "fact_id": str(cur["_id"])}
        db().facts.update_one({"_id": cur["_id"]}, {"$set": {
            "status": "superseded", "superseded_at": f["recorded_at"],
            "superseded_valid_to": f["valid_from"], "superseded_by": f["_id"]}})
    db().facts.update_one({"_id": f["_id"]}, {"$set": {"status": "active"}})
    return {"result": "superseded" if cur else "added", "fact_id": str(f["_id"]),
            "replaced": str(cur["_id"]) if cur else None}


EXTRACT_SYSTEM = """You extract structured facts about a bank client from an advisor's meeting note.
Only use these attributes:
{vocab}
Return JSON: {{"facts": [{{"attribute": str, "value": str|number, "valid_from": "YYYY-MM-DD", "quote": str}}]}}.
Numbers must be plain numbers in CAD (no $ or commas). valid_from is when it became true (use the meeting
date if not stated). quote is the exact phrase from the note that supports the fact. Only include facts
the note actually states."""


def extract_facts(text: str, meeting_date: str) -> list[dict]:
    out = llm.as_json(EXTRACT_SYSTEM.format(vocab=vocab.describe()), f"Meeting date: {meeting_date}\n\nNote:\n{text}")
    facts = []
    for f in out.get("facts", []):
        if f.get("attribute") in vocab.ATTRIBUTES:
            facts.append(f)
    return facts


def write_back(client_id: str, text: str, meeting_date, title: str = "Post-meeting notes") -> dict:
    """Store a new note, extract candidate facts as *pending*, and flag contradictions for advisor review."""
    md = dt(meeting_date)
    note_id = add_note(client_id, md, title, text, source="writeback")
    current = {b["attribute"]: b for b in belief(client_id, md)}
    proposals = []
    for f in extract_facts(text, md.date().isoformat()):
        try:
            vf = dt(f.get("valid_from") or md)
        except ValueError:
            vf = md
        fid = insert_fact(client_id, f["attribute"], f["value"], min(vf, md), md, status="pending",
                          source_note_id=note_id, source_title=title, confidence=0.8)
        old = current.get(f["attribute"])
        contradiction = None
        if old and str(old["value"]).strip().lower() != str(f["value"]).strip().lower():
            contradiction = {"previous_value": old["value"], "previous_source": old.get("source_title"),
                             "previous_recorded_at": old["recorded_at"], "previous_fact_id": old["id"]}
        proposals.append({"fact_id": str(fid), "attribute": f["attribute"], "value": f["value"],
                          "valid_from": iso(min(vf, md)), "quote": f.get("quote", ""), "contradiction": contradiction})
    return {"note_id": str(note_id), "proposals": proposals}


def review(fact_id: str, decision: str, value=None) -> dict:
    oid = ObjectId(fact_id)
    f = db().facts.find_one({"_id": oid, "status": "pending"})
    if not f:
        raise ValueError("no pending fact with that id")
    if decision == "reject":
        db().facts.update_one({"_id": oid}, {"$set": {"status": "rejected"}, "$unset": {"enc": ""}})
        return {"result": "rejected", "fact_id": fact_id}
    if value is not None:
        db().facts.update_one({"_id": oid}, {"$set": {"enc": crypto.encrypt(f["client_id"], value)}})
    return commit_fact(oid)


# ---------- forgetting ----------

def forget_note(note_id: str) -> dict:
    """Forget one note and cascade to every fact derived from it; reopen anything those facts had superseded."""
    oid = ObjectId(note_id)
    n = db().notes.find_one({"_id": oid})
    if not n:
        raise ValueError("unknown note")
    db().notes.update_one({"_id": oid}, {"$set": {"status": "forgotten"}, "$unset": {"enc": "", "embedding": ""}})
    derived = list(db().facts.find({"source_note_id": oid}))
    reopened = []
    for f in derived:
        db().facts.update_one({"_id": f["_id"]}, {"$set": {"status": "forgotten"}, "$unset": {"enc": ""}})
        prev = db().facts.find_one({"superseded_by": f["_id"]})
        if prev:
            db().facts.update_one({"_id": prev["_id"]}, {
                "$set": {"status": "active"},
                "$unset": {"superseded_at": "", "superseded_valid_to": "", "superseded_by": ""}})
            reopened.append(str(prev["_id"]))
    return {"client_id": n["client_id"], "note_id": note_id,
            "facts_forgotten": [str(f["_id"]) for f in derived], "facts_reopened": reopened}


def forget_client(client_id: str) -> dict:
    """Crypto-shred: delete the client's key, then drop embeddings (which can leak content)."""
    shredded = crypto.shred(client_id)
    notes = db().notes.update_many({"client_id": client_id},
                                   {"$set": {"status": "shredded"}, "$unset": {"embedding": "", "enc": ""}})
    facts = db().facts.update_many({"client_id": client_id}, {"$set": {"status": "shredded"}, "$unset": {"enc": ""}})
    db().clients.update_one({"_id": client_id}, {"$set": {"shredded": True, "headline": "", "shredded_at": datetime.now()}})
    return {"client_id": client_id, "key_destroyed": shredded,
            "notes_shredded": notes.modified_count, "facts_shredded": facts.modified_count}


def months_before(d, months: int) -> datetime:
    d = dt(d)
    return d - timedelta(days=round(months * 30.44))
