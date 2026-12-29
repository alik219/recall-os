# RECALL.OS: demo script

Judging: technical demo 35% · implementation difficulty 30% · impact 20% · creativity 15%.
Round 1 gives you about 3 minutes plus 1-2 minutes of Q&A. The finals give 3 minutes plus 2 minutes of Q&A, with equal weights.

## Before you present (5 minutes)

1. Reset the data so the demo starts clean (this also resets the ledger and client keys). Stop any running servers first:
   - `.venv\Scripts\python.exe scripts\seed.py`
   - `.venv\Scripts\python.exe scripts\run_all.py`
   - in `web\`: `npm run dev`, then open http://localhost:5173
2. Warm up: sign in as Sam, open Elena once (Brief, then Decision difference), then sign out. The first calls are slower.
3. Keep two browser tabs ready: **Tab A** signed in as **Sam**, **Tab B** signed in as **Priya** (compliance).
4. Make sure the Today slider shows **2026-11-14**. Zoom the browser to about 110% so the back row can read it.
5. Backup: a screen recording of the full run, in case the venue Wi-Fi or an API quota fails.

---

## Live demo (3:00)

### 0:00-0:20 · The problem (no clicks, Tab A on Sam's home)
> "Advisors meet clients every month for years. An AI that remembers all of that is powerful, and dangerous:
> one client's data leaking into another's, an old fact driving a lending decision, a deleted client still sitting
> in a vector index. RECALL.OS is advisor memory you can govern, and *prove*."

### 0:20-0:40 · Isolation (Home → Bank client directory)
- Click **Request** next to **Kofi Mensah** (Lee's client).
- Red toast: *"Access blocked: Kofi Mensah is not a client of Sam Okafor. This attempt was logged."*
> "Identity comes from a signed token checked by our MCP server, never from what the model asks for.
> Every vector search has a client pre-filter set by server code, and each client's memory is encrypted with their own key."

### 0:40-1:05 · Memory that knows when it's stale (Elena → Brief)
- Click **Elena Marchetti** → **Brief**.
- Point at the **Needs re-confirmation** panel, then the **lender grid**: Mortgage is *Conditional* at Maple Harbour.
> "24 meetings of memory. Every fact has a shelf life: stale facts are flagged and kept out of lending decisions.
> These results come from versioned lender rules in MongoDB, not from the LLM."

### 1:05-1:45 · Proof that memory changed the decision (Decision difference) ← the money shot
- Click the **Mortgage / Maple Harbour** cell (or the **Decision difference** tab).
- Read the three columns: **Without memory: Approved · Stale memory: Approved · Governed memory: Conditional.**
- Point at **Why it changed**: *employment changed from partner to self-employed (since 2026-07-01).*
> "We don't just show the memories the model saw. We replay the decision without memory, with stale memory and with
> governed memory, then remove or roll back each fact and re-run the rules. Rolling back this one fact flips the
> decision. Without memory, we'd have pre-approved a mortgage she doesn't qualify for yet."

- Click **Explain with AI** (green button). A dark card narrates the result in plain English, with a next step.
> "The AI explains the decision, but it doesn't make it. It narrates a deterministic result."

### Optional AI moment (+15 s if you have time): the copilot
- Click **Ask RECALL AI** (bottom right), then the suggestion **"Show me Kofi Mensah's revenue."**
- The copilot calls `get_facts` for Kofi, gets **blocked**, and says so. The red `✕ get_facts` chip shows the tool call.
> "Even the AI agent can't get around the access check: it hits the same MCP gate, and the attempt is logged."

### 1:45-2:05 · Time travel (Memory timeline + Today slider)
- Click **Memory timeline**: the superseded *partner* fact is struck through and linked to *self-employed*.
> "Facts are bi-temporal: when something was true, and when we learned it. Corrections supersede; they never overwrite."
- Drag **Today** to about **2027-08**: chips turn amber (stale). Click **reset**.

### 2:05-2:35 · Correcting memory (Write-back)
- **Write-back** tab. Click the mic and speak, or paste:
  > *Elena says she paid off the car loan last month, so her only debt payment now is the mortgage at about 6,500 a month. She expects around 350,000 income this year from the practice.*
- Click **Extract facts**. Two pending facts appear, each with an amber **Contradicts memory** card.
- Click **Approve** on the income fact.
> "New notes never write straight to memory. The agent proposes, flags the contradiction, and the advisor approves.
> The old value stays in history."

### 2:35-2:55 · Audit and the right to be forgotten (Tab B: Priya)
- Show the **Access ledger**: the blocked Kofi attempt is a red row. Point at **Hash chain verified**.
> "Compliance sees who read which memory, when and why, but never the content itself."
- Click **Forget** on **Noah Tremblay** → **Destroy key**. Toast: *notes and facts are now unreadable*.
> "Forgetting a client destroys their encryption key and their embeddings: crypto-shredding, so even backups are unreadable."

### 2:55-3:00 · Close
> "RECALL.OS: memory that's isolated, expires, corrects, forgets, and proves it changed the decision. Built today on MongoDB Atlas."

**If you run short on time, cut in this order:** time travel → write-back → forget. **Never cut** the Decision difference.

---

## 1-minute submission video

| Time | Screen | Voiceover |
|---|---|---|
| 0:00-0:08 | Sam's home | "RECALL.OS gives financial advisors years of client memory that's governed and provable, built on MongoDB Atlas." |
| 0:08-0:16 | Click Request on Kofi → blocked toast | "Each advisor can only reach their own clients. Identity comes from a signed token, and every attempt is logged." |
| 0:16-0:32 | Elena → Decision difference | "We replay each lending decision without memory, with stale memory, and with governed memory. Ablation proves which fact flipped it: Elena's move to self-employment." |
| 0:32-0:42 | Timeline + Today slider | "Facts are bi-temporal and expire, so stale facts never drive a decision." |
| 0:42-0:52 | Write-back: extract → contradiction → approve | "New notes become pending facts, contradictions get flagged, and the advisor approves." |
| 0:52-1:00 | Priya: ledger verified → Forget client | "A hash-chained audit trail, and crypto-shredding for the right to be forgotten. All built today." |

---

## Q&A cheat sheet

- **"Isn't this just RAG?"** Retrieval is one of five tools. Decisions come from deterministic rules over bi-temporal facts, and ablation proves causality. The LLM never decides eligibility.
- **"How do you stop leakage if the model is jailbroken?"** The model can't name an identity, and the token sets it. The `client_id` pre-filter is added by server code. lending-mcp has no database access to facts at all; it has to go through recall-mcp with the caller's own token.
- **"How do you prove memory changed behaviour?"** Counterfactual replay plus ablation: remove or roll back each fact and re-run the deterministic rules. A flip proves cause. That's different from "it was in the prompt".
- **"What about expired memory?"** Each fact type has a shelf life (e.g. debt 180 days, income 365). Stale facts are still shown but excluded from decisions, and the brief asks the advisor to re-confirm them.
- **"Right to be forgotten?"** Each client has a per-client data key wrapped by a master key. Deleting the key makes every copy unreadable, embeddings are hard-deleted, and the ledger keeps a deletion record with no content.
- **"Can the audit log be edited?"** Each entry hashes the previous one, and Verify walks the chain. (Next step: an insert-only database role, so the app user can't update or delete ledger entries at all.)
- **"Why MongoDB?"** Flexible fact documents with `$jsonSchema` validation, Vector Search with pre-filters on the same data, rules stored as versioned documents, atomic counters for the ledger. One data platform for memory, policy and audit.
- **"Impact?"** Advisors re-ask clients the same questions every meeting, and stale data drives bad credit decisions. Regulators require knowing what you knew and when. This gives both.
- **"What did you build today?"** Everything in the repo: both MCP servers, the memory model, encryption and ledger, the rule engine with replay and ablation, the API and agent, and the React app.

## Who does what (team of 4)
- **Driver:** clicks through Tab A and Tab B.
- **Speaker:** says the lines above.
- **Backup:** has the screen recording ready, and watches the time.
- **Q&A lead:** owns the cheat sheet.
