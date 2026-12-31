import { tx } from '@/i18n'
import { writeDateTime } from '@workspace/core'
import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, ExternalLink, KeyRound, Mail, Send, XCircle } from 'lucide-react'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toaster'
import { Panel, Row, Rows, StatusPill, Steps } from '@/components/settings/kit'
import { cn } from '@/lib/utils'

interface EmailSettings {
  configured: boolean; source: 'settings' | 'platform' | 'environment' | 'none'; from_email: string | null; has_key: boolean; key_hint: string | null
  last_test: { ok: boolean; at: string; message: string } | null
}

/** Settings > Email: connect Resend (API key and sender), then send a test. */
export default function EmailSettingsSection() {
  const qc = useQueryClient()
  const { data } = useQuery<EmailSettings>({ queryKey: ['email-settings'], queryFn: async () => (await api.get('/settings/email')).data })
  const [key, setKey] = useState('')
  const [replacing, setReplacing] = useState(false)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState<'save' | 'test' | null>(null)
  const [tried, setTried] = useState(false)
  useEffect(() => { if (data?.from_email) setFrom(data.from_email) }, [data?.from_email])
  const keyBad = !!key && !key.trim().startsWith('re_')
  const editingKey = !data?.has_key || replacing
  const dirty = !!key.trim() || from.trim() !== (data?.from_email ?? '')

  const refresh = () => { qc.invalidateQueries({ queryKey: ['email-settings'] }); qc.invalidateQueries({ queryKey: ['system-checks'] }) }
  const save = async (remove = false) => {
    setTried(true)
    if (!from.trim() || keyBad) return
    setBusy('save')
    try {
      await api.put('/settings/email', { from_email: from.trim(), api_key: key.trim() || null, remove_key: remove })
      setKey(''); setReplacing(false); setTried(false); refresh()
      toast.success(remove ? tx('settings:apiKeyRemoved') : tx('settings:emailSettingsSaved'))
    } catch (e: any) { toast.error(e.response?.data?.error?.message || tx('settings:couldNotSave')) } finally { setBusy(null) }
  }
  const test = async () => {
    setBusy('test')
    try {
      const { data: r } = await api.post('/settings/email/test', { to: to.trim() || null })
      if (r.ok) toast.success(r.message); else toast.error(r.message)
      refresh()
    } catch (e: any) { toast.error(e.response?.data?.error?.message || tx('common:testFailed')) } finally { setBusy(null) }
  }

  return (
    <div className="space-y-4">
      <Panel icon={Mail} title={tx('settings:connectResend')}
        description={tx('settings:sendYourWorkspacesInvitationsFromYour')}
        status={data?.configured ? <StatusPill tone="ok">{tx('settings:connected')}</StatusPill> : <StatusPill tone="off">{tx('common:notSetUp')}</StatusPill>}
        footer={<>
          <a className="mr-auto inline-flex items-center gap-1 text-xs text-primary hover:underline" href="https://resend.com/api-keys" target="_blank" rel="noreferrer noopener">{tx('settings:openResend')}{' '}<ExternalLink className="h-3 w-3" /></a>
          <Button disabled={!!busy || !dirty} onClick={() => save()}>{busy === 'save' ? tx('common:saving') : tx('common:save')}</Button>
        </>}>
        {!data?.configured && (
          <div className="mb-4 rounded-lg bg-gray-50 p-3">
            <Steps items={[
              <>{tx('settings:signInAtResendComAnd')}</>,
              <>{tx('settings:createAnAPIKeyUnderAPI')}</>,
              <>{tx('settings:pasteTheKeyAndTheAddress')}</>,
            ]} />
          </div>
        )}
        {data?.source === 'platform' && <p className="mb-4 rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-800">{tx('settings:emailsAreSentFromKeepitsOwn')}</p>}
        {data?.source === 'environment' && <p className="mb-4 rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-800">{tx('settings:currentlyUsingRESENDAPIKEYFrom')}</p>}
        <Rows>
          <Row label={tx('settings:apiKey')} hint={tx('settings:storedEncryptedItIsNeverShown')}>
            {editingKey ? (
              <div className="flex gap-2">
                <Input type="password" autoComplete="off" spellCheck={false} placeholder={tx('settings:re')} value={key} onChange={(e) => setKey(e.target.value)}
                  aria-label={tx('settings:resendAPIKey')} aria-invalid={tried && keyBad} className={cn(tried && keyBad && 'border-red-400')} />
                {data?.has_key && <Button variant="ghost" onClick={() => { setKey(''); setReplacing(false) }}>{tx('common:cancel')}</Button>}
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-lg border bg-gray-50 px-3 py-2 text-sm">
                <KeyRound className="h-4 w-4 shrink-0 text-gray-400" />
                <span className="flex-1 truncate text-gray-700">{tx('settings:keySavedValue', { value: data?.key_hint ? ` (${data.key_hint})` : '' })}</span>
                <Button size="sm" variant="outline" onClick={() => setReplacing(true)}>{tx('settings:replace')}</Button>
                {data?.source === 'settings' && <Button size="sm" variant="ghost" className="text-red-600" disabled={!!busy} onClick={() => save(true)}>{tx('common:remove')}</Button>}
              </div>
            )}
            {tried && keyBad && <p className="mt-1 text-xs text-red-600">{tx('settings:aResendAPIKeyStartsWith')}</p>}
          </Row>
          <Row label={tx('settings:sendFrom')} hint={tx('settings:anAddressOnYourVerifiedDomain')}>
            <Input value={from} onChange={(e) => setFrom(e.target.value)} placeholder={tx('settings:keepitItYourcompanyCom')} aria-label={tx('settings:sendFrom')}
              aria-invalid={tried && !from.trim()} className={cn(tried && !from.trim() && 'border-red-400')} />
            {tried && !from.trim() && <p className="mt-1 text-xs text-red-600">{tx('settings:enterTheAddressToSendFrom')}</p>}
          </Row>
        </Rows>
      </Panel>

      <Panel icon={Send} title={tx('settings:sendATestEmail')} description={tx('settings:checkThatDeliveryWorksLeaveThe')}>
        <form className="flex flex-col gap-2 sm:flex-row sm:items-center" onSubmit={(e) => { e.preventDefault(); void test() }}>
          <Input type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder={tx('settings:youYourcompanyCom')} aria-label={tx('settings:sendATestTo')} className="sm:flex-1" />
          <Button type="submit" variant="outline" className="shrink-0" disabled={!!busy || !data?.configured}>
            <Send className="h-3.5 w-3.5 sm:mr-1.5" />{busy === 'test' ? tx('common:sending') : tx('common:sendTest')}
          </Button>
        </form>
        {!data?.configured && <p className="mt-2 text-xs text-gray-400">{tx('settings:connectResendFirst')}</p>}
        {data?.last_test && (
          <p className={cn('mt-3 flex items-center gap-1.5 text-xs', data.last_test.ok ? 'text-green-700' : 'text-red-600')}>
            {data.last_test.ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
            {data.last_test.ok ? tx('settings:lastTestWriteDateTimeDelivered', { writeDateTime: writeDateTime(new Date(data.last_test.at)) }) : tx('settings:lastTestWriteDateTimeMessage', { writeDateTime: writeDateTime(new Date(data.last_test.at)), message: data.last_test.message || tx('settings:failed') })}
          </p>
        )}
      </Panel>
    </div>
  )
}
