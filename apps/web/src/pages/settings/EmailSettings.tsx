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
      toast.success(remove ? 'API key removed' : 'Email settings saved')
    } catch (e: any) { toast.error(e.response?.data?.error?.message || 'Could not save') } finally { setBusy(null) }
  }
  const test = async () => {
    setBusy('test')
    try {
      const { data: r } = await api.post('/settings/email/test', { to: to.trim() || null })
      if (r.ok) toast.success(r.message); else toast.error(r.message)
      refresh()
    } catch (e: any) { toast.error(e.response?.data?.error?.message || 'Test failed') } finally { setBusy(null) }
  }

  return (
    <div className="space-y-4">
      <Panel icon={Mail} title="Connect Resend"
        description="Send your workspace's invitations from your own address. Password resets always come from Keepit, so only the person can open them."
        status={data?.configured ? <StatusPill tone="ok">Connected</StatusPill> : <StatusPill tone="off">Not set up</StatusPill>}
        footer={<>
          <a className="mr-auto inline-flex items-center gap-1 text-xs text-primary hover:underline" href="https://resend.com/api-keys" target="_blank" rel="noreferrer noopener">Open Resend <ExternalLink className="h-3 w-3" /></a>
          <Button disabled={!!busy || !dirty} onClick={() => save()}>{busy === 'save' ? 'Saving…' : 'Save'}</Button>
        </>}>
        {!data?.configured && (
          <div className="mb-4 rounded-lg bg-gray-50 p-3">
            <Steps items={[
              <>Sign in at resend.com and verify your company domain under Domains.</>,
              <>Create an API key under API Keys (Sending access is enough).</>,
              <>Paste the key and the address to send from below, then Save.</>,
            ]} />
          </div>
        )}
        {data?.source === 'platform' && <p className="mb-4 rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-800">Emails are sent from Keepit's own address. Saving a key here sends invitations from yours instead; password resets stay on Keepit's.</p>}
        {data?.source === 'environment' && <p className="mb-4 rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-800">Currently using RESEND_API_KEY from the server environment. Saving a key here takes over from it.</p>}
        <Rows>
          <Row label="API key" hint="Stored encrypted. It is never shown again.">
            {editingKey ? (
              <div className="flex gap-2">
                <Input type="password" autoComplete="off" spellCheck={false} placeholder="re_…" value={key} onChange={(e) => setKey(e.target.value)}
                  aria-label="Resend API key" aria-invalid={tried && keyBad} className={cn(tried && keyBad && 'border-red-400')} />
                {data?.has_key && <Button variant="ghost" onClick={() => { setKey(''); setReplacing(false) }}>Cancel</Button>}
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-lg border bg-gray-50 px-3 py-2 text-sm">
                <KeyRound className="h-4 w-4 shrink-0 text-gray-400" />
                <span className="flex-1 truncate text-gray-700">Key saved{data?.key_hint ? ` (${data.key_hint})` : ''}</span>
                <Button size="sm" variant="outline" onClick={() => setReplacing(true)}>Replace</Button>
                {data?.source === 'settings' && <Button size="sm" variant="ghost" className="text-red-600" disabled={!!busy} onClick={() => save(true)}>Remove</Button>}
              </div>
            )}
            {tried && keyBad && <p className="mt-1 text-xs text-red-600">A Resend API key starts with re_.</p>}
          </Row>
          <Row label="Send from" hint="An address on your verified domain.">
            <Input value={from} onChange={(e) => setFrom(e.target.value)} placeholder="Keepit <it@yourcompany.com>" aria-label="Send from"
              aria-invalid={tried && !from.trim()} className={cn(tried && !from.trim() && 'border-red-400')} />
            {tried && !from.trim() && <p className="mt-1 text-xs text-red-600">Enter the address to send from.</p>}
          </Row>
        </Rows>
      </Panel>

      <Panel icon={Send} title="Send a test email" description="Check that delivery works. Leave the address empty to send it to yourself.">
        <form className="flex flex-col gap-2 sm:flex-row sm:items-center" onSubmit={(e) => { e.preventDefault(); void test() }}>
          <Input type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="you@yourcompany.com" aria-label="Send a test to" className="sm:flex-1" />
          <Button type="submit" variant="outline" className="shrink-0" disabled={!!busy || !data?.configured}>
            <Send className="h-3.5 w-3.5 sm:mr-1.5" />{busy === 'test' ? 'Sending…' : 'Send test'}
          </Button>
        </form>
        {!data?.configured && <p className="mt-2 text-xs text-gray-400">Connect Resend first.</p>}
        {data?.last_test && (
          <p className={cn('mt-3 flex items-center gap-1.5 text-xs', data.last_test.ok ? 'text-green-700' : 'text-red-600')}>
            {data.last_test.ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
            Last test {new Date(data.last_test.at).toLocaleString()}: {data.last_test.ok ? 'delivered' : data.last_test.message || 'failed'}
          </p>
        )}
      </Panel>
    </div>
  )
}
