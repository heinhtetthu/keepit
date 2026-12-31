import Rich from '@/i18n/Rich'
import { tx, said } from '@/i18n'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Building2, CheckCircle2, Lock, Mail, MailCheck, UserRound } from 'lucide-react'
import api from '@/lib/api'
import { useAuthStore } from '@/store/auth'
import { keepLanguage, useLanguage } from '@/store/language'
import { Button } from '@/components/ui/button'
import { PRODUCT_NAME } from '@/lib/branding'
import { cn } from '@/lib/utils'
import AuthLayout, { AuthHeading } from '@/components/AuthLayout'
import { WorkspacePreview } from '@/components/auth/AuthPanels'
import { Field, PasswordField, PasswordStrength } from '@/components/auth/fields'
import { usePlans } from '@/components/landing/hooks'
import { LEGAL_VERSION } from './legal/content'

const LIMITS = { users: 'billing:limits.users', assets: 'billing:limits.assets', records: 'billing:limits.records', record_types: 'billing:limits.recordTypes', documents: 'billing:limits.documents' } as const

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
  const freeLine = plans ? Object.entries(plans.free_limits).slice(0, 3).map(([k, n]) => (k in LIMITS ? tx(LIMITS[k as keyof typeof LIMITS], { count: n }) : `${n} ${k}`)).join(' · ') : null

  if (sent) {
    return (
      <Shell panel={preview}>
        <div className="text-center">
          <span className="relative mx-auto flex h-20 w-20 items-center justify-center">
            <span className="absolute inset-0 animate-ping rounded-full bg-primary/15" />
            <span className="relative flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 text-primary"><MailCheck className="h-8 w-8" /></span>
          </span>
          <h1 className="mt-5 text-2xl font-semibold tracking-tight text-gray-900">{tx('account:checkYourEmail')}</h1>
          <p className="mt-2 text-[15px] text-gray-600">{said(sent)}</p>
          <ol className="mx-auto mt-6 max-w-xs space-y-2 text-left text-sm text-gray-600">
            {[tx('account:openTheEmailFromKeepit'), tx('account:clickConfirmMyEmail'), tx('account:companyNameOpensReadyToUse', { company_name: form.company_name.trim() || tx('account:yourWorkspace') })].map((t, i) => (
              <li key={t} className="flex items-center gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gray-100 text-xs font-semibold text-gray-700">{i + 1}</span>{t}</li>
            ))}
          </ol>
          <p className="mt-6 text-xs text-gray-500"><Rich k="account:nothingThereAfterAMinuteCheck" c={{ a: <button className="font-medium text-primary hover:underline" onClick={() => { setSent(''); setStep(1) }} /> }} /></p>
        </div>
      </Shell>
    )
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (step === 0) { setStep(1); return }
    setBusy(true)
    try { setSent((await api.post('/auth/signup', { ...form, terms_version: LEGAL_VERSION, language: useLanguage.getState().language })).data.message) }
    catch (err) { setError(errorOf(err, tx('account:signUpFailed'))) }
    finally { setBusy(false) }
  }

  return (
    <Shell panel={preview}>
      <AuthHeading title={step === 0 ? tx('account:createYourWorkspace') : tx('account:nowAboutYou')}
        subtitle={step === 0 ? tx('account:freeOnPRODUCTNAMEReadyIn', { PRODUCT_NAME }) : tx('account:youllBeTheOwnerAndFirst')} />

      <div className="mb-6 flex items-center gap-2" aria-label={tx('account:stepStepOf2', { step: step + 1 })}>
        {[tx('account:company'), tx('common:yourAccount')].map((l, i) => (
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
            <Field label={tx('account:companyName')} icon={<Building2 />} value={form.company_name} onChange={set('company_name')} minLength={2} maxLength={120} required autoFocus placeholder={tx('account:northwindTrading')} />
            <Field label={tx('account:yourName')} icon={<UserRound />} value={form.name} onChange={set('name')} autoComplete="name" required placeholder={tx('account:alexMorgan')} />
            <Button size="lg" className="group h-11 w-full rounded-xl text-[15px]">{tx('common:continue')}<ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" /></Button>
            {freeLine && <p className="text-center text-xs text-gray-500">{tx('account:freeIncludesFreeLineUpgradeToPro', { freeLine })}</p>}
          </div>
        ) : (
          <div key="account" className="space-y-4 animate-page-in">
            <Field label={tx('account:workEmail')} icon={<Mail />} type="email" value={form.email} onChange={set('email')} autoComplete="email" placeholder={tx('account:youCompanyCom')} required autoFocus
              hint={<p className="text-xs text-gray-500">{tx('account:wellSendALinkToConfirm')}</p>} />
            <PasswordField icon={<Lock />} value={form.password} onChange={set('password')} autoComplete="new-password" placeholder={tx('account:n10OrMoreCharacters')} minLength={10} required
              hint={<PasswordStrength password={form.password} />} />
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border bg-gray-50 p-3.5 text-sm text-gray-600 transition-colors has-[:checked]:border-primary/30 has-[:checked]:bg-primary/5">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]" checked={form.accept_terms} onChange={set('accept_terms')} required />
              <span><Rich k="account:iAgreeToTheTermsOf" c={{ a: <a href="/terms" target="_blank" rel="noopener" className="font-medium text-primary hover:underline" />, a2: <a href="/privacy" target="_blank" rel="noopener" className="font-medium text-primary hover:underline" /> }} /></span>
            </label>
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="lg" className="h-11 rounded-xl" onClick={() => setStep(0)} aria-label={tx('account:backToCompanyDetails')}><ArrowLeft className="h-4 w-4" /></Button>
              <Button size="lg" className="h-11 flex-1 rounded-xl text-[15px]" loading={busy} disabled={!form.accept_terms}>{tx('account:createWorkspace')}</Button>
            </div>
          </div>
        )}
        <p className="pt-2 text-center text-sm text-gray-500"><Rich k="account:alreadyHaveAnAccountSignIn" c={{ a: <Link className="font-medium text-primary hover:underline" to="/login" /> }} /></p>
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
    if (!token) { setError(tx('account:thisLinkIsMissingItsToken')); return }
    api.post('/auth/signup/confirm', { token, language: useLanguage.getState().language })
      .then(async (r) => {
        localStorage.setItem('access_token', r.data.access_token)
        const me = await api.get('/auth/me')
        keepLanguage()
        login(me.data, r.data.access_token, '')
        navigate('/dashboard', { replace: true })
      })
      .catch((err) => setError(errorOf(err, tx('account:thisLinkDidNotWork'))))
  }, [token, login, navigate])
  return (
    <Shell>
      <div className="space-y-3 text-center">
        {error ? (
          <>
            <h1 className="text-xl font-semibold">{tx('account:couldNotConfirmYourEmail')}</h1>
            <p className="text-sm text-red-700">{error}</p>
            <p className="text-sm"><Link className="text-primary hover:underline" to="/signup">{tx('account:signUpAgain')}</Link> · <Link className="text-primary hover:underline" to="/login">{tx('account:signIn')}</Link></p>
          </>
        ) : (
          <>
            <CheckCircle2 className="mx-auto h-10 w-10 animate-pop-in text-primary" />
            <p className="text-sm text-gray-600">{tx('account:settingUpYourWorkspace')}</p>
          </>
        )}
      </div>
    </Shell>
  )
}
