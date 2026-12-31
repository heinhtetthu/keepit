import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Boxes, ChevronLeft, ChevronRight, FileText, Laptop, MessagesSquare, Pause, PieChart, Play, RefreshCcw, UserMinus, Users } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SHOT, reducedMotion, useInView, useZoom } from './hooks'
import { BrowserBar } from './kit'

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
      { x: 52.9, y: 18.3, title: 'QR labels', text: 'Print a label that opens this page when someone scans it.' },
      { x: 91.6, y: 18.3, title: 'Hand over or take back', text: 'Reassign closes the previous holder’s period and starts a new one; Unassign takes the asset back. The history stays.' },
      { x: 85, y: 42, title: 'Specifications', text: 'Fields follow the asset type’s template: CPU, RAM, storage, screen.' },
      { x: 45.5, y: 58.6, title: 'Repairs, maintenance, borrows', text: 'An open repair marks the asset In repair until it is finished.' },
      { x: 80.7, y: 58.6, title: 'Every change, by whom', text: 'The History tab shows what changed, who changed it and when, and can restore an earlier version.' },
      { x: 60, y: 84, title: 'Every hand-over', text: 'Who had it, from when to when and for how long. Open a card for the details, or open them all.' },
    ] },
  { id: 'together', icon: MessagesSquare, title: 'Tasks and comments', headline: 'Say what needs doing, right where it needs doing', who: ['Everyone'], shot: 'discussion', label: 'Assets › Dell Latitude 3540 › Discussion',
    text: 'Comment on an asset, person, renewal or document, mention a colleague or a whole team, and hand out tasks. Everyone sees what to update, add or delete.',
    spots: [
      { x: 34, y: 72, title: 'Mention people and teams', text: 'Type @ and a name. They get a notification that opens this page.' },
      { x: 94, y: 65.4, title: 'Hand out a task', text: 'Pick what to do (update, add, delete or review), who does it and by when.' },
      { x: 66.4, y: 90, title: 'Tick it off', text: 'Anyone on the team can finish it. It stays under Completed, and the person who asked is told.' },
      { x: 27.5, y: 95.5, title: 'Reply to a comment', text: 'Answers stay together under the comment they belong to.' },
      { x: 9.5, y: 15, title: 'Your inbox', text: 'Every message that mentions you or your teams, and every task waiting for you, in one place.' },
      { x: 59.9, y: 18.3, title: 'Add the paperwork', text: 'Upload an invoice or warranty from here; it is linked for you.' },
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
export function Tour() {
  const onOpen = useZoom()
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
