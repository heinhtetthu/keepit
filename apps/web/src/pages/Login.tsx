import Rich from '@/i18n/Rich'
import { tx, said } from '@/i18n'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowRight, CheckCircle2, Fingerprint, KeyRound, Lock, Mail, ShieldCheck } from 'lucide-react'
import { useAuthStore } from '../store/auth'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import { useBrandName } from '@/lib/branding'
import { cn } from '@/lib/utils'
import AuthLayout, { AuthHeading } from '@/components/AuthLayout'
import { Field, PasswordField } from '@/components/auth/fields'
import { WorkspaceList } from '@/components/WorkspaceSwitcher'
import type { Membership } from '@/lib/workspaces'

const LAST_EMAIL = 'keepit:last-email'
const greeting = () => { const h = new Date().getHours(); return h < 12 ? tx('account:goodMorning') : h < 18 ? tx('account:goodAfternoon') : tx('account:goodEvening') }

function MicrosoftLogo() {
  return <svg viewBox="0 0 21 21" className="h-4 w-4" aria-hidden><rect x="1" y="1" width="9" height="9" fill="#f25022" /><rect x="11" y="1" width="9" height="9" fill="#7fba00" /><rect x="1" y="11" width="9" height="9" fill="#00a4ef" /><rect x="11" y="11" width="9" height="9" fill="#ffb900" /></svg>
}

export default function Login() {
  // The email is remembered on this device (never the password) so returning people only type one thing.
  const [identifier, setIdentifier] = useState(() => { try { return localStorage.getItem(LAST_EMAIL) ?? '' } catch { return '' } })
  const [password, setPassword] = useState('')
  const [otp, setOtp] = useState('')
  const [needsMfa, setNeedsMfa] = useState(false)
  const [error, setError] = useState('')
  const [shake, setShake] = useState(0)
  const [loading, setLoading] = useState(false)
  const [done, setDone] = useState(false)
  const { login } = useAuthStore()
  const brand = useBrandName()
  const navigate = useNavigate()
  const passwordRef = useRef<HTMLInputElement>(null)

  const [choices, setChoices] = useState<Membership[] | null>(null)
  // Where to go after signing in (set when a signed-out visitor opened an app page). Same-site paths only.
  const rawNext = new URLSearchParams(window.location.search).get('next')
  const nextPath = rawNext && rawNext.startsWith('/') && !rawNext.startsWith('//') && !rawNext.startsWith('/\\') && !rawNext.startsWith('/login') ? rawNext : null

  const fail = (message: string) => { setError(message); setShake((n) => n + 1) }

  const finish = async (access_token: string) => {
    localStorage.setItem('access_token', access_token)
    const meRes = await api.get('/auth/me')
    try { localStorage.setItem(LAST_EMAIL, meRes.data.email) } catch { /* storage blocked */ }
    login(meRes.data, access_token, '')
    setDone(true)
    // Keepit staff go straight to the platform console.
    if (meRes.data.is_platform_admin) { navigate('/platform', { replace: true }); return }
    // One email can belong to several companies: let them pick where to go.
    const spaces: Membership[] = await api.get('/auth/workspaces').then((r) => r.data).catch(() => [])
    if (spaces.length > 1) { setDone(false); setChoices(spaces); return }
    // One workspace: the page they asked for before signing in, else their dashboard.
    navigate(nextPath ?? '/', { replace: true })
  }

  // Sign in with Microsoft: the server shows the button only when it is set up.
  const [sp, setSp] = useSearchParams()
  const [microsoft, setMicrosoft] = useState(false)
  useEffect(() => { api.get('/auth/sso/status').then((r) => setMicrosoft(!!r.data?.microsoft)).catch(() => undefined) }, [])
  useEffect(() => {
    const failed = sp.get('sso_error')
    if (failed) { fail(failed); setSp({}, { replace: true }); return }
    if (sp.get('sso') === 'done') {
      setSp({}, { replace: true })
      // Microsoft returned and the server set the session cookie: turn it into an access token.
      api.post('/auth/refresh', {}).then((r) => finish(r.data.access_token)).catch(() => fail(tx('account:microsoftSignInDidNotFinish')))
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // A returning person already has their email filled in: start them on the password.
  useEffect(() => { if (identifier) passwordRef.current?.focus() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const passkeys = typeof window !== 'undefined' && !!window.PublicKeyCredential
  const passkey = async () => {
    setError('')
    try {
      const { signInWithPasskey } = await import('@/lib/passkey')
      await finish((await signInWithPasskey()).access_token)
    } catch (err: any) {
      if (err?.name !== 'NotAllowedError') fail(err?.response?.data?.error?.message || err?.message || tx('account:passkeySignInFailed'))
    }
  }

  const [forgot, setForgot] = useState(false)
  const [resetSent, setResetSent] = useState('')
  const [sending, setSending] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const res = await api.post('/auth/login', { identifier, password, otp: otp || undefined })
      await finish(res.data.access_token)
    } catch (err: any) {
      if (['MFA_REQUIRED', 'MFA_INVALID'].includes(err.response?.data?.error?.code)) setNeedsMfa(true)
      fail(err.response?.data?.error?.message || tx('account:signInFailedCheckYourConnection'))
    } finally {
      setLoading(false)
    }
  }

  if (choices) {
    return (
      <AuthLayout>
        <AuthHeading title={tx('account:chooseAWorkspace')} subtitle={tx('account:yourEmailBelongsToMoreThan')} />
        <WorkspaceList items={choices} onPicked={(w) => { if (w.current) navigate(nextPath ?? '/dashboard') }} />
        <p className="mt-4 text-xs text-gray-500">{tx('account:youCanSwitchAnyTimeFrom')}</p>
      </AuthLayout>
    )
  }

  if (done) {
    return (
      <AuthLayout>
        <div role="status" className="flex flex-col items-center py-10 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 animate-pop-in"><CheckCircle2 className="h-8 w-8" /></span>
          <p className="mt-4 text-lg font-semibold text-gray-900">{tx('account:signedIn')}</p>
          <p className="mt-1 text-sm text-gray-500">{tx('account:openingYourWorkspace')}</p>
        </div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout>
      <AuthHeading title={`${greeting()}!`} subtitle={tx('account:signInToBrandToPick', { brand })} />

      {(passkeys || microsoft) && !needsMfa && (
        <div className={cn('grid gap-2', passkeys && microsoft && 'sm:grid-cols-2')}>
          {passkeys && (
            <button type="button" onClick={passkey} className="press flex h-11 items-center justify-center gap-2 rounded-xl border bg-white text-sm font-medium text-gray-800 shadow-soft hover:border-gray-300 hover:bg-gray-50">
              <Fingerprint className="h-4 w-4 text-primary" />{tx('account:useAPasskey')}
            </button>
          )}
          {microsoft && (
            // The email says which workspace's Microsoft tenant signs the person in; ?workspace=slug links name it directly.
            <a href={`/api/v1/auth/sso/microsoft/start?${sp.get('workspace') ? `workspace=${encodeURIComponent(sp.get('workspace')!)}` : `email=${encodeURIComponent(identifier.trim())}`}`}
              onClick={(e) => { if (!sp.get('workspace') && !identifier.includes('@')) { e.preventDefault(); fail(tx('account:enterYourWorkEmailFirstThen')) } }}
              className="press flex h-11 items-center justify-center gap-2 rounded-xl border bg-white text-sm font-medium text-gray-800 shadow-soft hover:border-gray-300 hover:bg-gray-50">
              <MicrosoftLogo />{tx('account:signInWithMicrosoft')}
            </a>
          )}
          <div className={cn('my-3 flex items-center gap-3 text-xs text-gray-400', passkeys && microsoft && 'sm:col-span-2')}><span className="h-px flex-1 bg-gray-200" />{tx('account:orWithYourEmail')}<span className="h-px flex-1 bg-gray-200" /></div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <div key={shake} role="alert" className="animate-[shake_0.4s_ease-in-out] rounded-xl border border-red-100 bg-red-50 px-3.5 py-3 text-sm text-red-700">{error}</div>}
        <Field label={tx('common:email')} icon={<Mail />} type="email" autoComplete="username" value={identifier} onChange={(e) => setIdentifier(e.target.value)}
          placeholder={tx('account:youCompanyCom')} required autoFocus={!identifier} />
        <PasswordField ref={passwordRef} icon={<Lock />} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required
          hint={<div className="flex justify-end"><button type="button" className="text-xs font-medium text-primary hover:underline" onClick={() => { setForgot((f) => !f); setResetSent('') }}>{tx('account:forgotPassword')}</button></div>} />
        {needsMfa && (
          <div className="animate-pop-in rounded-xl border border-primary/20 bg-primary/5 p-3.5">
            <p className="mb-2.5 flex items-center gap-2 text-sm font-medium text-gray-900"><ShieldCheck className="h-4 w-4 text-primary" />{tx('account:oneMoreStep')}</p>
            <Field label={tx('account:authenticatorOrRecoveryCode')} icon={<KeyRound />} aria-label={tx('account:authenticatorOrRecoveryCode')} value={otp} onChange={(e) => setOtp(e.target.value)}
              autoComplete="one-time-code" placeholder="123 456" autoFocus />
          </div>
        )}
        <Button type="submit" size="lg" className="group h-11 w-full rounded-xl text-[15px]" loading={loading}>
          {tx('account:signIn')}{!loading && <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />}
        </Button>
      </form>

      {forgot && (
        <form className="mt-4 space-y-3 rounded-xl border bg-gray-50 p-4 animate-pop-in" onSubmit={async (e) => {
          e.preventDefault()
          setSending(true)
          try { setResetSent(said((await api.post('/auth/password-reset/request', { email: identifier })).data.message)) }
          catch (err: any) { fail(err.response?.data?.error?.message || tx('account:couldNotSendTheResetLink')) }
          finally { setSending(false) }
        }}>
          <p className="text-sm text-gray-600"><Rich k="account:wellEmailALinkToIdentifier" v={{ identifier: identifier || tx('account:theEmailAbove') }} c={{ s: <span className="font-medium text-gray-900" /> }} /></p>
          {resetSent ? <p className="flex items-center gap-2 text-sm text-emerald-700 animate-pop-in"><CheckCircle2 className="h-4 w-4" />{resetSent}</p>
            : <Button type="submit" variant="outline" className="w-full" loading={sending} disabled={!identifier.includes('@')}>{tx('account:emailMeAResetLink')}</Button>}
        </form>
      )}

      <p className="mt-8 text-center text-sm text-gray-500"><Rich k="account:newToBrandCreateAFree" v={{ brand }} c={{ a: <Link className="font-medium text-primary hover:underline" to="/signup" /> }} /></p>
    </AuthLayout>
  )
}
