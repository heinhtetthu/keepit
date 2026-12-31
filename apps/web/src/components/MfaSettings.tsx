import { tx } from '@/i18n'
import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import api from '@/lib/api'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { useAuthStore } from '../store/auth'

export default function MfaSettings() {
  const user = useAuthStore(s => s.user)
  const client = useQueryClient()
  const key = ['mfa-status', user?.id]
  const { data, error: statusError } = useQuery<{ enabled: boolean }>({ queryKey: key, queryFn: async () => (await api.get('/security/mfa')).data })
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [secret, setSecret] = useState('')
  const [uri, setUri] = useState('')
  const [qr, setQr] = useState('')
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!uri) { setQr(''); return }
    let live = true
    import('qrcode-generator').then(({ default: qrcode }) => {
      const code = qrcode(0, 'M')
      code.addData(uri)
      code.make()
      if (live) setQr(code.createSvgTag({ cellSize: 5, margin: 2, scalable: true }))
    }).catch(() => { if (live) setQr('') })
    return () => { live = false }
  }, [uri])
  const [recovery, setRecovery] = useState<string[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const act = async (action: 'setup' | 'enable' | 'disable') => {
    setBusy(true); setError('')
    try {
      const { data: result } = await api.post(`/security/mfa/${action}`, { password, code })
      if (action === 'setup') { setSecret(result.secret); setUri(result.uri || '') }
      else {
        client.setQueryData(key, { enabled: action === 'enable' })
        setSecret(''); setUri(''); setPassword(''); setCode(''); setRecovery(result.recovery_codes || [])
      }
    } catch (e: any) { setError(e.response?.data?.error?.message || tx('account:couldNotUpdateAuthenticatorSettings')) }
    finally { setBusy(false) }
  }
  return <section className="rounded-lg border bg-white p-6 space-y-3">
    <h2 className="font-semibold">{tx('account:authenticatorSecurity')}</h2>
    <p className="text-sm text-gray-500">{data?.enabled ? tx('account:twoFactorAuthenticationIsEnabled') : tx('account:addAnAuthenticatorCodeToProtect')}</p>
    {statusError && <p role="alert" className="text-sm text-red-700">{tx('account:couldNotLoadAuthenticatorStatus')}</p>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {recovery.length > 0 && <div className="rounded border border-amber-300 bg-amber-50 p-4 space-y-2"><p className="text-sm font-medium">{tx('account:saveTheseRecoveryCodesNowEach')}</p><pre className="whitespace-pre-wrap text-sm select-all">{recovery.join('\n')}</pre><Button variant="outline" onClick={() => setRecovery([])}>{tx('account:iSavedMyRecoveryCodes')}</Button></div>}
    {!recovery.length && data && <>
      <label className="block text-sm">{tx('common:currentPassword')}<Input aria-label={tx('account:mfaCurrentPassword')} type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></label>
      {secret && <div className="space-y-3 rounded-lg border bg-gray-50 p-4 text-sm">
        <p className="font-medium text-gray-900">{tx('account:n1ScanThisQRCodeWith')}</p>
        <div className="flex flex-col items-start gap-4 sm:flex-row">
          {qr
            ? <div className="w-44 shrink-0 rounded-lg bg-white p-2 shadow-sm [&_svg]:h-auto [&_svg]:w-full" role="img" aria-label={tx('account:qrCodeForYourAuthenticatorApp')} dangerouslySetInnerHTML={{ __html: qr }} />
            : <div className="flex h-44 w-44 shrink-0 items-center justify-center rounded-lg bg-white text-xs text-gray-400">{uri ? tx('account:drawingQRCode') : tx('account:qrCodeUnavailable')}</div>}
          <div className="min-w-0 space-y-2 text-gray-600">
            <p>{tx('account:googleAuthenticatorMicrosoftAuthenticator1PasswordAnd')}</p>
            <p className="text-xs">{tx('account:cantScanAddATimeBased')}</p>
            <div className="flex items-center gap-2">
              <code className="min-w-0 break-all rounded bg-white px-2 py-1 font-mono text-xs select-all">{secret.replace(/(.{4})/g, '$1 ').trim()}</code>
              <Button type="button" size="sm" variant="outline" onClick={() => navigator.clipboard?.writeText(secret).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) })}>{copied ? tx('common:copied') : tx('common:copy')}</Button>
            </div>
            <p className="text-xs text-gray-400">{tx('account:sha16Digits30Seconds')}</p>
          </div>
        </div>
        <p className="font-medium text-gray-900">{tx('account:n2EnterThe6DigitCode')}</p>
      </div>}
      {secret && <label className="block text-sm">{tx('account:authenticatorCode')}<Input aria-label={tx('account:mfaVerificationCode')} autoComplete="one-time-code" inputMode="numeric" maxLength={6} placeholder="123456" className="w-40 text-center font-mono tracking-[0.3em]" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} /></label>}
      {data.enabled && <label className="block text-sm">{tx('account:authenticatorOrRecoveryCode')}<Input aria-label={tx('account:mfaVerificationCode')} autoComplete="one-time-code" value={code} onChange={e => setCode(e.target.value)} /></label>}
      <div className="flex flex-wrap gap-2"><Button disabled={busy || !password || (data.enabled && !code) || (!!secret && code.length !== 6)} onClick={() => act(data.enabled ? 'disable' : secret ? 'enable' : 'setup')}>{busy ? tx('common:verifying') : data.enabled ? tx('account:disableAuthenticator') : secret ? tx('account:verifyAndEnable') : tx('account:setUpAuthenticator')}</Button>
        {secret && <Button variant="ghost" disabled={busy} onClick={() => { setSecret(''); setUri(''); setCode('') }}>{tx('common:cancel')}</Button>}</div>
    </>}
  </section>
}
