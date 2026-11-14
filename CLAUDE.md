# RECALL.OS

## Goal
Hackathon project (MongoDB "Agents in Context" Toronto, 2026-11-14, Track 2: Memory You Can Govern).
An advisor-prep agent with governed per-client memory for a FICTIONAL bank (Maple Harbour Bank) and fictional
lenders (Cedarline Trust, Granite Ridge Credit Union). Synthetic data only; nothing from the user's employer.
Design decisions were settled in a grilling session in the MongoDB-Hack project (see README "How it works").

## Layout
- `recall/` core: `memory.py` (access checks, bi-temporal facts, recall, write-back, forgetting), `crypto.py`
  (per-client envelope keys, crypto-shredding), `ledger.py` (hash-chained access ledger), `rules.py` + `lending.py`
  (deterministic lender rules, counterfactual replay, ablation), `vocab.py` (fact attributes + shelf lives).
- `servers/recall_mcp.py` (:8101) and `servers/lending_mcp.py` (:8102): MCP servers, JWT bearer auth.
  lending-mcp reads memory only through recall-mcp with the caller's token.
- `api/main.py` (:8000): FastAPI for the React app, plus the LLM chat agent and ElevenLabs voice.
- `web/`: React + Vite + Tailwind. Frontend design will come from the user's Figma file.
- `data/personas/*.json` client specs -> `scripts/generate.py` -> `data/generated/` -> `scripts/seed.py`.

## Run
- `.venv\Scripts\python.exe scripts\make_secrets.py` once, then fill MONGODB_URI and API keys in `.env`.
- `.venv\Scripts\python.exe scripts\generate.py`, then `.venv\Scripts\python.exe scripts\seed.py`.
- `.venv\Scripts\python.exe scripts\run_all.py` and, in `web/`, `npm run dev` (http://localhost:5173).
- Tests: `.venv\Scripts\python.exe -m pytest -q tests`.

## How I work here
- User commits and pushes themselves; give commands one per code block.
- Must use the hackathon Atlas Sandbox cluster. Repo must be public at submission (5:00 PM).
