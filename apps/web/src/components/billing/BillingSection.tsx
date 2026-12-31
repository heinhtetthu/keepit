import { tx, said } from '@/i18n'
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Copy, Download, FileCheck2, QrCode, Upload } from 'lucide-react'
import { errorMessage } from '@workspace/core'
import api from '@/lib/api'
import { day, money, saveFile, STATUS_BADGE, useBilling, useFileUrl, type PaymentMethod } from '@/lib/billing'
import FilePreview, { type PreviewTarget } from './FilePreview'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { toast } from '@/components/ui/toaster'
import { Field } from '@/components/assets/shared'

function MethodCard({ m }: { m: PaymentMethod }) {
  const qr = useFileUrl(m.has_qr ? `/billing/methods/${m.id}/qr` : null)
  const copy = (v: string) => navigator.clipboard?.writeText(v).then(() => toast.success(tx('common:copied')))
  const [zoom, setZoom] = useState(false)
  return (
    <div className="flex gap-3 rounded-lg border p-3">
      {zoom && <FilePreview target={{ path: `/billing/methods/${m.id}/qr`, title: tx('billing:labelQRCode', { label: m.label }), subtitle: [m.account_name, m.account_number].filter(Boolean).join(' · ') || said(m.kind_label), filename: `${m.label} QR.png` }} onClose={() => setZoom(false)} />}
      <div className="min-w-0 flex-1 space-y-0.5 text-sm">
        <p className="text-xs uppercase tracking-wide text-gray-500">{said(m.kind_label)}</p>
        <p className="font-medium">{m.label}</p>
        {m.bank_name && <p className="text-gray-600">{m.bank_name}</p>}
        {m.account_name && <p className="text-gray-600">{m.account_name}</p>}
        {m.account_number && (
          <button type="button" onClick={() => copy(m.account_number!)} className="press inline-flex items-center gap-1.5 font-mono tabular-nums text-gray-900 hover:text-primary" title={tx('common:copy')}>
            {m.account_number}<Copy className="h-3.5 w-3.5" />
          </button>
        )}
        {m.instructions && <p className="whitespace-pre-line pt-1 text-xs text-gray-500">{m.instructions}</p>}
      </div>
      {m.has_qr && (
        qr.data
          ? <button type="button" onClick={() => setZoom(true)} className="press shrink-0 rounded-md transition-shadow hover:shadow-md" title={tx('billing:showTheQRCodeLarger')}><img loading="lazy" decoding="async" src={qr.data} alt={tx('billing:labelQRCode', { label: m.label })} className="h-28 w-28 rounded-md border bg-white object-contain p-1" /></button>
          : <div className="flex h-28 w-28 shrink-0 items-center justify-center rounded-md border text-gray-300"><QrCode className="h-8 w-8" /></div>
      )}
    </div>
  )
}

/** Paying for Keepit Pro: price, how to pay, send a slip, and the payment history with receipts. */
export default function BillingSection({ headline = tx('billing:payForKeepitPro') }: { headline?: string }) {
  const qc = useQueryClient()
  const { data, isLoading, error } = useBilling()
  const [methodId, setMethodId] = useState('')
  const [reference, setReference] = useState('')
  const [slip, setSlip] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<PreviewTarget | null>(null)
  if (isLoading) return <p className="text-sm text-gray-500">{tx('common:loading')}</p>
  if (error || !data) return <p className="text-sm text-red-600">{errorMessage(error) || tx('billing:couldNotLoadBilling')}</p>
  const pending = data.payments.find((p) => p.status === 'pending')
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['billing'] }), qc.invalidateQueries({ queryKey: ['workspace-plan'] })])

  const submit = async () => {
    if (!methodId || !slip) return
    setBusy(true)
    const form = new FormData()
    form.append('method_id', methodId)
    if (reference.trim()) form.append('reference', reference.trim())
    form.append('slip', slip)
    try {
      await api.post('/billing/payments', form)
      toast.success(tx('billing:slipSentWeWillLetYou'))
      setSlip(null); setReference(''); setMethodId('')
      await refresh()
    } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(false) }
  }
  const cancel = (id: number) => api.post(`/billing/payments/${id}/cancel`).then(refresh).then(() => toast.success(tx('billing:paymentCancelled'))).catch((e) => toast.error(errorMessage(e)))

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">{headline}</h3>
        <p className="text-sm"><span className="font-semibold tabular-nums">{money(data.price.amount, data.price.currency)}</span><span className="text-gray-500">{' '}{tx('billing:year')}</span></p>
      </div>

      {data.methods.length === 0
        ? <p className="rounded-lg border border-dashed p-4 text-sm text-gray-500">{tx('billing:paymentDetailsAreNotSetUp')}</p>
        : <div className="grid gap-2 2xl:grid-cols-2">{data.methods.map((m) => <MethodCard key={m.id} m={m} />)}</div>}

      {pending ? (
        <div className="flex flex-wrap items-center gap-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          <FileCheck2 className="h-5 w-5 shrink-0" />
          <p className="min-w-0 flex-1 max-sm:basis-[70%]">{tx('billing:yourMoneyPaymentByMethodLabel', { money: money(pending.amount, pending.currency), method_label: pending.method_label, day: day(pending.created_at) })}</p>
          {data.can_pay && <Button size="sm" variant="outline" onClick={() => cancel(pending.id)}>{tx('billing:cancelIt')}</Button>}
        </div>
      ) : data.can_pay ? (
        data.methods.length > 0 && (
          <div className="space-y-3 rounded-lg border p-4">
            <p className="text-sm text-gray-600">{tx('billing:afterPayingSendUsTheSlip')}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={tx('billing:paidBy')} required>
                <Select value={methodId} onChange={(e) => setMethodId(e.target.value)} placeholder={tx('billing:chooseHowYouPaid')}>
                  {data.methods.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                </Select>
              </Field>
              <Field label={tx('billing:transactionID')} hint={tx('billing:optionalFromYourBankingApp')}>
                <Input value={reference} maxLength={100} onChange={(e) => setReference(e.target.value)} placeholder={tx('billing:examplePayment')} />
              </Field>
            </div>
            <Field label={tx('billing:paymentSlip')} required hint={tx('billing:aScreenshotOrPDFUpTo')}>
              <label className="press flex cursor-pointer items-center gap-2 rounded-lg border border-dashed px-3 py-2.5 text-sm text-gray-600 hover:border-primary hover:text-primary">
                <Upload className="h-4 w-4 shrink-0" />
                <span className="truncate">{slip ? slip.name : tx('billing:chooseTheSlip')}</span>
                <input type="file" className="sr-only" accept="image/png,image/jpeg,image/webp,application/pdf" onChange={(e) => setSlip(e.target.files?.[0] ?? null)} />
              </label>
            </Field>
            <div className="flex justify-end"><Button onClick={submit} disabled={!methodId || !slip || busy}>{busy ? tx('common:sending') : tx('billing:sendSlip')}</Button></div>
          </div>
        )
      ) : (
        <p className="rounded-lg border border-dashed p-3 text-sm text-gray-500">{tx('billing:askAWorkspaceAdminToRenew')}</p>
      )}

      {data.payments.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500">{tx('billing:payments')}</h4>
          <ul className="divide-y rounded-lg border">
            {data.payments.map((p) => {
              const s = STATUS_BADGE[p.status]
              return (
                <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-sm">
                  <span className="w-28 shrink-0 text-gray-500">{day(p.created_at)}</span>
                  <span className="font-medium tabular-nums">{money(p.amount, p.currency)}</span>
                  <span className="text-gray-500">{p.method_label}</span>
                  <Badge variant={s.variant}>{s.label}</Badge>
                  {p.status === 'approved' && p.period_end && <span className="text-xs text-gray-500">{tx('billing:proUntilDay', { day: day(p.period_end) })}</span>}
                  {p.status === 'rejected' && p.review_note && <span className="basis-full text-xs text-red-600 sm:basis-auto">{p.review_note}</span>}
                  <span className="ml-auto flex gap-1">
                    {data.can_pay && <Button size="xs" variant="ghost" onClick={() => setPreview({ path: `/billing/payments/${p.id}/slip`, title: tx('billing:paymentSlip'), subtitle: `${money(p.amount, p.currency)} · ${p.method_label} · ${day(p.created_at)}`, filename: `slip-${p.id}` })}>{tx('billing:slip')}</Button>}
                    {p.receipt_number && (
                      <Button size="xs" variant="outline" onClick={() => saveFile(`/billing/payments/${p.id}/receipt`, `${p.receipt_number}.pdf`).catch((e) => toast.error(errorMessage(e)))}>
                        <Download className="mr-1 h-3.5 w-3.5" />{p.receipt_number}
                      </Button>
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      )}
      {preview && <FilePreview target={preview} onClose={() => setPreview(null)} />}
    </section>
  )
}
