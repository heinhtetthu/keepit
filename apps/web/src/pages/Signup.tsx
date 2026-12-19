import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { CheckCircle2, MailCheck } from 'lucide-react'
import api from '@/lib/api'
import { useAuthStore } from '@/store/auth'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { CardContent, CardHeader } from '@/components/ui/card'
import { PRODUCT_NAME } from '@/lib/branding'
import AuthLayout, { AuthHeading } from '@/components/AuthLayout'

const errorOf = (err: any, fallback: string) => err?.response?.data?.error?.message
  || err?.response?.data?.detail?.[0]?.msg || fallback

const Shell = AuthLayout

/** Create a company workspace on the Free plan. The workspace is made once the emailed link is opened. */
export default function Signup() {
  const [form, setForm] = useState({ company_name: '', name: '', email: '', password: '', accept_terms: false })
  const [sent, setSent] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })

  if (sent) {
    return (
      <Shell>
        <CardContent className="space-y-3 p-8 text-center lg:text-left">
          <MailCheck className="mx-auto h-10 w-10 text-primary lg:mx-0" />
          <h1 className="text-xl font-semibold">Check your email</h1>
          <p className="text-sm text-gray-600">{sent}</p>
          <p className="text-xs text-gray-500">Nothing there? Check spam, or <button className="text-primary hover:underline" onClick={() => setSent('')}>try again</button>.</p>
        </CardContent>
      </Shell>
    )
  }
  return (
    <Shell>
      <CardHeader><AuthHeading title="Create your workspace" subtitle={`Start free on ${PRODUCT_NAME}. Upgrade to Pro when you need more.`} /></CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={async (e) => {
          e.preventDefault()
          setError('')
          setBusy(true)
          try { setSent((await api.post('/auth/signup', form)).data.message) }
          catch (err) { setError(errorOf(err, 'Sign-up failed')) }
          finally { setBusy(false) }
        }}>
          {error && <p className="animate-pop-in rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
          <label className="block space-y-2"><span className="block text-sm font-medium text-gray-800">Company name</span><Input value={form.company_name} onChange={set('company_name')} minLength={2} maxLength={120} required autoFocus /></label>
          <label className="block space-y-2"><span className="block text-sm font-medium text-gray-800">Your name</span><Input value={form.name} onChange={set('name')} autoComplete="name" required /></label>
          <label className="block space-y-2"><span className="block text-sm font-medium text-gray-800">Work email</span><Input type="email" value={form.email} onChange={set('email')} autoComplete="email" placeholder="you@company.com" required /></label>
          <label className="block space-y-2"><span className="block text-sm font-medium text-gray-800">Password</span><Input type="password" value={form.password} onChange={set('password')} autoComplete="new-password" placeholder="10 or more characters" minLength={10} required /></label>
          <label className="flex items-start gap-2 text-sm text-gray-600">
            <input type="checkbox" className="mt-0.5" checked={form.accept_terms} onChange={set('accept_terms')} required />
            I agree to the terms of service and privacy policy.
          </label>
          <Button className="w-full" disabled={busy}>{busy ? 'Creating…' : 'Create workspace'}</Button>
          <p className="text-center text-sm text-gray-500">Already have an account? <Link className="text-primary hover:underline" to="/login">Sign in</Link></p>
        </form>
      </CardContent>
    </Shell>
  )
}

/** The link in the confirmation email: creates the workspace and signs its owner in. */
export function VerifyEmail() {
  const [sp] = useSearchParams()
  const token = sp.get('token') ?? ''
  const navigate = useNavigate()
  const { login } = useAuthStore()
  const [error, setError] = useState('')
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    if (!token) { setError('This link is missing its token. Open the link from the email again.'); return }
    api.post('/auth/signup/confirm', { token })
      .then(async (r) => {
        localStorage.setItem('access_token', r.data.access_token)
        const me = await api.get('/auth/me')
        login(me.data, r.data.access_token, '')
        navigate('/dashboard', { replace: true })
      })
      .catch((err) => setError(errorOf(err, 'This link did not work.')))
  }, [token, login, navigate])
  return (
    <Shell>
      <CardContent className="space-y-3 p-8 text-center lg:text-left">
        {error ? (
          <>
            <h1 className="text-xl font-semibold">Could not confirm your email</h1>
            <p className="text-sm text-red-700">{error}</p>
            <p className="text-sm"><Link className="text-primary hover:underline" to="/signup">Sign up again</Link> · <Link className="text-primary hover:underline" to="/login">Sign in</Link></p>
          </>
        ) : (
          <>
            <CheckCircle2 className="mx-auto h-10 w-10 animate-pop-in text-primary lg:mx-0" />
            <p className="text-sm text-gray-600">Setting up your workspace…</p>
          </>
        )}
      </CardContent>
    </Shell>
  )
}
