# RECALL.OS: governed memory for financial advisors

**MongoDB "Agents in Context" Toronto hackathon · Track 2: Memory You Can Govern · built on 2026-11-14**

An advisor-prep agent for a **fictional** bank (Maple Harbour Bank). It remembers years of monthly client meetings,
and that memory changes what it does: it pre-qualifies clients for lending products across three fictional lenders.
The memory is governed. Each client's memory is isolated, facts expire, corrections propagate, a client can be
crypto-shredded, and every read is in a tamper-evident ledger. You can also **prove** which memory changed a decision.

> All clients, lenders, rules and numbers are synthetic and illustrative. Not financial advice.

## How it answers the track's three questions

| Question | RECALL.OS |
|---|---|
| **Keep one client's memory from leaking into another's** | Identity comes only from a signed JWT verified by the MCP server, never from tool arguments. Every memory tool goes through one gate (`memory.authorize`) that checks advisor-of-record, and every `$vectorSearch` has a server-set `client_id` pre-filter. Each client's notes and facts are encrypted with their **own data key** (AES-GCM envelope encryption). Every read, allowed or blocked, lands in a **hash-chained access ledger**. |
| **Fix or drop a memory that turns out wrong or expired** | Facts are **bi-temporal** (`valid_from/valid_to` and `recorded_at/superseded_at`): a correction supersedes, it never overwrites, so you can replay what we believed on any date. Each fact type has a **shelf life**: stale facts are flagged "re-confirm" and kept out of lending decisions. **Write-back** extracts facts from post-meeting notes as *pending*, flags contradictions, and waits for the advisor to approve. **Forget a note** cascades to every fact derived from it and reopens what it had superseded. **Forget a client** destroys their key (crypto-shred) and deletes embeddings. |
| **Prove memory changed behaviour** | Lending decisions come from **deterministic, versioned rules** stored in MongoDB, not the LLM. The agent replays each decision three ways (no memory / stale memory / governed memory), then runs **ablation**: it removes or rolls back each fact and re-runs the rules. The fact whose rollback flips the decision is the proven cause. |

## Demo stories (all from the seeded data)

| Client | Advisor | Product @ Maple Harbour | No memory | Stale memory | Governed memory | Proven cause |
|---|---|---|---|---|---|---|
| Noah Tremblay, student → analyst | Sam | Personal line of credit | Declined | Declined | **Approved** | income $16k → $68k (Sep 2026) |
| Elena Marchetti, lawyer | Sam | Mortgage | Approved | Approved | **Conditional** | partner → self-employed (Jul 2026) |
| Kofi Mensah, robotics founder | Lee | Business credit card | Conditional | Approved | **Conditional** | revenue $2.4M → $1.1M (lost largest customer) |

## Architecture

```
React (Vite + Tailwind) ──► FastAPI (api/main.py) ── LLM agent loop (Gemini / OpenAI-compatible) + ElevenLabs voice
                                 │  every call carries the signed-in user's JWT
                 ┌───────────────┴────────────────┐
                 ▼                                ▼
       recall-mcp :8101 (MCP)            lending-mcp :8102 (MCP)
  governed memory: authorize →           deterministic lender rules; reads memory
  bi-temporal facts, recall,             ONLY through recall-mcp with the caller's
  write-back, forget, ledger             token → replay + ablation
                 │                                │
                 └──────────── MongoDB Atlas ─────┘
  notes (encrypted text + Voyage embeddings, Atlas Vector Search with client_id filter)
  facts (bi-temporal, encrypted values) · client_keys (wrapped per-client DEKs)
  access_ledger (append-only, sha256 hash chain) · lender_rules (versioned JSON) · $jsonSchema validation on all
```

MongoDB features used: Atlas Vector Search with pre-filters, `$jsonSchema` validators (`validationAction: error`),
compound/unique indexes, atomic counters for the ledger sequence, Voyage AI embeddings (`voyage-3.5` via Atlas).

## Run it

```
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
.venv\Scripts\python.exe scripts\make_secrets.py        # creates .env with JWT_SECRET + MASTER_KEY
# fill MONGODB_URI, GEMINI_API_KEY (or OPENAI_API_KEY), VOYAGE_API_KEY, ELEVENLABS_API_KEY in .env
.venv\Scripts\python.exe scripts\generate.py            # optional: regenerate notes from data/personas
.venv\Scripts\python.exe scripts\seed.py                # loads Atlas (drops demo collections)
.venv\Scripts\python.exe scripts\run_all.py             # recall-mcp, lending-mcp, API
cd web && npm install && npm run dev                    # http://localhost:5173
```

Tests: `.venv\Scripts\python.exe -m pytest -q tests` · end-to-end: `.venv\Scripts\python.exe scripts\smoke.py`

Add a client: drop a persona file in `data/personas/` (profile, dated facts, life events), then run generate and seed.
Add a lender or product: add a rule document to `data/lenders.json` (or insert it into `lender_rules`); no code change.

## What we built today

Everything in this repository was written during the hackathon on 2026-11-14: both MCP servers, the memory model,
encryption and ledger, the rule engine with replay and ablation, the API and agent, the React app, the persona specs and generated data.
Third-party pieces: MongoDB Atlas, the MCP Python SDK, FastAPI, React/Vite/Tailwind, Voyage AI, Gemini, ElevenLabs.
