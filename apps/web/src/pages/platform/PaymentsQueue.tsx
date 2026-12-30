import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, Download, Eye, X } from 'lucide-react'
import { errorMessage } from '@workspace/core'
import api from '@/lib/api'
import { day, money, saveFile, STATUS_BADGE, type Payment } from '@/lib/billing'
import Modal from '@/components/ui/modal'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toaster'
import { Field } from '@/components/assets/shared'
import { cn } from '@/lib/utils'
import FilePreview, { type PreviewTarget } from '@/components/billing/FilePreview'
import { ReasonDialog, textareaClass, usePlatform, useRefreshPlatform } from './shared'

const FILTERS = [{ id: 'pending', label: 'To review' }, { id: 'approved', label: 'Approved' }, { id: 'rejected', label: 'Not accepted' }, { id: 'all', label: 'All' }]

function ApproveDialog({ p, onClose }: { p: Payment; onClose: () => void }) {
  const refresh = useRefreshPlatform()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const go = async () => {
    setBusy(true)
    try {
      const r = await api.post(`/platform/payments/${p.id}/approve`, { note: note.trim() || null })
      toast.success(`Approved: ${p.workspace_name} is Pro until ${day(r.data.period_end)} (receipt ${r.data.receipt_number})`)
      await refresh(); onClose()
    } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(false) }
  }
  return (
    <Modal title={`Approve ${money(p.amount, p.currency)} from ${p.workspace_name}?`} size="sm" onClose={onClose}
      subtitle="Only approve once the money is in the account. Pro is extended by a year and a numbered receipt is emailed."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={busy} onClick={go}>{busy ? 'Approving…' : 'Approve'}</Button></>}>
      <Field label="Note" hint="Optional, for staff and the customer's activity log"><textarea className={textareaClass} rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </Modal>
  )
}

export default function PaymentsQueue() {
  const [filter, setFilter] = useState('pending')
  const { data = [], isLoading } = usePlatform<Payment[]>(`/payments?status=${filter}`)
  const refresh = useRefreshPlatform()
  const [approving, setApproving] = useState<Payment | null>(null)
  const [rejecting, setRejecting] = useState<Payment | null>(null)
  const [preview, setPreview] = useState<PreviewTarget | null>(null)
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1">
        {FILTERS.map((f) => (
          <button key={f.id} onClick={() => setFilter(f.id)} className={cn('press shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-sm', filter === f.id ? 'bg-primary text-primary-foreground' : 'bg-gray-100 text-gray-600 hover:bg-gray-200')}>{f.label}</button>
        ))}
      </div>
      {isLoading ? <p className="text-sm text-gray-500">Loading…</p> : data.length === 0 ? (
        <p className="rounded-xl border border-dashed p-8 text-center text-sm text-gray-500">{filter === 'pending' ? 'No slips waiting. You will get an email and a Telegram message when one arrives.' : 'Nothing here.'}</p>
      ) : (
        <ul className="divide-y rounded-xl border">
          {data.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
              <div className="min-w-[12rem] flex-1">
                <Link to={`/platform/workspaces/${p.workspace_id}`} className="font-medium hover:text-primary">{p.workspace_name}</Link>
                <p className="text-xs text-gray-500">Sent {new Date(p.created_at).toLocaleString()} by {p.submitted_by_name}</p>
              </div>
              <div>
                <p className="font-semibold tabular-nums">{money(p.amount, p.currency)}</p>
                <p className="text-xs text-gray-500">{p.method_label}{p.reference ? ` · ${p.reference}` : ''}</p>
              </div>
              <Badge variant={STATUS_BADGE[p.status].variant}>{STATUS_BADGE[p.status].label}</Badge>
              {p.review_note && <span className="text-xs text-gray-500">{p.review_note}</span>}
              <div className="ml-auto flex gap-1.5">
                <Button size="sm" variant="outline" onClick={() => setPreview({ path: `/platform/payments/${p.id}/slip`, title: `Payment slip · ${p.workspace_name}`, subtitle: `${money(p.amount, p.currency)} · ${p.method_label}${p.reference ? ` · ${p.reference}` : ''}`, filename: `slip-${p.id}` })}><Eye className="mr-1.5 h-4 w-4" />Slip</Button>
                {p.status === 'pending' && <>
                  <Button size="sm" variant="outline" onClick={() => setRejecting(p)}><X className="mr-1.5 h-4 w-4" />Reject</Button>
                  <Button size="sm" onClick={() => setApproving(p)}><Check className="mr-1.5 h-4 w-4" />Approve</Button>
                </>}
                {p.receipt_number && <Button size="sm" variant="ghost" onClick={() => saveFile(`/platform/payments/${p.id}/receipt`, `${p.receipt_number}.pdf`)}><Download className="mr-1.5 h-4 w-4" />{p.receipt_number}</Button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {approving && <ApproveDialog p={approving} onClose={() => setApproving(null)} />}
      {rejecting && (
        <ReasonDialog title={`Reject the payment from ${rejecting.workspace_name}?`} action="Reject" danger label="Why is it not accepted?"
          hint="Emailed to the customer's admins, who can then send a new slip." onClose={() => setRejecting(null)}
          onSubmit={(reason) => api.post(`/platform/payments/${rejecting.id}/reject`, { reason }).then(refresh)} />
      )}
      {preview && <FilePreview target={preview} onClose={() => setPreview(null)} />}
    </div>
  )
}
