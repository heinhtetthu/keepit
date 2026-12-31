import { tx } from '@/i18n'
import { Link } from 'react-router-dom'
import { AlertTriangle, Clock, FileWarning, Laptop } from 'lucide-react'
import { formatMoney, useAssetSummary, useCurrency, writeDateTime } from '@workspace/core'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

/** Asset overview. Charts are plain CSS bars: no chart library in the bundle. */
/** The server's age groups and how they read. */
const AGES = [['< 1 yr', tx('assets:under1Year')], ['1-3 yrs', tx('assets:years1To3')], ['3-5 yrs', tx('assets:years3To5')], ['5+ yrs', tx('assets:over5Years')], ['Unknown', tx('common:unknown')]]

export default function AssetDashboard() {
  const { data, isLoading } = useAssetSummary()
  const { data: cur } = useCurrency()
  if (isLoading || !data) return <div className="h-40 animate-pulse rounded-lg bg-gray-100" />
  const s = data.by_assignment_status
  const stats = [
    { label: tx('common:assets'), value: data.total, sub: tx('assets:assignedAssignedUnassignedFree', { Assigned: s.Assigned ?? 0, Unassigned: s.Unassigned ?? 0 }), icon: Laptop, to: '/assets' },
    { label: tx('assets:inRepair'), value: data.by_condition['In Repair'] ?? 0, sub: tx('assets:valueNeedRepairValue2WrittenOff', { value: data.by_condition['Repair Needed'] ?? 0, value2: data.by_condition['Written-Off'] ?? 0 }), icon: AlertTriangle, to: '/assets?condition=In+Repair' },
    { label: tx('assets:overdueBorrows'), value: data.overdue_borrows, sub: tx('assets:openBorrowsOutNow', { open_borrows: data.open_borrows }), icon: Clock, to: '/it-logs?tab=borrows', warn: data.overdue_borrows > 0 },
    { label: tx('assets:expiringIn60Days'), value: data.warranty_expiring_60d + data.documents_expiring_60d, sub: tx('assets:warrantyExpiring60dWarrantiesDocumentsExpiring', { warranty_expiring_60d: data.warranty_expiring_60d, documents_expiring_60d: data.documents_expiring_60d }), icon: FileWarning, to: '/assets?sort=warranty_end_date&order=asc' },
  ]
  const maxCost = Math.max(1, ...data.repair_costs_12m.map((m) => m.cost))
  return (
    <section className="space-y-4" aria-label={tx('assets:assetsOverview')}>
      <h2 className="text-lg font-semibold text-gray-900">{tx('common:assets')}</h2>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((c) => (
          <Link key={c.label} to={c.to}><Card className="card-hover h-full"><CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-gray-500">{c.label}<c.icon className={`h-4 w-4 ${c.warn ? 'text-red-500' : 'text-gray-400'}`} /></div>
            <p className={`mt-1 text-2xl font-semibold ${c.warn ? 'text-red-600' : 'text-gray-900'}`}>{c.value}</p>
            <p className="text-xs text-gray-500">{c.sub}</p>
          </CardContent></Card></Link>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Bars title={tx('assets:byType')} rows={data.by_type.map((t) => ({ label: t.name, value: t.count, to: `/assets?type=${encodeURIComponent(t.name)}` }))} />
        <Bars title={tx('common:byBusinessUnit')} rows={data.by_business_unit.map((t) => ({ label: t.name, value: t.count }))} />
        <Bars title={tx('assets:byAge')} rows={AGES.filter(([k]) => data.by_age[k]).map(([k, label]) => ({ label, value: data.by_age[k] }))} />
      </div>
      {data.repair_costs_12m.length > 0 && (
        <Card><CardHeader className="pb-2"><CardTitle className="text-sm">{tx('assets:repairSpendLast12Months')}</CardTitle></CardHeader><CardContent>
          <div className="flex h-36 items-end gap-1.5" role="list">
            {data.repair_costs_12m.map((m) => (
              <div key={m.month} role="listitem" className="group flex flex-1 flex-col items-center gap-1" title={tx('assets:monthnameAmountCountRepairs', { monthName: monthName(m.month, true), amount: formatMoney(m.cost, cur?.default_currency), count: m.count })}>
                <div className="w-full rounded-t bg-primary/70 group-hover:bg-primary" style={{ height: `${Math.max(4, (m.cost / maxCost) * 112)}px` }} />
                <span className="text-[10px] text-gray-500">{monthName(m.month)}</span>
              </div>
            ))}
          </div>
        </CardContent></Card>
      )}
    </section>
  )
}

function Bars({ title, rows }: { title: string; rows: { label: string; value: number; to?: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value))
  return (
    <Card><CardHeader className="pb-2"><CardTitle className="text-sm">{title}</CardTitle></CardHeader><CardContent className="space-y-1.5">
      {rows.length === 0 && <p className="text-sm text-gray-400">{tx('assets:noDataYet')}</p>}
      {rows.slice(0, 8).map((r) => {
        const bar = (
          <div className="flex items-center gap-2 text-xs">
            <span className="w-24 shrink-0 truncate text-gray-600">{r.label}</span>
            <span className="h-2 flex-1 overflow-hidden rounded bg-gray-100"><span className="block h-full rounded bg-primary/70" style={{ width: `${(r.value / max) * 100}%` }} /></span>
            <span className="w-8 text-right font-medium text-gray-800">{r.value}</span>
          </div>
        )
        return r.to ? <Link key={r.label} to={r.to} className="block hover:opacity-80">{bar}</Link> : <div key={r.label}>{bar}</div>
      })}
    </CardContent></Card>
  )
}

/** "2026-03" as "Mar", or "March 2026" when long. */
function monthName(ym: string, long = false) {
  const [y, mo] = ym.split('-').map(Number)
  return writeDateTime(new Date(y, (mo || 1) - 1, 1), long ? { month: 'long', year: 'numeric' } : { month: 'short' })
}
