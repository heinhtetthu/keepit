import { useState } from 'react'
import { Boxes, CreditCard, Crown, FileArchive, FileText, FolderTree, Gift, Minus, Pencil, Plus, QrCode, Trash2, Upload, Users } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useQueryClient } from '@tanstack/react-query'
import { dropRows, errorMessage, patchRows } from '@workspace/core'
import api from '@/lib/api'
import { day, money, useFileUrl, type PaymentMethod } from '@/lib/billing'
import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { toast } from '@/components/ui/toaster'
import { Field } from '@/components/assets/shared'
import FilePreview from '@/components/billing/FilePreview'
import { textareaClass, usePlatform, useRefreshPlatform } from './shared'

interface Prices {
  current: { amount: number; currency: string; effective_from: string; note: string | null }
  history: { id: number; amount: number; currency: string; effective_from: string; note: string | null; created_by: string | null }[]
}
type MethodForm = Omit<PaymentMethod, 'id' | 'kind_label' | 'has_qr'>
const EMPTY: MethodForm = { kind: 'kbzpay', label: '', account_name: '', account_number: '', bank_name: '', instructions: '', active: true, sort_order: 0 }

interface FreeLimits { limits: Record<string, number>; defaults: Record<string, number>; labels: Record<string, string> }

const LIMIT_ICONS: Record<string, typeof Users> = { users: Users, assets: Boxes, records: FileText, record_types: FolderTree, documents: FileArchive }

/** What every Free workspace may hold; Pro has no limits. */
function FreeLimitsCard() {
  const { data } = usePlatform<FreeLimits>('/free-limits')
  const refresh = useRefreshPlatform()
  const [form, setForm] = useState<Record<string, string> | null>(null)
  const [busy, setBusy] = useState(false)
  if (!data) return <div className="h-48 animate-pulse rounded-xl bg-gray-100" />
  const values = form ?? Object.fromEntries(Object.entries(data.limits).map(([k, v]) => [k, String(v)]))
  const dirty = Object.entries(values).some(([k, v]) => Number(v) !== data.limits[k])
  const valid = Object.entries(values).every(([k, v]) => /^\d+$/.test(v) && (k !== 'users' || Number(v) >= 1))
  const step = (k: string, by: number) => setForm({ ...values, [k]: String(Math.max(k === 'users' ? 1 : 0, (Number(values[k]) || 0) + by)) })
  const save = async () => {
    setBusy(true)
    try {
      await api.put('/platform/free-limits', Object.fromEntries(Object.entries(values).map(([k, v]) => [k, Number(v)])))
      toast.success('Free plan limits saved. They apply to every Free workspace now.')
      setForm(null); await refresh()
    } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(false) }
  }
  return (
    <Card icon={Gift} title="Free plan" description="What every Free workspace may hold. Lowering a limit deletes nothing: a workspace already over it just can't add more until it upgrades.">
      <div className="grid gap-2 sm:grid-cols-2">
        {Object.keys(data.limits).map((k) => {
          const Icon = LIMIT_ICONS[k] ?? Boxes
          const changed = Number(values[k]) !== data.limits[k]
          const big = Number(values[k]) >= 50 ? 10 : 1
          return (
            <div key={k} className={cn('flex items-center gap-3 rounded-lg border p-2.5 transition-colors', changed && 'border-primary/40 bg-primary-soft/40')}>
              <Icon className="h-4 w-4 shrink-0 text-primary" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-gray-900">{data.labels[k][0].toUpperCase() + data.labels[k].slice(1)}</span>
                <span className="block text-[11px] text-gray-400">
                  {Number(values[k]) !== data.defaults[k]
                    ? <button className="hover:text-primary" onClick={() => setForm({ ...values, [k]: String(data.defaults[k]) })}>Default {data.defaults[k]} · reset</button>
                    : 'Default'}
                </span>
              </span>
              <span className="flex items-center rounded-lg border bg-white">
                <button aria-label={`Fewer ${data.labels[k]}`} className="press px-2 py-1.5 text-gray-500 hover:text-gray-900" onClick={() => step(k, -big)}><Minus className="h-3.5 w-3.5" /></button>
                <input aria-label={data.labels[k]} inputMode="numeric" className="w-14 bg-transparent text-center text-sm font-semibold tabular-nums outline-none"
                  value={values[k]} onChange={(e) => setForm({ ...values, [k]: e.target.value.replace(/[^\d]/g, '') })} />
                <button aria-label={`More ${data.labels[k]}`} className="press px-2 py-1.5 text-gray-500 hover:text-gray-900" onClick={() => step(k, big)}><Plus className="h-3.5 w-3.5" /></button>
              </span>
            </div>
          )
        })}
      </div>
      {dirty && (
        <div className="mt-3 flex animate-pop-in items-center gap-2 rounded-lg bg-gray-900 px-3 py-2 text-sm text-white">
          <span className="flex-1">Unsaved changes to the Free plan</span>
          <Button size="sm" variant="ghost" className="text-white hover:bg-white/10" onClick={() => setForm(null)} disabled={busy}>Undo</Button>
          <Button size="sm" onClick={save} disabled={busy || !valid}>Save limits</Button>
        </div>
      )}
    </Card>
  )
}

function Card({ icon: Icon, title, description, actions, children }: { icon: typeof Users; title: string; description?: string; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-white p-4 shadow-soft">
      <header className="mb-3 flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary"><Icon className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1"><h3 className="text-sm font-semibold text-gray-900">{title}</h3>{description && <p className="mt-0.5 text-xs leading-relaxed text-gray-500">{description}</p>}</div>
        {actions}
      </header>
      {children}
    </section>
  )
}

function PriceCard() {
  const { data } = usePlatform<Prices>('/prices')
  const refresh = useRefreshPlatform()
  const [editing, setEditing] = useState(false)
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [allHistory, setAllHistory] = useState(false)
  if (!data) return <div className="h-48 animate-pulse rounded-xl bg-gray-100" />
  const n = Number(amount.replace(/[^\d]/g, ''))
  const change = n && data.current.amount ? ((n - data.current.amount) / data.current.amount) * 100 : null
  const save = async () => {
    setBusy(true)
    try {
      await api.post('/platform/prices', { amount: n, note: note.trim() || null })
      toast.success('New price saved. It applies to payments sent from now on.')
      setAmount(''); setNote(''); setEditing(false); await refresh()
    } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(false) }
  }
  const history = allHistory ? data.history : data.history.slice(0, 3)
  return (
    <Card icon={Crown} title="Keepit Pro price" description="Payments already sent keep the price they were sent at."
      actions={!editing && <Button size="sm" variant="outline" onClick={() => setEditing(true)}><Pencil className="mr-1.5 h-3.5 w-3.5" />Change</Button>}>
      <div className="rounded-lg bg-gradient-to-br from-primary-soft to-white p-4">
        <p className="text-2xl font-semibold tabular-nums text-gray-900 sm:text-3xl">{money(data.current.amount, data.current.currency)}<span className="text-sm font-normal text-gray-500"> / year</span></p>
        <p className="mt-1 text-xs text-gray-500">Since {day(data.current.effective_from)}{data.current.note ? ` · ${data.current.note}` : ''}</p>
      </div>
      {editing && (
        <div className="mt-3 animate-pop-in space-y-2 rounded-lg border p-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="New yearly price (MMK)"><Input inputMode="numeric" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 2,400,000" /></Field>
            <Field label="Note"><Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Inflation adjustment 2027" /></Field>
          </div>
          {n >= 1000 && (
            <p className="text-xs text-gray-600">Customers will pay <b>{money(n, data.current.currency)}</b>
              {change !== null && <span className={cn('ml-1 rounded-full px-1.5 font-medium', change > 0 ? 'bg-amber-50 text-amber-800' : 'bg-green-50 text-green-700')}>{change > 0 ? '+' : ''}{change.toFixed(1)}%</span>} for payments sent from now on.</p>
          )}
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => { setEditing(false); setAmount(''); setNote('') }}>Cancel</Button>
            <Button size="sm" onClick={save} disabled={busy || n < 1000}>Save price</Button>
          </div>
        </div>
      )}
      <ol className="mt-3 space-y-0">
        {history.map((h, i) => (
          <li key={h.id} className="relative flex flex-wrap items-baseline gap-x-3 pb-2 pl-5 text-sm before:absolute before:left-[5px] before:top-2 before:h-full before:w-px before:bg-gray-200 last:before:hidden">
            <span className={cn('absolute left-0 top-1.5 h-[11px] w-[11px] rounded-full border-2 border-white ring-1 ring-gray-200', i === 0 ? 'bg-primary' : 'bg-gray-300')} />
            <span className="font-medium tabular-nums text-gray-900">{money(h.amount, h.currency)}</span>
            <span className="text-xs text-gray-500">from {day(h.effective_from)}</span>
            {h.note && <span className="text-xs text-gray-500">· {h.note}</span>}
            {h.created_by && <span className="ml-auto text-[11px] text-gray-400">{h.created_by}</span>}
          </li>
        ))}
      </ol>
      {data.history.length > 3 && <button className="text-xs font-medium text-primary hover:underline" onClick={() => setAllHistory((v) => !v)}>{allHistory ? 'Show less' : `Show all ${data.history.length} prices`}</button>}
    </Card>
  )
}

function MethodDialog({ method, onClose }: { method: PaymentMethod | null; onClose: () => void }) {
  const refresh = useRefreshPlatform()
  const [f, setF] = useState<MethodForm>(method ? { ...EMPTY, ...method } : EMPTY)
  const [busy, setBusy] = useState(false)
  const set = (k: keyof MethodForm, v: unknown) => setF({ ...f, [k]: v })
  const save = async () => {
    setBusy(true)
    const body = { kind: f.kind, label: f.label, account_name: f.account_name || null, account_number: f.account_number || null,
      bank_name: f.bank_name || null, instructions: f.instructions || null, active: f.active, sort_order: Number(f.sort_order) || 0 }
    try {
      if (method) await api.put(`/platform/payment-methods/${method.id}`, body)
      else await api.post('/platform/payment-methods', body)
      toast.success('Payment method saved'); await refresh(); onClose()
    } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(false) }
  }
  return (
    <Modal title={method ? `Edit ${method.label}` : 'Add a payment method'} onClose={onClose}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={busy || !f.label.trim()} onClick={save}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Kind" required>
          <Select value={f.kind} onChange={(e) => set('kind', e.target.value)}>
            <option value="kbzpay">KBZPay</option><option value="wavepay">Wave Pay</option><option value="ayapay">AYA Pay</option><option value="bank">Bank transfer</option>
          </Select>
        </Field>
        <Field label="Name customers see" required><Input value={f.label} maxLength={100} onChange={(e) => set('label', e.target.value)} placeholder="e.g. KBZPay" /></Field>
        <Field label="Account name"><Input value={f.account_name ?? ''} onChange={(e) => set('account_name', e.target.value)} /></Field>
        <Field label="Account or phone number"><Input value={f.account_number ?? ''} onChange={(e) => set('account_number', e.target.value)} /></Field>
        {f.kind === 'bank' && <Field label="Bank and branch"><Input value={f.bank_name ?? ''} onChange={(e) => set('bank_name', e.target.value)} /></Field>}
        <Field label="Order"><Input type="number" value={f.sort_order} onChange={(e) => set('sort_order', e.target.value)} /></Field>
        <Field label="Instructions" className="sm:col-span-2" hint="Optional, e.g. put your company name in the payment note">
          <textarea className={textareaClass} rows={2} value={f.instructions ?? ''} onChange={(e) => set('instructions', e.target.value)} />
        </Field>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" className="h-4 w-4 accent-[rgb(var(--c-primary))]" checked={f.active} onChange={(e) => set('active', e.target.checked)} />
          Show to customers
        </label>
      </div>
    </Modal>
  )
}

function MethodCard({ m, onEdit }: { m: PaymentMethod; onEdit: () => void }) {
  const refresh = useRefreshPlatform()
  const qc = useQueryClient()
  const qr = useFileUrl(m.has_qr ? `/platform/payment-methods/${m.id}/qr` : null)
  const [zoom, setZoom] = useState(false)
  const upload = async (file: File | undefined) => {
    if (!file) return
    const form = new FormData(); form.append('file', file)
    try { await api.put(`/platform/payment-methods/${m.id}/qr`, form); toast.success('QR code saved'); await refresh() }
    catch (e) { toast.error(errorMessage(e)) }
  }
  const toggle = async () => {
    qc.setQueriesData({ queryKey: ['platform', '/payment-methods'] }, (old) => patchRows(old, [m.id], (x) => ({ ...x, active: !m.active })))
    try {
      await api.put(`/platform/payment-methods/${m.id}`, { kind: m.kind, label: m.label, account_name: m.account_name, account_number: m.account_number,
        bank_name: m.bank_name, instructions: m.instructions, active: !m.active, sort_order: m.sort_order })
      toast.success(m.active ? `${m.label} hidden from customers` : `${m.label} shown to customers`)
    } catch (e) { toast.error(errorMessage(e)) }
    await refresh()
  }
  const remove = async () => {
    if (!window.confirm(`Delete the payment method "${m.label}"? Past payments keep its name.`)) return
    qc.setQueriesData({ queryKey: ['platform', '/payment-methods'] }, (old) => dropRows(old, [m.id]))
    try { await api.delete(`/platform/payment-methods/${m.id}`) } catch (e) { toast.error(errorMessage(e)) }
    await refresh()
  }
  return (
    <li className={cn('flex gap-3 rounded-xl border bg-white p-3 shadow-soft transition-opacity', !m.active && 'opacity-60')}>
      {zoom && <FilePreview target={{ path: `/platform/payment-methods/${m.id}/qr`, title: `${m.label} QR code`, subtitle: m.kind_label, filename: `${m.label} QR.png` }} onClose={() => setZoom(false)} />}
      {qr.data
        ? <button type="button" onClick={() => setZoom(true)} className="press shrink-0 rounded-lg transition-shadow hover:shadow-md" title="Show the QR code larger"><img loading="lazy" decoding="async" src={qr.data} alt="" className="h-20 w-20 rounded-lg border bg-white object-contain p-1" /></button>
        : <label className="press flex h-20 w-20 shrink-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-gray-400 hover:border-primary hover:text-primary">
            <QrCode className="h-6 w-6" /><span className="text-[10px]">Add QR</span>
            <input type="file" className="sr-only" accept="image/png,image/jpeg,image/webp" onChange={(e) => upload(e.target.files?.[0])} />
          </label>}
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <p className="min-w-0 flex-1"><span className="block truncate font-medium text-gray-900">{m.label}</span><span className="text-xs text-gray-500">{m.kind_label}</span></p>
          <button role="switch" aria-checked={m.active} aria-label={m.active ? 'Shown to customers' : 'Hidden from customers'} title={m.active ? 'Shown to customers' : 'Hidden from customers'} onClick={toggle}
            className={cn('relative h-5 w-9 shrink-0 rounded-full transition-colors', m.active ? 'bg-primary' : 'bg-gray-300')}>
            <span className={cn('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all', m.active ? 'left-[18px]' : 'left-0.5')} />
          </button>
        </div>
        <p className="mt-1 truncate text-xs text-gray-600">{[m.bank_name, m.account_name, m.account_number].filter(Boolean).join(' · ') || 'No account details'}</p>
        {m.instructions && <p className="mt-0.5 line-clamp-1 text-[11px] text-gray-400">{m.instructions}</p>}
        <div className="mt-2 flex flex-wrap gap-1">
          <Button size="xs" variant="ghost" onClick={onEdit}><Pencil className="mr-1 h-3.5 w-3.5" />Edit</Button>
          {m.has_qr && (
            <label className="press inline-flex h-7 cursor-pointer items-center rounded-md px-2 text-xs hover:bg-gray-100">
              <Upload className="mr-1 h-3.5 w-3.5" />Replace QR
              <input type="file" className="sr-only" accept="image/png,image/jpeg,image/webp" onChange={(e) => upload(e.target.files?.[0])} />
            </label>
          )}
          <Button size="xs" variant="ghost" className="text-red-600" onClick={remove}><Trash2 className="mr-1 h-3.5 w-3.5" />Delete</Button>
        </div>
      </div>
    </li>
  )
}

export default function Pricing() {
  const { data: methods = [] } = usePlatform<PaymentMethod[]>('/payment-methods')
  const [editing, setEditing] = useState<PaymentMethod | null | 'new'>(null)
  const shown = methods.filter((m) => m.active).length
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <div className="space-y-5"><PriceCard /><FreeLimitsCard /></div>
      <div className="self-start">
        <Card icon={CreditCard} title="How customers pay" description={`Shown with their QR codes on each customer's Plan & usage page. ${shown} of ${methods.length} shown now.`}
          actions={<Button size="sm" onClick={() => setEditing('new')}><Plus className="mr-1 h-4 w-4" />Add</Button>}>
          {methods.length === 0
            ? <button onClick={() => setEditing('new')} className="press w-full rounded-lg border border-dashed p-6 text-center text-sm text-gray-500 hover:border-primary hover:text-primary">No payment methods yet. Add KBZPay, Wave Pay, AYA Pay or a bank account.</button>
            : <ul className="space-y-2">{methods.map((m) => <MethodCard key={m.id} m={m} onEdit={() => setEditing(m)} />)}</ul>}
        </Card>
      </div>
      {editing && <MethodDialog method={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  )
}
