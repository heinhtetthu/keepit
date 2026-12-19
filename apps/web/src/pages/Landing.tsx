import { ReactNode, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowRight, BellRing, Boxes, Building2, Check, ChevronDown, FileText, KeyRound, Laptop, Menu, MessageSquareText,
  PieChart, RefreshCcw, ShieldCheck, Sparkles, UserMinus, Users, X,
} from 'lucide-react'
import api from '@/lib/api'
import { money } from '@/lib/billing'
import { BrandLogo, PRODUCT_NAME } from '@/lib/branding'
import { cn } from '@/lib/utils'

interface PublicPlans {
  free_limits: Record<string, number>
  limit_labels: Record<string, string>
  pro: { amount: number; currency: string; period: string }
  pro_features: Record<string, string>
  grace_days: number
}

const NAV = [{ href: '#features', label: 'Features' }, { href: '#how', label: 'How it works' }, { href: '#pricing', label: 'Pricing' }, { href: '#faq', label: 'FAQ' }]

const FEATURES: { icon: typeof Boxes; title: string; text: string }[] = [
  { icon: Laptop, title: 'Every asset, with its story', text: 'Laptops, phones, licenses and equipment, with who holds each one, where it is, its warranty and every repair.' },
  { icon: RefreshCcw, title: 'Renewals that never surprise you', text: 'Subscriptions, domains, contracts and certificates in one calendar, with the cost of what is coming up.' },
  { icon: BellRing, title: 'Reminders on Telegram and email', text: 'The right people hear before anything expires, as many days ahead as you choose, until someone acts.' },
  { icon: UserMinus, title: 'Onboarding and offboarding', text: 'Hand out a starter kit in one go, and see everything to collect back when someone leaves.' },
  { icon: FileText, title: 'Documents where they belong', text: 'Invoices, warranties and contracts attached to the asset or renewal they belong to, with expiry alerts.' },
  { icon: PieChart, title: 'Reports in a click', text: 'What you own, what it cost, what renews this quarter: on screen, or as Excel, PDF and CSV.' },
  { icon: Sparkles, title: 'Ask Keepit', text: '“Which laptops are out of warranty?” Ask in plain words and get the answer from your own data.' },
  { icon: ShieldCheck, title: 'Secure by default', text: 'Passkeys, authenticator apps, Sign in with Microsoft, per-person access and a tamper-evident activity log.' },
]

const STEPS = [
  { title: 'Create your workspace', text: 'Sign up with your work email. Your company gets its own private workspace, ready in a minute.' },
  { title: 'Bring in what you have', text: 'Import your spreadsheet of assets and renewals, or add them as you go. Invite your team.' },
  { title: 'Let Keepit keep watch', text: 'Reminders go out before things expire, and everyone sees who has what.' },
]

const PAY_WITH = ['KBZPay', 'Wave Pay', 'AYA Pay', 'Bank transfer']

function faq(grace: number): { q: string; a: ReactNode }[] {
  return [
    { q: 'Is our data kept apart from other companies?', a: 'Yes. Each company has its own workspace, and the database itself refuses to show one workspace’s rows to another. Keepit staff only open a workspace for support, with a reason you can see in your activity log.' },
    { q: 'How do we pay for Pro?', a: `Pro is paid yearly in Myanmar kyat by ${PAY_WITH.slice(0, 3).join(', ')} or bank transfer. Send the payment slip from Settings > Plan & usage; once Keepit confirms it, Pro turns on and you get a numbered receipt.` },
    { q: 'What happens if Pro ends?', a: `Nothing is deleted. Pro keeps working for ${grace} days while you renew. After that, a workspace that holds more than Free allows is paused until it renews, then everything comes back as it was.` },
    { q: 'Can one person use several companies?', a: 'Yes. Use the same email and password in as many workspaces as you belong to, and switch between them from the account menu.' },
    { q: 'Can we sign in with Microsoft 365?', a: 'On Pro, connect your own Microsoft tenant in Settings > Single sign-on. Your people then sign in with their work account.' },
    { q: 'Do we need to install anything?', a: 'No. Keepit runs in the browser on computers, tablets and phones.' },
  ]
}

function usePlans() {
  return useQuery<PublicPlans>({ queryKey: ['public-plans'], queryFn: async () => (await api.get('/auth/signup/plans')).data, staleTime: 5 * 60_000 })
}

function Section({ id, eyebrow, title, intro, children, className }: { id?: string; eyebrow: string; title: ReactNode; intro?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={cn('scroll-mt-20 px-5 py-20 sm:px-8 lg:py-28', className)}>
      <div className="mx-auto max-w-6xl">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-semibold uppercase tracking-wider text-primary">{eyebrow}</p>
          <h2 className="mt-3 text-3xl font-semibold tracking-tight text-gray-900 sm:text-4xl">{title}</h2>
          {intro && <p className="mt-4 text-base leading-relaxed text-gray-600">{intro}</p>}
        </div>
        <div className="mt-14">{children}</div>
      </div>
    </section>
  )
}

function Nav() {
  const [open, setOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8)
    on(); window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])
  return (
    <header className={cn('sticky top-0 z-40 transition-colors', scrolled || open ? 'border-b bg-white/90 backdrop-blur' : 'bg-transparent')}>
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-5 sm:px-8">
        <a href="#top" className="flex items-center gap-2.5 font-semibold tracking-tight text-gray-900"><BrandLogo className="h-8 w-8" />{PRODUCT_NAME}</a>
        <nav className="hidden items-center gap-6 text-sm text-gray-600 md:flex">
          {NAV.map((n) => <a key={n.href} href={n.href} className="hover:text-gray-900">{n.label}</a>)}
        </nav>
        <div className="ml-auto hidden items-center gap-2 md:flex">
          <Link to="/login" className="rounded-lg px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100">Sign in</Link>
          <Link to="/signup" className="press inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow-soft hover:opacity-90">Start free<ArrowRight className="h-4 w-4" /></Link>
        </div>
        <button type="button" className="ml-auto rounded-lg p-2 text-gray-700 md:hidden" onClick={() => setOpen(!open)} aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open}>
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>
      {open && (
        <div className="space-y-1 border-t px-5 pb-5 pt-3 md:hidden animate-pop-in">
          {NAV.map((n) => <a key={n.href} href={n.href} onClick={() => setOpen(false)} className="block rounded-lg px-3 py-2.5 text-sm text-gray-700 hover:bg-gray-100">{n.label}</a>)}
          <div className="grid grid-cols-2 gap-2 pt-2">
            <Link to="/login" className="rounded-lg border px-3 py-2.5 text-center text-sm font-medium text-gray-800">Sign in</Link>
            <Link to="/signup" className="rounded-lg bg-primary px-3 py-2.5 text-center text-sm font-medium text-primary-foreground">Start free</Link>
          </div>
        </div>
      )}
    </header>
  )
}

/** A small, static picture of the app (built from the same look, not a screenshot). */
function ProductPreview() {
  const rows = [
    { icon: Laptop, name: 'MacBook Pro 14″', who: 'Su Myat · Finance', tag: 'Assigned', tone: 'bg-emerald-50 text-emerald-700' },
    { icon: KeyRound, name: 'Microsoft 365 Business', who: '42 seats · renews 14 Jan', tag: 'In 26 days', tone: 'bg-amber-50 text-amber-700' },
    { icon: Building2, name: 'company.com.mm domain', who: 'Renews 3 Feb', tag: 'Auto-renews', tone: 'bg-blue-50 text-blue-700' },
    { icon: Laptop, name: 'Dell Latitude 5440', who: 'In repair · ETA Friday', tag: 'Repair', tone: 'bg-violet-50 text-violet-700' },
  ]
  return (
    <div className="relative">
      <div className="pointer-events-none absolute -inset-6 rounded-[2rem] bg-brand-gradient opacity-20 blur-2xl" />
      <div className="relative overflow-hidden rounded-2xl border bg-white shadow-pop">
        <div className="flex items-center gap-1.5 border-b bg-gray-50 px-4 py-2.5">
          <span className="h-2.5 w-2.5 rounded-full bg-red-300" /><span className="h-2.5 w-2.5 rounded-full bg-amber-300" /><span className="h-2.5 w-2.5 rounded-full bg-emerald-300" />
          <span className="ml-3 text-xs text-gray-400">Dashboard</span>
        </div>
        <div className="grid grid-cols-3 gap-3 p-4">
          {[{ l: 'Assets', v: '318' }, { l: 'Renewing in 30 days', v: '7' }, { l: 'Due this quarter', v: 'MMK 4.2M' }].map((s) => (
            <div key={s.l} className="rounded-xl border p-3"><p className="text-[11px] text-gray-500">{s.l}</p><p className="mt-1 text-lg font-semibold tabular-nums text-gray-900">{s.v}</p></div>
          ))}
        </div>
        <ul className="divide-y border-t">
          {rows.map((r) => (
            <li key={r.name} className="flex items-center gap-3 px-4 py-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-600"><r.icon className="h-4 w-4" /></span>
              <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-gray-900">{r.name}</p><p className="truncate text-xs text-gray-500">{r.who}</p></div>
              <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-medium', r.tone)}>{r.tag}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="absolute -bottom-14 -left-6 hidden w-64 rounded-xl border bg-white p-3 shadow-lift sm:block animate-pop-in">
        <p className="flex items-center gap-2 text-xs font-medium text-gray-900"><MessageSquareText className="h-4 w-4 text-sky-500" />Telegram · Keepit</p>
        <p className="mt-1.5 text-xs leading-relaxed text-gray-600">Microsoft 365 Business renews in 26 days (14 Jan). 42 seats.</p>
      </div>
    </div>
  )
}

function Pricing() {
  const { data } = usePlans()
  const limits = data?.free_limits
  const label = (k: string, n: number) => { const l = data?.limit_labels[k] ?? k; return `${n.toLocaleString()} ${n === 1 ? l.replace(/s$/, '') : l}` }
  const freeItems = limits ? Object.entries(limits).map(([k, n]) => `Up to ${label(k, n)}`) : ['A small team trying Keepit']
  const proItems = ['Unlimited users, assets, records and documents', ...(data ? Object.values(data.pro_features) : [])]
  return (
    <div className="mx-auto grid max-w-4xl gap-6 md:grid-cols-2">
      <div className="flex flex-col rounded-2xl border bg-white p-7">
        <h3 className="text-lg font-semibold text-gray-900">Free</h3>
        <p className="mt-1 text-sm text-gray-500">For trying Keepit with a small inventory.</p>
        <p className="mt-6"><span className="text-4xl font-semibold tracking-tight text-gray-900">MMK 0</span><span className="text-sm text-gray-500"> forever</span></p>
        <ul className="mt-6 flex-1 space-y-2.5 text-sm text-gray-700">
          {freeItems.map((t) => <li key={t} className="flex gap-2.5"><Check className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />{t}</li>)}
        </ul>
        <Link to="/signup" className="press mt-8 rounded-lg border px-4 py-2.5 text-center text-sm font-medium text-gray-900 hover:bg-gray-50">Create a free workspace</Link>
      </div>
      <div className="relative flex flex-col rounded-2xl border-2 border-primary bg-white p-7 shadow-lift">
        <span className="absolute -top-3 left-7 rounded-full bg-primary px-3 py-0.5 text-xs font-semibold text-primary-foreground">For your whole company</span>
        <h3 className="text-lg font-semibold text-gray-900">Pro</h3>
        <p className="mt-1 text-sm text-gray-500">Everything, for everyone, with no limits.</p>
        <p className="mt-6"><span className="text-4xl font-semibold tracking-tight text-gray-900">{data ? money(data.pro.amount, data.pro.currency) : '…'}</span><span className="text-sm text-gray-500"> / year</span></p>
        <ul className="mt-6 flex-1 space-y-2.5 text-sm text-gray-700">
          {proItems.map((t) => <li key={t} className="flex gap-2.5"><Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{t}</li>)}
        </ul>
        <Link to="/signup" className="press mt-8 inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground shadow-soft hover:opacity-90">Start free, upgrade any time<ArrowRight className="h-4 w-4" /></Link>
      </div>
      <div className="md:col-span-2">
        <p className="text-center text-sm text-gray-500">Pay yearly in kyat with</p>
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          {PAY_WITH.map((p) => <span key={p} className="rounded-full border bg-white px-3.5 py-1.5 text-sm font-medium text-gray-700">{p}</span>)}
        </div>
      </div>
    </div>
  )
}

function Faq() {
  const { data } = usePlans()
  const [open, setOpen] = useState<number | null>(0)
  return (
    <div className="mx-auto max-w-3xl divide-y rounded-2xl border bg-white">
      {faq(data?.grace_days ?? 7).map((f, i) => (
        <div key={f.q}>
          <button type="button" onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i}
            className="flex w-full items-center gap-4 px-6 py-5 text-left text-base font-medium text-gray-900">
            <span className="flex-1">{f.q}</span>
            <ChevronDown className={cn('h-5 w-5 shrink-0 text-gray-400 transition-transform', open === i && 'rotate-180')} />
          </button>
          {open === i && <p className="-mt-1 px-6 pb-5 text-sm leading-relaxed text-gray-600 animate-pop-in">{f.a}</p>}
        </div>
      ))}
    </div>
  )
}

/** The public front page (signed out at /): what Keepit is, what it costs, and how to start. */
export default function Landing() {
  useEffect(() => { document.title = `${PRODUCT_NAME}: IT assets and renewals for your company` }, [])
  return (
    <div id="top" className="min-h-[100dvh] bg-background text-gray-900">
      <Nav />
      <main>
        {/* Hero */}
        <section className="relative overflow-hidden px-5 pb-20 pt-14 sm:px-8 lg:pb-28 lg:pt-20">
          <div className="pointer-events-none absolute left-1/2 top-0 h-[32rem] w-[64rem] -translate-x-1/2 rounded-full bg-primary/10 blur-3xl" />
          <div className="relative mx-auto grid max-w-6xl items-center gap-14 lg:grid-cols-[1.05fr_1fr]">
            <div className="animate-page-in">
              <p className="inline-flex items-center gap-2 rounded-full border bg-white px-3 py-1 text-xs font-medium text-gray-600"><Boxes className="h-3.5 w-3.5 text-primary" />IT assets and renewals, in one place</p>
              <h1 className="mt-6 text-4xl font-semibold leading-[1.1] tracking-tight text-gray-900 sm:text-5xl lg:text-6xl">
                Everything your company owns.<br /><span className="text-primary">Who has it. When it renews.</span>
              </h1>
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-gray-600">
                {PRODUCT_NAME} keeps track of your devices, licenses, subscriptions and contracts, tells the right people before anything expires, and makes onboarding and offboarding take minutes.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link to="/signup" className="press inline-flex items-center gap-2 rounded-xl bg-primary px-6 py-3 text-base font-medium text-primary-foreground shadow-lift hover:opacity-90">Create a free workspace<ArrowRight className="h-4 w-4" /></Link>
                <a href="#pricing" className="rounded-xl px-5 py-3 text-base font-medium text-gray-700 hover:bg-gray-100">See pricing</a>
              </div>
              <p className="mt-5 text-sm text-gray-500">Free to start. No card needed. Pay for Pro in kyat when you are ready.</p>
            </div>
            <ProductPreview />
          </div>
        </section>

        {/* Pain points */}
        <section className="border-y bg-gray-50 px-5 py-14 sm:px-8">
          <div className="mx-auto grid max-w-6xl gap-8 md:grid-cols-3">
            {[
              { t: 'No more spreadsheet hunts', d: 'One list of what you own and who has it, kept up to date as things change hands.' },
              { t: 'No more surprise renewals', d: 'See every subscription and contract coming up, with its cost, weeks ahead.' },
              { t: 'No more lost laptops', d: 'When someone leaves, Keepit shows exactly what to collect back.' },
            ].map((p) => (
              <div key={p.t}><p className="text-base font-semibold text-gray-900">{p.t}</p><p className="mt-1.5 text-sm leading-relaxed text-gray-600">{p.d}</p></div>
            ))}
          </div>
        </section>

        <Section id="features" eyebrow="Features" title="Built for the people who look after a company’s things"
          intro="IT, admin and finance teams use one shared workspace instead of spreadsheets, sticky notes and calendar reminders.">
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((f) => (
              <div key={f.title} className="card-hover rounded-2xl border bg-white p-6">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><f.icon className="h-5 w-5" /></span>
                <h3 className="mt-4 text-base font-semibold text-gray-900">{f.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-gray-600">{f.text}</p>
              </div>
            ))}
          </div>
        </Section>

        <Section id="how" eyebrow="How it works" title="Up and running this afternoon" className="bg-gray-50">
          <ol className="grid gap-6 md:grid-cols-3">
            {STEPS.map((s, i) => (
              <li key={s.title} className="relative rounded-2xl border bg-white p-6">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">{i + 1}</span>
                <h3 className="mt-4 text-base font-semibold text-gray-900">{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-gray-600">{s.text}</p>
              </li>
            ))}
          </ol>
          <div className="mt-10 flex flex-wrap items-center justify-center gap-x-8 gap-y-3 text-sm text-gray-600">
            <span className="flex items-center gap-2"><Users className="h-4 w-4 text-primary" />One email for several companies</span>
            <span className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-primary" />Each company’s data kept apart</span>
            <span className="flex items-center gap-2"><Laptop className="h-4 w-4 text-primary" />Works on computer, tablet and phone</span>
          </div>
        </Section>

        <Section id="pricing" eyebrow="Pricing" title="Start free. Upgrade when your team does."
          intro="One simple yearly price for your whole company, in Myanmar kyat.">
          <Pricing />
        </Section>

        <Section id="faq" eyebrow="Questions" title="Good to know" className="bg-gray-50">
          <Faq />
        </Section>

        {/* Final call to action */}
        <section className="px-5 py-20 sm:px-8">
          <div className="relative mx-auto max-w-5xl overflow-hidden rounded-3xl bg-brand-gradient px-8 py-14 text-center sm:px-14">
            <div className="pointer-events-none absolute -right-20 -top-20 h-72 w-72 rounded-full bg-[#ffffff26] blur-3xl" />
            <h2 className="relative text-3xl font-semibold tracking-tight text-[#ffffff] sm:text-4xl">Know what you own, starting today.</h2>
            <p className="relative mx-auto mt-4 max-w-xl text-base text-[#ffffffcc]">Create your workspace in a minute. Bring your spreadsheet; we will take it from there.</p>
            <Link to="/signup" className="press relative mt-8 inline-flex items-center gap-2 rounded-xl bg-[#ffffff] px-6 py-3 text-base font-medium text-[#1f2937] shadow-lift hover:opacity-95">Create a free workspace<ArrowRight className="h-4 w-4" /></Link>
          </div>
        </section>
      </main>

      <footer className="border-t px-5 py-10 sm:px-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center gap-4 text-sm text-gray-500 sm:flex-row">
          <span className="flex items-center gap-2 font-medium text-gray-700"><BrandLogo className="h-6 w-6" />{PRODUCT_NAME}</span>
          <span>© {new Date().getFullYear()} {PRODUCT_NAME}</span>
          <nav className="flex gap-5 sm:ml-auto">
            {NAV.map((n) => <a key={n.href} href={n.href} className="hover:text-gray-900">{n.label}</a>)}
            <Link to="/login" className="hover:text-gray-900">Sign in</Link>
          </nav>
        </div>
      </footer>
    </div>
  )
}
