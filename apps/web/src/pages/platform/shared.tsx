import { ReactNode, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { errorMessage } from '@workspace/core'
import api from '@/lib/api'
import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toaster'
import { Field } from '@/components/assets/shared'

/** GET a platform endpoint (Keepit staff only). */
export function usePlatform<T>(path: string, enabled = true) {
  return useQuery<T>({ queryKey: ['platform', path], queryFn: async () => (await api.get(`/platform${path}`)).data, enabled })
}

export function useRefreshPlatform() {
  const qc = useQueryClient()
  return () => Promise.all([qc.invalidateQueries({ queryKey: ['platform'] }), qc.invalidateQueries({ queryKey: ['file-url'] })])
}

export const textareaClass = 'w-full rounded-lg border border-input bg-white px-3 py-2 text-sm shadow-soft focus-visible:border-primary focus-visible:outline-none focus-visible:shadow-glow'

/** A change that needs a reason (written to the customer's activity log). */
export function ReasonDialog({ title, subtitle, action, danger, minLength = 3, label = 'Reason', hint = 'The customer sees this in their activity log.', children, onSubmit, onClose }: {
  title: string; subtitle?: ReactNode; action: string; danger?: boolean; minLength?: number; label?: string; hint?: string
  children?: ReactNode; onSubmit: (reason: string) => Promise<unknown>; onClose: () => void
}) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const go = async () => {
    setBusy(true)
    try { await onSubmit(reason.trim()); onClose() }
    catch (e) { toast.error(errorMessage(e)) }
    finally { setBusy(false) }
  }
  return (
    <Modal title={title} subtitle={subtitle} onClose={onClose} size="sm"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button variant={danger ? 'destructive' : 'default'} disabled={busy || reason.trim().length < minLength} onClick={go}>{busy ? 'Working…' : action}</Button></>}>
      <div className="space-y-3">
        {children}
        <Field label={label} hint={hint} required>
          <textarea className={textareaClass} rows={3} value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} autoFocus />
        </Field>
      </div>
    </Modal>
  )
}

export function Stat({ label, value, tone }: { label: string; value: ReactNode; tone?: 'warn' | 'bad' }) {
  return (
    <div className="rounded-xl border p-3">
      <p className="text-xs text-gray-500">{label}</p>
      <p className={tone === 'bad' ? 'text-xl font-semibold tabular-nums text-red-600' : tone === 'warn' ? 'text-xl font-semibold tabular-nums text-amber-600' : 'text-xl font-semibold tabular-nums'}>{value}</p>
    </div>
  )
}
