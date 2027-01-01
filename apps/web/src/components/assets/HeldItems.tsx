import { tx } from '@/i18n'
import { Link } from 'react-router-dom'
import { Boxes, CalendarCheck, Cpu, KeyRound, Laptop, MapPin, ShieldCheck, Tag, UserMinus, Wallet } from 'lucide-react'
import { daysUntil, formatDate, formatMoney, specLabel, todayISO, type Asset, type Assignment, type Borrow, type Seat } from '@workspace/core'
import { Button } from '@/components/ui/button'
import { ConditionBadge, EmptyState } from './shared'
import { Fact, Facts, GridCard, Missing, Notes, Pill, Summary, Timeline, daysBetween, lengthOf, totals } from './LogKit'

const IconTile = ({ children }: { children: React.ReactNode }) => <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary [&_svg]:h-4 [&_svg]:w-4">{children}</span>

/** What someone holds right now: one card per asset, with the specs and dates inside. */
export function HeldAssets({ assets, history, borrows, onUnassign }: {
  assets: Asset[]; history: Assignment[]; borrows: Borrow[]
  /** Left out for people who cannot change assets. */
  onUnassign?: (asset: Asset) => void
}) {
  if (!assets.length) return <EmptyState icon={<Laptop className="h-6 w-6" />} title={tx('assets:holdsNoAssets')}>{tx('assets:assetsAssignedToThisPersonShow')}</EmptyState>
  const ending = assets.filter((a) => { const n = daysUntil(a.warranty_end_date); return n !== null && n >= 0 && n <= 60 }).length
  const out = borrows.filter((b) => !b.returned_date).length
  return (
    <div className="animate-page-in space-y-4">
      <Summary items={[
        { label: tx('common:holdsNow'), value: assets.length, hint: tx('assets:countTypes', { count: new Set(assets.map((a) => a.asset_type)).size }) },
        { label: tx('assets:totalPurchaseCost'), value: <span className="text-base">{totals(assets.map((a) => ({ cost: a.purchase_cost, currency: a.currency })))}</span>, hint: tx('assets:ofTheAssetsHeldNow') },
        { label: tx('assets:warrantyEnding'), value: ending, hint: tx('assets:inTheNext60Days') },
        { label: tx('assets:alsoBorrowed'), value: out, hint: out ? tx('assets:seeBorrows') : undefined },
      ]} />
      <Timeline grid title={tx('assets:assignedAssets')} count={assets.length}>
        {assets.map((a) => {
          const since = history.find((h) => h.asset_id === a.id && !h.assigned_to)?.assigned_from
          const left = daysUntil(a.warranty_end_date)
          const specs = Object.entries(a.specs ?? {}).filter(([, v]) => v)
          // On phones it sits under the name, where there is room for the word.
          const unassign = (className: string) => onUnassign && a.assignment_status !== 'Borrowed' && (
            <Button variant="outline" size="xs" className={`text-red-600 hover:bg-red-50 ${className}`} aria-label={tx('assets:unassignDisplayName', { display_name: a.display_name })} onClick={() => onUnassign(a)}><UserMinus className="h-3.5 w-3.5" />{tx('common:unassign')}</Button>
          )
          return (
            <GridCard key={a.id} label={a.display_name} leading={<IconTile><Laptop /></IconTile>}
              title={<Link className="hover:text-primary hover:underline" to={`/assets/${a.id}`}>{a.display_name}</Link>}
              sub={[a.other_type_name || a.asset_type, a.serial_number, since && tx('common:forLengthOf', { lengthOf: lengthOf(daysBetween(since, todayISO())) })].filter(Boolean).join(' · ')}
              pills={<><ConditionBadge status={a.condition_status} />{unassign('sm:hidden')}</>}
              actions={unassign('max-sm:hidden')}>
              <Facts className="sm:grid-cols-2">
                <Fact icon={<CalendarCheck />} label={tx('assets:hasHadItSince')}>{since ? formatDate(since) : <Missing />}</Fact>
                <Fact icon={<ShieldCheck />} label={tx('common:warranty')}>{a.warranty_end_date ? <span className={left !== null && left < 0 ? 'text-red-600' : left !== null && left <= 60 ? 'font-medium text-amber-700' : ''}>{left !== null && left < 0 ? tx('assets:dateEnded', { date: formatDate(a.warranty_end_date) }) : formatDate(a.warranty_end_date)}</span> : <Missing />}</Fact>
                <Fact icon={<Tag />} label={tx('assets:serialNumber')}>{a.serial_number || <Missing />}</Fact>
                <Fact icon={<Wallet />} label={tx('common:cost')}>{a.purchase_cost ? formatMoney(a.purchase_cost, a.currency) : <Missing />}</Fact>
                {a.location && <Fact icon={<MapPin />} label={tx('common:location')}>{a.location}</Fact>}
              </Facts>
              {specs.length > 0 && (
                <div className="mt-3 rounded-lg bg-gray-50 px-3 py-2">
                  <p className="mb-1 flex items-center gap-1.5 text-xs font-medium text-gray-500"><Cpu className="h-3.5 w-3.5" />{tx('assets:specifications')}</p>
                  <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">{specs.map(([k, v]) => <div key={k} className="flex justify-between gap-2"><dt className="text-gray-500">{specLabel(k)}</dt><dd className="text-right text-gray-900">{v}</dd></div>)}</dl>
                </div>
              )}
              <Notes text={a.notes} />
            </GridCard>
          )
        })}
      </Timeline>
    </div>
  )
}

/** Licence seats someone holds, grouped by record type. */
export function HeldSeats({ seats, empty = tx('assets:licencesAssignedToThisPersonShow') }: { seats: Seat[]; empty?: string }) {
  if (!seats.length) return <EmptyState icon={<KeyRound className="h-6 w-6" />} title={tx('assets:holdsNoLicenseSeats')}>{empty}</EmptyState>
  const types = [...new Set(seats.map((s) => s.record_type_name))]
  return (
    <div className="animate-page-in space-y-6">
      {types.map((t) => {
        const rows = seats.filter((s) => s.record_type_name === t)
        return (
          <Timeline key={t} grid title={`${t} (${rows.length})`} count={rows.length}>
            {rows.map((s) => (
              <GridCard key={s.record_id} label={s.name} leading={<IconTile><KeyRound /></IconTile>}
                title={<Link className="hover:text-primary hover:underline" to={`/records/${s.record_type_slug}/${s.record_id}`}>{s.product || s.name}</Link>}
                sub={s.since ? tx('assets:sinceDateLengthOf', { date: formatDate(s.since), lengthOf: lengthOf(daysBetween(s.since, todayISO())) }) : tx('assets:startDateNotRecorded')}
                pills={<Pill tone="blue">{tx('common:hasItNow')}</Pill>}>
                <Facts className="sm:grid-cols-2">
                  <Fact icon={<Boxes />} label={tx('common:record')}>{s.name}</Fact>
                  <Fact icon={<CalendarCheck />} label={tx('assets:since')}>{s.since ? formatDate(s.since) : <Missing />}</Fact>
                </Facts>
              </GridCard>
            ))}
          </Timeline>
        )
      })}
    </div>
  )
}
