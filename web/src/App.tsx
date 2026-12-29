import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle, ArrowRight, BookOpen, Brain, Check, ChevronRight, Clock, Database, FileClock, Fingerprint, GitCompare,
  Home, KeyRound, Loader2, Lock, LogOut, Mic, Play, Search, ShieldCheck, Sparkles, Square, Trash2, Wand2, X,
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
const SEGMENT: Record<string, string> = { retail: 'Retail', retail_hnw: 'High net worth', business: 'Business' }
const HERO_PRODUCT: Record<string, string> = { c1: 'plc', c2: 'mortgage', c3: 'business_card' }

const dayNum = (iso: string) => Math.round((Date.parse(iso) - Date.parse(START)) / 86400000)
const fromDay = (n: number) => new Date(Date.parse(START) + n * 86400000).toISOString().slice(0, 10)
const initials = (n: string) => n.split(' ').map((p) => p[0]).join('')

// ================================================================ primitives

const CHIP: Record<string, string> = {
  fresh: 'bg-mint/60 text-forest ring-leaf/30',
  stale: 'bg-amber-bg text-[#944f01] ring-amber/40',
  superseded: 'bg-line text-muted ring-line',
  pending: 'bg-sky-bg text-sky ring-sky/30',
  forgotten: 'bg-line text-muted/70 ring-line',
  blocked: 'bg-coral-bg text-coral ring-coral/30',
  Approved: 'bg-mint/60 text-forest ring-leaf/30',
  Conditional: 'bg-amber-bg text-[#944f01] ring-amber/40',
  'Needs info': 'bg-sky-bg text-sky ring-sky/30',
  Declined: 'bg-coral-bg text-coral ring-coral/30',
  ai: 'bg-slate text-spring ring-spring/40',
}

function Chip({ kind, children }: { kind: string; children: React.ReactNode }) {
  return <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${CHIP[kind] || CHIP.superseded}`}>{children}</span>
}

const AiBadge = ({ text = 'AI' }: { text?: string }) => <Chip kind="ai"><Sparkles className="h-3 w-3" />{text}</Chip>

function Card({ title, icon, right, children, className = '', dark }: { title?: React.ReactNode; icon?: React.ReactNode; right?: React.ReactNode; children: React.ReactNode; className?: string; dark?: boolean }) {
  return (
    <section className={`rounded-2xl border ${dark ? 'glow border-slate-3 text-white' : 'border-line bg-white shadow-[0_1px_2px_rgba(0,30,43,0.04)]'} ${className}`}>
      {title && (
        <header className={`flex items-center justify-between gap-3 border-b px-5 py-3.5 ${dark ? 'border-white/10' : 'border-line'}`}>
          <h3 className="font-display flex items-center gap-2 text-[15px] font-semibold">{icon}{title}</h3>
          {right}
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  )
}

function Btn({ children, onClick, kind = 'primary', disabled, small }: { children: React.ReactNode; onClick?: () => void; kind?: 'primary' | 'ghost' | 'danger' | 'spring'; disabled?: boolean; small?: boolean }) {
  const k = {
    primary: 'bg-forest text-white hover:bg-leaf',
    spring: 'bg-spring text-slate hover:bg-[#71f6ba]',
    ghost: 'bg-white text-ink ring-1 ring-line hover:ring-leaf hover:text-forest',
    danger: 'bg-coral text-white hover:bg-[#b52a2a]',
  }[kind]
  return (
    <button disabled={disabled} onClick={onClick}
      className={`inline-flex items-center justify-center gap-1.5 rounded-full font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${small ? 'px-3 py-1 text-xs' : 'px-4 py-2 text-sm'} ${k}`}>
      {children}
    </button>
  )
}

const Spinner = ({ className = 'text-muted' }: { className?: string }) => <Loader2 className={`h-4 w-4 animate-spin ${className}`} />

function Skeleton({ lines = 3 }: { lines?: number }) {
  return <div className="space-y-2">{Array.from({ length: lines }).map((_, i) => <div key={i} className="shimmer h-4 rounded" style={{ width: `${90 - i * 12}%` }} />)}</div>
}

function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null)
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(true)
  const run = useCallback(() => {
    setLoading(true); setErr('')
    fn().then(setData).catch((e) => setErr(e.message)).finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  useEffect(() => { run() }, [run])
  return { data, err, loading, reload: run }
}

function Logo({ small }: { small?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className={`flex items-center justify-center rounded-xl bg-spring text-slate ${small ? 'h-8 w-8' : 'h-11 w-11'}`}>
        <Brain className={small ? 'h-4 w-4' : 'h-6 w-6'} />
      </div>
      <div>
        <div className={`font-display font-bold tracking-tight ${small ? 'text-[15px]' : 'text-2xl'}`}>RECALL<span className="text-spring">.OS</span></div>
        {small && <div className="text-[10px] text-white/50">Maple Harbour Bank · fictional</div>}
      </div>
    </div>
  )
}

// ================================================================ login

function Login({ onLogin }: { onLogin: (u: User) => void }) {
  const [busy, setBusy] = useState('')
  const people = [
    { id: 'sam', name: 'Sam Okafor', role: 'Advisor', desc: 'Noah Tremblay · Elena Marchetti' },
    { id: 'lee', name: 'Lee Park', role: 'Advisor', desc: 'Kofi Mensah' },
    { id: 'priya', name: 'Priya Nair', role: 'Compliance', desc: 'Access ledger · deletion records' },
  ]
  const go = async (id: string) => {
    setBusy(id)
    try { const r = await api<{ token: string; user: User }>('/api/login', { body: { user: id } }); setToken(r.token); onLogin(r.user) }
    finally { setBusy('') }
  }
  const pillars = [
    [Fingerprint, 'Isolated', 'Per-client keys and Vector Search pre-filters'],
    [FileClock, 'Bi-temporal', 'Facts expire, corrections supersede'],
    [GitCompare, 'Provable', 'Ablation shows which memory changed a decision'],
    [ShieldCheck, 'Audited', 'Hash-chained ledger, crypto-shred on request'],
  ] as const
  return (
    <div className="glow flex min-h-screen items-center justify-center p-6 text-white">
      <div className="grid w-full max-w-5xl gap-10 lg:grid-cols-2">
        <div className="flex flex-col justify-center">
          <Logo />
          <h1 className="font-display mt-8 text-4xl font-semibold leading-tight tracking-tight">
            Advisor memory you can <span className="text-spring">govern</span>, and <span className="text-spring">prove</span>.
          </h1>
          <p className="mt-4 text-white/70">An AI advisor-prep agent on MongoDB Atlas. It remembers years of client meetings and is accountable for every one.</p>
          <div className="mt-8 grid grid-cols-2 gap-3">
            {pillars.map(([Icon, t, d]) => (
              <div key={t} className="rounded-xl border border-white/10 bg-white/5 p-3">
                <Icon className="h-4 w-4 text-spring" />
                <div className="mt-2 text-sm font-semibold">{t}</div>
                <div className="text-xs text-white/60">{d}</div>
              </div>
            ))}
          </div>
        </div>
        <div className="flex flex-col justify-center">
          <div className="rounded-2xl border border-white/10 bg-white p-6 text-ink shadow-2xl">
            <h2 className="font-display text-lg font-semibold">Sign in</h2>
            <p className="mb-4 text-sm text-muted">Pick a demo identity. You get a signed token, and both MCP servers trust only that.</p>
            <div className="space-y-2">
              {people.map((p) => (
                <button key={p.id} onClick={() => go(p.id)}
                  className="group flex w-full items-center gap-3 rounded-xl border border-line px-4 py-3 text-left transition hover:border-leaf hover:bg-mist/40">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-slate text-xs font-bold text-spring">{initials(p.name)}</span>
                  <div className="flex-1">
                    <div className="font-semibold">{p.name} <span className="ml-1 rounded-full bg-mist px-2 py-0.5 text-[10px] font-semibold text-forest">{p.role}</span></div>
                    <div className="text-xs text-muted">{p.desc}</div>
                  </div>
                  {busy === p.id ? <Spinner /> : <ChevronRight className="h-4 w-4 text-muted group-hover:text-forest" />}
                </button>
              ))}
            </div>
          </div>
          <p className="mt-4 text-center text-xs text-white/40">Synthetic data · fictional lenders · illustrative rules, not financial advice</p>
        </div>
      </div>
    </div>
  )
}

// ================================================================ home

function HomeView({ user, open, onBlocked }: { user: User; open: (id: string) => void; onBlocked: (m: string) => void }) {
  const { data, loading } = useLoad<Client[]>(() => api('/api/clients'), [user.id])
  const mine = new Set((data || []).map((c) => c.id))
  const tryOpen = async (id: string) => {
    try { await api(`/api/clients/${id}/profile`); open(id) } catch (e) { if (e instanceof ApiError) onBlocked(e.message) }
  }
  return (
    <div className="space-y-6">
      <Card dark>
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <div className="text-xs font-semibold uppercase tracking-widest text-spring">Good afternoon</div>
            <h2 className="font-display mt-1 text-3xl font-semibold tracking-tight">{user.name}</h2>
            <p className="mt-2 max-w-xl text-sm text-white/70">Your clients, what changed since you last met, and what needs re-confirming. Every memory you read is access-checked and written to the ledger.</p>
          </div>
          <div className="flex gap-3">
            {[['Clients', data?.length ?? '–'], ['Memory store', 'Atlas'], ['Embeddings', 'Voyage']].map(([k, v]) => (
              <div key={k} className="rounded-xl border border-white/10 bg-white/5 px-4 py-3">
                <div className="text-[11px] text-white/50">{k}</div>
                <div className="font-display text-xl font-semibold text-spring">{v}</div>
              </div>
            ))}
          </div>
        </div>
      </Card>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {loading && [0, 1].map((i) => <div key={i} className="rounded-2xl border border-line bg-white p-5"><Skeleton /></div>)}
        {(data || []).map((c) => (
          <button key={c.id} onClick={() => open(c.id)} className="group rounded-2xl border border-line bg-white p-5 text-left transition hover:-translate-y-0.5 hover:border-leaf hover:shadow-lg hover:shadow-forest/5">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-slate font-display text-sm font-bold text-spring">{initials(c.name)}</span>
              <div className="flex-1">
                <div className="font-display font-semibold">{c.name}</div>
                <div className="text-xs text-muted">{SEGMENT[c.segment]}</div>
              </div>
              {c.shredded ? <Chip kind="blocked">Shredded</Chip> : <Chip kind="fresh">Active</Chip>}
            </div>
            <p className="mt-4 text-sm text-ink/80">{c.headline}</p>
            <div className="mt-4 flex items-center justify-between text-xs text-muted">
              <span className="flex items-center gap-1"><Clock className="h-3 w-3" /> Last met {c.last_meeting || '—'}</span>
              <span className="flex items-center gap-1 font-semibold text-forest opacity-0 transition group-hover:opacity-100">Open brief <ArrowRight className="h-3 w-3" /></span>
            </div>
          </button>
        ))}
      </div>

      <Card title="Bank client directory" icon={<BookOpen className="h-4 w-4 text-forest" />}
        right={<span className="text-xs text-muted">Opening a client you don't advise is blocked and logged</span>}>
        <div className="divide-y divide-line">
          {DIRECTORY.map((d) => (
            <div key={d.id} className="flex items-center justify-between py-2.5 text-sm">
              <div className="flex items-center gap-3">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-mist text-[10px] font-bold text-forest">{initials(d.name)}</span>
                <span className="font-medium">{d.name}</span><span className="text-muted">· advisor {d.advisor}</span>
              </div>
              <Btn small kind="ghost" onClick={() => tryOpen(d.id)}>{mine.has(d.id) ? 'Open' : <><Lock className="h-3 w-3" /> Request access</>}</Btn>
            </div>
          ))}
        </div>
      </Card>
    </div>
  )
}

// ================================================================ client · brief

function OutcomeCell({ d, onExplain }: { d?: Decision; onExplain: () => void }) {
  if (!d) return <td className="px-4 py-3 text-xs text-muted">—</td>
  const why = [...d.failed.map((f) => f.reason), ...d.missing.map((m) => m.reason)]
  return (
    <td className="px-4 py-3 align-top">
      <button onClick={onExplain} className="w-full rounded-lg p-1.5 text-left transition hover:bg-mist/50">
        <Chip kind={d.outcome}>{d.outcome}</Chip>
        <div className="mt-1 font-mono text-[10px] text-muted">{d.rule_id} · v{d.version}</div>
        {why.slice(0, 2).map((w) => <div key={w} className="mt-1 text-xs text-ink/70">{w}</div>)}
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
          <tr className="text-left text-[11px] uppercase tracking-wider text-muted">
            <th className="px-4 py-2 font-semibold">Product</th>
            {LENDERS.map((l) => <th key={l} className="px-4 py-2 font-semibold">{l}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {products.map((p) => (
            <tr key={p}>
              <td className="px-4 py-3 font-semibold">{PRODUCTS[p]}</td>
              {LENDERS.map((l) => <OutcomeCell key={l} d={grid.find((g) => g.product === p && g.lender === l)} onExplain={() => onExplain(p, l)} />)}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-[11px] text-muted">Deterministic, versioned rules for fictional lenders · illustrative values, not financial advice · click a cell to see why</p>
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
  if (err) return <div className="text-sm text-coral">{err}</div>
  const ai = data && !data.brief?.note
  return (
    <div className="grid gap-5 xl:grid-cols-3">
      <Card className="xl:col-span-2" title={<>Meeting brief {data && (ai ? <AiBadge text="AI generated" /> : <Chip kind="superseded">From memory</Chip>)}</>}
        icon={<Wand2 className="h-4 w-4 text-forest" />}
        right={voice && data && <Btn small kind="ghost" onClick={play} disabled={playing}>{playing ? <Spinner /> : <Play className="h-3 w-3" />} Voice briefing</Btn>}>
        {loading ? <Skeleton lines={5} /> : (
          <>
            <ul className="space-y-2.5 text-sm">
              {(data.brief?.bullets || []).map((b: string, i: number) => (
                <li key={i} className="flex gap-3"><span className="mt-1.5 flex h-2 w-2 shrink-0 rounded-full bg-spring ring-4 ring-mint/60" />{b}</li>
              ))}
            </ul>
            {data.brief?.questions?.length > 0 && (
              <div className="mt-5 rounded-xl bg-mist/60 p-4">
                <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-forest"><Sparkles className="h-3 w-3" /> Ask in this meeting</div>
                {data.brief.questions.map((q: string, i: number) => <div key={i} className="text-sm text-ink">{i + 1}. {q}</div>)}
              </div>
            )}
            {data.brief?.note && <p className="mt-3 text-[11px] text-muted">{data.brief.note}</p>}
          </>
        )}
      </Card>
      <Card title="Needs re-confirmation" icon={<AlertTriangle className="h-4 w-4 text-amber" />}>
        {loading ? <Skeleton /> : (
          <>
            {data.stale.length === 0 && <p className="text-sm text-muted">Every fact is within its shelf life.</p>}
            <div className="space-y-2">
              {data.stale.map((f: Fact) => (
                <div key={f.id} className="rounded-xl border border-amber/30 bg-amber-bg/50 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-sm font-semibold">{label(f.attribute)}: {fmt(f.value)}</div>
                    <Chip kind="stale">Stale</Chip>
                  </div>
                  <div className="mt-0.5 text-xs text-muted">Last confirmed {f.last_confirmed} · {f.age_days} days ago</div>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[11px] text-muted">Stale facts are shown but kept out of lending decisions.</p>
          </>
        )}
      </Card>
      <Card className="xl:col-span-3" title="Lender pre-qualification" icon={<ShieldCheck className="h-4 w-4 text-forest" />}
        right={<span className="text-xs text-muted">from lending-mcp · governed memory only</span>}>
        {loading ? <Skeleton lines={4} /> : <PrequalGrid grid={data.prequal} onExplain={onExplain} />}
      </Card>
    </div>
  )
}

// ================================================================ client · timeline

function TimelineView({ cid, today }: { cid: string; today: string }) {
  const { data, loading } = useLoad<Fact[]>(() => api(`/api/clients/${cid}/timeline?today=${today}`), [cid, today])
  const [cat, setCat] = useState('all')
  const facts = useMemo(() => (data || []).filter((f) => cat === 'all' || f.category === cat), [data, cat])
  const byId = useMemo(() => Object.fromEntries((data || []).map((f) => [f.id, f])), [data])
  const cats = ['all', 'employment', 'income', 'debt', 'credit', 'assets', 'business', 'preference', 'goal']
  const state = (f: Fact) => {
    if (f.status === 'pending') return 'pending'
    if (f.status === 'forgotten') return 'forgotten'
    if (f.valid_from > today) return 'future'
    if (f.status === 'superseded' || (f.valid_to && f.valid_to <= today)) return 'superseded'
    return f.freshness
  }
  const counts = useMemo(() => {
    const c: Record<string, number> = {}
    ;(data || []).forEach((f) => { const s = state(f); c[s] = (c[s] || 0) + 1 })
    return c
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, today])
  return (
    <div className="grid gap-5 xl:grid-cols-4">
      <div className="space-y-3 xl:col-span-1">
        <Card title="Memory state" icon={<Database className="h-4 w-4 text-forest" />}>
          {[['fresh', 'Fresh'], ['stale', 'Stale'], ['superseded', 'Superseded'], ['pending', 'Pending review'], ['forgotten', 'Forgotten']].map(([k, t]) => (
            <div key={k} className="flex items-center justify-between py-1 text-sm"><Chip kind={k}>{t}</Chip><span className="font-display font-semibold">{counts[k] || 0}</span></div>
          ))}
          <p className="mt-3 text-[11px] leading-relaxed text-muted">Each fact records when it was <b>true</b> (valid time) and when we <b>learned</b> it (recorded time). Drag <b>Today</b> above to time-travel.</p>
        </Card>
      </div>
      <Card className="xl:col-span-3" title="Memory timeline" icon={<FileClock className="h-4 w-4 text-forest" />}>
        <div className="mb-5 flex flex-wrap gap-1.5">
          {cats.map((c) => (
            <button key={c} onClick={() => setCat(c)} className={`rounded-full px-3 py-1 text-xs font-semibold transition ${cat === c ? 'bg-slate text-spring' : 'bg-canvas text-muted ring-1 ring-line hover:text-forest'}`}>{label(c)}</button>
          ))}
        </div>
        {loading ? <Skeleton lines={6} /> : (
          <ol className="relative ml-3 border-l-2 border-line">
            {facts.slice().reverse().map((f) => {
              const s = state(f)
              if (s === 'future') return null
              const dim = s === 'superseded' || s === 'forgotten'
              const dot = s === 'fresh' ? 'bg-spring' : s === 'stale' ? 'bg-amber' : s === 'pending' ? 'bg-sky' : 'bg-[#c1c7c6]'
              return (
                <li key={f.id} className="mb-3 ml-6">
                  <span className={`absolute -left-[7px] mt-4 h-3 w-3 rounded-full ring-4 ring-white ${dot}`} />
                  <div className={`rounded-xl border p-3.5 transition ${dim ? 'border-line bg-canvas' : 'border-line bg-white hover:border-leaf/50'}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className={`text-sm ${dim ? 'text-muted line-through' : ''}`}>
                        <span className="text-muted">{label(f.attribute)}</span> <span className="font-display font-semibold">{fmt(f.value)}</span>
                      </div>
                      <Chip kind={s}>{s === 'fresh' ? 'Fresh' : s === 'stale' ? 'Stale' : label(s)}</Chip>
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 font-mono text-[11px] text-muted">
                      <span>valid {f.valid_from} → {f.valid_to || 'now'}</span>
                      <span>recorded {f.recorded_at}</span>
                      <span>confirmed {f.last_confirmed}</span>
                    </div>
                    <div className="mt-1 text-xs text-muted">
                      Source: {f.source_title || '—'}
                      {f.superseded_by && byId[f.superseded_by] && <> · replaced by <b className="text-forest">{fmt(byId[f.superseded_by].value)}</b> ({byId[f.superseded_by].valid_from})</>}
                    </div>
                  </div>
                </li>
              )
            })}
          </ol>
        )}
      </Card>
    </div>
  )
}

// ================================================================ client · decision difference

function DiffView({ cid, today, initial }: { cid: string; today: string; initial: { product: string; lender: string } }) {
  const [product, setProduct] = useState(initial.product)
  const [lender, setLender] = useState(initial.lender)
  useEffect(() => { setProduct(initial.product); setLender(initial.lender) }, [initial.product, initial.lender])
  const q = `product=${product}&lender=${encodeURIComponent(lender)}&today=${today}`
  const { data, loading, err } = useLoad<any>(() => api(`/api/clients/${cid}/explain?${q}`), [cid, q])
  const [story, setStory] = useState<any>(null)
  const [storyBusy, setStoryBusy] = useState(false)
  useEffect(() => { setStory(null) }, [cid, q])
  const narrate = async () => {
    setStoryBusy(true)
    try { setStory(await api(`/api/clients/${cid}/explain/narrative?${q}`)) } catch (e: any) { setStory({ headline: e.message }) }
    setStoryBusy(false)
  }
  const cols: [string, string, string][] = [['none', 'Without memory', 'Intake form only'], ['stale', 'Stale memory', 'Belief 6 months ago'], ['corrected', 'Governed memory', 'Current facts, stale excluded']]
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <select value={product} onChange={(e) => setProduct(e.target.value)} className="rounded-full border border-line bg-white px-4 py-2 text-sm font-semibold focus:border-leaf focus:outline-none">
          {Object.entries(PRODUCTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select value={lender} onChange={(e) => setLender(e.target.value)} className="rounded-full border border-line bg-white px-4 py-2 text-sm font-semibold focus:border-leaf focus:outline-none">
          {LENDERS.map((l) => <option key={l}>{l}</option>)}
        </select>
        {data && <span className="font-mono text-xs text-muted">{data.rule_id} v{data.version} · as of {data.today}</span>}
        <div className="ml-auto"><Btn kind="spring" onClick={narrate} disabled={storyBusy || loading}>{storyBusy ? <Spinner className="text-slate" /> : <Sparkles className="h-4 w-4" />} Explain with AI</Btn></div>
      </div>

      {story && (
        <Card dark>
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-spring text-slate"><Sparkles className="h-4 w-4" /></div>
            <div>
              <div className="font-display text-lg font-semibold">{story.headline}</div>
              {story.explanation && <p className="mt-1 text-sm text-white/80">{story.explanation}</p>}
              {story.next_step && <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs text-spring"><ArrowRight className="h-3 w-3" /> {story.next_step}</p>}
              <div className="mt-2 text-[10px] uppercase tracking-wider text-white/40">{story.source === 'ai' ? 'AI narration of the deterministic result' : 'Rule-based summary'}</div>
            </div>
          </div>
        </Card>
      )}

      {err && <div className="text-sm text-coral">{err}</div>}
      {loading ? (
        <div className="grid gap-4 md:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="rounded-2xl border border-line bg-white p-5"><Skeleton lines={5} /></div>)}</div>
      ) : data && (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            {cols.map(([k, t, sub], idx) => {
              const d: Decision = data.states[k].decision
              const hero = k === 'corrected'
              return (
                <div key={k} className={`relative rounded-2xl border p-5 ${hero ? 'border-leaf bg-white shadow-lg shadow-forest/10 ring-2 ring-spring/40' : 'border-line bg-white'}`}>
                  {idx < 2 && <ArrowRight className="absolute -right-3.5 top-10 hidden h-5 w-5 rounded-full bg-canvas text-muted md:block" />}
                  <div className={`text-xs font-bold uppercase tracking-widest ${hero ? 'text-forest' : 'text-muted'}`}>{t}</div>
                  <div className="text-[11px] text-muted">{sub}</div>
                  <div className="mt-4"><span className={`font-display inline-block rounded-xl px-3 py-1.5 text-lg font-semibold ring-1 ring-inset ${CHIP[d.outcome]}`}>{d.outcome}</span></div>
                  <div className="mt-4 space-y-1">
                    {[...d.failed, ...d.missing].map((x: any) => <div key={x.check_id} className="text-xs text-ink/80"><span className="font-mono text-muted">{x.check_id}</span> {x.reason}</div>)}
                    {d.failed.length + d.missing.length === 0 && <div className="text-xs text-forest">✓ All checks pass</div>}
                  </div>
                  <div className="mt-4 space-y-1 border-t border-line pt-3">
                    {d.facts_used.map((f) => <div key={f.attribute} className="flex justify-between text-[11px]"><span className="text-muted">{label(f.attribute)}</span><span className="font-semibold">{fmt(f.value)}</span></div>)}
                  </div>
                </div>
              )
            })}
          </div>
          <Card title="Why it changed · ablation" icon={<GitCompare className="h-4 w-4 text-forest" />}
            right={<span className="text-xs text-muted">Each memory is removed or rolled back, and the rules re-run</span>}>
            {data.causal_facts.length === 0 && <p className="text-sm text-muted">No single memory update flips this decision.</p>}
            {data.causal_facts.map((c: any) => (
              <div key={c.attribute} className="mb-3 rounded-xl border border-leaf/30 bg-mist/50 p-4">
                <div className="text-sm">
                  {c.fact
                    ? <><b>{label(c.attribute)}</b> changed from <b>{fmt(c.reverted_to.value)}</b> to <b className="text-forest">{fmt(c.fact.value)}</b> (true since {c.fact.valid_from}, recorded {c.fact.recorded_at}).</>
                    : <><b>{label(c.attribute)}</b> ({fmt(c.reverted_to.value)}) went stale and was excluded from the decision.</>}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
                  Rolling back this one memory flips the decision:
                  <Chip kind={data.states.corrected.decision.outcome}>{data.states.corrected.decision.outcome}</Chip><ArrowRight className="h-3 w-3" /><Chip kind={c.outcome}>{c.outcome}</Chip>
                  <span>· source: {(c.fact || c.reverted_to).source_title}</span>
                </div>
              </div>
            ))}
            <details className="text-xs text-muted">
              <summary className="cursor-pointer font-semibold text-forest">All {data.ablations.length} ablation runs</summary>
              <table className="mt-2 w-full">
                <tbody>
                  {data.ablations.map((a: any, i: number) => (
                    <tr key={i} className="border-t border-line">
                      <td className="py-1.5 font-mono">{a.test}</td><td>{label(a.attribute)}</td>
                      <td>{a.test === 'revert' ? fmt(a.reverted_to.value) : 'removed'}</td>
                      <td><Chip kind={a.outcome}>{a.outcome}</Chip></td><td className="font-semibold text-forest">{a.flips ? 'flips' : ''}</td>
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

// ================================================================ client · recall (vector search + forget note)

function RecallView({ cid, onToast }: { cid: string; onToast: (t: Toast) => void }) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<any[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [forgot, setForgot] = useState<Record<string, any>>({})
  const search = async (text = q) => {
    if (!text.trim()) return
    setQ(text); setBusy(true)
    try { setHits(await api(`/api/clients/${cid}/recall?q=${encodeURIComponent(text)}`)) } catch (e: any) { onToast({ kind: 'error', text: e.message }) }
    setBusy(false)
  }
  const forget = async (id: string) => {
    try {
      const r = await api(`/api/notes/${id}/forget`, { body: { reason: 'Advisor marked note as incorrect' } })
      setForgot((f) => ({ ...f, [id]: r }))
      onToast({ kind: 'ok', text: `Note forgotten. ${r.facts_forgotten.length} derived fact(s) removed, ${r.facts_reopened.length} earlier fact(s) restored.` })
    } catch (e: any) { onToast({ kind: 'error', text: e.message }) }
  }
  const samples = ['changes in employment', 'new debt or loans', 'plans and goals', 'worries about money']
  return (
    <div className="space-y-5">
      <Card dark>
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-spring"><Search className="h-3.5 w-3.5" /> Semantic memory search</div>
        <p className="mt-1 text-sm text-white/70">Atlas Vector Search over this client's meeting notes only. The <span className="font-mono text-spring">client_id</span> pre-filter is set by the server, not the model.</p>
        <div className="mt-4 flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" />
            <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && search()} placeholder="Ask memory anything, e.g. “when did she talk about leaving the firm?”"
              className="w-full rounded-full border border-white/15 bg-white/10 py-2.5 pl-11 pr-4 text-sm text-white placeholder-white/40 focus:border-spring focus:outline-none" />
          </div>
          <Btn kind="spring" onClick={() => search()} disabled={busy}>{busy ? <Spinner className="text-slate" /> : 'Search'}</Btn>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">{samples.map((s) => <button key={s} onClick={() => search(s)} className="rounded-full bg-white/10 px-3 py-1 text-xs text-white/80 hover:bg-white/20">{s}</button>)}</div>
      </Card>
      {hits && (
        <div className="space-y-3">
          {hits.length === 0 && <p className="text-sm text-muted">No matching notes.</p>}
          {hits.map((h) => (
            <div key={h.note_id} className={`rounded-2xl border bg-white p-4 ${forgot[h.note_id] ? 'border-line opacity-50' : 'border-line'}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-display font-semibold">{h.title}</span>
                  <span className="font-mono text-xs text-muted">{h.date}</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1.5" title="vector similarity">
                    <div className="h-1.5 w-20 overflow-hidden rounded-full bg-line"><div className="h-full rounded-full bg-spring" style={{ width: `${Math.max(5, Math.min(100, h.score * 100))}%` }} /></div>
                    <span className="font-mono text-[11px] text-muted">{h.score.toFixed(3)}</span>
                  </div>
                  {forgot[h.note_id]
                    ? <Chip kind="forgotten">Forgotten</Chip>
                    : <Btn small kind="ghost" onClick={() => forget(h.note_id)}><Trash2 className="h-3 w-3" /> Forget note</Btn>}
                </div>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-ink/80">{forgot[h.note_id] ? '[forgotten: text and embedding deleted, derived facts cascaded]' : h.text}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ================================================================ client · write-back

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
    try {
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
    } catch (e: any) { onToast({ kind: 'error', text: `Microphone unavailable: ${e.message}` }) }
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
    <div className="grid gap-5 lg:grid-cols-2">
      <Card title="Post-meeting notes" icon={<Mic className="h-4 w-4 text-forest" />} right={<AiBadge text="AI extraction" />}>
        <div className="mb-4 flex items-center gap-4">
          {voice && (
            <button onClick={toggleRec} className={`flex h-14 w-14 items-center justify-center rounded-full shadow-lg transition ${rec ? 'animate-pulse bg-coral text-white' : 'bg-slate text-spring hover:scale-105'}`}>
              {rec ? <Square className="h-5 w-5" /> : <Mic className="h-6 w-6" />}
            </button>
          )}
          <div className="text-sm text-muted">{voice ? (rec ? 'Recording… click to stop. ElevenLabs transcribes it.' : 'Dictate your notes, or type below.') : 'Type or paste the meeting notes.'}</div>
        </div>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={9}
          placeholder="e.g. Elena says the car loan is paid off now and she expects about $350k income this year…"
          className="w-full rounded-xl border border-line bg-canvas p-4 text-sm focus:border-leaf focus:bg-white focus:outline-none" />
        <div className="mt-4 flex items-center gap-3">
          <Btn onClick={submit} disabled={!text.trim() || busy}>{busy ? <Spinner className="text-white" /> : <Sparkles className="h-4 w-4" />} Extract facts</Btn>
          <span className="text-xs text-muted">Nothing changes in memory until you approve it.</span>
        </div>
      </Card>
      <Card title="Proposed memory changes" icon={<Brain className="h-4 w-4 text-forest" />}>
        {!res && !busy && <div className="flex flex-col items-center py-10 text-center text-sm text-muted"><Sparkles className="mb-2 h-6 w-6 text-leaf" />Extracted facts appear here as <b>pending</b>, with contradictions flagged.</div>}
        {busy && !res && <Skeleton lines={4} />}
        <div className="space-y-3">
          {res?.proposals.map((p: any) => (
            <div key={p.fact_id} className={`rounded-xl border p-4 ${p.contradiction ? 'border-amber/40 bg-amber-bg/40' : 'border-line'}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm"><span className="text-muted">{label(p.attribute)}</span> <b className="font-display">{fmt(p.value)}</b> <span className="text-xs text-muted">from {p.valid_from}</span></div>
                {done[p.fact_id] ? <Chip kind={done[p.fact_id] === 'rejected' ? 'blocked' : 'fresh'}>{label(done[p.fact_id])}</Chip> : <Chip kind="pending">Pending</Chip>}
              </div>
              {p.quote && <div className="mt-1.5 border-l-2 border-leaf pl-2 text-xs italic text-muted">“{p.quote}”</div>}
              {p.contradiction && (
                <div className="mt-2.5 flex items-start gap-2 rounded-lg bg-white p-2.5 text-xs text-[#944f01] ring-1 ring-amber/40">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <div>Contradicts memory: <b>{fmt(p.contradiction.previous_value)}</b>, recorded {p.contradiction.previous_recorded_at} ({p.contradiction.previous_source}). Approving supersedes it, without deleting history.</div>
                </div>
              )}
              {!done[p.fact_id] && (
                <div className="mt-3 flex gap-2">
                  <Btn small onClick={() => review(p.fact_id, 'approve')}><Check className="h-3 w-3" /> Approve</Btn>
                  <Btn small kind="ghost" onClick={() => review(p.fact_id, 'reject')}><X className="h-3 w-3" /> Reject</Btn>
                </div>
              )}
            </div>
          ))}
          {res && res.proposals.length === 0 && <p className="text-sm text-muted">No facts found in these notes.</p>}
        </div>
      </Card>
    </div>
  )
}

// ================================================================ AI copilot drawer

function Copilot({ open, onClose, cid, clientName, today }: { open: boolean; onClose: () => void; cid: string | null; clientName?: string; today: string }) {
  const [msgs, setMsgs] = useState<{ role: string; content: string; trace?: any[] }[]>([])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { setMsgs([]) }, [cid])
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }) }, [msgs, busy])
  const send = async (text = q) => {
    if (!text.trim() || busy) return
    const history = msgs.map(({ role, content }) => ({ role, content }))
    setMsgs((m) => [...m, { role: 'user', content: text }]); setQ(''); setBusy(true)
    try {
      const r = await api('/api/chat', { body: { message: text, client_id: cid, today, history } })
      setMsgs((m) => [...m, { role: 'assistant', content: r.answer || '(no answer)', trace: r.trace }])
    } catch (e: any) { setMsgs((m) => [...m, { role: 'assistant', content: `⚠ ${e.message}` }]) }
    setBusy(false)
  }
  const samples = cid
    ? [`What changed for ${clientName?.split(' ')[0]} in the last 6 months?`, 'Which lender should we approach first, and why?', 'Draft three questions for our next meeting', "Show me Kofi Mensah's revenue"]
    : ['Which of my clients has stale facts?', 'Summarise my client book', "Show me Kofi Mensah's revenue"]
  return (
    <div className={`fixed inset-y-0 right-0 z-40 flex w-full max-w-md flex-col border-l border-slate-3 bg-slate text-white shadow-2xl transition-transform duration-300 ${open ? 'translate-x-0' : 'translate-x-full'}`}>
      <header className="glow flex items-center justify-between border-b border-white/10 px-5 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-spring text-slate"><Sparkles className="h-4 w-4" /></div>
          <div>
            <div className="font-display font-semibold">RECALL AI copilot</div>
            <div className="text-[11px] text-white/50">{cid ? `Focused on ${clientName}` : 'Your whole client book'} · calls MCP tools with your token</div>
          </div>
        </div>
        <button onClick={onClose} className="rounded-full p-1.5 text-white/60 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
      </header>
      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
        {msgs.length === 0 && (
          <div className="space-y-2">
            <p className="text-sm text-white/60">Ask anything about your clients. Every tool call is access-checked and logged; try asking about a client that isn't yours.</p>
            {samples.map((s) => <button key={s} onClick={() => send(s)} className="block w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-left text-sm text-white/90 hover:border-spring/60">{s}</button>)}
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={m.role === 'user' ? 'flex justify-end' : ''}>
            <div className={`max-w-[90%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm ${m.role === 'user' ? 'bg-spring text-slate' : 'bg-white/10 text-white'}`}>
              {m.content.split(/(\*\*[^*]+\*\*)/g).map((part, k) => part.startsWith('**') && part.endsWith('**')
                ? <b key={k} className={m.role === 'user' ? '' : 'text-spring'}>{part.slice(2, -2)}</b>
                : part.replace(/^#+\s*/gm, '').replace(/^\s*[*-]\s+/gm, '• '))}
            </div>
            {m.trace && m.trace.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1">
                {m.trace.map((t, j) => <span key={j} className={`rounded-full px-2 py-0.5 font-mono text-[10px] ${t.ok ? 'bg-forest/40 text-spring' : 'bg-coral/30 text-[#ffb4a8]'}`}>{t.ok ? '✓' : '✕'} {t.tool}</span>)}
              </div>
            )}
          </div>
        ))}
        {busy && <div className="flex items-center gap-2 text-sm text-white/60"><Spinner className="text-spring" /> Thinking with governed memory…</div>}
        <div ref={end} />
      </div>
      <div className="border-t border-white/10 p-4">
        <div className="flex gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} placeholder="Ask RECALL…"
            className="flex-1 rounded-full border border-white/15 bg-white/10 px-4 py-2.5 text-sm text-white placeholder-white/40 focus:border-spring focus:outline-none" />
          <Btn kind="spring" onClick={() => send()} disabled={busy}><ArrowRight className="h-4 w-4" /></Btn>
        </div>
      </div>
    </div>
  )
}

// ================================================================ client shell

const TABS = [
  ['brief', 'Brief', Wand2], ['timeline', 'Memory timeline', FileClock], ['diff', 'Decision difference', GitCompare],
  ['recall', 'Search memory', Search], ['writeback', 'Write-back', Mic],
] as const

function ClientView({ cid, today, voice, onToast, onProfile }: { cid: string; today: string; voice: boolean; onToast: (t: Toast) => void; onProfile: (p: any) => void }) {
  const [tab, setTab] = useState<string>('brief')
  const [diffSel, setDiffSel] = useState({ product: HERO_PRODUCT[cid] || 'mortgage', lender: 'Maple Harbour Bank' })
  const { data: prof } = useLoad<any>(() => api(`/api/clients/${cid}/profile`), [cid])
  useEffect(() => { if (prof) onProfile(prof) }, [prof, onProfile])
  useEffect(() => { setTab('brief'); setDiffSel({ product: HERO_PRODUCT[cid] || 'mortgage', lender: 'Maple Harbour Bank' }) }, [cid])
  const explain = (product: string, lender: string) => { setDiffSel({ product, lender }); setTab('diff') }
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-4">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate font-display text-lg font-bold text-spring">{prof ? initials(prof.name) : '…'}</span>
        <div>
          <h2 className="font-display text-2xl font-semibold tracking-tight">{prof?.name || 'Loading…'}</h2>
          <p className="text-sm text-muted">{prof && <>{SEGMENT[prof.segment]} · {prof.headline} · client since {prof.intake_date}</>}</p>
        </div>
        <div className="ml-auto flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-xs text-muted ring-1 ring-line"><KeyRound className="h-3.5 w-3.5 text-forest" /> Encrypted with this client's own key</div>
      </div>
      <div className="flex gap-1 overflow-x-auto rounded-full bg-white p-1 ring-1 ring-line">
        {TABS.map(([k, t, Icon]) => (
          <button key={k} onClick={() => setTab(k)} className={`flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold transition ${tab === k ? 'bg-slate text-spring' : 'text-muted hover:text-forest'}`}>
            <Icon className="h-4 w-4" />{t}
          </button>
        ))}
      </div>
      {tab === 'brief' && <BriefView cid={cid} today={today} onExplain={explain} voice={voice} />}
      {tab === 'timeline' && <TimelineView cid={cid} today={today} />}
      {tab === 'diff' && <DiffView cid={cid} today={today} initial={diffSel} />}
      {tab === 'recall' && <RecallView cid={cid} onToast={onToast} />}
      {tab === 'writeback' && <WriteBackView cid={cid} today={today} voice={voice} onToast={onToast} />}
    </div>
  )
}

// ================================================================ compliance

function ComplianceView({ onToast }: { onToast: (t: Toast) => void }) {
  const [tab, setTab] = useState<'access' | 'deletion'>('access')
  const { data, loading, reload } = useLoad<any>(() => api('/api/ledger?limit=200'), [])
  const [confirm, setConfirm] = useState<string | null>(null)
  const [reason, setReason] = useState('Client exercised right to be forgotten')
  const [busy, setBusy] = useState(false)
  const all = data?.entries || []
  const entries = all.filter((e: any) => (tab === 'deletion') === e.action.startsWith('deletion'))
  const stats = [
    ['Ledger entries', data?.verify?.checked ?? '–'],
    ['Blocked attempts', all.filter((e: any) => !e.allowed).length],
    ['Deletions', all.filter((e: any) => e.action.startsWith('deletion')).length],
  ]
  const shred = async () => {
    setBusy(true)
    try {
      const r = await api(`/api/clients/${confirm}/forget`, { body: { reason } })
      onToast({ kind: 'ok', text: `Key destroyed. ${r.notes_shredded} notes and ${r.facts_shredded} facts are now unreadable.` })
      setConfirm(null); reload()
    } catch (e: any) { onToast({ kind: 'error', text: e.message }) }
    setBusy(false)
  }
  return (
    <div className="space-y-5">
      <Card dark>
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <div className="text-xs font-semibold uppercase tracking-widest text-spring">Compliance</div>
            <h2 className="font-display mt-1 text-3xl font-semibold tracking-tight">Memory audit</h2>
            <p className="mt-2 max-w-xl text-sm text-white/70">Who read which memory, when and why. Compliance never sees client memory content.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            {stats.map(([k, v]) => (
              <div key={k as string} className="rounded-xl border border-white/10 bg-white/5 px-4 py-3">
                <div className="text-[11px] text-white/50">{k}</div><div className="font-display text-xl font-semibold text-spring">{v}</div>
              </div>
            ))}
            {data && (
              <button onClick={reload} className={`flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold ${data.verify.ok ? 'bg-spring text-slate' : 'bg-coral text-white'}`}>
                <ShieldCheck className="h-4 w-4" />{data.verify.ok ? 'Hash chain verified' : `Chain broken at #${data.verify.broken_at_seq}`}
              </button>
            )}
          </div>
        </div>
      </Card>
      <div className="grid gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2" title={tab === 'access' ? 'Access ledger' : 'Deletion records'} icon={<Fingerprint className="h-4 w-4 text-forest" />}
          right={<div className="flex gap-1 rounded-full bg-canvas p-1 ring-1 ring-line">{(['access', 'deletion'] as const).map((t) => <button key={t} onClick={() => setTab(t)} className={`rounded-full px-3 py-1 text-xs font-semibold ${tab === t ? 'bg-slate text-spring' : 'text-muted'}`}>{t === 'access' ? 'Access' : 'Deletions'}</button>)}</div>}>
          {loading ? <Skeleton lines={8} /> : (
            <div className="max-h-[560px] overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-white text-left text-[10px] uppercase tracking-wider text-muted">
                  <tr><th className="py-2">#</th><th>When (UTC)</th><th>Who</th><th>Action</th><th>Client</th><th>Purpose</th><th>Result</th><th>Hash</th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {entries.map((e: any) => (
                    <tr key={e.seq} className={e.allowed ? 'hover:bg-canvas' : 'bg-coral-bg/40'}>
                      <td className="py-2 pr-3 font-mono text-muted">{e.seq}</td>
                      <td className="font-mono">{e.ts.slice(5, 19).replace('T', ' ')}</td>
                      <td className="font-semibold">{e.actor}</td><td className="font-mono">{e.action}</td><td>{e.client_id || '—'}</td>
                      <td className="max-w-[220px] truncate" title={e.purpose}>{e.purpose}</td>
                      <td>{e.allowed ? <Chip kind="fresh">Allowed</Chip> : <span title={e.reason}><Chip kind="blocked">Blocked</Chip></span>}</td>
                      <td className="font-mono text-muted">{e.hash.slice(0, 8)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {entries.length === 0 && <p className="py-6 text-center text-sm text-muted">No entries yet.</p>}
            </div>
          )}
        </Card>
        <Card title="Right to be forgotten" icon={<Trash2 className="h-4 w-4 text-coral" />}>
          <p className="mb-4 text-sm text-ink/80">Crypto-shredding destroys the client's encryption key and deletes their embeddings. Every note and fact, including in backups, becomes unreadable. The ledger keeps a content-free deletion record.</p>
          <div className="space-y-2">
            {DIRECTORY.map((d) => (
              <div key={d.id} className="flex items-center justify-between rounded-xl border border-line px-3 py-2.5 text-sm">
                <span className="flex items-center gap-2"><span className="flex h-7 w-7 items-center justify-center rounded-full bg-mist text-[10px] font-bold text-forest">{initials(d.name)}</span>{d.name}</span>
                <Btn small kind="danger" onClick={() => setConfirm(d.id)}>Forget</Btn>
              </div>
            ))}
          </div>
        </Card>
      </div>
      {confirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-coral-bg"><KeyRound className="h-5 w-5 text-coral" /></div>
            <h3 className="font-display mt-3 text-lg font-semibold">Crypto-shred {DIRECTORY.find((d) => d.id === confirm)?.name}?</h3>
            <p className="mt-1 text-sm text-muted">This destroys the client's data key. It cannot be undone.</p>
            <input value={reason} onChange={(e) => setReason(e.target.value)} className="mt-4 w-full rounded-xl border border-line px-3 py-2 text-sm focus:border-leaf focus:outline-none" />
            <div className="mt-5 flex justify-end gap-2"><Btn kind="ghost" onClick={() => setConfirm(null)}>Cancel</Btn><Btn kind="danger" onClick={shred} disabled={busy}>{busy ? <Spinner className="text-white" /> : <KeyRound className="h-4 w-4" />} Destroy key</Btn></div>
          </div>
        </div>
      )}
    </div>
  )
}

// ================================================================ app shell

export default function App() {
  const [user, setUser] = useState<User | null>(null)
  const [view, setView] = useState('home')
  const [today, setToday] = useState('2026-11-14')
  const [defaultToday, setDefaultToday] = useState('2026-11-14')
  const [toast, setToast] = useState<Toast>(null)
  const [voice, setVoice] = useState(false)
  const [copilot, setCopilot] = useState(false)
  const [profName, setProfName] = useState<string>()
  const { data: clients } = useLoad<Client[]>(() => (user ? api('/api/clients') : Promise.resolve([])), [user?.id])
  const onProfile = useCallback((p: any) => setProfName(p.name), [])

  useEffect(() => { api('/api/config').then((c) => { setToday(c.today); setDefaultToday(c.today); setVoice(c.voice) }).catch(() => {}) }, [])
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(null), 5500); return () => clearTimeout(t) } }, [toast])

  if (!user) return <Login onLogin={(u) => { setUser(u); setView(u.role === 'compliance' ? 'compliance' : 'home') }} />
  const cid = view.startsWith('client:') ? view.slice(7) : null
  const navBtn = (active: boolean) => `flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm transition ${active ? 'bg-white/10 font-semibold text-spring' : 'text-white/70 hover:bg-white/5 hover:text-white'}`

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 flex h-screen w-64 shrink-0 flex-col bg-slate text-white">
        <div className="px-5 py-5"><Logo small /></div>
        <nav className="flex-1 space-y-1 overflow-y-auto px-3">
          {user.role === 'advisor' && (
            <>
              <button onClick={() => setView('home')} className={navBtn(view === 'home')}><Home className="h-4 w-4" /> Home</button>
              <div className="px-3 pb-1 pt-5 text-[10px] font-bold uppercase tracking-widest text-white/40">My clients</div>
              {(clients || []).map((c) => (
                <button key={c.id} onClick={() => setView(`client:${c.id}`)} className={navBtn(cid === c.id)}>
                  <span className={`flex h-7 w-7 items-center justify-center rounded-full text-[10px] font-bold ${cid === c.id ? 'bg-spring text-slate' : 'bg-white/10 text-white'}`}>{initials(c.name)}</span>{c.name}
                </button>
              ))}
            </>
          )}
          {user.role === 'compliance' && <button onClick={() => setView('compliance')} className={navBtn(true)}><ShieldCheck className="h-4 w-4" /> Compliance</button>}
          {user.role === 'advisor' && (
            <button onClick={() => setCopilot(true)} className="mt-6 flex w-full items-center gap-2.5 rounded-xl border border-spring/30 bg-spring/10 px-3 py-2.5 text-sm font-semibold text-spring hover:bg-spring/20">
              <Sparkles className="h-4 w-4" /> Ask RECALL AI
            </button>
          )}
        </nav>
        <div className="m-3 rounded-xl bg-white/5 p-3 text-[11px] text-white/50">
          <div className="flex items-center gap-1.5 text-white/80"><Database className="h-3.5 w-3.5 text-spring" /> MongoDB Atlas · Vector Search</div>
          <div className="mt-1">2 MCP servers · JWT identity</div>
        </div>
        <div className="border-t border-white/10 p-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-spring text-xs font-bold text-slate">{initials(user.name)}</span>
            <div><div className="text-sm font-semibold">{user.name}</div><div className="text-[11px] capitalize text-white/50">{user.role}</div></div>
          </div>
          <button onClick={() => { setUser(null); setToken(''); setCopilot(false) }} className="mt-3 flex items-center gap-1 text-xs text-white/50 hover:text-white"><LogOut className="h-3 w-3" /> Switch user</button>
        </div>
      </aside>

      <main className="min-w-0 flex-1">
        {user.role === 'advisor' && (
          <div className="sticky top-0 z-30 flex flex-wrap items-center gap-3 border-b border-line bg-white/85 px-8 py-2.5 backdrop-blur">
            <Clock className="h-4 w-4 text-forest" />
            <span className="text-xs font-bold uppercase tracking-wider text-muted">Today</span>
            <input type="range" min={0} max={dayNum(END)} value={dayNum(today)} onChange={(e) => setToday(fromDay(+e.target.value))} className="mdb-range w-72" />
            <span className="rounded-full bg-slate px-3 py-1 font-mono text-xs text-spring">{today}</span>
            {today !== defaultToday && <button onClick={() => setToday(defaultToday)} className="text-xs font-semibold text-forest underline">reset</button>}
            <span className="ml-auto hidden text-[11px] text-muted lg:block">Time-travel the demo clock to watch memories go stale</span>
          </div>
        )}
        <div className="mx-auto max-w-7xl p-8">
          {view === 'home' && <HomeView user={user} open={(id) => setView(`client:${id}`)} onBlocked={(m) => setToast({ kind: 'error', text: m })} />}
          {cid && <ClientView cid={cid} today={today} voice={voice} onToast={setToast} onProfile={onProfile} />}
          {view === 'compliance' && <ComplianceView onToast={setToast} />}
        </div>
      </main>

      {user.role === 'advisor' && !copilot && (
        <button onClick={() => setCopilot(true)} className="fixed bottom-6 right-6 z-30 flex items-center gap-2 rounded-full bg-slate px-5 py-3 text-sm font-semibold text-spring shadow-xl shadow-slate/30 ring-1 ring-spring/40 transition hover:scale-105">
          <Sparkles className="h-4 w-4" /> Ask RECALL AI
        </button>
      )}
      {user.role === 'advisor' && <Copilot open={copilot} onClose={() => setCopilot(false)} cid={cid} clientName={profName} today={today} />}

      {toast && (
        <div className={`fixed bottom-6 left-72 z-50 flex max-w-md items-start gap-2 rounded-xl px-4 py-3 text-sm shadow-xl ${toast.kind === 'error' ? 'bg-coral text-white' : 'bg-slate text-spring ring-1 ring-spring/40'}`}>
          {toast.kind === 'error' ? <Lock className="mt-0.5 h-4 w-4 shrink-0" /> : <Check className="mt-0.5 h-4 w-4 shrink-0" />}{toast.text}
        </div>
      )}
    </div>
  )
}
