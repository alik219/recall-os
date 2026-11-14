let token = ''
try { token = sessionStorage.getItem('recall_token') || '' } catch { /* storage blocked */ }

export function setToken(t: string) {
  token = t
  try { sessionStorage.setItem('recall_token', t) } catch { /* ignore */ }
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const r = await fetch(path, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  })
  if (!r.ok) {
    let msg = r.statusText
    try { msg = (await r.json()).detail || msg } catch { /* ignore */ }
    throw new ApiError(r.status, msg)
  }
  return r.json()
}

export async function apiBlob(path: string, body: unknown): Promise<Blob> {
  const r = await fetch(path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  })
  if (!r.ok) throw new ApiError(r.status, (await r.text()).slice(0, 200))
  return r.blob()
}

export async function apiUpload(path: string, file: Blob): Promise<any> {
  const fd = new FormData()
  fd.append('audio', file, 'note.webm')
  const r = await fetch(path, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd })
  if (!r.ok) throw new ApiError(r.status, (await r.text()).slice(0, 200))
  return r.json()
}

export type Fact = {
  id: string; attribute: string; category: string; value: any; valid_from: string; valid_to: string | null
  recorded_at: string; last_confirmed: string; age_days: number; freshness: 'fresh' | 'stale'; status: string
  superseded_by: string | null; source_note_id: string | null; source_title: string | null
}

export type Decision = {
  lender: string; product: string; rule_id: string; version: number; outcome: string
  failed: { check_id: string; on_fail: string; reason: string }[]
  missing: { check_id: string; variable: string; reason: string }[]
  facts_used: Fact[]
}

export const PRODUCTS: Record<string, string> = { mortgage: 'Mortgage', plc: 'Personal line of credit', business_card: 'Business credit card' }
export const LENDERS = ['Maple Harbour Bank', 'Cedarline Trust', 'Granite Ridge Credit Union']

export const label = (a: string) => a.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())

export function fmt(v: any) {
  if (typeof v === 'number') return Math.abs(v) >= 1000 ? `$${v.toLocaleString('en-CA')}` : String(v)
  return String(v).replace(/_/g, ' ')
}
