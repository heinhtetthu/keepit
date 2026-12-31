import Rich from '@/i18n/Rich'
import { tx, shown, shownInline } from '@/i18n'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight, CalendarCheck, CalendarClock, CheckCircle2, CircleAlert, CircleDashed, ClipboardCheck, Clock, Cpu, Handshake, History,
  Laptop, Mail, MonitorCog, Pencil, Plus, ShieldCheck, Store, Trash2, Undo2, UserRound, Wallet, Wrench,
} from 'lucide-react'
import { daysUntil, formatDate, formatMoney, todayISO, type Assignment, type Borrow, type Maintenance, type Repair } from '@workspace/core'
import { Button } from '@/components/ui/button'
import RowMenu from '@/components/ui/menu'
import Avatar from '@/components/ui/avatar'
import { EmptyState } from './shared'
import { Entry, Fact, Facts, Logged, Missing, Notes, Pill, Segmented, Summary, Timeline, byDateDesc, daysBetween, lengthOf, totals, type Tone } from './LogKit'

/* Assignment, repair, maintenance and borrow histories on asset and employee pages:
   every field of each entry, newest first, with a short summary on top. */

// ---------------------------------------------------------------- assignments

type Held = Assignment & { asset_name?: string }

/** Who held an asset (`by="asset"`), or what a person held (`by="employee"`). */
export function AssignmentLog({ rows: given, by, onDelete }: { rows: Held[]; by: 'asset' | 'employee'; onDelete?: (a: Held) => void }) {
  const today = todayISO()
  const rows = byDateDesc(given, (a) => `${a.assigned_from}#${String(a.id).padStart(9, '0')}`)
  if (!rows.length) return by === 'asset'
    ? <EmptyState icon={<History className="h-6 w-6" />} title={tx('logs:neverAssigned')}>{tx('logs:whenSomeoneGetsThisAssetThe')}</EmptyState>
    : <EmptyState icon={<History className="h-6 w-6" />} title={tx('logs:noAssignmentHistory')}>{tx('logs:assetsThisPersonGetsAndGives')}</EmptyState>
  const length = (a: Held) => daysBetween(a.assigned_from, a.assigned_to || today)
  const now = rows.filter((a) => !a.assigned_to)
  const longest = rows.reduce((x, a) => (length(a) > length(x) ? a : x), rows[0])
  const name = (a: Held) => (by === 'asset' ? a.employee_name : a.asset_name || tx('common:asset'))
  const link = (a: Held) => (by === 'asset' ? (a.employee_id ? `/employees/${a.employee_id}` : null) : `/assets/${a.asset_id}`)
  return (
    <div className="space-y-4 animate-page-in">
      <Summary items={by === 'asset' ? [
        { label: tx('logs:heldNowBy'), value: <span className="text-base">{now[0]?.employee_name ?? tx('common:nobody')}</span>, hint: now[0] ? tx('common:forLengthOf', { lengthOf: lengthOf(length(now[0])) }) : undefined },
        { label: tx('logs:handOvers'), value: rows.length, hint: tx('logs:countDifferentHolders', { count: new Set(rows.map((a) => a.employee_id ?? a.employee_name)).size }) },
        { label: tx('logs:longestWith'), value: <span className="text-base">{longest.employee_name}</span>, hint: lengthOf(length(longest)) },
        { label: tx('logs:firstAssigned'), value: <span className="text-base">{formatDate(rows.at(-1)!.assigned_from)}</span> },
      ] : [
        { label: tx('common:holdsNow'), value: now.length, hint: now.length ? tx('logs:oldestSinceDate', { date: formatDate(now.at(-1)!.assigned_from) }) : undefined },
        { label: tx('logs:givenBack'), value: rows.length - now.length },
        { label: tx('logs:heldLongest'), value: <span className="text-base">{name(longest)}</span>, hint: lengthOf(length(longest)) },
        { label: tx('logs:firstAsset'), value: <span className="text-base">{formatDate(rows.at(-1)!.assigned_from)}</span> },
      ]} />
      <Timeline title={tx('common:assignmentHistory')} count={rows.length}>
        {rows.map((a, i) => {
          const to = link(a)
          return (
            <Entry key={a.id} open={i === 0} label={name(a)}
              dot={by === 'asset' ? <UserRound className={a.assigned_to ? 'text-gray-400' : 'text-blue-600'} /> : <Laptop className={a.assigned_to ? 'text-gray-400' : 'text-blue-600'} />}
              leading={by === 'asset' ? <Avatar name={a.employee_name} size="sm" /> : undefined}
              title={to ? <Link className="hover:text-primary hover:underline" to={to}>{name(a)}</Link> : name(a)}
              sub={a.assigned_to ? tx('common:dateToDate2LengthOf', { date: formatDate(a.assigned_from), date2: formatDate(a.assigned_to), lengthOf: lengthOf(length(a)) }) : tx('common:dateToNowLengthOf', { date: formatDate(a.assigned_from), lengthOf: lengthOf(length(a)) })}
              pills={a.assigned_to ? <Pill tone="gray" icon={<Undo2 />}>{by === 'asset' ? tx('logs:pastHolder') : tx('logs:givenBack')}</Pill> : <Pill tone="blue" icon={<CheckCircle2 />}>{by === 'asset' ? tx('common:hasItNow') : tx('logs:holdsItNow')}</Pill>}
              actions={onDelete && a.assigned_to && <RowMenu label={tx('logs:assignmentActions')} items={[{ label: tx('common:deleteHistoryEntry'), icon: <Trash2 />, danger: true, onSelect: () => onDelete(a) }]} />}>
              <Facts>
                <Fact icon={<CalendarCheck />} label={tx('logs:from')}>{formatDate(a.assigned_from)}</Fact>
                <Fact icon={<CalendarClock />} label={tx('common:until')}>{a.assigned_to ? formatDate(a.assigned_to) : tx('logs:stillHoldingIt')}</Fact>
                <Fact icon={<Clock />} label={tx('logs:length')}>{tx('common:countDays', { count: length(a) })}</Fact>
              </Facts>
              <Notes text={a.remark} />
              <Logged at={a.created_at} />
            </Entry>
          )
        })}
      </Timeline>
    </div>
  )
}

// ---------------------------------------------------------------- repairs

export function RepairLog({ repairs, canManage, onAdd, onEdit, onDelete }: {
  repairs: Repair[]; canManage: boolean; onAdd: () => void; onEdit: (r: Repair) => void; onDelete: (r: Repair) => void
}) {
  const [filter, setFilter] = useState<'all' | 'open' | 'done'>('all')
  const open = repairs.filter((r) => r.status !== 'Complete')
  const rows = byDateDesc(repairs, (r) => r.repair_date).filter((r) => filter === 'all' || (filter === 'open' ? r.status !== 'Complete' : r.status === 'Complete'))
  const add = canManage && <Button size="sm" variant="outline" onClick={onAdd}><Plus className="mr-1 h-4 w-4" />{tx('common:logRepair')}</Button>
  if (!repairs.length) return <EmptyState icon={<Wrench className="h-6 w-6" />} title={tx('logs:noRepairs')}>{add || tx('logs:nothingHasBeenSentForRepair')}</EmptyState>
  const latest = byDateDesc(repairs, (r) => r.repair_date)[0]
  return (
    <div className="space-y-4 animate-page-in">
      <Summary items={[
        { label: tx('common:repairs'), value: repairs.length },
        { label: tx('logs:openNow'), value: open.length, hint: open.length ? tx('logs:sinceDate', { date: formatDate(byDateDesc(open, (r) => r.repair_date).at(-1)!.repair_date) }) : tx('logs:noneInProgress') },
        { label: tx('logs:spentOnRepairs'), value: <span className="text-base">{totals(repairs)}</span> },
        { label: tx('logs:lastRepair'), value: <span className="text-base">{formatDate(latest.repair_date)}</span>, hint: latest.vendor || undefined },
      ]} />
      <Timeline title={tx('logs:repairHistory')} count={rows.length} action={<>
        <Segmented value={filter} onChange={setFilter} options={[['all', tx('common:all')], ['open', tx('logs:inProgressCount', { count: open.length })], ['done', 'Complete']]} />
        {add}
      </>}>
        {rows.length === 0 && <li className="py-6 text-center text-sm text-gray-400">{tx('logs:noRepairsMatch')}</li>}
        {rows.map((r, i) => {
          const done = r.status === 'Complete'
          const free = r.cost == null || Number(r.cost) === 0
          const cost = free ? (r.warranty ? tx('logs:noChargeWarranty') : tx('logs:noCharge')) : formatMoney(r.cost, r.currency)
          return (
            <Entry key={r.id} open={i === 0 || !done} label={tx('logs:repairOfDate', { date: formatDate(r.repair_date) })}
              dot={done ? <CheckCircle2 className="text-green-600" /> : <Wrench className="text-amber-600" />}
              eyebrow={`${formatDate(r.repair_date)}${done ? '' : ` ${tx('logs:pluralSoFar', { plural: tx('common:countDays', { count: daysBetween(r.repair_date, todayISO()) }) })}`}`}
              title={<span className="whitespace-pre-wrap">{r.issue}</span>}
              sub={[r.vendor, cost].filter(Boolean).join(' · ')}
              pills={<Pill tone={done ? 'green' : 'amber'} icon={done ? <CheckCircle2 /> : <Clock />}>{done ? tx('logs:complete') : tx('common:inProgress')}</Pill>}
              actions={canManage && <RowMenu label={tx('logs:repairActions')} items={[
                { label: tx('common:edit'), icon: <Pencil />, onSelect: () => onEdit(r) },
                { label: tx('common:delete'), icon: <Trash2 />, danger: true, onSelect: () => onDelete(r) },
              ]} />}>
              <Facts>
                <Fact icon={<Store />} label={tx('logs:repairedBy')}>{r.vendor || <Missing />}</Fact>
                <Fact icon={<ShieldCheck />} label={tx('common:warranty')}>{r.warranty || <Missing>{tx('logs:notCovered')}</Missing>}</Fact>
                <Fact icon={<Wallet />} label={tx('common:cost')}><span className={free ? 'text-gray-500' : 'font-medium tabular-nums'}>{cost}</span></Fact>
              </Facts>
              <Notes text={r.notes} />
              {r.open_loaners?.length > 0 && (
                <p className="mt-3 rounded-lg bg-violet-50 px-3 py-2 text-xs text-violet-800">
                  {tx('logs:loanerStillOutValue', { value: r.open_loaners.map((l) => tx('logs:itemWithPerson', { item: l.item_name, person: l.borrower_name })).join(', ') })}
                </p>
              )}
              <Logged at={r.created_at} />
            </Entry>
          )
        })}
      </Timeline>
    </div>
  )
}

// ---------------------------------------------------------------- maintenance

const OK = new Set(['Good', 'Done', 'Not Applicable', 'Repaired'])
const componentTone = (s: string): Tone => (s === 'Not Applicable' ? 'gray' : OK.has(s) ? 'green' : /replace|bad|broken|fail|damag|not done/i.test(s) ? 'red' : 'amber')
const bodyTone = (s: string): Tone => (s === 'Good' || s === 'Repaired' ? 'green' : s === 'Fair' ? 'amber' : s === 'Needs Repair' ? 'red' : 'gray')

export function MaintenanceLog({ entries, canManage, onAdd, onEdit, onDelete }: {
  entries: Maintenance[]; canManage: boolean; onAdd: () => void; onEdit: (m: Maintenance) => void; onDelete: (m: Maintenance) => void
}) {
  const add = canManage && <Button size="sm" variant="outline" onClick={onAdd}><Plus className="mr-1 h-4 w-4" />{tx('common:logMaintenance')}</Button>
  if (!entries.length) return <EmptyState icon={<ClipboardCheck className="h-6 w-6" />} title={tx('logs:noMaintenanceLogged')}>{add || tx('logs:noChecksHaveBeenRecorded')}</EmptyState>
  const rows = byDateDesc(entries, (m) => m.maintenance_date)
  const issues = (m: Maintenance) => (m.components ?? []).filter((c) => !OK.has(c.status))
  const last = rows[0]
  const since = daysBetween(last.maintenance_date, todayISO())
  return (
    <div className="space-y-4 animate-page-in">
      <Summary items={[
        { label: tx('logs:checks'), value: entries.length },
        { label: tx('logs:lastCheck'), value: <span className="text-base">{formatDate(last.maintenance_date)}</span>, hint: since === 0 ? tx('common:today') : tx('logs:pluralAgo', { plural: tx('common:countDays', { count: since }) }) },
        { label: tx('logs:bodyNow'), value: <span className="text-base">{shown(last.body_condition)}</span> },
        { label: tx('logs:openFindings'), value: issues(last).length, hint: issues(last).length ? tx('logs:onTheLastCheck') : tx('logs:allChecksPassedLastTime') },
      ]} />
      <Timeline title={tx('common:maintenanceChecks')} count={rows.length} action={add}>
        {rows.map((m, i) => <MaintenanceEntry key={m.id} m={m} first={i === 0} issues={issues(m)} canManage={canManage} onEdit={onEdit} onDelete={onDelete} />)}
      </Timeline>
    </div>
  )
}

function MaintenanceEntry({ m, first, issues, canManage, onEdit, onDelete }: {
  m: Maintenance; first: boolean; issues: NonNullable<Maintenance['components']>; canManage: boolean; onEdit: (m: Maintenance) => void; onDelete: (m: Maintenance) => void
}) {
  const [showAll, setShowAll] = useState(false)
  const comps = m.components ?? []
  const visible = showAll ? comps : comps.filter((c) => !OK.has(c.status))
  const passed = comps.length - issues.length
  return (
    <Entry open={first} label={tx('logs:checkOfDate', { date: formatDate(m.maintenance_date) })}
      dot={issues.length ? <CircleAlert className="text-amber-600" /> : <ClipboardCheck className="text-green-600" />}
      eyebrow={tx('logs:maintenanceCheck')} title={formatDate(m.maintenance_date)}
      sub={[tx('logs:bodyBodyCondition', { body_condition: shownInline(m.body_condition) }), comps.length ? tx('logs:passedOfCountChecksFine', { passed, count: comps.length }) : null].filter(Boolean).join(' · ')}
      pills={<Pill tone={issues.length ? 'amber' : 'green'} icon={issues.length ? <CircleAlert /> : <CheckCircle2 />}>{issues.length ? tx('logs:countFindings', { count: issues.length }) : tx('logs:allChecksPassed')}</Pill>}
      actions={canManage && <RowMenu label={tx('logs:maintenanceActions')} items={[
        { label: tx('common:edit'), icon: <Pencil />, onSelect: () => onEdit(m) },
        { label: tx('common:delete'), icon: <Trash2 />, danger: true, onSelect: () => onDelete(m) },
      ]} />}>
      <Facts>
        <Fact icon={<MonitorCog />} label={tx('logs:assetStatus')}>{m.asset_status || <Missing />}</Fact>
        <Fact icon={<Cpu />} label={tx('common:operatingSystem')}>{m.operating_system || <Missing />}</Fact>
        <Fact icon={<ShieldCheck />} label={tx('common:bodyCondition')}><Pill tone={bodyTone(m.body_condition)}>{shown(m.body_condition)}</Pill></Fact>
      </Facts>
      {comps.length > 0 && (
        <div className="mt-3">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-gray-500">{tx('logs:checklistPassedOfCountFine', { passed, count: comps.length })}</p>
            {issues.length < comps.length && (
              <button type="button" onClick={() => setShowAll((v) => !v)} className="text-xs font-medium text-primary hover:underline">
                {showAll ? tx('logs:showFindingsOnly') : tx('logs:showAllCount', { count: comps.length })}
              </button>
            )}
          </div>
          {visible.length === 0 ? (
            <p className="rounded-lg border border-dashed px-3 py-2 text-xs text-gray-500">{tx('logs:everyComponentAndTaskWasFine')}</p>
          ) : (
            <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {visible.map((c) => (
                <li key={c.component} className="flex items-start justify-between gap-2 rounded-lg border px-3 py-1.5 text-sm">
                  <span className="min-w-0">
                    <span className="text-gray-800">{c.component}</span>
                    {c.notes && <span className="block break-words text-xs text-gray-500">{c.notes}</span>}
                  </span>
                  <Pill tone={componentTone(c.status)}>{shown(c.status)}</Pill>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <Notes text={m.notes} />
      <Logged at={m.created_at} />
    </Entry>
  )
}

// ---------------------------------------------------------------- borrows

/** Times an asset was lent (`by="asset"`), or what a person borrowed (`by="employee"`). */
export function BorrowLog({ borrows, by = 'asset', canManage, canLend = false, onLend, onReturn }: {
  borrows: Borrow[]; by?: 'asset' | 'employee'; canManage: boolean; canLend?: boolean; onLend?: () => void; onReturn: (b: Borrow) => void
}) {
  const lend = canManage && canLend && onLend && <Button size="sm" variant="outline" onClick={onLend}><Plus className="mr-1 h-4 w-4" />{tx('logs:lend')}</Button>
  if (!borrows.length) return by === 'asset'
    ? <EmptyState icon={<Handshake className="h-6 w-6" />} title={tx('logs:neverBorrowed')}>{lend || tx('logs:thisAssetHasNotBeenLent')}</EmptyState>
    : <EmptyState icon={<Handshake className="h-6 w-6" />} title={tx('logs:neverBorrowedAnything')}>{tx('logs:itemsLentToThisPersonShow')}</EmptyState>
  const rows = byDateDesc(borrows, (b) => b.borrowed_date)
  const out = borrows.filter((b) => !b.returned_date)
  const returned = borrows.filter((b) => b.returned_date)
  const avg = returned.length ? Math.round(returned.reduce((n, b) => n + daysBetween(b.borrowed_date, b.returned_date!), 0) / returned.length) : null
  const late = returned.filter((b) => b.expected_return_date && b.returned_date! > b.expected_return_date).length
  const overdue = out.filter((b) => b.overdue).length
  return (
    <div className="space-y-4 animate-page-in">
      <Summary items={[
        { label: by === 'asset' ? tx('common:timesLent') : tx('logs:timesBorrowed'), value: borrows.length, hint: tx('logs:countAsARepairLoaner', { count: borrows.filter((b) => b.kind === 'loaner').length }) },
        by === 'asset'
          ? { label: tx('logs:outNow'), value: <span className="text-base">{out[0] ? out[0].borrower_name : tx('logs:inStock')}</span>, hint: out[0] ? tx('logs:sinceDate', { date: formatDate(out[0].borrowed_date) }) : undefined }
          : { label: tx('logs:hasNow'), value: out.length, hint: overdue ? tx('logs:overdueOverdue', { overdue }) : undefined },
        { label: tx('logs:usualLoan'), value: avg == null ? '-' : tx('common:countDays', { count: avg }), hint: tx('logs:averageOfReturnedLoans') },
        { label: tx('logs:returnedLate'), value: late, hint: tx('logs:ofCountReturned', { count: returned.length }) },
      ]} />
      <Timeline title={tx('logs:borrowHistory')} count={rows.length} action={lend}>
        {rows.map((b, i) => <BorrowEntry key={b.id} b={b} by={by} first={i === 0} canManage={canManage} onReturn={onReturn} />)}
      </Timeline>
    </div>
  )
}

function BorrowEntry({ b, by, first, canManage, onReturn }: { b: Borrow; by: 'asset' | 'employee'; first: boolean; canManage: boolean; onReturn: (b: Borrow) => void }) {
  const open = !b.returned_date
  const dueIn = open ? daysUntil(b.expected_return_date) : null
  const lateBy = b.returned_date && b.expected_return_date && b.returned_date > b.expected_return_date ? daysBetween(b.expected_return_date, b.returned_date) : 0
  const length = daysBetween(b.borrowed_date, b.returned_date || todayISO())
  const status = open
    ? b.overdue ? <Pill tone="red" icon={<CircleAlert />}>{dueIn != null ? tx('logs:overdueByPlural', { plural: tx('common:countDays', { count: -dueIn }) }) : tx('common:overdue')}</Pill>
      : <Pill tone="violet" icon={<CircleDashed />}>{dueIn != null ? dueIn === 0 ? tx('logs:outDueToday') : tx('logs:outDueInPlural', { plural: tx('common:countDays', { count: dueIn }) }) : dueIn === 0 ? tx('logs:out') : tx('logs:out')}</Pill>
    : lateBy ? <Pill tone="amber" icon={<Undo2 />}>{tx('logs:returnedPluralLate', { plural: tx('common:countDays', { count: lateBy }) })}</Pill>
      : <Pill tone="green" icon={<Undo2 />}>{tx('logs:returned')}</Pill>
  const name = by === 'asset' ? b.borrower_name : b.item_name
  const to = by === 'asset' ? (b.employee_id ? `/employees/${b.employee_id}?tab=borrows` : null) : (b.asset_id ? `/assets/${b.asset_id}?tab=borrows` : null)
  return (
    <Entry open={first || open} label={name}
      dot={open ? <Handshake className={b.overdue ? 'text-red-600' : 'text-violet-600'} /> : <Undo2 className="text-green-600" />}
      leading={by === 'asset' ? <Avatar name={b.borrower_name} size="sm" /> : undefined}
      title={to ? <Link className="hover:text-primary hover:underline" to={to}>{name}</Link> : name}
      sub={<>{b.returned_date ? tx('logs:byDateToDate2', { by: by === 'employee' ? [b.asset_type, b.serial_number].filter(Boolean).map((x) => `${x} · `).join('') : '', date: formatDate(b.borrowed_date), date2: formatDate(b.returned_date) }) : tx('logs:byDateToNow', { by: by === 'employee' ? [b.asset_type, b.serial_number].filter(Boolean).map((x) => `${x} · `).join('') : '', date: formatDate(b.borrowed_date) })}</>}
      pills={<>{b.kind === 'loaner' && <Pill tone="blue">{tx('logs:repairLoaner')}</Pill>}{status}</>}
      actions={open && canManage && <Button size="xs" variant="outline" onClick={() => onReturn(b)}><Undo2 className="h-3.5 w-3.5" />{tx('logs:return')}</Button>}>
      <div className="flex flex-wrap items-center gap-2 rounded-lg bg-gray-50 px-3 py-2 text-sm">
        <span><span className="text-xs text-gray-500">{tx('common:borrowed')}{' '}</span>{formatDate(b.borrowed_date)}</span>
        <ArrowRight className="h-3.5 w-3.5 text-gray-400" />
        {open
          ? <span><span className="text-xs text-gray-500">{tx('common:due')}{' '}</span>{b.expected_return_date ? formatDate(b.expected_return_date) : <Missing>{tx('logs:noDateSet')}</Missing>}</span>
          : <span><span className="text-xs text-gray-500">{tx('logs:returned')}{' '}</span>{formatDate(b.returned_date)}</span>}
        <span className="ml-auto text-xs text-gray-500"><CalendarClock className="mr-1 inline h-3.5 w-3.5" />{open ? tx('logs:pluralSoFar2', { plural: tx('common:countDays', { count: length }) }) : tx('common:countDays', { count: length })}</span>
      </div>
      {!open && b.expected_return_date && <p className="mt-2 text-xs text-gray-500">{tx('logs:wasDueDate', { date: formatDate(b.expected_return_date) })}</p>}
      {by === 'asset' && b.borrower_email && <a href={`mailto:${b.borrower_email}`} className="mt-2 inline-flex items-center gap-1 text-xs text-gray-500 hover:underline"><Mail className="h-3 w-3" />{b.borrower_email}</a>}
      {b.kind === 'loaner' && b.covers_asset_name && (
        <p className="mt-2 text-xs text-gray-600">
          <Rich k="logs:lentWhileInRepair" v={{ asset: b.covers_asset_name }} c={{ a: b.covers_asset_id ? <Link className="font-medium text-primary hover:underline" to={`/assets/${b.covers_asset_id}`} /> : <span /> }} />
        </p>
      )}
      <Notes text={b.notes} />
      <Logged at={b.created_at} />
    </Entry>
  )
}
