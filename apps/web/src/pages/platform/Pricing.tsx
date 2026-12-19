import { useState } from 'react'
import { Pencil, Plus, QrCode, Trash2, Upload } from 'lucide-react'
import { errorMessage } from '@workspace/core'
import api from '@/lib/api'
import { day, money, useFileUrl, type PaymentMethod } from '@/lib/billing'
import Modal from '@/components/ui/modal'
import { Badge } from '@/components/ui/badge'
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

/** What every Free workspace may hold; Pro has no limits. */
function FreeLimitsCard() {
  const { data } = usePlatform<FreeLimits>('/free-limits')
  const refresh = useRefreshPlatform()
  const [form, setForm] = useState<Record<string, string> | null>(null)
  const [busy, setBusy] = useState(false)
  if (!data) return null
  const values = form ?? Object.fromEntries(Object.entries(data.limits).map(([k, v]) => [k, String(v)]))
  const dirty = Object.entries(values).some(([k, v]) => Number(v) !== data.limits[k])
  const valid = Object.entries(values).every(([k, v]) => /^\d+$/.test(v) && (k !== 'users' || Number(v) >= 1))
  const save = async () => {
    setBusy(true)
    try {
      await api.put('/platform/free-limits', Object.fromEntries(Object.entries(values).map(([k, v]) => [k, Number(v)])))
      toast.success('Free plan limits saved. They apply to every Free workspace now.')
      setForm(null); await refresh()
    } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(false) }
  }
  return (
    <section className="space-y-3 rounded-xl border p-4">
      <h3 className="text-sm font-semibold">Free plan limits</h3>
      <p className="text-xs text-gray-500">What every Free workspace may hold. Lowering a limit deletes nothing: a workspace already over it just cannot add more until it upgrades.</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {Object.keys(data.limits).map((k) => (
          <Field key={k} label={data.labels[k][0].toUpperCase() + data.labels[k].slice(1)}>
            <Input inputMode="numeric" value={values[k]} onChange={(e) => setForm({ ...values, [k]: e.target.value.replace(/[^\d]/g, '') })} />
            {Number(values[k]) !== data.defaults[k] && <span className="mt-1 block text-[11px] text-gray-400">Default {data.defaults[k]}</span>}
          </Field>
        ))}
      </div>
      <div className="flex justify-end gap-2">
        {dirty && <Button variant="outline" onClick={() => setForm(null)} disabled={busy}>Undo</Button>}
        <Button onClick={save} disabled={busy || !dirty || !valid}>Save limits</Button>
      </div>
    </section>
  )
}

function PriceCard() {
  const { data } = usePlatform<Prices>('/prices')
  const refresh = useRefreshPlatform()
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  if (!data) return null
  const save = async () => {
    setBusy(true)
    try {
      await api.post('/platform/prices', { amount: Number(amount.replace(/[^\d]/g, '')), note: note.trim() || null })
      toast.success('New price saved. It applies to payments sent from now on.')
      setAmount(''); setNote(''); await refresh()
    } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(false) }
  }
  return (
    <section className="space-y-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">Keepit Pro price</h3>
        <p><span className="text-lg font-semibold tabular-nums">{money(data.current.amount, data.current.currency)}</span><span className="text-sm text-gray-500"> / year</span></p>
      </div>
      <p className="text-xs text-gray-500">A new price applies to payments sent after you save it. Payments already sent keep the price they were sent at.</p>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="New yearly price (MMK)" className="w-56"><Input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 2,400,000" /></Field>
        <Field label="Note" className="min-w-[12rem] flex-1"><Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Inflation adjustment 2027" /></Field>
        <Button onClick={save} disabled={busy || Number(amount.replace(/[^\d]/g, '')) < 1000}>Save price</Button>
      </div>
      <ul className="divide-y rounded-lg border text-sm">
        {data.history.map((h) => (
          <li key={h.id} className="flex flex-wrap gap-x-3 px-3 py-2">
            <span className="w-28 text-gray-500">{day(h.effective_from)}</span>
            <span className="font-medium tabular-nums">{money(h.amount, h.currency)}</span>
            <span className="text-gray-500">{h.note}</span>
            {h.created_by && <span className="ml-auto text-xs text-gray-400">{h.created_by}</span>}
          </li>
        ))}
      </ul>
    </section>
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

function MethodRow({ m, onEdit }: { m: PaymentMethod; onEdit: () => void }) {
  const refresh = useRefreshPlatform()
  const qr = useFileUrl(m.has_qr ? `/platform/payment-methods/${m.id}/qr` : null)
  const [zoom, setZoom] = useState(false)
  const upload = async (file: File | undefined) => {
    if (!file) return
    const form = new FormData(); form.append('file', file)
    try { await api.put(`/platform/payment-methods/${m.id}/qr`, form); toast.success('QR code saved'); await refresh() }
    catch (e) { toast.error(errorMessage(e)) }
  }
  const remove = async () => {
    if (!window.confirm(`Delete the payment method "${m.label}"? Past payments keep its name.`)) return
    try { await api.delete(`/platform/payment-methods/${m.id}`); await refresh() } catch (e) { toast.error(errorMessage(e)) }
  }
  return (
    <li className="flex flex-wrap items-center gap-3 px-3 py-3 text-sm">
      {zoom && <FilePreview target={{ path: `/platform/payment-methods/${m.id}/qr`, title: `${m.label} QR code`, subtitle: m.kind_label, filename: `${m.label} QR.png` }} onClose={() => setZoom(false)} />}
      {qr.data ? <button type="button" onClick={() => setZoom(true)} className="press rounded transition-shadow hover:shadow-md" title="Show the QR code larger"><img src={qr.data} alt="" className="h-14 w-14 rounded border bg-white object-contain p-0.5" /></button> : <div className="flex h-14 w-14 items-center justify-center rounded border text-gray-300"><QrCode className="h-6 w-6" /></div>}
      <div className="min-w-0 flex-1">
        <p className="font-medium">{m.label} <span className="font-normal text-gray-500">· {m.kind_label}</span> {!m.active && <Badge variant="secondary">Hidden</Badge>}</p>
        <p className="text-xs text-gray-500">{[m.bank_name, m.account_name, m.account_number].filter(Boolean).join(' · ') || 'No account details'}</p>
      </div>
      <label className="press inline-flex h-8 cursor-pointer items-center rounded-md border px-2.5 text-xs hover:bg-gray-50">
        <Upload className="mr-1 h-3.5 w-3.5" />{m.has_qr ? 'Replace QR' : 'Upload QR'}
        <input type="file" className="sr-only" accept="image/png,image/jpeg,image/webp" onChange={(e) => upload(e.target.files?.[0])} />
      </label>
      <Button size="xs" variant="ghost" onClick={onEdit}><Pencil className="h-3.5 w-3.5" /></Button>
      <Button size="xs" variant="ghost" onClick={remove}><Trash2 className="h-3.5 w-3.5 text-red-500" /></Button>
    </li>
  )
}

export default function Pricing() {
  const { data: methods = [] } = usePlatform<PaymentMethod[]>('/payment-methods')
  const [editing, setEditing] = useState<PaymentMethod | null | 'new'>(null)
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <div className="space-y-5"><PriceCard /><FreeLimitsCard /></div>
      <section className="space-y-3 self-start rounded-xl border p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Payment methods</h3>
          <Button size="sm" onClick={() => setEditing('new')}><Plus className="mr-1 h-4 w-4" />Add</Button>
        </div>
        <p className="text-xs text-gray-500">Customers see these (with their QR codes) on their Plan & usage page.</p>
        {methods.length === 0 ? <p className="rounded-lg border border-dashed p-4 text-center text-sm text-gray-500">No payment methods yet. Add KBZPay, Wave Pay, AYA Pay or a bank account.</p> : (
          <ul className="divide-y rounded-lg border">{methods.map((m) => <MethodRow key={m.id} m={m} onEdit={() => setEditing(m)} />)}</ul>
        )}
      </section>
      {editing && <MethodDialog method={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  )
}
