import { Link } from 'react-router-dom'
import { ArrowRight, Boxes, Check, Play } from 'lucide-react'
import { PRODUCT_NAME } from '@/lib/branding'
import { cn } from '@/lib/utils'
import { CLIP, SHOT, scrollToSection, useZoom } from './hooks'
import { BrowserBar, Checks, Reveal, Screen, TelegramMessage } from './kit'

export function Hero() {
  const zoom = useZoom()
  return (
    <section id="top" className="relative scroll-mt-16 overflow-hidden px-5 pb-20 pt-14 sm:px-8 lg:pb-28 lg:pt-20">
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
            <button type="button" onClick={() => scrollToSection('tour')} className="inline-flex items-center gap-2 rounded-xl px-5 py-3 text-base font-medium text-gray-700 hover:bg-gray-100"><Play className="h-4 w-4" />Take the tour</button>
          </div>
          <p className="mt-5 text-sm text-gray-500">Free to start. No card needed. Upgrade to Pro when your team is ready.</p>
        </div>
        <div className="relative">
          <div className="pointer-events-none absolute -inset-6 rounded-[2rem] bg-brand-gradient opacity-20 blur-2xl" />
          <Screen className="relative" eager src={SHOT('dashboard')} alt="The Keepit dashboard" label="Dashboard" onOpen={() => zoom(SHOT('dashboard'), 'The Keepit dashboard')} />
          <TelegramMessage meta="7 days before" className="absolute -bottom-10 -left-6 hidden w-64 shadow-lift sm:block animate-pop-in">
            Microsoft 365 Business renews in 7 days (Jan 7). Renew it or turn on auto-renew.
          </TelegramMessage>
        </div>
      </div>
    </section>
  )
}

const PAINS = [
  { t: 'No more spreadsheet hunts', d: 'One list of what you own and who has it, kept up to date as things change hands.' },
  { t: 'No more surprise renewals', d: 'See every subscription and contract coming up, with its cost, weeks ahead.' },
  { t: 'No more lost laptops', d: 'When someone leaves, Keepit shows exactly what to collect back.' },
]

export function PainPoints() {
  return (
    <section className="border-y bg-gray-50 px-5 py-14 sm:px-8">
      <div className="mx-auto grid max-w-6xl gap-8 md:grid-cols-3">
        {PAINS.map((p, i) => (
          <Reveal key={p.t} delay={i * 80}><p className="text-base font-semibold text-gray-900">{p.t}</p><p className="mt-1.5 text-sm leading-relaxed text-gray-600">{p.d}</p></Reveal>
        ))}
      </div>
    </section>
  )
}

/** A clip next to its story; `flip` puts the clip on the left. */
export function Spotlight({ id, clip, eyebrow, title, text, points, flip }: { id: string; clip: string; eyebrow: string; title: string; text: string; points: string[]; flip?: boolean }) {
  const zoom = useZoom()
  return (
    <section id={id} className="scroll-mt-16 px-5 py-14 sm:px-8 lg:py-20">
      <div className={cn('mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-2', flip && 'lg:[&>*:first-child]:order-2')}>
        <Reveal>
          <p className="text-sm font-semibold uppercase tracking-wider text-primary">{eyebrow}</p>
          <h2 className="mt-3 text-3xl font-semibold tracking-tight text-gray-900">{title}</h2>
          <p className="mt-4 text-base leading-relaxed text-gray-600">{text}</p>
          <Checks items={points} className="mt-6" />
        </Reveal>
        <Reveal delay={100}><Screen src={CLIP(clip)} alt={title} label="Keepit" onOpen={() => zoom(CLIP(clip), title)} /></Reveal>
      </div>
    </section>
  )
}

const CLIPS = [
  { id: 'search', title: 'Find anything in a second', text: 'Search assets, records, people and documents from anywhere with ⌘K.' },
  { id: 'renewals', title: 'See what renews next', text: 'The next 30 days as a timeline or a table, with auto-renewals marked.' },
  { id: 'asset', title: 'Every asset’s story', text: 'Repairs, comments, tasks and every change on one page.' },
  { id: 'theme', title: 'Light or dark', text: 'Each person picks their own; it follows them everywhere.' },
]

export function Clips() {
  const zoom = useZoom()
  return (
    <div className="grid gap-6 sm:grid-cols-2">
      {CLIPS.map((c, i) => (
        <Reveal key={c.id} delay={(i % 2) * 80}>
          <figure className="card-hover overflow-hidden rounded-2xl border bg-white">
            <button type="button" onClick={() => zoom(CLIP(c.id), c.title)} className="block w-full cursor-zoom-in bg-gray-50" aria-label={`Play larger: ${c.title}`}>
              <img src={CLIP(c.id)} alt={`${c.title}: a short clip of Keepit`} loading="lazy" decoding="async" className="block aspect-[16/10] w-full object-cover object-top" />
            </button>
            <figcaption className="p-5">
              <p className="flex items-center gap-2 text-base font-semibold text-gray-900"><Play className="h-4 w-4 text-primary" />{c.title}</p>
              <p className="mt-1 text-sm text-gray-600">{c.text}</p>
            </figcaption>
          </figure>
        </Reveal>
      ))}
    </div>
  )
}

const FLOATING = [
  { shot: 'renewals', className: 'left-0 top-6 w-[70%] -rotate-6 [animation:landing-float_7s_ease-in-out_infinite]' },
  { shot: 'asset-detail', className: 'right-0 top-0 w-[62%] rotate-3 [animation:landing-float_8s_ease-in-out_infinite_1s]' },
  { shot: 'dashboard', className: 'bottom-0 left-[18%] w-[66%] rotate-1 [animation:landing-float_6s_ease-in-out_infinite_.5s]' },
]

export function Cta() {
  return (
    <section id="start" className="scroll-mt-16 px-5 py-14 sm:px-8 lg:py-20">
      <Reveal className="relative mx-auto max-w-6xl overflow-hidden rounded-[2rem] bg-[#0b1020] px-8 py-14 sm:px-14 lg:py-20">
        <div className="pointer-events-none absolute -left-24 -top-24 h-96 w-96 rounded-full bg-primary opacity-40 blur-[100px]" />
        <div className="pointer-events-none absolute -bottom-32 right-10 h-80 w-80 rounded-full bg-[#8b5cf6] opacity-25 blur-[100px]" />
        <div className="relative grid items-center gap-12 lg:grid-cols-[1fr_1.1fr]">
          <div>
            <h2 className="text-3xl font-semibold tracking-tight text-[#ffffff] sm:text-5xl">Know what you own,<br />starting today.</h2>
            <p className="mt-5 max-w-md text-base leading-relaxed text-[#ffffffb3]">Create your workspace in a minute, bring your spreadsheet, and let Keepit remind you before anything expires.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/signup" className="press inline-flex items-center gap-2 rounded-xl bg-[#ffffff] px-6 py-3 text-base font-semibold text-[#111827] hover:opacity-95">Create a free workspace<ArrowRight className="h-4 w-4" /></Link>
              <Link to="/login" className="rounded-xl border border-[#ffffff33] px-6 py-3 text-base font-medium text-[#ffffff] hover:bg-[#ffffff14]">Sign in</Link>
            </div>
            <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-[#ffffffb3]">
              {['Ready in a minute', 'No card needed', 'Upgrade whenever you like'].map((t) => <li key={t} className="flex items-center gap-2"><Check className="h-4 w-4 text-[#34d399]" />{t}</li>)}
            </ul>
          </div>
          <div className="relative hidden h-80 sm:block" aria-hidden>
            {FLOATING.map((f) => (
              <div key={f.shot} className={cn('absolute overflow-hidden rounded-xl border border-[#ffffff26] bg-[#111827] shadow-pop motion-reduce:animate-none', f.className)}>
                <BrowserBar label="Keepit" dark />
                <img src={SHOT(f.shot)} alt="" loading="lazy" decoding="async" className="block aspect-[16/10] w-full object-cover object-top" />
              </div>
            ))}
          </div>
        </div>
      </Reveal>
    </section>
  )
}
