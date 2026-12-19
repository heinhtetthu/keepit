import { ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowRight, ArrowUp, BellRing, Boxes, Building2, Check, ChevronLeft, ChevronRight, FileText, Fingerprint, KeyRound, Laptop,
  LockKeyhole, Menu, MessageSquareText, Minus, Pause, PieChart, Play, Plus, RefreshCcw, ScrollText, ShieldCheck,
  Sparkles, Upload, UserMinus, Users, X,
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

const NAV = [{ href: '#tour', label: 'Tour' }, { href: '#features', label: 'Features' }, { href: '#how', label: 'How it works' }, { href: '#pricing', label: 'Pricing' }, { href: '#faq', label: 'FAQ' }]
const PAY_WITH = ['KBZPay', 'Wave Pay', 'AYA Pay', 'Bank transfer']

/** Real screens and clips from the made-up "Northwind Trading" showcase workspace (app/tools/showcase.py). */
const SHOT = (name: string) => `/landing/${name}.webp`
const CLIP = (name: string) => `/landing/clip-${name}.gif`

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

function usePlans() {
  return useQuery<PublicPlans>({ queryKey: ['public-plans'], queryFn: async () => (await api.get('/auth/signup/plans')).data, staleTime: 5 * 60_000 })
}

/** True while the element is on screen (or once it has been, with `once`). */
function useInView<T extends Element>(once = false) {
  const ref = useRef<T>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') { setSeen(true); return }
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { setSeen(true); if (once) io.disconnect() } else if (!once) setSeen(false)
    }, { threshold: 0.25 })
    io.observe(el)
    return () => io.disconnect()
  }, [once])
  return [ref, seen] as const
}

/** Fades content up as it scrolls into view. */
function Reveal({ children, className, delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const [ref, seen] = useInView<HTMLDivElement>(true)
  return (
    <div ref={ref} style={{ transitionDelay: `${delay}ms` }}
      className={cn('transition-all duration-700 ease-out motion-reduce:transition-none', seen ? 'translate-y-0 opacity-100' : 'translate-y-6 opacity-0 motion-reduce:translate-y-0 motion-reduce:opacity-100', className)}>
      {children}
    </div>
  )
}

function Section({ id, eyebrow, title, intro, children, className }: { id?: string; eyebrow: string; title: ReactNode; intro?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={cn('scroll-mt-20 px-5 py-20 sm:px-8 lg:py-28', className)}>
      <div className="mx-auto max-w-6xl">
        <Reveal className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-semibold uppercase tracking-wider text-primary">{eyebrow}</p>
          <h2 className="mt-3 text-3xl font-semibold tracking-tight text-gray-900 sm:text-4xl">{title}</h2>
          {intro && <p className="mt-4 text-base leading-relaxed text-gray-600">{intro}</p>}
        </Reveal>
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

function BrowserBar({ label, dark }: { label: string; dark?: boolean }) {
  return (
    <div className={cn('flex items-center gap-1.5 border-b px-4 py-2.5', dark ? 'border-[#ffffff1a] bg-[#ffffff0d]' : 'bg-gray-50')}>
      <span className="h-2.5 w-2.5 rounded-full bg-red-300" /><span className="h-2.5 w-2.5 rounded-full bg-amber-300" /><span className="h-2.5 w-2.5 rounded-full bg-emerald-300" />
      <span className={cn('ml-3 truncate text-xs', dark ? 'text-[#ffffff80]' : 'text-gray-400')}>{label}</span>
    </div>
  )
}

/** A screen in a browser frame; click to see it full size. */
function Screen({ src, alt, label, onOpen, className, eager }: { src: string; alt: string; label: string; onOpen?: () => void; className?: string; eager?: boolean }) {
  return (
    <figure className={cn('overflow-hidden rounded-2xl border bg-white shadow-pop', className)}>
      <BrowserBar label={label} />
      <button type="button" onClick={onOpen} disabled={!onOpen} className="group relative block w-full cursor-zoom-in disabled:cursor-default" aria-label={onOpen ? `Enlarge: ${alt}` : undefined}>
        <img src={src} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async" className="block aspect-[16/10] w-full object-cover object-top" />
        {onOpen && <span className="absolute bottom-3 right-3 rounded-full bg-[#111827cc] px-2.5 py-1 text-[11px] font-medium text-[#ffffff] opacity-0 transition-opacity group-hover:opacity-100">Click to enlarge</span>}
      </button>
    </figure>
  )
}

/** Full-size view of a screen or clip. Escape or a click closes it. */
function Lightbox({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])
  return (
    <div role="dialog" aria-modal="true" aria-label={alt} onClick={onClose} className="fixed inset-0 z-50 flex items-center justify-center bg-[#0b1020d9] p-4 backdrop-blur-sm animate-pop-in">
      <img src={src} alt={alt} className="max-h-[92vh] max-w-[96vw] rounded-xl shadow-pop" />
      <button type="button" onClick={onClose} className="absolute right-5 top-5 rounded-full bg-[#ffffff1f] p-2 text-[#ffffff] hover:bg-[#ffffff33]" aria-label="Close"><X className="h-5 w-5" /></button>
    </div>
  )
}

/* ------------------------------------------------------------------ Tour */

type Spot = { x: number; y: number; title: string; text: string }
type Stop = { id: string; icon: typeof Boxes; title: string; headline: string; text: string; who: string[]; shot: string; label: string; spots: Spot[] }

// Hotspot positions are percentages of the screenshot (all screens are 16:10).
const TOUR: Stop[] = [
  { id: 'dashboard', icon: PieChart, title: 'Dashboard', headline: 'What needs attention, the moment you sign in', who: ['IT', 'Managers'], shot: 'dashboard', label: 'Dashboard',
    text: 'One page answers “where are we?”: how many assets you have and who holds them, what is in repair, which borrows are late and which warranties are about to end.',
    spots: [
      { x: 55, y: 3.5, title: 'Search everything', text: 'Press ⌘K (Ctrl K) on any page to find assets, records, people and documents.' },
      { x: 41, y: 27, title: 'Everyday jobs, one click away', text: 'Create anything, assign assets, lend an item or upload a document right from the top.' },
      { x: 79, y: 47, title: 'Late borrows stand out', text: 'Overdue borrows turn red, next to items in repair and warranties ending in 60 days.' },
      { x: 58, y: 66, title: 'See the shape of it', text: 'Assets by type, business unit and age, so you know what to replace next.' },
      { x: 50, y: 90, title: 'Repair spend', text: 'What repairs cost each month over the last year.' },
    ] },
  { id: 'assets', icon: Laptop, title: 'Assets', headline: 'Every device, who holds it, and where it is', who: ['IT'], shot: 'assets', label: 'Assets',
    text: 'Laptops, phones, monitors and accessories in one list, with holder, status, location and warranty. Tabs split it the way you work.',
    spots: [
      { x: 52, y: 19.3, title: 'Ready-made tabs', text: 'In use, Available, Borrowed, In repair, Warranty ending, Replace soon and Written-off.' },
      { x: 64, y: 25.3, title: 'Your own views', text: 'Filter, sort and pick columns, then save the view for next time.' },
      { x: 86, y: 12.6, title: 'Bring your list', text: 'Import a CSV file of the assets you already track.' },
      { x: 55, y: 37, title: 'Who has it', text: 'The holder and location of every asset, kept up to date as things change hands.' },
      { x: 21.2, y: 31.5, title: 'Many at once', text: 'Select rows to bulk edit location, condition or supplier, assign them or retire them.' },
    ] },
  { id: 'asset', icon: Boxes, title: 'Asset history', headline: 'One page tells an asset’s whole story', who: ['IT', 'Auditors'], shot: 'asset-detail', label: 'Assets › Dell Latitude 3540',
    text: 'Open any asset for its details and specifications, then every assignment, repair, maintenance check, borrow and document, with a full change history.',
    spots: [
      { x: 78.7, y: 18.3, title: 'QR labels', text: 'Print a label that opens this page when someone scans it.' },
      { x: 91.6, y: 18.3, title: 'Reassign without losing history', text: 'The previous holder’s period closes and a new one starts.' },
      { x: 85, y: 37.5, title: 'Specifications', text: 'Fields follow the asset type’s template: CPU, RAM, storage, screen.' },
      { x: 40, y: 53.4, title: 'Repairs, maintenance, borrows', text: 'An open repair marks the asset In repair until it is finished.' },
      { x: 70.7, y: 53.4, title: 'Every change, by whom', text: 'The History tab shows what changed, who changed it and when.' },
      { x: 89.5, y: 91, title: 'Undo with confidence', text: 'Restore an earlier version of the asset in one click.' },
    ] },
  { id: 'renewals', icon: RefreshCcw, title: 'Renewals', headline: 'What renews next, and what renews by itself', who: ['IT', 'Finance'], shot: 'renewals', label: 'Renewals & Reminders',
    text: 'Licenses, subscriptions and domains on one timeline, grouped into overdue, this week and this month, with each one’s cost and next reminder.',
    spots: [
      { x: 30, y: 22.5, title: 'Nothing slips by', text: 'Overdue, due this week and due in 30 days, counted at the top.' },
      { x: 89, y: 22.5, title: 'Auto-renewals marked', text: 'Items that renew by themselves are counted apart, so nobody chases them.' },
      { x: 81, y: 44.3, title: 'Timeline or table', text: 'Look a week, a month or a quarter ahead, as a timeline or a table.' },
      { x: 73.5, y: 54.3, title: 'Reminder status', text: 'See when the next Telegram reminder goes out, or that none are left.' },
      { x: 91.5, y: 54.3, title: 'Renew in one click', text: 'Record the new date; the history keeps every term.' },
    ] },
  { id: 'people', icon: Users, title: 'People', headline: 'Everyone who can hold an asset', who: ['IT', 'HR'], shot: 'employees', label: 'Employees',
    text: 'One directory feeds every picker in Keepit. Open a person to see everything they hold: assets, borrows, license seats and documents.',
    spots: [
      { x: 86, y: 12.6, title: 'Units and departments', text: 'Switch to business units or departments to see who belongs where.' },
      { x: 30, y: 19.3, title: 'Active and resigned', text: 'People who left stay on record, with what they returned.' },
      { x: 28.7, y: 36.7, title: 'Open a person', text: 'Their assets, borrows, license seats and documents on one page.' },
      { x: 47.5, y: 36.7, title: 'Several units', text: 'A person can belong to more than one business unit.' },
      { x: 84.5, y: 25.3, title: 'Import people', text: 'Bring your staff list from a CSV or Excel file.' },
    ] },
  { id: 'quick', icon: UserMinus, title: 'Quick actions', headline: 'Onboarding and offboarding in minutes', who: ['IT', 'HR'], shot: 'quick-actions', label: 'Quick actions',
    text: 'The jobs people do every week, in one place: hand a new starter their kit, move assets between two people, or offboard someone who is leaving.',
    spots: [
      { x: 30, y: 19.3, title: 'Three everyday flows', text: 'Quick assign, Reassign and Offboarding.' },
      { x: 53, y: 30.5, title: 'Pick a person', text: 'Search the directory by name.' },
      { x: 21.2, y: 50, title: 'Tick the assets', text: 'Only free assets are listed, with serial number, location and warranty.' },
      { x: 92.5, y: 30.5, title: 'Assign them all at once', text: 'Every assignment lands in each asset’s history.' },
    ] },
  { id: 'reports', icon: FileText, title: 'Reports', headline: 'The numbers finance and auditors ask for', who: ['Finance', 'Managers'], shot: 'reports', label: 'Reports',
    text: 'Ready-made reports for inventory, who holds what, renewal forecasts, warranty expiry, repairs and costs, license cost allocation and replacement planning.',
    spots: [
      { x: 25.7, y: 19.8, title: 'Pick a report', text: 'Asset inventory, Who holds what, Renewal forecast, Warranty expiry, Repairs & costs and more.' },
      { x: 88.6, y: 28.2, title: 'Totals at a glance', text: 'Counts and purchase value for whatever you filter.' },
      { x: 83.5, y: 47.3, title: 'Cost and warranty', text: 'Every row with its holder, status, purchase date, cost and warranty end.' },
      { x: 95.5, y: 19.8, title: 'Take it with you', text: 'On Pro, download any report as CSV, Excel or PDF.' },
    ] },
]
const SPOT_MS = 3200

function Hotspot({ spot, n, active, onPick }: { spot: Spot; n: number; active: boolean; onPick: () => void }) {
  const left = spot.x > 58, up = spot.y > 62
  return (
    <div className="absolute" style={{ left: `${spot.x}%`, top: `${spot.y}%` }}>
      <button type="button" onClick={(e) => { e.stopPropagation(); onPick() }} aria-label={`${n}. ${spot.title}`} aria-pressed={active}
        className={cn('relative -ml-3.5 -mt-3.5 flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold shadow-lift ring-2 ring-[#ffffff] transition-transform',
          active ? 'scale-110 bg-primary text-primary-foreground' : 'bg-[#111827] text-[#ffffff] hover:scale-110')}>
        {active && <span className="absolute inset-0 animate-ping rounded-full bg-primary opacity-50 motion-reduce:hidden" />}
        <span className="relative">{n}</span>
      </button>
      {active && (
        <div className={cn('pointer-events-none absolute z-10 hidden w-60 rounded-xl border bg-white p-3 text-left shadow-pop sm:block animate-pop-in',
          left ? 'right-5' : 'left-5', up ? 'bottom-3' : 'top-3')}>
          <p className="text-sm font-semibold text-gray-900">{spot.title}</p>
          <p className="mt-1 text-xs leading-relaxed text-gray-600">{spot.text}</p>
        </div>
      )}
    </div>
  )
}

/** Product tour: each screen has numbered hotspots. It plays by itself while on screen until someone takes over. */
function Tour({ onOpen }: { onOpen: (src: string, alt: string) => void }) {
  const [ref, visible] = useInView<HTMLDivElement>()
  const [stop, setStop] = useState(0)
  const [spot, setSpot] = useState(0)
  const [playing, setPlaying] = useState(() => !reducedMotion())
  const item = TOUR[stop]
  const go = useCallback((s: number, p = 0) => { setStop((s + TOUR.length) % TOUR.length); setSpot(p) }, [])
  useEffect(() => {
    if (!playing || !visible) return
    const t = window.setTimeout(() => {
      if (spot + 1 < TOUR[stop].spots.length) setSpot(spot + 1)
      else go(stop + 1)
    }, SPOT_MS)
    return () => window.clearTimeout(t)
  }, [playing, visible, stop, spot, go])
  const take = (fn: () => void) => { setPlaying(false); fn() }
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight') take(() => go(stop + 1))
    if (e.key === 'ArrowLeft') take(() => go(stop - 1))
  }

  return (
    <div ref={ref} onKeyDown={onKey}>
      <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-3 sm:mx-0 sm:flex-wrap sm:justify-center sm:px-0" role="tablist" aria-label="Product tour">
        {TOUR.map((t, i) => (
          <button key={t.id} type="button" role="tab" aria-selected={i === stop} onClick={() => take(() => go(i))}
            className={cn('relative flex shrink-0 items-center gap-2 overflow-hidden rounded-full border px-4 py-2 text-sm font-medium transition-colors',
              i === stop ? 'border-primary/40 bg-primary/10 text-primary' : 'bg-white text-gray-600 hover:text-gray-900')}>
            <t.icon className="h-4 w-4" />{t.title}
            {i === stop && playing && visible && (
              <span key={`${stop}-${spot}`} className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-primary [animation:tour-progress_3.2s_linear]" />
            )}
          </button>
        ))}
      </div>

      <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_22rem]">
        <figure key={item.id} className="relative self-start rounded-2xl border bg-white shadow-pop animate-page-in">
          <BrowserBar label={item.label} />
          <div className="relative cursor-zoom-in" onClick={() => onOpen(SHOT(item.shot), `${item.title} in Keepit`)} title="Click to see it full size">
            <img src={SHOT(item.shot)} alt={`${item.title} in Keepit`} loading="lazy" decoding="async" className="block aspect-[16/10] w-full rounded-b-2xl object-cover object-top" />
            {item.spots.map((s, i) => <Hotspot key={s.title} spot={s} n={i + 1} active={i === spot} onPick={() => take(() => setSpot(i))} />)}
          </div>
        </figure>

        <div className="flex flex-col">
          <div className="flex items-center gap-2 text-sm text-gray-500">
            <span className="tabular-nums">{stop + 1} / {TOUR.length}</span>
            <span className="ml-auto flex gap-1">
              <button type="button" onClick={() => setPlaying(!playing)} className="rounded-lg border bg-white p-2 text-gray-600 hover:text-gray-900" aria-label={playing ? 'Pause the tour' : 'Play the tour'}>
                {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </button>
              <button type="button" onClick={() => take(() => go(stop - 1))} className="rounded-lg border bg-white p-2 text-gray-600 hover:text-gray-900" aria-label="Previous screen"><ChevronLeft className="h-4 w-4" /></button>
              <button type="button" onClick={() => take(() => go(stop + 1))} className="rounded-lg border bg-white p-2 text-gray-600 hover:text-gray-900" aria-label="Next screen"><ChevronRight className="h-4 w-4" /></button>
            </span>
          </div>
          <h3 key={`h-${item.id}`} className="mt-4 text-2xl font-semibold tracking-tight text-gray-900 animate-page-in">{item.headline}</h3>
          <p className="mt-3 text-sm leading-relaxed text-gray-600">{item.text}</p>
          <p className="mt-4 flex flex-wrap items-center gap-1.5 text-xs text-gray-500">Used by
            {item.who.map((w) => <span key={w} className="rounded-full bg-gray-100 px-2 py-0.5 font-medium text-gray-700">{w}</span>)}
          </p>
          <ol className="mt-5 space-y-1">
            {item.spots.map((s, i) => (
              <li key={s.title}>
                <button type="button" onClick={() => take(() => setSpot(i))} onMouseEnter={() => { if (!playing) setSpot(i) }}
                  className={cn('flex w-full gap-3 rounded-xl px-3 py-2.5 text-left transition-colors', i === spot ? 'bg-white shadow-soft ring-1 ring-primary/30' : 'hover:bg-white')}>
                  <span className={cn('mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold', i === spot ? 'bg-primary text-primary-foreground' : 'bg-gray-200 text-gray-600')}>{i + 1}</span>
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-gray-900">{s.title}</span>
                    {i === spot && <span className="mt-0.5 block text-xs leading-relaxed text-gray-600 lg:hidden xl:block">{s.text}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <Link to="/signup" className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">Try it with your own data<ArrowRight className="h-4 w-4" /></Link>
        </div>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------- Features */

const ASK = [
  { q: 'How many assets do we have?', a: '405 assets: 255 assigned, 142 free and 1 in repair.' },
  { q: 'Which borrowed items are overdue?', a: '12 borrows are overdue. The oldest is a projector, 9 days late.' },
  { q: 'Which warranties expire soon?', a: '7 warranties end in the next 60 days. The first is a Dell Latitude 3540 on Jan 4.' },
  { q: 'How do I offboard someone?', a: 'Open Quick actions › Offboarding and pick the person. Keepit returns their assets, closes borrows and releases license seats.' },
]

function AskDemo() {
  const [ref, visible] = useInView<HTMLDivElement>()
  const [i, setI] = useState(0)
  const [typing, setTyping] = useState(true)
  useEffect(() => {
    if (!visible || reducedMotion()) { setTyping(false); return }
    setTyping(true)
    const a = window.setTimeout(() => setTyping(false), 1100)
    const b = window.setTimeout(() => setI((n) => (n + 1) % ASK.length), 4600)
    return () => { window.clearTimeout(a); window.clearTimeout(b) }
  }, [i, visible])
  const m = ASK[i]
  return (
    <div ref={ref} className="mt-5 space-y-3 rounded-xl border bg-gray-50 p-4">
      <div key={`q${i}`} className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-primary px-3.5 py-2 text-sm text-primary-foreground animate-pop-in">{m.q}</div>
      <div className="flex gap-2">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><Sparkles className="h-3.5 w-3.5" /></span>
        {typing
          ? <div className="flex items-center gap-1 rounded-2xl rounded-bl-md bg-white px-3.5 py-3 shadow-soft">{[0, 150, 300].map((d) => <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-gray-400" style={{ animationDelay: `${d}ms` }} />)}</div>
          : <div key={`a${i}`} className="max-w-[85%] rounded-2xl rounded-bl-md bg-white px-3.5 py-2 text-sm text-gray-700 shadow-soft animate-pop-in">{m.a}</div>}
      </div>
      <div className="flex flex-wrap gap-1.5 pt-1">
        {ASK.map((x, n) => (
          <button key={x.q} type="button" onClick={() => setI(n)} className={cn('rounded-full border px-2.5 py-1 text-xs transition-colors', n === i ? 'border-primary/40 bg-primary/10 text-primary' : 'bg-white text-gray-600 hover:text-gray-900')}>{x.q}</button>
        ))}
      </div>
    </div>
  )
}

function OffboardDemo() {
  const [ref, seen] = useInView<HTMLDivElement>()
  const steps = ['Return 3 assets', 'Close 1 open borrow', 'Release 2 license seats', 'Deactivate Chloe Turner']
  const [done, setDone] = useState(0)
  useEffect(() => {
    if (!seen) { setDone(0); return }
    if (reducedMotion()) { setDone(steps.length); return }
    if (done >= steps.length) { const t = window.setTimeout(() => setDone(0), 2600); return () => window.clearTimeout(t) }
    const t = window.setTimeout(() => setDone((d) => d + 1), 700)
    return () => window.clearTimeout(t)
  }, [seen, done, steps.length])
  return (
    <div ref={ref} className="mt-5 space-y-2">
      {steps.map((s, i) => (
        <div key={s} className={cn('flex items-center gap-2.5 rounded-lg border px-3 py-2 text-sm transition-colors duration-300', i < done ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'bg-white text-gray-600')}>
          <span className={cn('flex h-5 w-5 items-center justify-center rounded-full transition-colors', i < done ? 'bg-emerald-500 text-[#ffffff]' : 'border bg-white')}>{i < done && <Check className="h-3 w-3" />}</span>{s}
        </div>
      ))}
    </div>
  )
}

function BarsDemo() {
  const [ref, seen] = useInView<HTMLDivElement>(true)
  const bars = [38, 62, 45, 80, 55, 92, 70]
  return (
    <div ref={ref} className="mt-5 flex h-28 items-end gap-2 rounded-xl border bg-gray-50 px-4 pb-3 pt-4">
      {bars.map((h, i) => (
        <span key={i} className="flex-1 rounded-t-md bg-primary/70 transition-all duration-1000 ease-out motion-reduce:transition-none" style={{ height: seen ? `${h}%` : '6%', transitionDelay: `${i * 80}ms` }} />
      ))}
    </div>
  )
}

function Card({ className, icon: Icon, title, text, children, tag }: { className?: string; icon: typeof Boxes; title: string; text: string; children?: ReactNode; tag?: string }) {
  return (
    <div className={cn('card-hover flex flex-col rounded-2xl border bg-white p-6', className)}>
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><Icon className="h-5 w-5" /></span>
        <h3 className="text-base font-semibold text-gray-900">{title}</h3>
        {tag && <span className="ml-auto rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">{tag}</span>}
      </div>
      <p className="mt-3 text-sm leading-relaxed text-gray-600">{text}</p>
      {children}
    </div>
  )
}

function Features() {
  return (
    <div className="grid gap-5 lg:grid-cols-6">
      <Reveal className="lg:col-span-4"><Card className="h-full" icon={Sparkles} title="Ask Keepit" text="Ask in plain words and get the answer from your own data. Everyday questions are answered without AI; connect an AI provider on Pro for anything else.">
        <AskDemo />
      </Card></Reveal>
      <Reveal className="lg:col-span-2" delay={80}><Card className="h-full" icon={BellRing} title="Telegram reminders" tag="Pro" text="The right people hear before anything expires, as many days ahead as you choose.">
        <div className="mt-5 space-y-2">
          {[{ t: 'Microsoft 365 Business renews in 7 days (Dec 27).', d: '7 days before' }, { t: 'northwind.example renews tomorrow.', d: '1 day before' }, { t: 'Adobe Acrobat for Lucas Reid ends today.', d: 'On the day' }].map((m, i) => (
            <div key={m.t} className="rounded-xl border bg-gray-50 p-3 animate-pop-in" style={{ animationDelay: `${i * 120}ms` }}>
              <p className="flex items-center gap-1.5 text-[11px] font-medium text-sky-600"><MessageSquareText className="h-3.5 w-3.5" />Keepit bot · {m.d}</p>
              <p className="mt-1 text-xs leading-relaxed text-gray-700">{m.t}</p>
            </div>
          ))}
        </div>
      </Card></Reveal>
      <Reveal className="lg:col-span-2"><Card className="h-full" icon={UserMinus} title="Offboarding in one step" text="When someone leaves, Keepit shows what to collect back and does the paperwork.">
        <OffboardDemo />
      </Card></Reveal>
      <Reveal className="lg:col-span-2" delay={80}><Card className="h-full" icon={PieChart} title="Reports in a click" text="Inventory, who holds what, renewal forecasts, warranties, repairs and license costs.">
        <BarsDemo />
        <p className="mt-3 text-xs text-gray-500">On screen for everyone; CSV, Excel and PDF exports on Pro.</p>
      </Card></Reveal>
      <Reveal className="lg:col-span-2" delay={160}><Card className="h-full" icon={FileText} title="Documents where they belong" text="Invoices, warranties and contracts linked to the asset, person or renewal they belong to.">
        <div className="mt-5 space-y-2">
          {[{ f: 'Dell invoice.pdf', to: 'Dell Latitude 3540' }, { f: 'M365 agreement.pdf', to: 'Expires Jan 14' }, { f: 'Warranty card.jpg', to: 'HP LaserJet M404' }].map((d) => (
            <div key={d.f} className="flex items-center gap-2.5 rounded-lg border bg-white px-3 py-2 text-sm">
              <FileText className="h-4 w-4 text-gray-400" /><span className="truncate font-medium text-gray-800">{d.f}</span><span className="ml-auto shrink-0 text-xs text-gray-500">{d.to}</span>
            </div>
          ))}
        </div>
      </Card></Reveal>
      <Reveal className="lg:col-span-3"><Card className="h-full" icon={ShieldCheck} title="Secure by default" text="Built so a company’s data stays its own, and every change can be traced.">
        <ul className="mt-5 grid gap-2 sm:grid-cols-2">
          {[
            { i: LockKeyhole, t: 'Each company’s data kept apart by the database itself' },
            { i: Fingerprint, t: 'Passkeys and authenticator apps' },
            { i: KeyRound, t: 'Sign in with Microsoft 365 (Pro)' },
            { i: Users, t: 'Access per person, down to each record type' },
            { i: ScrollText, t: 'A tamper-evident activity log' },
            { i: ShieldCheck, t: 'Support opens your workspace only with a reason, for 2 hours' },
          ].map((x) => <li key={x.t} className="flex gap-2.5 rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-700"><x.i className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{x.t}</li>)}
        </ul>
      </Card></Reveal>
      <Reveal className="lg:col-span-3" delay={80}><Card className="h-full" icon={Building2} title="One login, several companies" text="Run IT for a group of companies? Use one email in every workspace and switch in a click. Each person picks light or dark, and it follows them.">
        <div className="mt-5 rounded-xl border bg-white p-2 shadow-soft">
          {[{ n: 'Northwind Trading', p: 'Pro', on: true }, { n: 'Harbor Logistics', p: 'Free' }].map((w) => (
            <div key={w.n} className={cn('flex items-center gap-3 rounded-lg px-3 py-2', w.on && 'bg-primary/10')}>
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gray-100 text-xs font-semibold text-gray-700">{w.n[0]}</span>
              <span className="text-sm font-medium text-gray-900">{w.n}</span>
              <span className="ml-auto text-xs text-gray-500">{w.p}</span>{w.on && <Check className="h-4 w-4 text-primary" />}
            </div>
          ))}
          <div className="mt-1 flex items-center gap-3 border-t px-3 pb-1 pt-2.5 text-sm text-gray-600"><Plus className="h-4 w-4" />Create a workspace</div>
        </div>
      </Card></Reveal>
    </div>
  )
}

/* -------------------------------------------------------- How it works */

const STEPS: { title: string; text: string; time: string; visual: () => ReactNode }[] = [
  { title: 'Create your workspace', time: '1 minute', text: 'Sign up with your work email and company name. Confirm the email and your private workspace is ready, with you as its owner.',
    visual: () => (
      <div className="mx-auto w-full max-w-sm rounded-2xl border bg-white p-6 shadow-pop">
        <p className="text-lg font-semibold text-gray-900">Create your workspace</p>
        {[['Company', 'Northwind Trading'], ['Your name', 'Thandar Win'], ['Work email', 'thandar@northwind.example']].map(([l, v]) => (
          <div key={l} className="mt-4"><p className="text-xs font-medium text-gray-500">{l}</p><div className="mt-1 rounded-lg border bg-gray-50 px-3 py-2 text-sm text-gray-800">{v}</div></div>
        ))}
        <div className="mt-5 rounded-lg bg-primary px-4 py-2.5 text-center text-sm font-medium text-primary-foreground">Create workspace</div>
        <p className="mt-3 text-center text-xs text-gray-500">Free to start. No card needed.</p>
      </div>
    ) },
  { title: 'Bring in what you have', time: 'An afternoon', text: 'Import the CSV or Excel files you already keep, or add things as you go. Invite your team by email; they choose their own passwords.',
    visual: () => (
      <div className="mx-auto w-full max-w-sm space-y-3">
        <div className="flex items-center gap-3 rounded-2xl border bg-white p-4 shadow-pop">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600"><Upload className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1"><p className="text-sm font-medium text-gray-900">assets.csv</p><div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-gray-100"><div className="h-full w-full origin-left rounded-full bg-emerald-500 [animation:tour-progress_1.6s_ease-out]" /></div></div>
        </div>
        {['Columns matched: brand, model, serial, holder', '405 assets checked, ready to import', 'Employees imported from staff.xlsx'].map((t, i) => (
          <div key={t} className="flex items-center gap-2.5 rounded-xl border bg-white px-4 py-2.5 text-sm text-gray-700 animate-pop-in" style={{ animationDelay: `${300 + i * 250}ms` }}><Check className="h-4 w-4 text-emerald-500" />{t}</div>
        ))}
        <div className="flex items-center gap-2 rounded-xl border bg-white px-4 py-2.5 text-sm text-gray-700">
          <span className="flex -space-x-2">{['A', 'C', 'M'].map((c) => <span key={c} className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/15 text-[10px] font-semibold text-primary ring-2 ring-[#ffffff]">{c}</span>)}</span>3 teammates invited
        </div>
      </div>
    ) },
  { title: 'Let Keepit keep watch', time: 'Every day', text: 'Reminders go out before things expire, overdue borrows stand out, and everyone sees who has what. You get on with your day.',
    visual: () => (
      <div className="mx-auto w-full max-w-sm space-y-3">
        <div className="grid grid-cols-3 gap-2">
          {[['Due this week', '3', 'text-amber-600'], ['Overdue borrows', '12', 'text-red-600'], ['Auto-renew on', '43', 'text-emerald-600']].map(([l, v, c]) => (
            <div key={l} className="rounded-xl border bg-white p-3 shadow-soft"><p className="text-[11px] text-gray-500">{l}</p><p className={cn('mt-1 text-xl font-semibold tabular-nums', c)}>{v}</p></div>
          ))}
        </div>
        <div className="rounded-2xl border bg-white p-4 shadow-pop">
          <p className="flex items-center gap-2 text-xs font-medium text-gray-900"><MessageSquareText className="h-4 w-4 text-sky-500" />Telegram · Keepit</p>
          <p className="mt-2 text-sm leading-relaxed text-gray-700">Microsoft 365 Business renews in 7 days (Dec 27). 42 seats, MMK 1,680,000.</p>
        </div>
      </div>
    ) },
]

function HowItWorks() {
  const [ref, visible] = useInView<HTMLDivElement>()
  const [step, setStep] = useState(0)
  const [auto, setAuto] = useState(() => !reducedMotion())
  useEffect(() => {
    if (!auto || !visible) return
    const t = window.setTimeout(() => setStep((s) => (s + 1) % STEPS.length), 5000)
    return () => window.clearTimeout(t)
  }, [auto, visible, step])
  const S = STEPS[step]
  return (
    <div ref={ref} className="grid items-center gap-10 lg:grid-cols-2">
      <ol className="relative space-y-3">
        <span className="absolute bottom-8 left-[1.6rem] top-8 w-px bg-gray-200" aria-hidden />
        {STEPS.map((s, i) => (
          <li key={s.title}>
            <button type="button" onClick={() => { setAuto(false); setStep(i) }} aria-current={i === step}
              className={cn('relative flex w-full gap-4 rounded-2xl border p-5 text-left transition-all', i === step ? 'bg-white shadow-lift' : 'border-transparent hover:bg-white')}>
              <span className={cn('relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold transition-colors', i < step ? 'bg-emerald-500 text-[#ffffff]' : i === step ? 'bg-primary text-primary-foreground' : 'border bg-white text-gray-500')}>
                {i < step ? <Check className="h-4 w-4" /> : i + 1}
              </span>
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-2 text-base font-semibold text-gray-900">{s.title}<span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600">{s.time}</span></span>
                <span className={cn('mt-1.5 block text-sm leading-relaxed text-gray-600', i !== step && 'line-clamp-1')}>{s.text}</span>
              </span>
              {i === step && auto && visible && <span key={step} className="absolute inset-x-5 bottom-0 h-0.5 origin-left rounded-full bg-primary [animation:tour-progress_5s_linear]" />}
            </button>
          </li>
        ))}
      </ol>
      <div className="relative flex min-h-[26rem] items-center rounded-3xl bg-gradient-to-br from-primary/10 via-gray-50 to-gray-100 p-6 sm:p-10">
        <div key={step} className="w-full animate-page-in">{S.visual()}</div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------- Pricing */

function Slider({ label, value, max, step, onChange, unit }: { label: string; value: number; max: number; step: number; onChange: (n: number) => void; unit: string }) {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between text-sm"><span className="font-medium text-gray-700">{label}</span><span className="text-lg font-semibold tabular-nums text-gray-900">{value.toLocaleString()} <span className="text-sm font-normal text-gray-500">{unit}</span></span></span>
      <input type="range" min={1} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-2 w-full accent-[hsl(var(--primary))]" aria-label={label} />
    </label>
  )
}

function Pricing() {
  const { data } = usePlans()
  const [people, setPeople] = useState(15)
  const [assets, setAssets] = useState(120)
  const [compare, setCompare] = useState(false)
  const limits = data?.free_limits
  const labelOf = (k: string, n: number) => { const l = data?.limit_labels[k] ?? k; return `${n.toLocaleString()} ${n === 1 ? l.replace(/s$/, '') : l}` }
  const fitsFree = !!limits && people <= (limits.users ?? 0) && assets <= (limits.assets ?? 0)
  const perPerson = data ? Math.round(data.pro.amount / 12 / Math.max(people, 1)) : 0
  const features = data ? Object.values(data.pro_features) : []

  return (
    <div className="mx-auto max-w-5xl">
      <Reveal className="rounded-3xl border bg-white p-6 shadow-soft sm:p-8">
        <div className="grid items-center gap-8 md:grid-cols-[1fr_auto]">
          <div className="space-y-5">
            <p className="text-sm font-semibold text-gray-900">Which plan fits you?</p>
            <Slider label="People who sign in" value={people} max={200} step={1} onChange={setPeople} unit="people" />
            <Slider label="Assets you track" value={assets} max={3000} step={10} onChange={setAssets} unit="assets" />
          </div>
          <div className={cn('rounded-2xl p-5 text-center md:w-64', fitsFree ? 'bg-gray-50' : 'bg-primary/10')}>
            <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">Best for you</p>
            <p className={cn('mt-1 text-3xl font-semibold', fitsFree ? 'text-gray-900' : 'text-primary')}>{fitsFree ? 'Free' : 'Pro'}</p>
            <p className="mt-2 text-xs leading-relaxed text-gray-600">
              {!data ? '…' : fitsFree ? 'You fit within the Free plan today. Upgrade any time as you grow.'
                : <>About <strong className="text-gray-900">{money(perPerson, data.pro.currency)}</strong> per person a month for {people} people, paid yearly.</>}
            </p>
          </div>
        </div>
      </Reveal>

      <div className="mt-8 grid gap-6 md:grid-cols-2">
        <Reveal><div className={cn('flex h-full flex-col rounded-2xl border bg-white p-7 transition-shadow', fitsFree && 'ring-2 ring-gray-900/10')}>
          <h3 className="text-lg font-semibold text-gray-900">Free</h3>
          <p className="mt-1 text-sm text-gray-500">For trying Keepit with a small inventory.</p>
          <p className="mt-6"><span className="text-4xl font-semibold tracking-tight text-gray-900">{data ? money(0, data.pro.currency) : 'Free'}</span><span className="text-sm text-gray-500"> forever</span></p>
          <ul className="mt-6 flex-1 space-y-2.5 text-sm text-gray-700">
            {(limits ? Object.entries(limits).map(([k, n]) => `Up to ${labelOf(k, n)}`) : ['A small team trying Keepit']).map((t) => <li key={t} className="flex gap-2.5"><Check className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />{t}</li>)}
            <li className="flex gap-2.5"><Check className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />Dashboard, renewals, search, Ask Keepit’s built-in answers</li>
          </ul>
          <Link to="/signup" className="press mt-8 rounded-lg border px-4 py-2.5 text-center text-sm font-medium text-gray-900 hover:bg-gray-50">Create a free workspace</Link>
        </div></Reveal>
        <Reveal delay={80}><div className={cn('relative flex h-full flex-col overflow-hidden rounded-2xl border-2 border-primary bg-white p-7', !fitsFree && 'shadow-lift')}>
          <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-primary/10 blur-2xl" />
          <span className="absolute right-6 top-6 rounded-full bg-primary px-3 py-0.5 text-xs font-semibold text-primary-foreground">Whole company</span>
          <h3 className="text-lg font-semibold text-gray-900">Pro</h3>
          <p className="mt-1 text-sm text-gray-500">Everything, for everyone, with no limits.</p>
          <p className="mt-6"><span className="text-4xl font-semibold tracking-tight text-gray-900">{data ? money(data.pro.amount, data.pro.currency) : '…'}</span><span className="text-sm text-gray-500"> / year</span></p>
          <ul className="mt-6 flex-1 space-y-2.5 text-sm text-gray-700">
            {['Unlimited users, assets, records and documents', ...features].map((t) => <li key={t} className="flex gap-2.5"><Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{t}</li>)}
          </ul>
          <Link to="/signup" className="press mt-8 inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground shadow-soft hover:opacity-90">Start free, upgrade any time<ArrowRight className="h-4 w-4" /></Link>
        </div></Reveal>
      </div>

      <div className="mt-6 text-center">
        <button type="button" onClick={() => setCompare(!compare)} aria-expanded={compare} className="inline-flex items-center gap-1.5 rounded-full border bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:text-gray-900">
          {compare ? <Minus className="h-4 w-4" /> : <Plus className="h-4 w-4" />}{compare ? 'Hide' : 'Compare'} every feature
        </button>
      </div>
      {compare && data && (
        <div className="mt-5 overflow-hidden rounded-2xl border bg-white animate-pop-in">
          <table className="w-full text-sm">
            <thead><tr className="border-b bg-gray-50 text-left text-xs uppercase tracking-wider text-gray-500"><th className="px-5 py-3 font-semibold">Feature</th><th className="w-28 px-5 py-3 text-center font-semibold">Free</th><th className="w-28 px-5 py-3 text-center font-semibold text-primary">Pro</th></tr></thead>
            <tbody className="divide-y">
              {Object.entries(data.free_limits).map(([k, n]) => (
                <tr key={k}><td className="px-5 py-3 capitalize text-gray-700">{data.limit_labels[k] ?? k}</td><td className="px-5 py-3 text-center tabular-nums text-gray-700">{n.toLocaleString()}</td><td className="px-5 py-3 text-center font-medium text-gray-900">Unlimited</td></tr>
              ))}
              {features.map((f) => (
                <tr key={f}><td className="px-5 py-3 text-gray-700">{f}</td><td className="px-5 py-3 text-center"><Minus className="mx-auto h-4 w-4 text-gray-300" /></td><td className="px-5 py-3 text-center"><Check className="mx-auto h-4 w-4 text-primary" /></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-10 flex flex-col items-center gap-3">
        <p className="text-sm text-gray-500">Pay yearly in kyat with</p>
        <div className="flex flex-wrap justify-center gap-2">
          {PAY_WITH.map((p) => <span key={p} className="rounded-xl border bg-white px-4 py-2 text-sm font-medium text-gray-700 shadow-soft">{p}</span>)}
        </div>
        <p className="max-w-lg text-center text-xs text-gray-500">Upload your payment slip in Settings › Plan & usage. Keepit checks it, turns Pro on and emails a numbered receipt.{data ? ` If Pro ends, nothing is deleted and everything keeps working for ${data.grace_days} days.` : ''}</p>
      </div>
    </div>
  )
}

/* ----------------------------------------------------------------- FAQ */

type Topic = 'Getting started' | 'Data & security' | 'Billing' | 'Sign-in & teams'
const TOPICS: Topic[] = ['Getting started', 'Data & security', 'Billing', 'Sign-in & teams']

function faq(grace: number): { t: Topic; q: string; a: string }[] {
  return [
    { t: 'Getting started', q: 'Do we need to install anything?', a: 'No. Keepit runs in the browser on computers, tablets and phones. On a phone it has its own tab bar.' },
    { t: 'Getting started', q: 'Can we bring what we already track?', a: 'Yes. Import assets from a CSV file, and employees and renewal records from CSV or Excel files. Keepit checks every row before anything is saved.' },
    { t: 'Getting started', q: 'Does it work in Myanmar time?', a: 'Yes. Each workspace has its own timezone (Asia/Yangon by default), and renewal dates and reminders follow it.' },
    { t: 'Data & security', q: 'Is our data kept apart from other companies?', a: 'Yes. Each company has its own workspace, and the database itself refuses to show one workspace’s rows to another.' },
    { t: 'Data & security', q: 'Can Keepit staff see our data?', a: 'Only during a support visit, opened with a reason, for at most two hours. Every visit appears in your activity log.' },
    { t: 'Data & security', q: 'Who in our team can see what?', a: 'Each person has an Assets level and a Records level, then Hidden, View or Edit for each record type. Admins see exactly what a level allows before giving it.' },
    { t: 'Billing', q: 'How do we pay for Pro?', a: `Pro is paid yearly in Myanmar kyat by ${PAY_WITH.slice(0, 3).join(', ')} or bank transfer. Upload the payment slip from Settings › Plan & usage; once Keepit confirms it, Pro turns on and you get a numbered receipt.` },
    { t: 'Billing', q: 'What happens if Pro ends?', a: `Nothing is deleted. Pro keeps working for ${grace} days while you renew. After that, a workspace that holds more than Free allows is paused until it renews, then everything comes back as it was.` },
    { t: 'Billing', q: 'Can we renew early?', a: 'Yes. Renewing early adds a year from your current end date, so you never lose days.' },
    { t: 'Sign-in & teams', q: 'Can one person use several companies?', a: 'Yes. Use the same email and password in every workspace you belong to, and switch between them from the account menu.' },
    { t: 'Sign-in & teams', q: 'Can we sign in with Microsoft 365?', a: 'On Pro, connect your own Microsoft tenant in Settings › Single sign-on. Your people then sign in with their work account. Keepit never creates accounts from Microsoft.' },
    { t: 'Sign-in & teams', q: 'How do teammates join?', a: 'An admin adds them in Settings › Users & roles. They get an email link, valid for 7 days, to choose their own password.' },
  ]
}

function Faq() {
  const { data } = usePlans()
  const [topic, setTopic] = useState<Topic | 'All'>('All')
  const [open, setOpen] = useState<string | null>(null)
  const items = faq(data?.grace_days ?? 7).filter((f) => topic === 'All' || f.t === topic)
  return (
    <div className="grid gap-10 lg:grid-cols-[18rem_1fr]">
      <div className="lg:sticky lg:top-24 lg:self-start">
        <div className="flex flex-wrap gap-2 lg:flex-col lg:items-stretch">
          {(['All', ...TOPICS] as const).map((t) => (
            <button key={t} type="button" onClick={() => { setTopic(t); setOpen(null) }}
              className={cn('rounded-full border px-4 py-2 text-left text-sm font-medium transition-colors lg:rounded-xl', topic === t ? 'border-primary/40 bg-primary/10 text-primary' : 'bg-white text-gray-600 hover:text-gray-900')}>
              {t}<span className="ml-2 text-xs text-gray-400">{t === 'All' ? faq(0).length : faq(0).filter((f) => f.t === t).length}</span>
            </button>
          ))}
        </div>
        <div className="mt-6 hidden rounded-2xl bg-brand-gradient p-5 text-[#ffffff] lg:block">
          <p className="text-sm font-semibold">See it for yourself</p>
          <p className="mt-1 text-xs text-[#ffffffcc]">The quickest answer is a free workspace. It takes a minute.</p>
          <Link to="/signup" className="press mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#ffffff] px-3 py-2 text-xs font-semibold text-[#1f2937]">Start free<ArrowRight className="h-3.5 w-3.5" /></Link>
        </div>
      </div>
      <div className="space-y-3">
        {items.map((f) => {
          const isOpen = open === f.q
          return (
            <div key={f.q} className={cn('rounded-2xl border bg-white transition-shadow', isOpen && 'shadow-lift')}>
              <button type="button" onClick={() => setOpen(isOpen ? null : f.q)} aria-expanded={isOpen} className="flex w-full items-center gap-4 px-6 py-5 text-left">
                <span className="flex-1 text-base font-medium text-gray-900">{f.q}</span>
                <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition-all', isOpen ? 'rotate-45 border-primary bg-primary text-primary-foreground' : 'text-gray-500')}><Plus className="h-4 w-4" /></span>
              </button>
              <div className={cn('grid transition-[grid-template-rows] duration-300 ease-out', isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
                <div className="overflow-hidden"><p className="px-6 pb-5 text-sm leading-relaxed text-gray-600">{f.a}<span className="mt-3 block text-xs font-medium text-gray-400">{f.t}</span></p></div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/* ---------------------------------------------------------- Clips, CTA */

const CLIPS: { id: string; title: string; text: string }[] = [
  { id: 'search', title: 'Find anything in a second', text: 'Search assets, records and people from anywhere with ⌘K.' },
  { id: 'renewals', title: 'See what renews next', text: 'This week, the next 30 days, as a timeline or a table.' },
  { id: 'asset', title: 'Every asset’s story', text: 'Repairs, borrows and every change on one page.' },
  { id: 'theme', title: 'Light or dark', text: 'Each person picks their own; it follows them everywhere.' },
]

function Clips({ onOpen }: { onOpen: (src: string, alt: string) => void }) {
  return (
    <div className="grid gap-6 sm:grid-cols-2">
      {CLIPS.map((c, i) => (
        <Reveal key={c.id} delay={(i % 2) * 80}><figure className="card-hover overflow-hidden rounded-2xl border bg-white">
          <button type="button" onClick={() => onOpen(CLIP(c.id), c.title)} className="block w-full cursor-zoom-in bg-gray-50" aria-label={`Play larger: ${c.title}`}>
            <img src={CLIP(c.id)} alt={`${c.title}: a short clip of Keepit`} loading="lazy" decoding="async" className="block aspect-[16/10] w-full object-cover object-top" />
          </button>
          <figcaption className="p-5">
            <p className="flex items-center gap-2 text-base font-semibold text-gray-900"><Play className="h-4 w-4 text-primary" />{c.title}</p>
            <p className="mt-1 text-sm text-gray-600">{c.text}</p>
          </figcaption>
        </figure></Reveal>
      ))}
    </div>
  )
}

/** A clip next to its story, alternating sides down the page. */
function Spotlight({ clip, eyebrow, title, text, points, flip, onOpen }: { clip: string; eyebrow: string; title: string; text: string; points: string[]; flip?: boolean; onOpen: (src: string, alt: string) => void }) {
  return (
    <section className="px-5 py-16 sm:px-8 lg:py-24">
      <div className={cn('mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-2', flip && 'lg:[&>*:first-child]:order-2')}>
        <Reveal>
          <p className="text-sm font-semibold uppercase tracking-wider text-primary">{eyebrow}</p>
          <h2 className="mt-3 text-3xl font-semibold tracking-tight text-gray-900">{title}</h2>
          <p className="mt-4 text-base leading-relaxed text-gray-600">{text}</p>
          <ul className="mt-6 space-y-2.5">{points.map((pt) => <li key={pt} className="flex gap-2.5 text-sm text-gray-700"><Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{pt}</li>)}</ul>
        </Reveal>
        <Reveal delay={100}><Screen src={CLIP(clip)} alt={title} label="Keepit" onOpen={() => onOpen(CLIP(clip), title)} /></Reveal>
      </div>
    </section>
  )
}

function Cta() {
  return (
    <section className="px-5 py-20 sm:px-8">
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
              {['Ready in a minute', 'No card needed', 'Pay for Pro in kyat'].map((t) => <li key={t} className="flex items-center gap-2"><Check className="h-4 w-4 text-[#34d399]" />{t}</li>)}
            </ul>
          </div>
          <div className="relative hidden h-80 sm:block" aria-hidden>
            {[
              { s: 'renewals', c: 'left-0 top-6 w-[70%] -rotate-6 [animation:landing-float_7s_ease-in-out_infinite]' },
              { s: 'asset-detail', c: 'right-0 top-0 w-[62%] rotate-3 [animation:landing-float_8s_ease-in-out_infinite_1s]' },
              { s: 'dashboard', c: 'bottom-0 left-[18%] w-[66%] rotate-1 [animation:landing-float_6s_ease-in-out_infinite_.5s]' },
            ].map((x) => (
              <div key={x.s} className={cn('absolute overflow-hidden rounded-xl border border-[#ffffff26] bg-[#111827] shadow-pop motion-reduce:animate-none', x.c)}>
                <BrowserBar label="Keepit" dark />
                <img src={SHOT(x.s)} alt="" loading="lazy" className="block aspect-[16/10] w-full object-cover object-top" />
              </div>
            ))}
          </div>
        </div>
      </Reveal>
    </section>
  )
}

function Footer() {
  const cols = [
    { h: 'Product', l: [...NAV, { href: '#clips', label: 'See it in action' }].map((n) => ({ ...n, internal: false })) },
    { h: 'Get started', l: [{ href: '/signup', label: 'Create a workspace', internal: true }, { href: '/login', label: 'Sign in', internal: true }, { href: '/login', label: 'Forgot your password?', internal: true }] },
    { h: 'Built for', l: ['IT teams', 'Admin & HR', 'Finance', 'Groups of companies'].map((label) => ({ href: '', label, internal: false })) },
  ]
  return (
    <footer className="relative overflow-hidden border-t bg-gray-50 px-5 pt-16 sm:px-8">
      <div className="mx-auto grid max-w-6xl gap-10 md:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div>
          <span className="flex items-center gap-2.5 text-lg font-semibold text-gray-900"><BrandLogo className="h-8 w-8" />{PRODUCT_NAME}</span>
          <p className="mt-3 max-w-xs text-sm leading-relaxed text-gray-600">Everything your company owns. Who has it. When it renews.</p>
          <Link to="/signup" className="press mt-5 inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow-soft hover:opacity-90">Start free<ArrowRight className="h-4 w-4" /></Link>
        </div>
        {cols.map((c) => (
          <div key={c.h}>
            <p className="text-xs font-semibold uppercase tracking-wider text-gray-400">{c.h}</p>
            <ul className="mt-4 space-y-2.5 text-sm">
              {c.l.map((l) => (
                <li key={l.label}>
                  {!l.href ? <span className="text-gray-600">{l.label}</span>
                    : l.internal ? <Link to={l.href} className="text-gray-600 hover:text-gray-900">{l.label}</Link>
                      : <a href={l.href} className="text-gray-600 hover:text-gray-900">{l.label}</a>}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="mx-auto mt-14 flex max-w-6xl flex-col items-center gap-3 border-t py-6 text-xs text-gray-500 sm:flex-row">
        <span>© {new Date().getFullYear()} {PRODUCT_NAME}. Each company’s data stays in its own workspace.</span>
        <a href="#top" className="inline-flex items-center gap-1.5 rounded-full border bg-white px-3 py-1.5 font-medium text-gray-700 hover:text-gray-900 sm:ml-auto"><ArrowUp className="h-3.5 w-3.5" />Back to top</a>
      </div>
      <p className="pointer-events-none -mb-6 select-none text-center text-[18vw] font-bold leading-none tracking-tighter text-gray-100 sm:-mb-10" aria-hidden>{PRODUCT_NAME}</p>
    </footer>
  )
}

/** The public front page (signed out at /): what Keepit is, what it costs, and how to start. */
export default function Landing() {
  useEffect(() => { document.title = `${PRODUCT_NAME}: IT assets and renewals for your company` }, [])
  const [zoom, setZoom] = useState<{ src: string; alt: string } | null>(null)
  const open = useCallback((src: string, alt: string) => setZoom({ src, alt }), [])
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
                <a href="#tour" className="inline-flex items-center gap-2 rounded-xl px-5 py-3 text-base font-medium text-gray-700 hover:bg-gray-100"><Play className="h-4 w-4" />Take the tour</a>
              </div>
              <p className="mt-5 text-sm text-gray-500">Free to start. No card needed. Pay for Pro in kyat when you are ready.</p>
            </div>
            <div className="relative">
              <div className="pointer-events-none absolute -inset-6 rounded-[2rem] bg-brand-gradient opacity-20 blur-2xl" />
              <Screen className="relative" eager src={SHOT('dashboard')} alt="The Keepit dashboard" label="Dashboard" onOpen={() => open(SHOT('dashboard'), 'The Keepit dashboard')} />
              <div className="absolute -bottom-10 -left-6 hidden w-64 rounded-xl border bg-white p-3 shadow-lift sm:block animate-pop-in">
                <p className="flex items-center gap-2 text-xs font-medium text-gray-900"><MessageSquareText className="h-4 w-4 text-sky-500" />Telegram · Keepit</p>
                <p className="mt-1.5 text-xs leading-relaxed text-gray-600">Microsoft 365 Business renews in 7 days (Dec 27). Renew it or turn on auto-renew.</p>
              </div>
            </div>
          </div>
        </section>

        {/* Pain points */}
        <section className="border-y bg-gray-50 px-5 py-14 sm:px-8">
          <div className="mx-auto grid max-w-6xl gap-8 md:grid-cols-3">
            {[
              { t: 'No more spreadsheet hunts', d: 'One list of what you own and who has it, kept up to date as things change hands.' },
              { t: 'No more surprise renewals', d: 'See every subscription and contract coming up, with its cost, weeks ahead.' },
              { t: 'No more lost laptops', d: 'When someone leaves, Keepit shows exactly what to collect back.' },
            ].map((p, i) => (
              <Reveal key={p.t} delay={i * 80}><p className="text-base font-semibold text-gray-900">{p.t}</p><p className="mt-1.5 text-sm leading-relaxed text-gray-600">{p.d}</p></Reveal>
            ))}
          </div>
        </section>

        <Section id="tour" eyebrow="Take the tour" title="See Keepit the way your team will use it"
          intro="Real screens from a sample company. Follow the numbered spots, pick a screen, or use ← and → to move. Click a screen to see it full size.">
          <Tour onOpen={open} />
        </Section>

        <Spotlight clip="search" eyebrow="Search" title="Find anything in a second" onOpen={open}
          text="Type a model, a serial number, a person or a domain. Keepit searches assets, records and people at once, from any page."
          points={['Press ⌘K (Ctrl K) anywhere', 'Results show who holds each asset', 'Jump straight to the page you need']} />

        <Spotlight flip clip="renewals" eyebrow="Renewals" title="No renewal slips through" onOpen={open}
          text="Licenses, subscriptions, domains and contracts on one timeline, with what is overdue, due this week and due this month."
          points={['Telegram reminders (Pro), as many days ahead as you like', 'Auto-renewing items are marked, so nobody chases them', 'Renew in one click; the history keeps every term']} />

        <Section id="features" eyebrow="Features" title="More than a list of things" className="bg-gray-50"
          intro="Built for the IT, admin and finance people who look after a company’s things, instead of spreadsheets, sticky notes and calendar reminders.">
          <Features />
        </Section>

        <Section id="clips" eyebrow="See it in action" title="A few seconds of Keepit at work"
          intro="Short clips of the real app. Click one to watch it larger.">
          <Clips onOpen={open} />
        </Section>

        <Section id="how" eyebrow="How it works" title="Up and running this afternoon" className="bg-gray-50"
          intro="Three steps from sign-up to never missing a renewal. Click a step to see it.">
          <HowItWorks />
        </Section>

        <Section id="pricing" eyebrow="Pricing" title="Start free. Upgrade when your team does."
          intro="One yearly price for your whole company, in Myanmar kyat. Move the sliders to see which plan fits.">
          <Pricing />
        </Section>

        <Section id="faq" eyebrow="Questions" title="Good to know" className="bg-gray-50"
          intro="Pick a topic, or open any question.">
          <Faq />
        </Section>

        <Cta />
      </main>
      <Footer />
      {zoom && <Lightbox src={zoom.src} alt={zoom.alt} onClose={() => setZoom(null)} />}
    </div>
  )
}
