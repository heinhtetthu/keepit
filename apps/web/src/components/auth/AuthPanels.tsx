import { useEffect, useRef, useState, type ReactNode } from 'react'
import { BellRing, CalendarClock, Check, FileText, KeyRound, Laptop, RefreshCcw, ShieldCheck, Sparkles, UserMinus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { reducedMotion } from '@/components/landing/hooks'
import { TelegramIcon } from '@/components/landing/kit'

/** Follows the pointer across the panel for a gentle 3D tilt (still when motion is reduced). */
function useTilt<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [t, setT] = useState({ x: 0, y: 0 })
  useEffect(() => {
    const el = ref.current
    if (!el || reducedMotion()) return
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect()
      setT({ x: ((e.clientX - r.left) / r.width - 0.5) * 2, y: ((e.clientY - r.top) / r.height - 0.5) * 2 })
    }
    const leave = () => setT({ x: 0, y: 0 })
    el.addEventListener('pointermove', move); el.addEventListener('pointerleave', leave)
    return () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerleave', leave) }
  }, [])
  return [ref, t] as const
}

/** The dark brand panel both pages share: glow, grid, and whatever story it is telling. */
export function Panel({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  const [ref, t] = useTilt<HTMLDivElement>()
  return (
    <section ref={ref} className="relative hidden overflow-hidden bg-[#0b1020] p-10 text-[#ffffffcc] lg:flex lg:flex-col xl:p-12">
      <div aria-hidden className="pointer-events-none absolute -left-24 -top-24 h-[26rem] w-[26rem] rounded-full bg-primary opacity-40 blur-[110px] transition-transform duration-700" style={{ transform: `translate(${t.x * 18}px, ${t.y * 18}px)` }} />
      <div aria-hidden className="pointer-events-none absolute -bottom-40 -right-20 h-[24rem] w-[24rem] rounded-full bg-[#8b5cf6] opacity-25 blur-[110px] transition-transform duration-700" style={{ transform: `translate(${t.x * -14}px, ${t.y * -14}px)` }} />
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:linear-gradient(#fff_1px,transparent_1px),linear-gradient(90deg,#fff_1px,transparent_1px)] [background-size:44px_44px] [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_75%)]" />
      <div className="relative flex flex-1 flex-col" style={{ transform: `perspective(1200px) rotateY(${t.x * 2.5}deg) rotateX(${t.y * -2.5}deg)`, transition: 'transform 0.4s ease-out' }}>
        {children}
      </div>
      {footer && <div className="relative mt-8 text-xs text-[#ffffff8c]">{footer}</div>}
    </section>
  )
}

const MOMENTS = [
  { icon: BellRing, tone: 'bg-[#229ED9]', title: 'A reminder lands on Telegram', body: 'Microsoft 365 Business renews in 7 days. 42 seats.', meta: 'Keepit bot · 7 days before', telegram: true },
  { icon: Laptop, tone: 'bg-primary', title: 'A laptop changes hands', body: 'Dell Latitude 3540 assigned to Hnin Thet Shwe. Its history keeps every holder.', meta: 'Assets · just now' },
  { icon: UserMinus, tone: 'bg-[#f59e0b]', title: 'Someone leaves, nothing goes missing', body: 'Offboarding lists 3 assets and 2 license seats to collect back.', meta: 'Quick actions' },
  { icon: Sparkles, tone: 'bg-[#8b5cf6]', title: 'Ask, and get the answer', body: '“Which warranties end this month?” 7 assets, with who holds each.', meta: 'Ask Keepit' },
  { icon: CalendarClock, tone: 'bg-[#10b981]', title: 'Renewals, weeks ahead', body: '17 renewals in the next 30 days, 43 of them renew by themselves.', meta: 'Renewals' },
] as const

/** Sign-in panel: live moments from a working day in Keepit, one at a time. */
export function MomentsPanel() {
  const [i, setI] = useState(0)
  const [paused, setPaused] = useState(false)
  useEffect(() => {
    if (paused || reducedMotion()) return
    const id = window.setInterval(() => setI((n) => (n + 1) % MOMENTS.length), 3600)
    return () => window.clearInterval(id)
  }, [paused])

  return (
    <Panel footer={<span className="flex items-center gap-2"><ShieldCheck className="h-4 w-4" />Passkeys, two-step sign-in and a full activity log, on every plan.</span>}>
      <h2 className="max-w-md text-[2.4rem] font-semibold leading-[1.1] tracking-tight text-[#ffffff]">Good to see you again.</h2>
      <p className="mt-3 max-w-sm text-sm leading-relaxed text-[#ffffffa6]">Here’s the kind of thing Keepit takes care of while you’re away.</p>

      {/* A real screen from the sample company, with the moments stacked over its lower edge. */}
      <div aria-hidden className="relative mt-8 overflow-hidden rounded-2xl border border-[#ffffff1f] bg-[#111827] shadow-[0_40px_90px_-30px_rgba(0,0,0,0.7)] [mask-image:linear-gradient(to_bottom,black_55%,transparent)]">
        <div className="flex items-center gap-1.5 border-b border-[#ffffff14] px-4 py-2.5"><span className="h-2 w-2 rounded-full bg-[#f87171]" /><span className="h-2 w-2 rounded-full bg-[#fbbf24]" /><span className="h-2 w-2 rounded-full bg-[#34d399]" /></div>
        <img src="/landing/dashboard.webp" alt="" className="block aspect-[16/9] w-full object-cover object-top opacity-80" />
      </div>
      <div className="relative -mt-28 h-[13rem]" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
        {MOMENTS.map((m, n) => {
          const offset = (n - i + MOMENTS.length) % MOMENTS.length
          const shown = offset < 3
          return (
            <div key={m.title} aria-hidden={offset !== 0}
              className={cn('absolute inset-x-0 bottom-0 rounded-2xl border border-[#ffffff1f] bg-[#ffffff12] p-5 backdrop-blur-md transition-all duration-700 ease-out', !shown && 'pointer-events-none')}
              style={{ transform: `translateY(${-offset * 22}px) scale(${1 - offset * 0.05})`, opacity: shown ? 1 - offset * 0.35 : 0, zIndex: 10 - offset }}>
              <div className="flex items-start gap-3.5">
                <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#ffffff]', m.tone)}>
                  {'telegram' in m ? <TelegramIcon className="h-10 w-10" /> : <m.icon className="h-5 w-5" />}
                </span>
                <div className="min-w-0">
                  <p className="text-[15px] font-semibold text-[#ffffff]">{m.title}</p>
                  <p className="mt-1 text-sm leading-relaxed text-[#ffffffb3]">{m.body}</p>
                  <p className="mt-2 text-xs text-[#ffffff73]">{m.meta}</p>
                </div>
              </div>
            </div>
          )
        })}
      </div>
      <div className="mt-6 flex gap-1.5" role="tablist" aria-label="Moments">
        {MOMENTS.map((m, n) => (
          <button key={m.title} type="button" role="tab" aria-selected={n === i} aria-label={m.title} onClick={() => setI(n)}
            className={cn('h-1.5 rounded-full transition-all duration-500', n === i ? 'w-8 bg-[#ffffff]' : 'w-3 bg-[#ffffff40] hover:bg-[#ffffff80]')} />
        ))}
      </div>
    </Panel>
  )
}

const initials = (s: string) => s.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?'

/** Sign-up panel: the workspace being made, filling in as the visitor types. */
export function WorkspacePreview({ company, name, step }: { company: string; name: string; step: number }) {
  const first = name.trim().split(/\s+/)[0]
  const ready = [
    { icon: Laptop, text: 'Assets, with holders, repairs and borrows' },
    { icon: KeyRound, text: 'Licenses, subscriptions and domains, with reminders already set' },
    { icon: FileText, text: 'Documents attached to what they belong to' },
    { icon: RefreshCcw, text: 'A renewals timeline for the weeks ahead' },
  ]
  return (
    <Panel footer="Free to start. No card needed. Your company’s data stays in its own workspace.">
      <h2 className="max-w-md text-[2.4rem] font-semibold leading-[1.1] tracking-tight text-[#ffffff]">
        {company.trim() ? <>Making room for <span className="bg-gradient-to-r from-[#93c5fd] to-[#c4b5fd] bg-clip-text text-transparent">{company.trim()}</span>.</> : 'Your workspace, in a minute.'}
      </h2>
      <p className="mt-3 max-w-sm text-sm leading-relaxed text-[#ffffffa6]">Watch it take shape as you type.</p>

      {/* A miniature of the app with their names in it. */}
      <div className="mt-8 overflow-hidden rounded-2xl border border-[#ffffff1f] bg-[#ffffff0d] shadow-[0_30px_80px_-30px_rgba(0,0,0,0.6)]">
        <div className="flex items-center gap-1.5 border-b border-[#ffffff14] px-4 py-2.5">
          <span className="h-2 w-2 rounded-full bg-[#f87171]" /><span className="h-2 w-2 rounded-full bg-[#fbbf24]" /><span className="h-2 w-2 rounded-full bg-[#34d399]" />
        </div>
        <div className="grid grid-cols-[8.5rem_1fr]">
          <div className="space-y-1.5 border-r border-[#ffffff14] p-3">
            <div className="mb-3 flex items-center gap-2">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-primary text-[10px] font-bold text-[#ffffff] transition-all">{initials(company)}</span>
              <span className="truncate text-xs font-semibold text-[#ffffff]">{company.trim() || 'Your company'}</span>
            </div>
            {['Dashboard', 'Assets', 'Employees', 'Renewals', 'Reports'].map((l, n) => (
              <div key={l} className={cn('rounded-md px-2 py-1 text-[11px]', n === 0 ? 'bg-primary/30 text-[#ffffff]' : 'text-[#ffffff80]')}>{l}</div>
            ))}
          </div>
          <div className="p-4">
            <p className="text-[10px] uppercase tracking-wider text-[#93c5fd]">Your dashboard</p>
            <p className="mt-1 truncate text-base font-semibold text-[#ffffff]">Welcome{first ? `, ${first}` : ''} 👋</p>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {['Assets', 'Renewals', 'People'].map((l) => (
                <div key={l} className="rounded-lg border border-[#ffffff14] bg-[#ffffff0a] p-2"><p className="text-[9px] text-[#ffffff80]">{l}</p><p className="text-sm font-semibold text-[#ffffff]">0</p></div>
              ))}
            </div>
            <div className="mt-3 flex items-center gap-2 rounded-lg border border-[#ffffff14] bg-[#ffffff0a] p-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#ffffff26] text-[10px] font-semibold text-[#ffffff]">{initials(name)}</span>
              <span className="min-w-0 flex-1"><span className="block truncate text-[11px] text-[#ffffff]">{name.trim() || 'You'}</span><span className="block text-[9px] text-[#ffffff80]">Owner · Admin</span></span>
            </div>
          </div>
        </div>
      </div>

      <ul className="mt-auto space-y-2.5 pt-8">
        <li className="text-xs font-semibold uppercase tracking-wider text-[#ffffff73]">Ready the moment you confirm</li>
        {ready.map((r, n) => (
          <li key={r.text} className="flex items-center gap-3 text-sm text-[#ffffffcc] transition-all duration-500" style={{ opacity: step >= 1 || n < 2 ? 1 : 0.55 }}>
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#ffffff1a]"><r.icon className="h-3.5 w-3.5" /></span>{r.text}
            {step >= 1 && <Check className="ml-auto h-4 w-4 text-[#34d399] animate-pop-in" />}
          </li>
        ))}
      </ul>
    </Panel>
  )
}
