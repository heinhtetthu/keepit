import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Boxes, ChevronLeft, ChevronRight, FileText, Inbox, Laptop, MapPin, MessagesSquare, Pause, PieChart, Play, RefreshCcw, UserMinus, UserRound, Users } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SHOT, reducedMotion, useInView, useZoom } from './hooks'
import { ScreenCard } from './kit'

type Spot = { x: number; y: number; title: string; text: string }
type Stop = { id: string; icon: typeof Boxes; title: string; headline: string; text: string; who: string[]; shot: string; label: string; spots: Spot[] }

// Hotspot positions are percentages of the screenshot (all screens are 16:10).
const TOUR: Stop[] = [
  { id: 'dashboard', icon: PieChart, title: 'Dashboard', headline: 'What needs attention, the moment you sign in', who: ['IT', 'Managers'], shot: 'dashboard', label: 'Dashboard',
    text: 'One page answers “where are we?”: how many assets you have and who holds them, what is in repair, which borrows are late and which warranties are about to end.',
    spots: [
      { x: 55, y: 3.5, title: 'Search everything', text: 'Press ⌘K (Ctrl K) on any page to find assets, records, people and documents.' },
      { x: 41, y: 27, title: 'Everyday jobs, one click away', text: 'Create anything, assign assets, lend an item or upload a document right from the top.' },
      { x: 72, y: 47, title: 'Late borrows stand out', text: 'Overdue borrows turn red, next to items in repair and warranties ending in 60 days.' },
      { x: 58, y: 66, title: 'See the shape of it', text: 'Assets by type, business unit and age, so you know what to replace next.' },
      { x: 50, y: 90, title: 'Repair spend', text: 'What repairs cost each month over the last year.' },
    ] },
  { id: 'assets', icon: Laptop, title: 'Assets', headline: 'Every device, who holds it, and where it is', who: ['IT'], shot: 'assets', label: 'Assets',
    text: 'Laptops, phones, monitors and accessories in one list, with holder, status, location and warranty. Tabs split it the way you work.',
    spots: [
      { x: 52, y: 19.3, title: 'Ready-made tabs', text: 'In use, Available, Borrowed, Repair needed, In repair, Warranty ending, Replace soon and Written-off, with the reason.' },
      { x: 80, y: 25.3, title: 'Your own views', text: 'Filter by anything, even how often an asset was assigned or repaired, then save the view for next time.' },
      { x: 87, y: 12.6, title: 'Bring your list', text: 'Import a CSV file of the assets you already track.' },
      { x: 51, y: 36.7, title: 'Who has it', text: 'The holder and location of every asset, kept up to date as things change hands.' },
      { x: 21.2, y: 31.5, title: 'Many at once', text: 'Select rows to bulk edit location, condition or supplier, assign them or write them off.' },
    ] },
  { id: 'asset', icon: Boxes, title: 'Asset history', headline: 'One page tells an asset’s whole story', who: ['IT', 'Auditors'], shot: 'asset-detail', label: 'Assets › Dell Vostro 3520',
    text: 'Open any asset for its details and specifications, then every assignment, repair, maintenance check, borrow and document, with a full change history.',
    spots: [
      { x: 58.1, y: 16.2, title: 'QR labels', text: 'Print a label that opens this page when someone scans it.' },
      { x: 92.6, y: 16.2, title: 'Hand over or take back', text: 'Reassign closes the previous holder’s period and starts a new one; Unassign takes the asset back. The history stays.' },
      { x: 86, y: 38, title: 'Specifications', text: 'Fields follow the asset type’s template: CPU, RAM, storage, screen.' },
      { x: 40.9, y: 52.8, title: 'Repairs, maintenance, borrows', text: 'An open repair marks the asset In repair until it is finished.' },
      { x: 71.9, y: 52.8, title: 'Every change, by whom', text: 'The History tab shows what changed, who changed it and when, and can restore an earlier version.' },
      { x: 60, y: 84, title: 'Every hand-over', text: 'Who had it, from when to when and for how long. Open a card for the details, or open them all.' },
    ] },
  { id: 'places', icon: MapPin, title: 'Places', headline: 'Down to the right drawer', who: ['IT', 'Admin'], shot: 'lists', label: 'Settings › Lists',
    text: 'Describe where things are kept the way you would say it: an office, a cabinet inside it, a drawer inside that. Filter by any of them to see everything within.',
    spots: [
      { x: 44.4, y: 23, title: 'Your own lists', text: 'Locations, regions, asset types, brands, vendors and write-off reasons.' },
      { x: 72, y: 30.3, title: 'Add one or many', text: 'Type a place, or paste a whole list at once.' },
      { x: 62.8, y: 73.3, title: 'Places inside places', text: 'As many layers as you need. Regions work the same way: a country, then its cities.' },
      { x: 90, y: 57, title: 'Grow it any time', text: 'Add inside a place, rename it or move it. The assets kept there follow.' },
    ] },
  { id: 'together', icon: MessagesSquare, title: 'Tasks and comments', headline: 'Say what needs doing, right where it needs doing', who: ['Everyone'], shot: 'discussion', label: 'Assets › Dell Vostro 3520 › Discussion',
    text: 'Comment on an asset, person, renewal or document, mention a colleague or a whole team, and hand out tasks. Everyone sees what to update, add or delete.',
    spots: [
      { x: 40.5, y: 65.1, title: 'Mention people and teams', text: 'Type @ and a name. They get a notification that opens this page.' },
      { x: 94.6, y: 58.8, title: 'Hand out a task', text: 'Pick what to do (update, add, delete or review), who does it and by when.' },
      { x: 65.2, y: 80.5, title: 'Tick it off', text: 'Anyone on the team can finish it. It stays under Completed, and the person who asked is told.' },
      { x: 24, y: 85.9, title: 'Reply to a comment', text: 'Answers stay together under the comment they belong to.' },
      { x: 64.4, y: 16.2, title: 'Add the paperwork', text: 'Upload an invoice or warranty from here; it is linked for you.' },
    ] },
  { id: 'inbox', icon: Inbox, title: 'Inbox', headline: 'Everything waiting for you, in one place', who: ['Everyone'], shot: 'inbox', label: 'Inbox',
    text: 'Messages that mention you or one of your teams sit next to the tasks you need to do, so nothing gets lost between chats and emails.',
    spots: [
      { x: 38, y: 44, title: 'Who needs you', text: 'Each message names the item it is about. Opening it takes you there and marks it read.' },
      { x: 80, y: 44, title: 'What to do, by when', text: 'Your tasks and your teams’ tasks, with the due date. Late ones stand out in red.' },
      { x: 94.6, y: 12.7, title: 'Ask someone else', text: 'Give a person or a team a task from here too.' },
      { x: 67.4, y: 19.3, title: 'What got done', text: 'Finished tasks stay listed, so you can always look back.' },
    ] },
  { id: 'renewals', icon: RefreshCcw, title: 'Renewals', headline: 'What renews next, and what renews by itself', who: ['IT', 'Finance'], shot: 'renewals', label: 'Renewals & Reminders',
    text: 'Licenses, subscriptions and domains on one timeline, grouped into overdue, this week and this month, with each one’s cost and next reminder.',
    spots: [
      { x: 30, y: 22.5, title: 'Nothing slips by', text: 'Overdue, due this week and due in 30 days, counted at the top.' },
      { x: 89, y: 22.5, title: 'Auto-renewals marked', text: 'Items that renew by themselves are counted apart, so nobody chases them.' },
      { x: 81, y: 44.3, title: 'Timeline or table', text: 'Look a week, a month or a quarter ahead, as a timeline or a table.' },
      { x: 75, y: 54.3, title: 'Reminder status', text: 'See when the next Telegram reminder goes out, or that none are left.' },
      { x: 91.5, y: 54.3, title: 'Renew in one click', text: 'Record the new date; the history keeps every term.' },
    ] },
  { id: 'people', icon: Users, title: 'People', headline: 'Everyone who can hold an asset', who: ['IT', 'HR'], shot: 'employees', label: 'Employees',
    text: 'One directory feeds every picker in Keepit. Open a person to see everything they hold. Shared accounts such as hr@ sit next to it, for licenses that belong to no one person.',
    spots: [
      { x: 77.2, y: 12.7, title: 'Shared accounts and units', text: 'Switch to shared accounts such as hr@, business units or departments.' },
      { x: 31.6, y: 19.3, title: 'Active and resigned', text: 'People who left stay on record, with what they returned.' },
      { x: 29.1, y: 36.7, title: 'Open a person', text: 'Their assets, borrows, license seats and documents on one page.' },
      { x: 48.3, y: 36.7, title: 'Several units', text: 'A person can belong to more than one business unit.' },
      { x: 84.5, y: 25.3, title: 'Import people', text: 'Bring your staff list from a CSV or Excel file.' },
    ] },
  { id: 'person', icon: UserRound, title: 'One person', headline: 'See what someone holds before they leave', who: ['IT', 'HR'], shot: 'employee-detail', label: 'Employees › Fatima Ahmed',
    text: 'Open anyone to see their devices, borrows, license seats, documents and everything they had before, with what it all cost.',
    spots: [
      { x: 52, y: 54.1, title: 'Take one thing back', text: 'Unassign returns a single asset; the history keeps who had it and when.' },
      { x: 33, y: 29.9, title: 'What they had before', text: 'Every asset the person held in the past, from when to when.' },
      { x: 51.1, y: 29.9, title: 'License seats', text: 'The software seats in their name, ready to pass on.' },
      { x: 93.7, y: 20.1, title: 'Someone is leaving?', text: 'Offboard returns everything, closes borrows and releases seats in one step.' },
      { x: 73.2, y: 20.1, title: 'Add the paperwork', text: 'Upload a hand-over form or contract; it is linked to the person for you.' },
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
      { x: 83.5, y: 46.8, title: 'Cost and warranty', text: 'Every row with its holder, status, purchase date, cost and warranty end.' },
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
        <figure key={item.id} className="self-start animate-page-in">
          <ScreenCard>
          <div className="relative cursor-zoom-in" onClick={() => onOpen(SHOT(item.shot), `${item.title} in Keepit`)} title="Click to see it full size">
            <img src={SHOT(item.shot)} alt={`${item.title} in Keepit`} loading="lazy" decoding="async" className="block aspect-[16/10] w-full rounded-t-[15px] object-cover object-top" />
            {item.spots.map((s, i) => <Hotspot key={s.title} spot={s} n={i + 1} active={i === spot} onPick={() => take(() => setSpot(i))} />)}
          </div>
          <figcaption className="border-t px-4 py-2.5 text-xs text-gray-500">{item.label}</figcaption>
          </ScreenCard>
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
