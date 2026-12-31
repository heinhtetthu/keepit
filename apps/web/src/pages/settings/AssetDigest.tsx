import { tx } from '@/i18n'
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { errorMessage, useApi } from '@workspace/core'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { toast } from '@/components/ui/toaster'
import { Field } from '@/components/assets/shared'

/** Settings > Notifications: the daily Telegram digest of expiring warranties, documents and overdue borrows. */
export default function AssetDigest() {
  const core = useApi()
  const { data: bots = [] } = useQuery({ queryKey: ['telegram-bots'], queryFn: async () => (await api.get('/reminders/bots')).data as { id: number; name: string }[] })
  const { data } = useQuery({ queryKey: ['asset-alerts'], queryFn: core.settings.alerts })
  const [f, setF] = useState({ bot_id: null as number | null, days: 30 })
  const [preview, setPreview] = useState<string | null | undefined>(undefined)
  useEffect(() => { if (data) setF(data) }, [data])
  return (
    <Card><CardContent className="space-y-3 p-4">
      <p className="text-sm text-gray-500">{tx('settings:onceADayTheWorkerSends')}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={tx('settings:telegramBot')}><Select value={f.bot_id ?? ''} onChange={(e) => setF({ ...f, bot_id: e.target.value ? Number(e.target.value) : null })}><option value="">{tx('common:off')}</option>{bots.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></Field>
        <Field label={tx('settings:lookAheadDays')}><Input type="number" min={1} max={365} value={f.days} onChange={(e) => setF({ ...f, days: Number(e.target.value) || 30 })} /></Field>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={() => core.settings.previewAlerts().then((r) => setPreview(r.message))}>{tx('common:preview')}</Button>
        <Button onClick={() => core.settings.saveAlerts(f).then(() => toast.success(tx('settings:saved'))).catch((e) => toast.error(errorMessage(e)))}>{tx('common:save')}</Button>
      </div>
      {preview !== undefined && <pre className="whitespace-pre-wrap rounded bg-gray-50 p-3 text-xs">{preview ? preview.replace(/<\/?b>/g, '') : tx('settings:nothingToReportToday')}</pre>}
    </CardContent></Card>
  )
}
