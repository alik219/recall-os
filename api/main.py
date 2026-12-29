"""RECALL.OS backend for the React app. It holds no data access of its own: everything goes through the
two MCP servers with the signed-in user's token.  Run: .venv\\Scripts\\python.exe -m uvicorn api.main:app --port 8000
"""
import asyncio
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import httpx  # noqa: E402
from fastapi import Depends, FastAPI, File, Header, HTTPException, UploadFile  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
from fastapi.responses import Response  # noqa: E402
from pydantic import BaseModel  # noqa: E402

from recall import auth, config, llm, mcp_client  # noqa: E402

app = FastAPI(title="RECALL.OS API")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

R, L = config.RECALL_MCP_URL, config.LENDING_MCP_URL


class Session:
    def __init__(self, token: str):
        self.token = token
        self.user = auth.decode(token)

    async def recall(self, tool, **args):
        return await self._call(R, tool, args)

    async def lend(self, tool, **args):
        return await self._call(L, tool, args)

    async def _call(self, url, tool, args):
        try:
            return await mcp_client.call(url, self.token, tool, {k: v for k, v in args.items() if v is not None})
        except mcp_client.ToolError as e:
            msg = str(e)
            raise HTTPException(403 if "blocked" in msg.lower() or "only compliance" in msg.lower() else 400, msg)


def session(authorization: str = Header("")) -> Session:
    try:
        return Session(authorization.removeprefix("Bearer ").strip())
    except Exception:
        raise HTTPException(401, "sign in first")


# ---------- identity ----------

class Login(BaseModel):
    user: str


@app.post("/api/login")
def login(body: Login):
    if body.user not in auth.USERS:
        raise HTTPException(404, "unknown demo user")
    return {"token": auth.issue_token(body.user), "user": {"id": body.user, **auth.USERS[body.user]}}


@app.get("/api/users")
def users():
    return [{"id": k, **v} for k, v in auth.USERS.items()]


@app.get("/api/config")
def cfg():
    return {"today": config.DEMO_TODAY.isoformat(), "llm": llm.available(), "voice": bool(config.ELEVENLABS_API_KEY),
            "embeddings": config.EMBEDDINGS}


# ---------- memory ----------

@app.get("/api/clients")
async def clients(s: Session = Depends(session)):
    return await s.recall("list_my_clients")


@app.get("/api/clients/{cid}/profile")
async def profile(cid: str, s: Session = Depends(session)):
    return await s.recall("client_profile", client_id=cid)


@app.get("/api/clients/{cid}/facts")
async def facts(cid: str, today: str | None = None, known_at: str | None = None, s: Session = Depends(session)):
    return await s.recall("get_facts", client_id=cid, today=today, known_at=known_at)


@app.get("/api/clients/{cid}/timeline")
async def timeline(cid: str, today: str | None = None, s: Session = Depends(session)):
    return await s.recall("get_timeline", client_id=cid, today=today)


@app.get("/api/clients/{cid}/recall")
async def recall(cid: str, q: str, s: Session = Depends(session)):
    return await s.recall("recall_memory", client_id=cid, query=q)


# ---------- lending ----------

@app.get("/api/clients/{cid}/prequal")
async def prequal(cid: str, today: str | None = None, mode: str = "corrected", s: Session = Depends(session)):
    return await s.lend("prequalify", client_id=cid, today=today, mode=mode)


@app.get("/api/clients/{cid}/explain")
async def explain(cid: str, product: str, lender: str, today: str | None = None, s: Session = Depends(session)):
    return await s.lend("explain_decision", client_id=cid, product=product, lender=lender, today=today)


NARRATE_SYSTEM = """You explain a lending pre-qualification decision to a financial advisor at a fictional bank.
You get a counterfactual replay (no memory / stale memory / governed memory) and ablation results that show which
remembered fact flipped the decision. Return JSON: {"headline": "one sentence", "explanation": "2-3 plain-English
sentences: what changed, when, and why the rule cares", "next_step": "one concrete thing the advisor should do or
ask next"}. Use only the data given. Pre-qualification only, never financial advice."""


@app.get("/api/clients/{cid}/explain/narrative")
async def explain_narrative(cid: str, product: str, lender: str, today: str | None = None, s: Session = Depends(session)):
    e = await s.lend("explain_decision", client_id=cid, product=product, lender=lender, today=today)
    st = {k: v["decision"] for k, v in e["states"].items()}
    causal = e["causal_facts"]
    fallback = {
        "headline": f"{lender} {product.replace('_', ' ')}: {st['corrected']['outcome']} with governed memory "
                    f"(stale memory said {st['stale']['outcome']}).",
        "explanation": " ".join(
            f"{c['attribute'].replace('_', ' ')} changed from {c['reverted_to']['value']} to "
            f"{(c['fact'] or {}).get('value', 'stale')}; rolling it back flips the decision to {c['outcome']}."
            for c in causal) or "No single remembered fact flips this decision.",
        "next_step": "; ".join(x["reason"] for x in st["corrected"]["failed"] + st["corrected"]["missing"]) or "No blockers.",
        "source": "rules",
    }
    if not llm.available():
        return fallback
    ctx = json.dumps({"client_id": cid, "lender": lender, "product": product, "today": e["today"],
                      "outcomes": {k: v["outcome"] for k, v in st.items()},
                      "governed_failed_checks": [x["reason"] for x in st["corrected"]["failed"] + st["corrected"]["missing"]],
                      "causal_facts": [{"attribute": c["attribute"], "old": c["reverted_to"]["value"],
                                        "new": (c["fact"] or {}).get("value"), "since": (c["fact"] or {}).get("valid_from"),
                                        "outcome_if_rolled_back": c["outcome"]} for c in causal]}, default=str)
    try:
        return {**llm.as_json(NARRATE_SYSTEM, ctx, temperature=0.2), "source": "ai"}
    except Exception:
        return fallback


@app.get("/api/products")
async def products(s: Session = Depends(session)):
    return await s.lend("list_products")


# ---------- brief ----------

BRIEF_SYSTEM = """You prepare a financial advisor for a client meeting at a fictional bank. Use ONLY the facts,
notes and lender results given. Return JSON: {"bullets": [5 short bullets], "questions": [up to 3 questions to
re-confirm stale or missing facts], "voice": "a 60-word spoken briefing"}. Mention dates for changes.
Never give investment or tax advice; frame lending results as pre-qualification only."""


@app.get("/api/clients/{cid}/brief")
async def brief(cid: str, today: str | None = None, s: Session = Depends(session)):
    today = today or config.DEMO_TODAY.isoformat()
    prof, fs, notes, hits, grid = await asyncio.gather(
        s.recall("client_profile", client_id=cid),
        s.recall("get_facts", client_id=cid, today=today, purpose="meeting brief"),
        s.recall("recent_notes", client_id=cid, n=3, before=today),
        s.recall("recall_memory", client_id=cid, query="concerns, plans, upcoming decisions, open questions",
                 k=4, purpose="meeting brief"),
        s.lend("prequalify", client_id=cid, today=today),
    )
    stale = [f for f in fs if f["freshness"] == "stale"]
    out = {"profile": prof, "facts": fs, "stale": stale, "prequal": grid, "notes": notes, "recalled": hits}
    out["brief"] = fallback_brief(prof, fs, stale, grid, today)
    if llm.available():
        try:
            out["brief"] = _llm_brief(prof, fs, notes, hits, grid, today)
        except Exception as e:  # quota / network: keep the deterministic brief
            out["brief"]["note"] = f"LLM unavailable ({type(e).__name__}); deterministic brief shown"
    return out


def fallback_brief(prof, fs, stale, grid, today):
    """A brief built from memory alone, no LLM: recent changes, stale facts, lending outcomes."""
    recent = sorted([f for f in fs if f["freshness"] == "fresh"], key=lambda f: f["valid_from"], reverse=True)[:3]
    fmtv = lambda v: f"${v:,.0f}" if isinstance(v, (int, float)) and abs(v) >= 1000 else str(v).replace("_", " ")
    bullets = [f"{f['attribute'].replace('_', ' ').capitalize()} is {fmtv(f['value'])} since {f['valid_from']}." for f in recent]
    best = {}
    for g in grid:
        if g["outcome"] in ("Approved", "Conditional"):
            best.setdefault(g["product"], []).append(f"{g['lender']} ({g['outcome']})")
    for p, ls in best.items():
        bullets.append(f"{p.replace('_', ' ').capitalize()}: pre-qualifies at {', '.join(ls)}.")
    if stale:
        bullets.append(f"{len(stale)} fact(s) are past their shelf life and excluded from lending decisions.")
    voice = f"Briefing for {prof['name']}. " + " ".join(bullets[:4])
    return {"bullets": bullets[:5], "questions": [f"Can you confirm your current {f['attribute'].replace('_', ' ')}?" for f in stale[:3]],
            "voice": voice}


def _llm_brief(prof, fs, notes, hits, grid, today):
    ctx = json.dumps({
        "client": prof, "today": today,
        "facts": [{k: f[k] for k in ("attribute", "value", "valid_from", "freshness", "last_confirmed")} for f in fs],
        "recent_notes": [{"date": n["date"], "text": n["text"]} for n in notes],
        "recalled": [{"date": h["date"], "text": h["text"]} for h in hits],
        "lending": [{"lender": g["lender"], "product": g["product"], "outcome": g["outcome"],
                     "why": [x["reason"] for x in g["failed"] + g["missing"]]} for g in grid],
    }, default=str)
    return llm.as_json(BRIEF_SYSTEM, ctx, temperature=0.2)


# ---------- write-back & forgetting ----------

class WriteBack(BaseModel):
    text: str
    meeting_date: str | None = None


@app.post("/api/clients/{cid}/writeback")
async def writeback(cid: str, body: WriteBack, s: Session = Depends(session)):
    return await s.recall("record_meeting", client_id=cid, text=body.text, meeting_date=body.meeting_date)


class Review(BaseModel):
    decision: str
    value: str | None = None


@app.post("/api/facts/{fid}/review")
async def review(fid: str, body: Review, s: Session = Depends(session)):
    return await s.recall("review_fact", fact_id=fid, decision=body.decision, value=body.value)


class Reason(BaseModel):
    reason: str


@app.post("/api/notes/{nid}/forget")
async def forget_note(nid: str, body: Reason, s: Session = Depends(session)):
    return await s.recall("forget_note", note_id=nid, reason=body.reason)


@app.post("/api/clients/{cid}/forget")
async def forget_client(cid: str, body: Reason, s: Session = Depends(session)):
    return await s.recall("forget_client", client_id=cid, reason=body.reason)


@app.get("/api/ledger")
async def ledger(limit: int = 100, client_id: str | None = None, s: Session = Depends(session)):
    return await s.recall("access_ledger", limit=limit, client_id=client_id)


# ---------- agent chat (LLM tool loop over both MCP servers) ----------

class Chat(BaseModel):
    message: str
    client_id: str | None = None
    today: str | None = None
    history: list[dict] = []


AGENT_SYSTEM = """You are RECALL.OS, an advisor-prep agent at Maple Harbour Bank (fictional). You help {name}
({role}). Today is {today}.

Bank client directory (names and ids only, not memory): {directory}

Rules:
- Use the tools to answer; never guess client facts.
- Always pass the client_id of the client the user is asking about, taken from the directory above. If the user
  names a client, use THAT client's id, even if it is not the one in focus.
- Never attribute one client's facts to another client. Every fact you state must come from a tool result for that
  same client_id.
- Each tool call is access-checked and logged. If a call is blocked, tell the user plainly that access was blocked
  and logged, and do not try to work around it (no other tools, no other client's data).
- Lending results are pre-qualification from deterministic lender rules, not advice.
- Be concise. Plain text, no markdown headings.{focus}"""

DIRECTORY = "c1 = Noah Tremblay; c2 = Elena Marchetti; c3 = Kofi Mensah"


@app.post("/api/chat")
async def chat(body: Chat, s: Session = Depends(session)):
    if not llm.available():
        raise HTTPException(400, "No LLM key set")
    tools, where = [], {}
    for url in (R, L):
        for t in await mcp_client.list_tools(url, s.token):
            where[t.name] = url
            tools.append({"type": "function", "function": {"name": t.name, "description": t.description or "",
                                                           "parameters": t.input_schema or {"type": "object", "properties": {}}}})
    focus = f"\nThe advisor currently has client_id={body.client_id} open on screen." if body.client_id else ""
    msgs = [{"role": "system", "content": AGENT_SYSTEM.format(name=s.user["name"], role=s.user["role"], directory=DIRECTORY,
                                                             today=body.today or config.DEMO_TODAY.isoformat(), focus=focus)},
            *body.history[-8:], {"role": "user", "content": body.message}]
    trace = []
    for _ in range(6):
        r = llm.complete(messages=msgs, tools=tools, temperature=0.2)
        m = r.choices[0].message
        if not m.tool_calls:
            return {"answer": m.content, "trace": trace}
        msgs.append({"role": "assistant", "content": m.content, "tool_calls": [tc.model_dump() for tc in m.tool_calls]})
        for tc in m.tool_calls:
            args = json.loads(tc.function.arguments or "{}")
            try:
                res = await mcp_client.call(where[tc.function.name], s.token, tc.function.name, args)
                ok = True
            except mcp_client.ToolError as e:
                res, ok = {"error": str(e)}, False
            trace.append({"tool": tc.function.name, "args": args, "ok": ok})
            msgs.append({"role": "tool", "tool_call_id": tc.id, "content": json.dumps(res, default=str)[:12000]})
    return {"answer": "I stopped after 6 tool steps.", "trace": trace}


# ---------- voice (ElevenLabs) ----------

class TTS(BaseModel):
    text: str


@app.post("/api/voice/tts")
async def tts(body: TTS, s: Session = Depends(session)):
    if not config.ELEVENLABS_API_KEY:
        raise HTTPException(400, "ELEVENLABS_API_KEY not set")
    async with httpx.AsyncClient(timeout=60) as c:
        r = await c.post(f"https://api.elevenlabs.io/v1/text-to-speech/{config.ELEVENLABS_VOICE_ID}",
                         headers={"xi-api-key": config.ELEVENLABS_API_KEY},
                         json={"text": body.text[:2500], "model_id": "eleven_multilingual_v2"})
    if r.status_code != 200:
        raise HTTPException(502, f"ElevenLabs TTS failed: {r.text[:200]}")
    return Response(r.content, media_type="audio/mpeg")


@app.post("/api/voice/stt")
async def stt(audio: UploadFile = File(...), s: Session = Depends(session)):
    if not config.ELEVENLABS_API_KEY:
        raise HTTPException(400, "ELEVENLABS_API_KEY not set")
    data = await audio.read()
    async with httpx.AsyncClient(timeout=120) as c:
        r = await c.post("https://api.elevenlabs.io/v1/speech-to-text",
                         headers={"xi-api-key": config.ELEVENLABS_API_KEY},
                         data={"model_id": "scribe_v1"},
                         files={"file": (audio.filename or "note.webm", data, audio.content_type or "audio/webm")})
    if r.status_code != 200:
        raise HTTPException(502, f"ElevenLabs STT failed: {r.text[:200]}")
    return {"text": r.json().get("text", "")}
