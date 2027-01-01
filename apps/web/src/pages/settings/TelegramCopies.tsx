import Rich from '@/i18n/Rich'
import { tx, said, saidExactly } from '@/i18n'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Loader2, Send, XCircle } from 'lucide-react'
import { errorMessage, writeDate, writeDateTime, writeTime } from '@workspace/core'
import api from '@/lib/api'
import { openUpgrade, useHasFeature } from '@/lib/plan'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { toast } from '@/components/ui/toaster'
import { Field } from '@/components/assets/shared'
import ConfirmItsYou, { type Proof } from '@/components/settings/ConfirmItsYou'
import { Notice, Panel, StatusPill } from '@/components/settings/kit'

interface Sent {
  id: string; status: 'pending' | 'processing' | 'ready' | 'failed'; error: string | null; created_at: string
  deliveries: { recipient_id: number; name: string; ok: boolean; error: string | null }[]
}
interface Schedule {
  enabled: boolean; every: 'day' | 'week' | 'month'; weekday: number; monthday: number; hour: number; has_password: boolean
  bot_id: number | null; bots: { id: number; name: string }[]; recipient_ids: number[]; next_run_at: string | null; timezone: string
  admins: { id: number; name: string; chat: string }[]; history: Sent[]
}

const KEY = ['export-schedule']
const when = (iso: string) => writeDateTime(new Date(iso), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6].map((i) => writeDate(new Date(2024, 0, 1 + i), { weekday: 'long' })) // 1 January 2024 was a Monday
const HOURS = Array.from({ length: 24 }, (_, h) => writeTime(new Date(2024, 0, 1, h), { hour: 'numeric', minute: '2-digit' }))

function History({ items }: { items: Sent[] }) {
  return (
    <div>
      <p className="text-xs font-medium text-gray-500">{tx('settings:lastCopies')}</p>
      <ul className="mt-2 divide-y rounded-lg border">
        {items.map((e) => {
          const waiting = e.status === 'pending' || e.status === 'processing'
          const got = e.deliveries.filter((d) => d.ok).map((d) => d.name)
          const Icon = waiting ? Loader2 : e.status === 'ready' ? CheckCircle2 : XCircle
          return (
            <li key={e.id} className="flex items-start gap-2.5 px-3 py-2 text-sm">
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${waiting ? 'animate-spin text-primary' : e.status === 'ready' ? 'text-green-600' : 'text-red-600'}`} />
              <div className="min-w-0 flex-1 text-xs leading-relaxed text-gray-500">
                <p className="text-sm text-gray-900">{when(e.created_at)}</p>
                {got.length > 0 && <p>{tx('settings:gotIt', { names: got.join(', ') })}</p>}
                {e.error && <p className={waiting ? '' : 'text-red-700'}>{said(e.error)}</p>}
                {e.deliveries.filter((d) => !d.ok).map((d) => <p key={d.recipient_id}>{tx('settings:didNotGetIt', { name: d.name, error: saidExactly(d.error) })}</p>)}
                {waiting && <p>{e.error ? tx('settings:tryingAgain') : tx('settings:sendingCopy')}</p>}
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** Send the SQL file, locked with a password, to chosen system administrators on Telegram. Owner only. */
export default function TelegramCopies() {
  const qc = useQueryClient()
  const pro = useHasFeature('reminders')
  const { data } = useQuery<Schedule>({
    queryKey: KEY,
    queryFn: async () => (await api.get('/workspace/export-schedule')).data,
    refetchInterval: (q) => q.state.data?.history.some((e) => e.status === 'pending' || e.status === 'processing') ? 5000 : false,
  })
  const [f, setF] = useState({ every: 'week' as Schedule['every'], weekday: 0, monthday: 1, hour: 8, bot_id: null as number | null, recipient_ids: [] as number[] })
  const [filePassword, setFilePassword] = useState('')
  const [confirming, setConfirming] = useState(false)
  // Only when what is saved changes: the list refreshes by itself while a copy is being sent.
  const saved = data && JSON.stringify([data.every, data.weekday, data.monthday, data.hour, data.bot_id, data.recipient_ids])
  useEffect(() => {
    if (!saved) return
    const [every, weekday, monthday, hour, bot_id, recipient_ids] = JSON.parse(saved)
    setF({ every, weekday, monthday, hour, bot_id, recipient_ids })
  }, [saved])
  const off = useMutation({
    mutationFn: async () => (await api.put('/workspace/export-schedule', { enabled: false })).data,
    onSuccess: (d) => { qc.setQueryData(KEY, d); toast.success(tx('settings:sendingOff')) },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const send = useMutation({
    mutationFn: () => api.post('/workspace/export-schedule/send'),
    onSuccess: () => { qc.invalidateQueries({ queryKey: KEY }); toast.success(tx('settings:copyOnItsWay')) },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const save = async (proof: Proof) => {
    const { data: d } = await api.put('/workspace/export-schedule', { ...f, recipient_ids: chosen, enabled: true, file_password: filePassword, ...proof })
    qc.setQueryData(KEY, d)
    setFilePassword('')
    toast.success(tx('settings:sendingSaved'))
  }
  if (!data) return <div className="h-40 animate-pulse rounded-xl bg-gray-100" />

  const known = new Set(data.admins.map((a) => a.id))
  const chosen = f.recipient_ids.filter((i) => known.has(i))
  const missing = f.recipient_ids.length - chosen.length
  const bot = data.bots.some((b) => b.id === f.bot_id) ? f.bot_id : null
  const usable = data.bots.length > 0 && data.admins.length > 0
  const ready = bot !== null && chosen.length > 0 && (data.has_password ? !filePassword || filePassword.length >= 10 : filePassword.length >= 10)
  const toggle = (id: number) => setF({ ...f, recipient_ids: f.recipient_ids.includes(id) ? f.recipient_ids.filter((i) => i !== id) : [...f.recipient_ids, id] })
  const waiting = data.history.some((e) => e.status === 'pending' || e.status === 'processing')

  if (!pro) {
    return (
      <Panel icon={Send} title={tx('settings:sendToTelegram')} description={tx('settings:sendingIsPro')}
        actions={<Button size="sm" onClick={() => openUpgrade(tx('settings:sendingIsPro'))}>{tx('settings:upgrade')}</Button>} />
    )
  }
  return (
    <Panel icon={Send} title={tx('settings:sendToTelegram')} description={tx('settings:sendToTelegramHint')}
      status={data.enabled && <StatusPill tone="ok">{tx('settings:sendingIsOn')}</StatusPill>}
      actions={data.enabled && <Button size="sm" variant="outline" disabled={waiting || !data.bots.some((b) => b.id === data.bot_id)} loading={send.isPending} onClick={() => send.mutate()}><Send className="mr-1.5 h-4 w-4" />{tx('settings:sendNow')}</Button>}
      footer={(usable || data.enabled) && <>
        {data.enabled && <Button variant="ghost" loading={off.isPending} onClick={() => off.mutate()}>{tx('settings:turnOffSending')}</Button>}
        {usable && <Button disabled={!ready} onClick={() => setConfirming(true)}>{data.enabled ? tx('common:save') : tx('settings:turnOnSending')}</Button>}
      </>}>
      <div className="space-y-4">
        {data.enabled && data.next_run_at && <p className="text-sm font-medium text-gray-900">{tx('settings:nextCopy', { when: when(data.next_run_at) })}</p>}
        {data.enabled && bot === null && data.bots.length > 0 && <Notice>{tx('settings:botIsGone')}</Notice>}
        {!usable ? (
          <Notice><Rich k={data.bots.length === 0 ? 'settings:noBotYet' : 'settings:noAdminChats'} c={{ a: <Link to={`/notifications?section=${data.bots.length === 0 ? 'bots' : 'recipients'}`} className="font-medium underline" /> }} /></Notice>
        ) : <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={tx('settings:howOften')}>
              <Select value={f.every} onChange={(e) => setF({ ...f, every: e.target.value as Schedule['every'] })}>
                <option value="day">{tx('settings:everyDay')}</option><option value="week">{tx('settings:everyWeek')}</option><option value="month">{tx('settings:everyMonth')}</option>
              </Select>
            </Field>
            {f.every === 'week' && (
              <Field label={tx('settings:dayOfWeek')}>
                <Select value={f.weekday} onChange={(e) => setF({ ...f, weekday: Number(e.target.value) })}>{WEEKDAYS.map((d, i) => <option key={i} value={i}>{d}</option>)}</Select>
              </Field>
            )}
            {f.every === 'month' && (
              <Field label={tx('settings:dayOfMonth')}>
                <Select value={f.monthday} onChange={(e) => setF({ ...f, monthday: Number(e.target.value) })}>
                  {Array.from({ length: 28 }, (_, i) => <option key={i} value={i + 1}>{String(i + 1)}</option>)}
                  <option value={31}>{tx('settings:lastDay')}</option>
                </Select>
              </Field>
            )}
            <Field label={tx('settings:timeInZone', { zone: data.timezone })}>
              <Select value={f.hour} onChange={(e) => setF({ ...f, hour: Number(e.target.value) })}>{HOURS.map((h, i) => <option key={i} value={i}>{h}</option>)}</Select>
            </Field>
          </div>
          <Field label={tx('settings:botThatSendsIt')}>
            <Select value={bot ?? ''} onChange={(e) => setF({ ...f, bot_id: Number(e.target.value) || null })}>
              <option value="">{tx('settings:chooseABot')}</option>
              {data.bots.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>
            <p className="mt-1 text-xs leading-relaxed text-gray-500"><Rich k="settings:botThatSendsItHint" c={{ a: <Link to="/notifications?section=bots" className="font-medium text-primary hover:underline" /> }} /></p>
          </Field>
          <fieldset>
            <legend className="text-sm font-medium text-gray-900">{tx('settings:whoGetsIt')}</legend>
            <p className="mt-0.5 text-xs leading-relaxed text-gray-500">{tx('settings:whoGetsItHint')}</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {data.admins.map((a) => (
                <label key={a.id} className="flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-sm hover:bg-gray-50">
                  <input type="checkbox" className="h-4 w-4 shrink-0 accent-primary" checked={f.recipient_ids.includes(a.id)} onChange={() => toggle(a.id)} />
                  <span className="min-w-0"><span className="block truncate text-gray-900">{a.name}</span><span className="block truncate text-xs text-gray-500">{a.chat}</span></span>
                </label>
              ))}
            </div>
            {missing > 0 && <p className="mt-2 text-xs text-amber-800">{tx('settings:missingChats', { count: missing })}</p>}
          </fieldset>
          <Field label={tx('settings:filePassword')}>
            <Input type="password" value={filePassword} onChange={(e) => setFilePassword(e.target.value)} autoComplete="new-password" placeholder={data.has_password ? tx('settings:keepSavedPassword') : undefined} />
            <p className="mt-1 text-xs leading-relaxed text-gray-500">{tx('settings:filePasswordHint')}</p>
          </Field>
        </>}
        <p className="text-xs leading-relaxed text-gray-500">{tx('settings:telegramKeepsFiles')}</p>
        {data.history.length > 0 && <History items={data.history} />}
      </div>
      {confirming && <ConfirmItsYou action={data.enabled ? tx('common:save') : tx('settings:turnOnSending')} onConfirm={save} onClose={() => setConfirming(false)}>{tx('settings:sqlHoldsSecrets')}</ConfirmItsYou>}
    </Panel>
  )
}
