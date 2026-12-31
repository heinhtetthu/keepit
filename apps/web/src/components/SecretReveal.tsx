import { tx } from '@/i18n'
import { useEffect, useState } from 'react'
import api from '@/lib/api'
import { useAuthStore } from '../store/auth'
import { Button } from './ui/button'
import { Input } from './ui/input'

export default function SecretReveal({ recordId, fieldId }: { recordId: number; fieldId: number }) {
  const user = useAuthStore(s => s.user)
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [value, setValue] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (value === null) return
    const timer = window.setTimeout(() => setValue(null), 30000)
    const hide = () => { if (document.hidden) setValue(null) }
    document.addEventListener('visibilitychange', hide)
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', hide) }
  }, [value])
  if (!user?.is_superuser) return <span>{tx('activity:protected')}</span>
  const reveal = async () => {
    setBusy(true); setError('')
    try {
      const { data } = await api.post(`/records/${recordId}/fields/${fieldId}/reveal`, { password, code })
      setValue(data.value == null ? '(empty)' : String(data.value)); setOpen(false); setPassword(''); setCode('')
    } catch (e: any) { setError(e.response?.data?.error?.message || tx('activity:couldNotRevealValue')) }
    finally { setBusy(false) }
  }
  return <div className="space-y-2">
    {value !== null ? <><code className="block break-all select-all">{value}</code><Button size="sm" variant="outline" onClick={() => setValue(null)}>{tx('activity:hideValue')}</Button><p className="text-xs text-gray-500">{tx('activity:hidesAfter30Seconds')}</p></> : <Button size="sm" variant="outline" onClick={() => setOpen(!open)}>{tx('activity:protectedReveal')}</Button>}
    {open && <div className="rounded border bg-gray-50 p-3 space-y-2 text-left"><p className="text-xs text-gray-500">{tx('activity:administratorRevealIsAuditedEnterYour')}</p><Input type="password" aria-label={tx('activity:revealCurrentPassword')} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /><Input aria-label={tx('activity:revealAuthenticatorCode')} autoComplete="one-time-code" value={code} onChange={e => setCode(e.target.value)} />{error && <p role="alert" className="text-xs text-red-700">{error}</p>}<Button size="sm" disabled={busy || !password} onClick={reveal}>{busy ? tx('common:verifying') : tx('activity:revealFor30Seconds')}</Button></div>}
  </div>
}
