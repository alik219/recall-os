"""Generate synthetic monthly meeting notes from persona specs (data/personas/*.json).

Writes data/generated/<id>.json. Uses the LLM when OPENAI_API_KEY is set, otherwise a plain template.
Add a client = add one persona file and re-run.   Usage: .venv\\Scripts\\python.exe scripts\\generate.py [--template]
"""
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from recall import llm  # noqa: E402
from recall.config import ROOT  # noqa: E402

PERSONAS = ROOT / "data" / "personas"
OUT = ROOT / "data" / "generated"

SYSTEM = """You write realistic, concise meeting notes that a financial advisor at a fictional Canadian bank
(Maple Harbour Bank) writes after a monthly client check-in. 90-140 words, first person as the advisor,
plain prose, no headings. You MUST state every listed fact naturally with its exact number or value,
and mention the listed events. Add one or two small, harmless personal details for realism.
Never invent other financial numbers. Never mention any real bank or real company."""


def months(start: str, n: int) -> list[date]:
    d = date.fromisoformat(start)
    out = []
    for i in range(n):
        y, m = divmod(d.month - 1 + i, 12)
        out.append(date(d.year + y, m + 1, d.day))
    return out


def fmt(v):
    return f"${v:,.0f}" if isinstance(v, (int, float)) and abs(v) >= 1000 else str(v)


def template(p, md, facts, events):
    parts = [f"Monthly check-in with {p['name']}."]
    for f in facts:
        parts.append(f"{f['attribute'].replace('_', ' ').capitalize()}: {fmt(f['value'])} (since {f['valid_from']}).")
    parts += [e for e in events]
    if len(parts) == 1:
        parts.append("No material changes since last month. Reviewed portfolio and upcoming goals.")
    return " ".join(parts)


def note_for(p, md, use_llm):
    key = md.isoformat()[:7]
    facts = [f for f in p["facts"] if f["recorded"][:7] == key]
    events = [e["text"] for e in p.get("events", []) if e["month"] == key]
    title = "Onboarding meeting" if md.isoformat() == p["start"] else f"Monthly check-in {md.strftime('%b %Y')}"
    if not use_llm:
        return {"date": md.isoformat(), "title": title, "text": template(p, md, facts, events)}
    lines = "\n".join(f"- {f['attribute']} = {f['value']} (true since {f['valid_from']})" for f in facts) or "- (no new facts; routine check-in)"
    user = (f"Client: {p['name']}. Background: {p['background']}\nMeeting date: {md.isoformat()} ({title}).\n"
            f"Facts to state:\n{lines}\nEvents: {'; '.join(events) or 'none'}")
    try:
        text = llm.text(SYSTEM, user, temperature=0.7).strip()
    except Exception as e:  # keep going on a quota error for one note
        print(f"  {p['id']} {md}: LLM failed ({type(e).__name__}), using template")
        text = template(p, md, facts, events)
    return {"date": md.isoformat(), "title": title, "text": text}


def main():
    use_llm = llm.available() and "--template" not in sys.argv
    OUT.mkdir(parents=True, exist_ok=True)
    for path in sorted(PERSONAS.glob("*.json")):
        p = json.loads(path.read_text(encoding="utf-8"))
        dates = months(p["start"], p["meetings"])
        out_file = OUT / f"{p['id']}.json"
        # keep LLM-written notes from a previous run; only (re)write template ones
        old = {}
        if out_file.exists() and use_llm:
            old = {n["date"]: n for n in json.loads(out_file.read_text(encoding="utf-8"))["notes"]
                   if not n["text"].startswith("Monthly check-in with")}

        def one(md):
            return old.get(md.isoformat()) or note_for(p, md, use_llm)

        with ThreadPoolExecutor(2) as ex:
            notes = list(ex.map(one, dates))
        (OUT / f"{p['id']}.json").write_text(json.dumps({"persona": p, "notes": notes}, indent=2), encoding="utf-8")
        print(f"{p['id']} {p['name']}: {len(notes)} notes ({'llm' if use_llm else 'template'})")


if __name__ == "__main__":
    main()
