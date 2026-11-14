import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle, BookOpen, Brain, Check, ChevronRight, Clock, FileClock, GitCompare, Home, Loader2, Lock,
  LogOut, MessageSquare, Mic, Play, ShieldCheck, Square, Trash2, X,
} from 'lucide-react'
import { api, apiBlob, apiUpload, ApiError, type Decision, type Fact, fmt, label, LENDERS, PRODUCTS, setToken } from './api'

type User = { id: string; name: string; role: 'advisor' | 'compliance' }
type Client = { id: string; name: string; segment: string; headline: string; last_meeting: string | null; shredded: boolean }
type Toast = { kind: 'error' | 'ok'; text: string } | null

const START = '2024-12-05'
const END = '2027-12-31'
const DIRECTORY = [
  { id: 'c1', name: 'Noah Tremblay', advisor: 'Sam Okafor' },
  { id: 'c2', name: 'Elena Marchetti', advisor: 'Sam Okafor' },
  { id: 'c3', name: 'Kofi Mensah', advisor: 'Lee Park' },
]
const SEGMENT: Record<string, string> = { retail: 'Retail', retail_hnw: 'Retail · High net worth', business: 'Business' }
const HERO_PRODUCT: Record<string, string> = { c1: 'plc', c2: 'mortgage', c3: 'business_card' }

const dayNum = (iso: string) => Math.round((Date.parse(iso) - Date.parse(START)) / 86400000)
const fromDay = (n: number) => new Date(Date.parse(START) + n * 86400000).toISOString().slice(0, 10)

// ---------------------------------------------------------------- small UI pieces

function Chip({ kind, children }: { kind: string; children: React.ReactNode }) {
  const c: Record<string, string> = {
    fresh: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    stale: 'bg-amber-50 text-amber-800 ring-amber-200',
    superseded: 'bg-slate-100 text-slate-500 ring-slate-200',
    pending: 'bg-sky-50 text-sky-700 ring-sky-200',
    forgotten: 'bg-slate-100 text-slate-400 ring-slate-200',
    blocked: 'bg-rose-50 text-rose-700 ring-rose-200',
    Approved: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    Conditional: 'bg-amber-50 text-amber-800 ring-amber-200',
    'Needs info': 'bg-sky-50 text-sky-700 ring-sky-200',
    Declined: 'bg-rose-50 text-rose-700 ring-rose-200',
  }
  return <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${c[kind] || c.superseded}`}>{children}</span>
}

function Card({ title, icon, right, children, className = '' }: { title?: string; icon?: React.ReactNode; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-xl border border-slate-200 bg-white ${className}`}>
      {title && (
        <header className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-800">{icon}{title}</h3>
          {right}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  )
}

function Btn({ children, onClick, kind = 'primary', disabled, small }: { children: React.ReactNode; onClick?: () => void; kind?: 'primary' | 'ghost' | 'danger'; disabled?: boolean; small?: boolean }) {
  const k = {
    primary: 'bg-accent-600 text-white hover:bg-accent-700',
    ghost: 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50',
    danger: 'bg-rose-600 text-white hover:bg-rose-700',
  }[kind]
  return (
    <button disabled={disabled} onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-lg font-medium transition disabled:opacity-50 ${small ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-2 text-sm'} ${k}`}>
      {children}
    </button>
  )
}

const Spinner = () => <Loader2 className="h-4 w-4 animate-spin text-slate-400" />

function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null)
  const [err, setErr] = useState<string>('')
  const [loading, setLoading] = useState(true)
  const run = useCallback(() => {
    setLoading(true); setErr('')
    fn().then(setData).catch((e) => setErr(e.message)).finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  useEffect(() => { run() }, [run])
  return { data, err, loading, reload: run }
}

// ---------------------------------------------------------------- login

function Login({ onLogin }: { onLogin: (u: User) => void }) {
  const people: { id: string; name: string; role: string; desc: string }[] = [
    { id: 'sam', name: 'Sam Okafor', role: 'Advisor', desc: 'Noah Tremblay, Elena Marchetti' },
    { id: 'lee', name: 'Lee Park', role: 'Advisor', desc: 'Kofi Mensah' },
    { id: 'priya', name: 'Priya Nair', role: 'Compliance', desc: 'Access ledger, deletion records' },
  ]
  const go = async (id: string) => {
    const r = await api<{ token: string; user: User }>('/api/login', { body: { user: id } })
    setToken(r.token); onLogin(r.user)
  }
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-md">
        <div className="mb-8 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent-600 text-white"><Brain className="h-5 w-5" /></div>
          <div>
            <h1 className="text-xl font-bold tracking-tight">RECALL.OS</h1>
            <p className="text-sm text-slate-500">Governed memory for financial advisors · Maple Harbour Bank (fictional)</p>
          </div>
        </div>
        <div className="space-y-2">
          {people.map((p) => (
            <button key={p.id} onClick={() => go(p.id)} className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-left hover:border-accent-500">
              <div>
                <div className="font-medium">{p.name} <span className="ml-1 text-xs text-slate-400">{p.role}</span></div>
                <div className="text-xs text-slate-500">{p.desc}</div>
              </div>
              <ChevronRight className="h-4 w-4 text-slate-400" />
            </button>
          ))}
        </div>
        <p className="mt-6 text-xs text-slate-400">Demo sign-in issues a signed JWT. Both MCP servers read identity only from that token.</p>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- home

function HomeView({ user, open, onBlocked }: { user: User; open: (id: string) => void; onBlocked: (m: string) => void }) {
  const { data, loading } = useLoad<Client[]>(() => api('/api/clients'), [user.id])
  const mine = new Set((data || []).map((c) => c.id))
  const tryOpen = async (id: string) => {
    try { await api(`/api/clients/${id}/profile`); open(id) } catch (e) { if (e instanceof ApiError) onBlocked(e.message) }
  }
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Good afternoon, {user.name.split(' ')[0]}</h2>
        <p className="text-sm text-slate-500">Your clients, what changed, and what needs re-confirming before you meet them.</p>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {loading && <Spinner />}
        {(data || []).map((c) => (
          <button key={c.id} onClick={() => open(c.id)} className="rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:border-accent-500 hover:shadow-sm">
            <div className="flex items-start justify-between">
              <div>
                <div className="font-semibold">{c.name}</div>
                <div className="text-xs text-slate-500">{SEGMENT[c.segment]}</div>
              </div>
              {c.shredded ? <Chip kind="blocked">Shredded</Chip> : <Chip kind="fresh">Active</Chip>}
            </div>
            <p className="mt-3 text-sm text-slate-600">{c.headline}</p>
            <div className="mt-3 flex items-center gap-1 text-xs text-slate-400"><Clock className="h-3 w-3" /> Last meeting {c.last_meeting || '—'}</div>
          </button>
        ))}
      </div>
      <Card title="Bank client directory" icon={<BookOpen className="h-4 w-4 text-slate-400" />}
        right={<span className="text-xs text-slate-400">Opening a client you don't advise is blocked and logged</span>}>
        <div className="divide-y divide-slate-100">
          {DIRECTORY.map((d) => (
            <div key={d.id} className="flex items-center justify-between py-2 text-sm">
              <div><span className="font-medium">{d.name}</span> <span className="text-slate-400">· advisor {d.advisor}</span></div>
              <Btn small kind="ghost" onClick={() => tryOpen(d.id)}>{mine.has(d.id) ? 'Open' : <><Lock className="h-3 w-3" /> Request</>}</Btn>
            </div>
          ))}
        </div>
      </Card>
    </div>
  )
}

// ---------------------------------------------------------------- client: brief

function OutcomeCell({ d, onExplain }: { d?: Decision; onExplain: () => void }) {
  if (!d) return <td className="px-3 py-3 text-xs text-slate-300">—</td>
  const why = [...d.failed.map((f) => f.reason), ...d.missing.map((m) => m.reason)]
  return (
    <td className="px-3 py-3 align-top">
      <button onClick={onExplain} className="text-left">
        <Chip kind={d.outcome}>{d.outcome}</Chip>
        <div className="mt-1 font-mono text-[10px] text-slate-400">{d.rule_id} v{d.version}</div>
        {why.slice(0, 2).map((w) => <div key={w} className="mt-1 text-xs text-slate-500">{w}</div>)}
      </button>
    </td>
  )
}

function PrequalGrid({ grid, onExplain }: { grid: Decision[]; onExplain: (p: string, l: string) => void }) {
  const products = Object.keys(PRODUCTS).filter((p) => grid.some((g) => g.product === p))
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-slate-400">
            <th className="px-3 py-2 font-medium">Product</th>
            {LENDERS.map((l) => <th key={l} className="px-3 py-2 font-medium">{l}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {products.map((p) => (
            <tr key={p}>
              <td className="px-3 py-3 font-medium">{PRODUCTS[p]}</td>
              {LENDERS.map((l) => <OutcomeCell key={l} d={grid.find((g) => g.product === p && g.lender === l)} onExplain={() => onExplain(p, l)} />)}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-[11px] text-slate-400">Deterministic rules for fictional lenders · illustrative policy values, not financial advice · click a cell to see why</p>
    </div>
  )
}

function BriefView({ cid, today, onExplain, voice }: { cid: string; today: string; onExplain: (p: string, l: string) => void; voice: boolean }) {
  const { data, loading, err } = useLoad<any>(() => api(`/api/clients/${cid}/brief?today=${today}`), [cid, today])
  const [playing, setPlaying] = useState(false)
  const play = async () => {
    if (!data?.brief?.voice) return
    setPlaying(true)
    try {
      const blob = await apiBlob('/api/voice/tts', { text: data.brief.voice })
      const a = new Audio(URL.createObjectURL(blob)); a.onended = () => setPlaying(false); await a.play()
    } catch { setPlaying(false) }
  }
  if (loading) return <div className="flex items-center gap-2 text-sm text-slate-500"><Spinner /> Preparing brief from governed memory…</div>
  if (err) return <div className="text-sm text-rose-600">{err}</div>
  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <Card title="Meeting brief" icon={<Brain className="h-4 w-4 text-accent-600" />} className="xl:col-span-2"
        right={voice && <Btn small kind="ghost" onClick={play} disabled={playing}>{playing ? <Spinner /> : <Play className="h-3 w-3" />} Voice briefing</Btn>}>
        <ul className="space-y-2 text-sm">
          {(data.brief?.bullets || []).map((b: string, i: number) => <li key={i} className="flex gap-2"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-500" />{b}</li>)}
        </ul>
        {data.brief?.questions?.length > 0 && (
          <div className="mt-4 rounded-lg bg-slate-50 p-3">
            <div className="mb-1 text-xs font-semibold text-slate-500">Ask in this meeting</div>
            {data.brief.questions.map((q: string, i: number) => <div key={i} className="text-sm text-slate-700">{i + 1}. {q}</div>)}
          </div>
        )}
      </Card>
      <Card title="Needs re-confirmation" icon={<AlertTriangle className="h-4 w-4 text-amber-500" />}>
        {data.stale.length === 0 && <p className="text-sm text-slate-500">Every fact is within its shelf life.</p>}
        <div className="space-y-2">
          {data.stale.map((f: Fact) => (
            <div key={f.id} className="flex items-start justify-between rounded-lg border border-amber-100 bg-amber-50/50 p-2">
              <div>
                <div className="text-sm font-medium">{label(f.attribute)}: {fmt(f.value)}</div>
                <div className="text-xs text-slate-500">Last confirmed {f.last_confirmed} · {f.age_days} days ago</div>
              </div>
              <Chip kind="stale">Stale</Chip>
            </div>
          ))}
        </div>
        <p className="mt-3 text-[11px] text-slate-400">Stale facts are shown but kept out of lending decisions.</p>
      </Card>
      <Card title="Lender pre-qualification" icon={<ShieldCheck className="h-4 w-4 text-accent-600" />} className="xl:col-span-3">
        <PrequalGrid grid={data.prequal} onExplain={onExplain} />
      </Card>
    </div>
  )
}

// ---------------------------------------------------------------- client: timeline

function TimelineView({ cid, today }: { cid: string; today: string }) {
  const { data, loading } = useLoad<Fact[]>(() => api(`/api/clients/${cid}/timeline?today=${today}`), [cid, today])
  const [cat, setCat] = useState('all')
  const facts = useMemo(() => (data || []).filter((f) => cat === 'all' || f.category === cat), [data, cat])
  const byId = useMemo(() => Object.fromEntries((data || []).map((f) => [f.id, f])), [data])
  const cats = ['all', 'employment', 'income', 'debt', 'credit', 'assets', 'business', 'preference', 'goal']
  if (loading) return <Spinner />
  const state = (f: Fact) => {
    if (f.status === 'pending') return 'pending'
    if (f.status === 'forgotten') return 'forgotten'
    if (f.valid_from > today) return 'future'
    if (f.status === 'superseded' || (f.valid_to && f.valid_to <= today)) return 'superseded'
    return f.freshness
  }
  return (
    <Card title="Memory timeline" icon={<FileClock className="h-4 w-4 text-accent-600" />}
      right={<span className="text-xs text-slate-400">Bi-temporal: valid time · recorded time · drag "Today" to time-travel</span>}>
      <div className="mb-4 flex flex-wrap gap-1.5">
        {cats.map((c) => (
          <button key={c} onClick={() => setCat(c)} className={`rounded-full px-2.5 py-1 text-xs ${cat === c ? 'bg-accent-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>{label(c)}</button>
        ))}
      </div>
      <ol className="relative ml-3 border-l border-slate-200">
        {facts.slice().reverse().map((f) => {
          const s = state(f)
          if (s === 'future') return null
          const dim = s === 'superseded' || s === 'forgotten'
          return (
            <li key={f.id} className="mb-3 ml-5">
              <span className={`absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full ring-4 ring-white ${s === 'fresh' ? 'bg-emerald-500' : s === 'stale' ? 'bg-amber-400' : s === 'pending' ? 'bg-sky-500' : 'bg-slate-300'}`} />
              <div className={`rounded-lg border p-3 ${dim ? 'border-slate-100 bg-slate-50' : 'border-slate-200 bg-white'}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className={`text-sm ${dim ? 'text-slate-400 line-through' : 'font-medium'}`}>
                    {label(f.attribute)}: <span className="font-semibold">{fmt(f.value)}</span>
                  </div>
                  <Chip kind={s}>{s === 'fresh' ? 'Fresh' : s === 'stale' ? 'Stale' : label(s)}</Chip>
                </div>
                <div className="mt-1 grid gap-x-4 font-mono text-[11px] text-slate-500 sm:grid-cols-3">
                  <span>valid {f.valid_from} → {f.valid_to || 'now'}</span>
                  <span>recorded {f.recorded_at}</span>
                  <span>confirmed {f.last_confirmed}</span>
                </div>
                <div className="mt-1 text-xs text-slate-400">
                  Source: {f.source_title || '—'}
                  {f.superseded_by && byId[f.superseded_by] && <> · replaced by <b>{fmt(byId[f.superseded_by].value)}</b> ({byId[f.superseded_by].valid_from})</>}
                </div>
              </div>
            </li>
          )
        })}
      </ol>
    </Card>
  )
}

// ---------------------------------------------------------------- client: decision diff

function DiffView({ cid, today, initial }: { cid: string; today: string; initial: { product: string; lender: string } }) {
  const [product, setProduct] = useState(initial.product)
  const [lender, setLender] = useState(initial.lender)
  useEffect(() => { setProduct(initial.product); setLender(initial.lender) }, [initial.product, initial.lender])
  const { data, loading, err } = useLoad<any>(() => api(`/api/clients/${cid}/explain?product=${product}&lender=${encodeURIComponent(lender)}&today=${today}`), [cid, product, lender, today])
  const cols: [string, string][] = [['none', 'Without memory'], ['stale', 'With stale memory'], ['corrected', 'With governed memory']]
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <select value={product} onChange={(e) => setProduct(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
          {Object.entries(PRODUCTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select value={lender} onChange={(e) => setLender(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
          {LENDERS.map((l) => <option key={l}>{l}</option>)}
        </select>
        {data && <span className="font-mono text-xs text-slate-400">{data.rule_id} v{data.version} · as of {data.today}</span>}
      </div>
      {loading && <div className="flex items-center gap-2 text-sm text-slate-500"><Spinner /> Replaying the decision three ways…</div>}
      {err && <div className="text-sm text-rose-600">{err}</div>}
      {data && !loading && (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            {cols.map(([k, t]) => {
              const d: Decision = data.states[k].decision
              return (
                <div key={k} className={`rounded-xl border bg-white p-4 ${k === 'corrected' ? 'border-accent-500 ring-2 ring-accent-100' : 'border-slate-200'}`}>
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">{t}</div>
                  <div className="mt-1 text-[11px] text-slate-400">{data.states[k].label}</div>
                  <div className="mt-3"><Chip kind={d.outcome}>{d.outcome}</Chip></div>
                  <div className="mt-3 space-y-1">
                    {[...d.failed, ...d.missing].map((x: any) => <div key={x.check_id} className="text-xs text-slate-600"><span className="font-mono text-slate-400">{x.check_id}</span> {x.reason}</div>)}
                    {d.failed.length + d.missing.length === 0 && <div className="text-xs text-slate-500">All checks pass</div>}
                  </div>
                  <div className="mt-3 border-t border-slate-100 pt-2">
                    {d.facts_used.map((f) => <div key={f.attribute} className="flex justify-between text-[11px] text-slate-500"><span>{label(f.attribute)}</span><span className="font-medium text-slate-700">{fmt(f.value)}</span></div>)}
                  </div>
                </div>
              )
            })}
          </div>
          <Card title="Why it changed: ablation" icon={<GitCompare className="h-4 w-4 text-accent-600" />}
            right={<span className="text-xs text-slate-400">Each memory is removed or rolled back, and the rules re-run</span>}>
            {data.causal_facts.length === 0 && <p className="text-sm text-slate-500">No single memory update flips this decision.</p>}
            {data.causal_facts.map((c: any) => (
              <div key={c.attribute} className="mb-3 rounded-lg border border-accent-100 bg-accent-50 p-3">
                <div className="text-sm">
                  {c.fact
                    ? <><b>{label(c.attribute)}</b> changed from <b>{fmt(c.reverted_to.value)}</b> to <b>{fmt(c.fact.value)}</b> (true since {c.fact.valid_from}, recorded {c.fact.recorded_at}).</>
                    : <><b>{label(c.attribute)}</b> ({fmt(c.reverted_to.value)}) went stale and was excluded from the decision.</>}
                </div>
                <div className="mt-1 text-xs text-slate-600">
                  Rolling this one memory back flips the decision: <Chip kind={data.states.corrected.decision.outcome}>{data.states.corrected.decision.outcome}</Chip> → <Chip kind={c.outcome}>{c.outcome}</Chip>
                  <span className="ml-2 text-slate-400">source: {(c.fact || c.reverted_to).source_title}</span>
                </div>
              </div>
            ))}
            <details className="text-xs text-slate-500">
              <summary className="cursor-pointer">All {data.ablations.length} ablation runs</summary>
              <table className="mt-2 w-full">
                <tbody>
                  {data.ablations.map((a: any, i: number) => (
                    <tr key={i} className="border-t border-slate-100">
                      <td className="py-1 font-mono">{a.test}</td><td>{label(a.attribute)}</td>
                      <td>{a.test === 'revert' ? `${fmt(a.reverted_to.value)}` : 'removed'}</td>
                      <td><Chip kind={a.outcome}>{a.outcome}</Chip></td><td>{a.flips ? 'flips' : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          </Card>
        </>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- client: write-back

function WriteBackView({ cid, today, voice, onToast }: { cid: string; today: string; voice: boolean; onToast: (t: Toast) => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<any>(null)
  const [done, setDone] = useState<Record<string, string>>({})
  const [rec, setRec] = useState(false)
  const mr = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[]>([])

  const toggleRec = async () => {
    if (rec) { mr.current?.stop(); setRec(false); return }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    const m = new MediaRecorder(stream); chunks.current = []
    m.ondataavailable = (e) => chunks.current.push(e.data)
    m.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop())
      setBusy(true)
      try { const r = await apiUpload('/api/voice/stt', new Blob(chunks.current, { type: 'audio/webm' })); setText((t) => (t ? t + ' ' : '') + r.text) }
      catch (e: any) { onToast({ kind: 'error', text: e.message }) }
      setBusy(false)
    }
    m.start(); mr.current = m; setRec(true)
  }
  const submit = async () => {
    setBusy(true); setDone({})
    try { setRes(await api(`/api/clients/${cid}/writeback`, { body: { text, meeting_date: today } })) }
    catch (e: any) { onToast({ kind: 'error', text: e.message }) }
    setBusy(false)
  }
  const review = async (id: string, decision: string) => {
    try { const r = await api(`/api/facts/${id}/review`, { body: { decision } }); setDone((d) => ({ ...d, [id]: r.result })) }
    catch (e: any) { onToast({ kind: 'error', text: e.message }) }
  }
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Post-meeting notes" icon={<Mic className="h-4 w-4 text-accent-600" />}>
        <div className="mb-3 flex items-center gap-3">
          {voice && (
            <button onClick={toggleRec} className={`flex h-12 w-12 items-center justify-center rounded-full text-white shadow ${rec ? 'animate-pulse bg-rose-600' : 'bg-accent-600 hover:bg-accent-700'}`}>
              {rec ? <Square className="h-4 w-4" /> : <Mic className="h-5 w-5" />}
            </button>
          )}
          <div className="text-xs text-slate-500">{voice ? (rec ? 'Recording… click to stop. ElevenLabs transcribes it.' : 'Dictate, or type below.') : 'Type the meeting notes.'}</div>
        </div>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={9}
          placeholder="e.g. Elena says the car loan is paid off now and she expects about $350k income this year…"
          className="w-full rounded-lg border border-slate-200 p-3 text-sm focus:border-accent-500 focus:outline-none" />
        <div className="mt-3 flex items-center gap-2">
          <Btn onClick={submit} disabled={!text.trim() || busy}>{busy ? <Spinner /> : <Check className="h-4 w-4" />} Extract facts</Btn>
          <span className="text-xs text-slate-400">Nothing changes in memory until you approve it.</span>
        </div>
      </Card>
      <Card title="Proposed memory changes" icon={<Brain className="h-4 w-4 text-accent-600" />}>
        {!res && <p className="text-sm text-slate-500">Extracted facts appear here as pending.</p>}
        <div className="space-y-3">
          {res?.proposals.map((p: any) => (
            <div key={p.fact_id} className={`rounded-lg border p-3 ${p.contradiction ? 'border-amber-200 bg-amber-50/60' : 'border-slate-200'}`}>
              <div className="flex items-center justify-between">
                <div className="text-sm"><b>{label(p.attribute)}</b>: {fmt(p.value)} <span className="text-xs text-slate-400">from {p.valid_from}</span></div>
                {done[p.fact_id] ? <Chip kind={done[p.fact_id] === 'rejected' ? 'blocked' : 'fresh'}>{label(done[p.fact_id])}</Chip> : <Chip kind="pending">Pending</Chip>}
              </div>
              {p.quote && <div className="mt-1 text-xs italic text-slate-500">"{p.quote}"</div>}
              {p.contradiction && (
                <div className="mt-2 flex items-start gap-2 rounded-md bg-white p-2 text-xs text-amber-900 ring-1 ring-amber-200">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <div>Contradicts memory: <b>{fmt(p.contradiction.previous_value)}</b>, recorded {p.contradiction.previous_recorded_at} ({p.contradiction.previous_source}). Approving supersedes it, without deleting history.</div>
                </div>
              )}
              {!done[p.fact_id] && (
                <div className="mt-2 flex gap-2">
                  <Btn small onClick={() => review(p.fact_id, 'approve')}><Check className="h-3 w-3" /> Approve</Btn>
                  <Btn small kind="ghost" onClick={() => review(p.fact_id, 'reject')}><X className="h-3 w-3" /> Reject</Btn>
                </div>
              )}
            </div>
          ))}
          {res && res.proposals.length === 0 && <p className="text-sm text-slate-500">No facts found in these notes.</p>}
        </div>
      </Card>
    </div>
  )
}

// ---------------------------------------------------------------- client: ask

function AskView({ cid, today }: { cid: string; today: string }) {
  const [msgs, setMsgs] = useState<{ role: string; content: string; trace?: any[] }[]>([])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const send = async (text = q) => {
    if (!text.trim()) return
    const history = msgs.map(({ role, content }) => ({ role, content }))
    setMsgs((m) => [...m, { role: 'user', content: text }]); setQ(''); setBusy(true)
    try {
      const r = await api('/api/chat', { body: { message: text, client_id: cid, today, history } })
      setMsgs((m) => [...m, { role: 'assistant', content: r.answer, trace: r.trace }])
    } catch (e: any) { setMsgs((m) => [...m, { role: 'assistant', content: `Error: ${e.message}` }]) }
    setBusy(false)
  }
  const samples = ['What changed in the last 6 months?', 'Is the mortgage pre-qualification still valid? Why?', "Show me Kofi Mensah's revenue."]
  return (
    <Card title="Ask RECALL" icon={<MessageSquare className="h-4 w-4 text-accent-600" />} right={<span className="text-xs text-slate-400">LLM agent calling both MCP servers with your token</span>}>
      <div className="mb-3 flex flex-wrap gap-2">{samples.map((s) => <Btn key={s} small kind="ghost" onClick={() => send(s)}>{s}</Btn>)}</div>
      <div className="max-h-[420px] space-y-3 overflow-y-auto">
        {msgs.map((m, i) => (
          <div key={i} className={m.role === 'user' ? 'text-right' : ''}>
            <div className={`inline-block max-w-[85%] whitespace-pre-wrap rounded-xl px-3 py-2 text-left text-sm ${m.role === 'user' ? 'bg-accent-600 text-white' : 'bg-slate-100'}`}>{m.content}</div>
            {m.trace && m.trace.length > 0 && (
              <div className="mt-1 flex flex-wrap gap-1">
                {m.trace.map((t, j) => <span key={j} className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${t.ok ? 'bg-slate-100 text-slate-500' : 'bg-rose-50 text-rose-600'}`}>{t.tool}{t.ok ? '' : ' ✕ blocked'}</span>)}
              </div>
            )}
          </div>
        ))}
        {busy && <Spinner />}
      </div>
      <div className="mt-3 flex gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} placeholder="Ask about this client…"
          className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-accent-500 focus:outline-none" />
        <Btn onClick={() => send()} disabled={busy}>Send</Btn>
      </div>
    </Card>
  )
}

// ---------------------------------------------------------------- client shell

const TABS = [
  ['brief', 'Brief', Brain], ['timeline', 'Memory timeline', FileClock], ['diff', 'Decision difference', GitCompare],
  ['writeback', 'Write-back', Mic], ['ask', 'Ask', MessageSquare],
] as const

function ClientView({ cid, today, voice, onToast }: { cid: string; today: string; voice: boolean; onToast: (t: Toast) => void }) {
  const [tab, setTab] = useState<string>('brief')
  const [diffSel, setDiffSel] = useState({ product: HERO_PRODUCT[cid] || 'mortgage', lender: 'Maple Harbour Bank' })
  const { data: prof } = useLoad<any>(() => api(`/api/clients/${cid}/profile`), [cid])
  useEffect(() => { setTab('brief'); setDiffSel({ product: HERO_PRODUCT[cid] || 'mortgage', lender: 'Maple Harbour Bank' }) }, [cid])
  const explain = (product: string, lender: string) => { setDiffSel({ product, lender }); setTab('diff') }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">{prof?.name || '…'}</h2>
          <p className="text-sm text-slate-500">{prof && `${SEGMENT[prof.segment]} · ${prof.headline} · client since ${prof.intake_date}`}</p>
        </div>
      </div>
      <div className="flex gap-1 border-b border-slate-200">
        {TABS.map(([k, t, Icon]) => (
          <button key={k} onClick={() => setTab(k)} className={`-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm ${tab === k ? 'border-accent-600 font-medium text-accent-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
            <Icon className="h-4 w-4" />{t}
          </button>
        ))}
      </div>
      {tab === 'brief' && <BriefView cid={cid} today={today} onExplain={explain} voice={voice} />}
      {tab === 'timeline' && <TimelineView cid={cid} today={today} />}
      {tab === 'diff' && <DiffView cid={cid} today={today} initial={diffSel} />}
      {tab === 'writeback' && <WriteBackView cid={cid} today={today} voice={voice} onToast={onToast} />}
      {tab === 'ask' && <AskView cid={cid} today={today} />}
    </div>
  )
}

// ---------------------------------------------------------------- compliance

function ComplianceView({ onToast }: { onToast: (t: Toast) => void }) {
  const [tab, setTab] = useState<'access' | 'deletion'>('access')
  const { data, loading, reload } = useLoad<any>(() => api('/api/ledger?limit=200'), [])
  const [confirm, setConfirm] = useState<string | null>(null)
  const [reason, setReason] = useState('Client exercised right to be forgotten')
  const entries = (data?.entries || []).filter((e: any) => (tab === 'deletion') === e.action.startsWith('deletion'))
  const shred = async () => {
    try {
      const r = await api(`/api/clients/${confirm}/forget`, { body: { reason } })
      onToast({ kind: 'ok', text: `Key destroyed. ${r.notes_shredded} notes and ${r.facts_shredded} facts are now unreadable.` })
      setConfirm(null); reload()
    } catch (e: any) { onToast({ kind: 'error', text: e.message }) }
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Compliance</h2>
          <p className="text-sm text-slate-500">Who read which memory, when and why. Compliance never sees client memory content.</p>
        </div>
        {data && (
          <div className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm ring-1 ${data.verify.ok ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-rose-50 text-rose-700 ring-rose-200'}`}>
            <ShieldCheck className="h-4 w-4" />
            {data.verify.ok ? `Hash chain verified · ${data.verify.checked} entries` : `Chain broken at entry #${data.verify.broken_at_seq}`}
            <button onClick={reload} className="ml-1 text-xs underline">re-verify</button>
          </div>
        )}
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" title={tab === 'access' ? 'Access ledger' : 'Deletion records'}
          right={<div className="flex gap-1">{(['access', 'deletion'] as const).map((t) => <Btn key={t} small kind={tab === t ? 'primary' : 'ghost'} onClick={() => setTab(t)}>{t === 'access' ? 'Access' : 'Deletions'}</Btn>)}</div>}>
          {loading ? <Spinner /> : (
            <div className="max-h-[560px] overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-white text-left text-slate-400">
                  <tr><th className="py-2">#</th><th>When (UTC)</th><th>Who</th><th>Action</th><th>Client</th><th>Purpose</th><th>Result</th><th>Hash</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {entries.map((e: any) => (
                    <tr key={e.seq} className={e.allowed ? '' : 'bg-rose-50/50'}>
                      <td className="py-1.5 font-mono text-slate-400">{e.seq}</td>
                      <td className="font-mono">{e.ts.slice(5, 19).replace('T', ' ')}</td>
                      <td>{e.actor}</td><td className="font-mono">{e.action}</td><td>{e.client_id || '—'}</td>
                      <td className="max-w-[220px] truncate" title={e.purpose}>{e.purpose}</td>
                      <td>{e.allowed ? <Chip kind="fresh">Allowed</Chip> : <span title={e.reason}><Chip kind="blocked">Blocked</Chip></span>}</td>
                      <td className="font-mono text-slate-400">{e.hash.slice(0, 8)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <Card title="Danger zone: forget a client" icon={<Trash2 className="h-4 w-4 text-rose-600" />}>
          <p className="mb-3 text-sm text-slate-600">Crypto-shredding destroys the client's encryption key and deletes embeddings. Every note and fact, including in backups, becomes unreadable. The ledger keeps a content-free deletion record.</p>
          <div className="space-y-2">
            {DIRECTORY.map((d) => (
              <div key={d.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-sm">
                <span>{d.name} <span className="text-xs text-slate-400">({d.id})</span></span>
                <Btn small kind="danger" onClick={() => setConfirm(d.id)}>Forget</Btn>
              </div>
            ))}
          </div>
        </Card>
      </div>
      {confirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl">
            <h3 className="text-lg font-semibold">Crypto-shred {DIRECTORY.find((d) => d.id === confirm)?.name}?</h3>
            <p className="mt-1 text-sm text-slate-600">This destroys the client's data key. It cannot be undone.</p>
            <input value={reason} onChange={(e) => setReason(e.target.value)} className="mt-3 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
            <div className="mt-4 flex justify-end gap-2"><Btn kind="ghost" onClick={() => setConfirm(null)}>Cancel</Btn><Btn kind="danger" onClick={shred}>Destroy key</Btn></div>
          </div>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- app shell

export default function App() {
  const [user, setUser] = useState<User | null>(null)
  const [view, setView] = useState<string>('home')
  const [today, setToday] = useState('2026-11-14')
  const [defaultToday, setDefaultToday] = useState('2026-11-14')
  const [toast, setToast] = useState<Toast>(null)
  const [voice, setVoice] = useState(false)
  const { data: clients } = useLoad<Client[]>(() => (user ? api('/api/clients') : Promise.resolve([])), [user?.id])

  useEffect(() => { api('/api/config').then((c) => { setToday(c.today); setDefaultToday(c.today); setVoice(c.voice) }).catch(() => {}) }, [])
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(null), 5000); return () => clearTimeout(t) } }, [toast])

  if (!user) return <Login onLogin={(u) => { setUser(u); setView(u.role === 'compliance' ? 'compliance' : 'home') }} />
  const cid = view.startsWith('client:') ? view.slice(7) : null

  return (
    <div className="flex min-h-screen">
      <aside className="flex w-60 shrink-0 flex-col border-r border-slate-200 bg-white">
        <div className="flex items-center gap-2 px-4 py-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-600 text-white"><Brain className="h-4 w-4" /></div>
          <div><div className="text-sm font-bold tracking-tight">RECALL.OS</div><div className="text-[10px] text-slate-400">Maple Harbour Bank · fictional</div></div>
        </div>
        <nav className="flex-1 space-y-0.5 px-2 text-sm">
          {user.role === 'advisor' && (
            <>
              <button onClick={() => setView('home')} className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 ${view === 'home' ? 'bg-accent-50 font-medium text-accent-700' : 'text-slate-600 hover:bg-slate-50'}`}><Home className="h-4 w-4" /> Home</button>
              <div className="px-3 pb-1 pt-4 text-[10px] font-semibold uppercase tracking-wider text-slate-400">My clients</div>
              {(clients || []).map((c) => (
                <button key={c.id} onClick={() => setView(`client:${c.id}`)} className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left ${cid === c.id ? 'bg-accent-50 font-medium text-accent-700' : 'text-slate-600 hover:bg-slate-50'}`}>
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-100 text-[10px] font-semibold">{c.name.split(' ').map((p) => p[0]).join('')}</span>{c.name}
                </button>
              ))}
            </>
          )}
          {user.role === 'compliance' && (
            <button onClick={() => setView('compliance')} className="flex w-full items-center gap-2 rounded-lg bg-accent-50 px-3 py-2 font-medium text-accent-700"><ShieldCheck className="h-4 w-4" /> Compliance</button>
          )}
        </nav>
        <div className="border-t border-slate-100 p-3">
          <div className="text-sm font-medium">{user.name}</div>
          <div className="text-xs capitalize text-slate-400">{user.role}</div>
          <button onClick={() => { setUser(null); setToken('') }} className="mt-2 flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800"><LogOut className="h-3 w-3" /> Switch user</button>
        </div>
      </aside>
      <main className="min-w-0 flex-1">
        {user.role === 'advisor' && (
          <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-slate-200 bg-white/90 px-6 py-2 backdrop-blur">
            <Clock className="h-4 w-4 text-slate-400" />
            <span className="text-xs font-medium text-slate-500">Today</span>
            <input type="range" min={0} max={dayNum(END)} value={dayNum(today)} onChange={(e) => setToday(fromDay(+e.target.value))} className="w-72 accent-teal-700" />
            <span className="font-mono text-sm">{today}</span>
            {today !== defaultToday && <button onClick={() => setToday(defaultToday)} className="text-xs text-accent-600 underline">reset</button>}
            <span className="ml-auto text-[11px] text-slate-400">Time-travel the demo clock to watch memories go stale</span>
          </div>
        )}
        <div className="mx-auto max-w-7xl p-6">
          {view === 'home' && <HomeView user={user} open={(id) => setView(`client:${id}`)} onBlocked={(m) => setToast({ kind: 'error', text: m })} />}
          {cid && <ClientView cid={cid} today={today} voice={voice} onToast={setToast} />}
          {view === 'compliance' && <ComplianceView onToast={setToast} />}
        </div>
      </main>
      {toast && (
        <div className={`fixed bottom-6 right-6 z-50 flex max-w-md items-start gap-2 rounded-xl px-4 py-3 text-sm text-white shadow-lg ${toast.kind === 'error' ? 'bg-rose-600' : 'bg-emerald-600'}`}>
          {toast.kind === 'error' ? <Lock className="mt-0.5 h-4 w-4 shrink-0" /> : <Check className="mt-0.5 h-4 w-4 shrink-0" />}{toast.text}
        </div>
      )}
    </div>
  )
}
