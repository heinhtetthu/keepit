import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Eye, EyeOff } from 'lucide-react'
import { useAuthStore } from '../store/auth'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import { KeyRound } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { CardHeader, CardContent } from '@/components/ui/card'
import { useBrandName } from '@/lib/branding'
import AuthLayout, { AuthHeading } from '@/components/AuthLayout'
import { WorkspaceList } from '@/components/WorkspaceSwitcher'
import type { Membership } from '@/lib/workspaces'

export default function Login() {
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [otp, setOtp] = useState('')
  const [needsMfa, setNeedsMfa] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const { login } = useAuthStore()
  const brand = useBrandName()
  const navigate = useNavigate()

  const [choices, setChoices] = useState<Membership[] | null>(null)
  const finish = async (access_token: string) => {
    localStorage.setItem('access_token', access_token)
    const meRes = await api.get('/auth/me')
    login(meRes.data, access_token, '')
    // Keepit staff go straight to the platform console.
    if (meRes.data.is_platform_admin) { navigate('/platform', { replace: true }); return }
    // One email can belong to several companies: let them pick where to go.
    const spaces: Membership[] = await api.get('/auth/workspaces').then((r) => r.data).catch(() => [])
    if (spaces.length > 1) { setChoices(spaces); return }
    // One workspace: its dashboard (or the first page their access opens).
    navigate('/', { replace: true })
  }

  // Sign in with Microsoft: the server shows the button only when it is set up.
  const [sp, setSp] = useSearchParams()
  const [microsoft, setMicrosoft] = useState(false)
  useEffect(() => { api.get('/auth/sso/status').then((r) => setMicrosoft(!!r.data?.microsoft)).catch(() => undefined) }, [])
  useEffect(() => {
    const failed = sp.get('sso_error')
    if (failed) { setError(failed); setSp({}, { replace: true }); return }
    if (sp.get('sso') === 'done') {
      setSp({}, { replace: true })
      // Microsoft returned and the server set the session cookie: turn it into an access token.
      api.post('/auth/refresh', {}).then((r) => finish(r.data.access_token)).catch(() => setError('Microsoft sign-in did not finish. Please try again.'))
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const passkey = async () => {
    setError('')
    try {
      const { signInWithPasskey } = await import('@/lib/passkey')
      await finish((await signInWithPasskey()).access_token)
    } catch (err: any) {
      if (err?.name !== 'NotAllowedError') setError(err?.response?.data?.error?.message || err?.message || 'Passkey sign-in failed')
    }
  }

  const [forgot, setForgot] = useState(false)
  const [resetSent, setResetSent] = useState('')

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const res = await api.post('/auth/login', { identifier, password, otp: otp || undefined })
      await finish(res.data.access_token)
    } catch (err: any) {
      if (['MFA_REQUIRED', 'MFA_INVALID'].includes(err.response?.data?.error?.code)) setNeedsMfa(true)
      setError(err.response?.data?.error?.message || 'Login failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthLayout>
        {choices ? (<>
          <CardHeader><AuthHeading title="Choose a workspace" subtitle="Your email belongs to more than one company." /></CardHeader>
          <CardContent>
            <WorkspaceList items={choices} onPicked={(w) => { if (w.current) navigate('/dashboard') }} />
            <p className="mt-4 text-xs text-gray-500">You can switch any time from your account menu.</p>
          </CardContent>
        </>) : (<>
        <CardHeader><AuthHeading title="Welcome back" subtitle={`Sign in to ${brand}`} /></CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && <div className="animate-pop-in rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</div>}
            <div className="space-y-2">
            <label className="text-sm font-medium">Email</label>
            <Input
              type="email"
              autoComplete="username"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="you@company.com"
              required
              autoFocus
            />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Password</label>
              <div className="relative">
                <Input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pr-10"
                  required
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  title={showPassword ? 'Hide password' : 'Show password'}
                  tabIndex={-1}
                  onClick={() => setShowPassword((s) => !s)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 transition-colors"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? 'Signing in…' : 'Sign in'}
            </Button>
            {needsMfa && <label className="block space-y-2"><span className="block text-sm font-medium text-gray-800">Authenticator or recovery code</span><Input aria-label="Authenticator or recovery code" value={otp} onChange={e => setOtp(e.target.value)} autoComplete="one-time-code" autoFocus /></label>}
            <div className="flex items-center justify-between text-sm">
              <button type="button" className="text-primary hover:underline" onClick={() => { setForgot(true); setResetSent('') }}>Forgot password?</button>
              {typeof window !== 'undefined' && window.PublicKeyCredential && (
                <button type="button" className="inline-flex items-center gap-1 text-gray-700 hover:underline" onClick={passkey}><KeyRound className="h-4 w-4" />Use a passkey</button>
              )}
            </div>
          </form>
          {microsoft && !needsMfa && (
            <div className="mt-4 space-y-3">
              <div className="flex items-center gap-3 text-xs text-gray-400"><span className="h-px flex-1 bg-gray-200" />or<span className="h-px flex-1 bg-gray-200" /></div>
              {/* The email says which workspace's Microsoft tenant signs the person in; ?workspace=slug links name it directly. */}
              <a href={`/api/v1/auth/sso/microsoft/start?${sp.get('workspace') ? `workspace=${encodeURIComponent(sp.get('workspace')!)}` : `email=${encodeURIComponent(identifier.trim())}`}`}
                onClick={(e) => { if (!sp.get('workspace') && !identifier.includes('@')) { e.preventDefault(); setError('Enter your work email first, then choose Sign in with Microsoft.') } }}
                className="press flex h-10 w-full items-center justify-center gap-2.5 rounded-lg border bg-white text-sm font-medium text-gray-800 shadow-soft hover:bg-gray-50">
                <svg viewBox="0 0 21 21" className="h-4 w-4" aria-hidden><rect x="1" y="1" width="9" height="9" fill="#f25022" /><rect x="11" y="1" width="9" height="9" fill="#7fba00" /><rect x="1" y="11" width="9" height="9" fill="#00a4ef" /><rect x="11" y="11" width="9" height="9" fill="#ffb900" /></svg>
                Sign in with Microsoft
              </a>
            </div>
          )}
          <p className="mt-5 text-center text-sm text-gray-500">New to {brand}? <Link className="text-primary hover:underline" to="/signup">Create a free workspace</Link></p>
          {forgot && (
            <form className="mt-4 space-y-2 border-t pt-4" onSubmit={async (e) => {
              e.preventDefault()
              try { setResetSent((await api.post('/auth/password-reset/request', { email: identifier })).data.message) }
              catch (err: any) { setError(err.response?.data?.error?.message || 'Could not send the reset link') }
            }}>
              <p className="text-sm text-gray-600">Enter your account email above, then send a reset link.</p>
              <Button type="submit" variant="outline" className="w-full" disabled={!identifier.includes('@')}>Email me a reset link</Button>
              {resetSent && <p className="text-sm text-green-700">{resetSent}</p>}
            </form>
          )}
        </CardContent>
        </>)}
    </AuthLayout>
  )
}
