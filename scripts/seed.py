"""Load users, lender rules, clients (with per-client keys), notes and bi-temporal facts into Atlas.

Usage: .venv\\Scripts\\python.exe scripts\\seed.py   (drops and rebuilds the demo collections)
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from recall import crypto, ledger, memory  # noqa: E402
from recall.auth import USERS  # noqa: E402
from recall.config import ROOT  # noqa: E402
from recall.db import db, ensure_schema  # noqa: E402
from recall.embed import embed  # noqa: E402


def main():
    ensure_schema(drop=True)
    d = db()
    for uid, u in USERS.items():
        d.users.insert_one({"_id": uid, **u})
    rules = json.loads((ROOT / "data" / "lenders.json").read_text(encoding="utf-8"))["rules"]
    for r in rules:
        d.lender_rules.insert_one({**r, "active": True})

    gen = sorted((ROOT / "data" / "generated").glob("*.json"))
    if not gen:
        sys.exit("No generated data. Run scripts/generate.py first.")
    for path in gen:
        data = json.loads(path.read_text(encoding="utf-8"))
        p, notes = data["persona"], data["notes"]
        d.clients.insert_one({"_id": p["id"], "name": p["name"], "segment": p["segment"],
                              "advisor_id": p["advisor_id"], "headline": p["headline"]})
        crypto.create_client_key(p["id"])
        vectors = embed([f"{n['title']}\n{n['text']}" for n in notes])
        note_ids = {}
        for n, v in zip(notes, vectors):
            note_ids[n["date"][:7]] = (memory.add_note(p["id"], n["date"], n["title"], n["text"], vector=v), n["title"])
        for f in sorted(p["facts"], key=lambda f: (f["recorded"], f["valid_from"])):
            nid, title = note_ids[f["recorded"][:7]]
            fid = memory.insert_fact(p["id"], f["attribute"], f["value"], f["valid_from"], f["recorded"],
                                     status="pending", source_note_id=nid, source_title=title)
            memory.commit_fact(fid)
        print(f"seeded {p['id']} {p['name']}: {len(notes)} notes, {d.facts.count_documents({'client_id': p['id']})} facts")
    ledger.append("system", "system", "seed", purpose="initial demo data load", reason="setup")
    print("ledger:", ledger.verify())


if __name__ == "__main__":
    main()
