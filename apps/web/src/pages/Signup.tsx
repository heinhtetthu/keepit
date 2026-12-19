import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Building2, CheckCircle2, Lock, Mail, MailCheck, UserRound } from 'lucide-react'
import api from '@/lib/api'
import { useAuthStore } from '@/store/auth'
import { Button } from '@/components/ui/button'
import { PRODUCT_NAME } from '@/lib/branding'
import { cn } from '@/lib/utils'
import AuthLayout, { AuthHeading } from '@/components/AuthLayout'
import { WorkspacePreview } from '@/components/auth/AuthPanels'
import { Field, PasswordField, PasswordStrength } from '@/components/auth/fields'
import { usePlans } from '@/components/landing/hooks'
import { LEGAL_UPDATED } from './legal/content'

const errorOf = (err: any, fallback: string) => err?.response?.data?.error?.message
  || err?.response?.data?.detail?.[0]?.msg || fallback

const Shell = AuthLayout

/** Create a company workspace on the Free plan, in two short steps. The workspace is made once the emailed link is opened. */
export default function Signup() {
  const [form, setForm] = useState({ company_name: '', name: '', email: '', password: '', accept_terms: false })
  const [step, setStep] = useState(0)
  const [sent, setSent] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { data: plans } = usePlans()
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  const preview = <WorkspacePreview company={form.company_name} name={form.name} step={sent ? 2 : step} />
  const freeLine = plans ? Object.entries(plans.free_limits).slice(0, 3).map(([k, n]) => { const label = (plans.limit_labels[k] ?? k).toLowerCase(); return `${n.toLocaleString()} ${n === 1 ? label.replace(/s$/, '') : label}` }).join(' · ') : null

  if (sent) {
    return (
      <Shell panel={preview}>
        <div className="text-center">
          <span className="relative mx-auto flex h-20 w-20 items-center justify-center">
            <span className="absolute inset-0 animate-ping rounded-full bg-primary/15" />
            <span className="relative flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 text-primary"><MailCheck className="h-8 w-8" /></span>
          </span>
          <h1 className="mt-5 text-2xl font-semibold tracking-tight text-gray-900">Check your email</h1>
          <p className="mt-2 text-[15px] text-gray-600">{sent}</p>
          <ol className="mx-auto mt-6 max-w-xs space-y-2 text-left text-sm text-gray-600">
            {['Open the email from Keepit', 'Click “Confirm my email”', `${form.company_name.trim() || 'Your workspace'} opens, ready to use`].map((t, i) => (
              <li key={t} className="flex items-center gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gray-100 text-xs font-semibold text-gray-700">{i + 1}</span>{t}</li>
            ))}
          </ol>
          <p className="mt-6 text-xs text-gray-500">Nothing there after a minute? Check spam, or <button className="font-medium text-primary hover:underline" onClick={() => { setSent(''); setStep(1) }}>try again</button>.</p>
        </div>
      </Shell>
    )
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (step === 0) { setStep(1); return }
    setBusy(true)
    try { setSent((await api.post('/auth/signup', { ...form, terms_version: LEGAL_UPDATED })).data.message) }
    catch (err) { setError(errorOf(err, 'Sign-up failed')) }
    finally { setBusy(false) }
  }

  return (
    <Shell panel={preview}>
      <AuthHeading title={step === 0 ? 'Create your workspace' : 'Now, about you'}
        subtitle={step === 0 ? `Free on ${PRODUCT_NAME}, ready in a minute. No card needed.` : 'You’ll be the owner and first admin.'} />

      <div className="mb-6 flex items-center gap-2" aria-label={`Step ${step + 1} of 2`}>
        {['Company', 'Your account'].map((l, i) => (
          <button key={l} type="button" disabled={i > step} onClick={() => setStep(i)} className="flex flex-1 flex-col gap-1.5 text-left disabled:cursor-default">
            <span className={cn('h-1.5 rounded-full transition-colors duration-500', i <= step ? 'bg-primary' : 'bg-gray-200')} />
            <span className={cn('text-xs font-medium', i === step ? 'text-gray-900' : 'text-gray-400')}>{i + 1}. {l}</span>
          </button>
        ))}
      </div>

      <form className="space-y-4" onSubmit={submit}>
        {error && <p role="alert" className="animate-pop-in rounded-xl border border-red-100 bg-red-50 px-3.5 py-3 text-sm text-red-700">{error}</p>}
        {step === 0 ? (
          <div key="company" className="space-y-4 animate-page-in">
            <Field label="Company name" icon={<Building2 />} value={form.company_name} onChange={set('company_name')} minLength={2} maxLength={120} required autoFocus placeholder="Northwind Trading" />
            <Field label="Your name" icon={<UserRound />} value={form.name} onChange={set('name')} autoComplete="name" required placeholder="Alex Morgan" />
            <Button size="lg" className="group h-11 w-full rounded-xl text-[15px]">Continue<ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" /></Button>
            {freeLine && <p className="text-center text-xs text-gray-500">Free includes {freeLine}. Upgrade to Pro whenever you like.</p>}
          </div>
        ) : (
          <div key="account" className="space-y-4 animate-page-in">
            <Field label="Work email" icon={<Mail />} type="email" value={form.email} onChange={set('email')} autoComplete="email" placeholder="you@company.com" required autoFocus
              hint={<p className="text-xs text-gray-500">We’ll send a link to confirm it.</p>} />
            <PasswordField icon={<Lock />} value={form.password} onChange={set('password')} autoComplete="new-password" placeholder="10 or more characters" minLength={10} required
              hint={<PasswordStrength password={form.password} />} />
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border bg-gray-50 p-3.5 text-sm text-gray-600 transition-colors has-[:checked]:border-primary/30 has-[:checked]:bg-primary/5">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]" checked={form.accept_terms} onChange={set('accept_terms')} required />
              <span>I agree to the <a href="/terms" target="_blank" rel="noopener" className="font-medium text-primary hover:underline">Terms of Service</a> and the <a href="/privacy" target="_blank" rel="noopener" className="font-medium text-primary hover:underline">Privacy Policy</a>, for myself and my company.</span>
            </label>
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="lg" className="h-11 rounded-xl" onClick={() => setStep(0)} aria-label="Back to company details"><ArrowLeft className="h-4 w-4" /></Button>
              <Button size="lg" className="h-11 flex-1 rounded-xl text-[15px]" loading={busy} disabled={!form.accept_terms}>Create workspace</Button>
            </div>
          </div>
        )}
        <p className="pt-2 text-center text-sm text-gray-500">Already have an account? <Link className="font-medium text-primary hover:underline" to="/login">Sign in</Link></p>
      </form>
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
      <div className="space-y-3 text-center">
        {error ? (
          <>
            <h1 className="text-xl font-semibold">Could not confirm your email</h1>
            <p className="text-sm text-red-700">{error}</p>
            <p className="text-sm"><Link className="text-primary hover:underline" to="/signup">Sign up again</Link> · <Link className="text-primary hover:underline" to="/login">Sign in</Link></p>
          </>
        ) : (
          <>
            <CheckCircle2 className="mx-auto h-10 w-10 animate-pop-in text-primary" />
            <p className="text-sm text-gray-600">Setting up your workspace…</p>
          </>
        )}
      </div>
    </Shell>
  )
}
