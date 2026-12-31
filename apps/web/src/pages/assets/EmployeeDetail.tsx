import { tx } from '@/i18n'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, AtSign, FileUp, Mail, MessageSquare, Pencil, Phone } from 'lucide-react'
import EmployeeFormDialog from '@/components/EmployeeFormDialog'
import { ItemUnavailable } from '@/pages/NotFound'
import { formatDate, useEmployeeOverview, type Asset, type Borrow } from '@workspace/core'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import Avatar from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { pushRecent } from '@/store/recent'
import { ReturnDialog, UnassignDialog } from '@/components/assets/ActionDialogs'
import { AssignmentLog, BorrowLog } from '@/components/assets/AssetLogs'
import { HeldAssets, HeldSeats } from '@/components/assets/HeldItems'
import { Tabs, useCan } from '@/components/assets/shared'
import { LinkedDocuments, UploadDialog } from '@/components/documents/DocumentDialogs'
import Discussion, { useDiscussionCount } from '@/components/collab/Discussion'
import EntityHistory from '@/components/history/EntityHistory'

type Tab = 'assets' | 'past' | 'seats' | 'history' | 'borrows' | 'documents' | 'discussion'
const TABS: Tab[] = ['assets', 'past', 'seats', 'history', 'borrows', 'documents', 'discussion']

/** Employee 360: everything a person holds across assets and license seats. */
export default function EmployeeDetail() {
  const id = Number(useParams().id)
  const navigate = useNavigate()
  const can = useCan()
  const { data, isLoading, error, refetch } = useEmployeeOverview(id)
  // Links can open a tab directly, e.g. /employees/12?tab=seats from a licence page.
  const [params, setParams] = useSearchParams()
  const asked = params.get('tab') as Tab | null
  const [tab, setTabState] = useState<Tab>(() => (asked && TABS.includes(asked) ? asked : can('asset.view') ? 'assets' : 'history'))
  const setTab = (t: Tab) => { setTabState(t); setParams((p) => { p.set('tab', t); return p }, { replace: true }) }
  useEffect(() => { if (asked && TABS.includes(asked) && asked !== tab) setTabState(asked) }, [asked]) // eslint-disable-line react-hooks/exhaustive-deps
  const [editing, setEditing] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [returning, setReturning] = useState<Borrow | null>(null)
  const [freeing, setFreeing] = useState<Asset | null>(null)
  const talk = useDiscussionCount({ entity_type: 'employee', entity_id: id })
  useEffect(() => { if (data) pushRecent({ url: `/employees/${id}`, label: data.employee.name, sublabel: tx('common:employee'), kind: 'page', icon: null }) }, [data, id])
  if (isLoading) return <p className="p-8 text-center text-sm text-gray-400">{tx('common:loading')}</p>
  if (!data) return <ItemUnavailable error={error} onRetry={refetch} />
  const e = data.employee
  const extra = e as { department?: string | null; country?: string | null }
  const place = [...new Set([...(e.regions ?? []), extra.country].filter(Boolean))].join(', ')
  const facts = [e.join_date && tx('people:joinedDate', { date: formatDate(e.join_date) }), e.resignation_date && tx('people:leftDate', { date: formatDate(e.resignation_date) }), place].filter(Boolean)
  return (
    <div className="space-y-4">
      <button onClick={() => navigate(-1)} className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800"><ArrowLeft className="h-4 w-4" />{tx('common:back')}</button>
      <Card><CardContent className="flex flex-col gap-4 p-4 lg:flex-row lg:items-center">
        <div className="grid min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-3 sm:gap-x-4 sm:gap-y-1">
          <span className="sm:row-span-2"><Avatar name={e.name} size="lg" /></span>
          <div className="min-w-0">
            <div className="flex items-start justify-between gap-2 lg:justify-start lg:gap-3">
              <h1 className="min-w-0 break-words text-lg font-semibold leading-snug tracking-tight text-gray-900 sm:text-2xl">{e.name}</h1>
              <span className="mt-0.5 shrink-0 sm:mt-1.5">{e.active ? <Badge variant="success">{tx('people:active')}</Badge> : <Badge variant="secondary">{tx('people:resigned')}</Badge>}</span>
            </div>
            <p className="text-sm text-gray-500">{[e.title, extra.department, (e.business_units ?? []).join(', ')].filter(Boolean).join(' · ') || '-'}</p>
          </div>
          <div className="col-span-2 flex min-w-0 flex-col gap-1.5 text-[13px] text-gray-500 sm:col-span-1 sm:col-start-2 sm:flex-row sm:flex-wrap sm:gap-x-3 sm:gap-y-1 sm:text-xs">
            {e.email && <a className="inline-flex min-w-0 items-center gap-1.5 hover:underline" href={`mailto:${e.email}`} title={e.email}><Mail className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{e.email}</span></a>}
            {e.phone && <a className="inline-flex items-center gap-1.5 whitespace-nowrap hover:underline" href={`tel:${e.phone}`}><Phone className="h-3.5 w-3.5 shrink-0" />{e.phone}</a>}
            {facts.length > 0 && <span>{facts.join(' · ')}</span>}
            {data.shared_accounts.length > 0 && <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1.5"><AtSign className="h-3.5 w-3.5 shrink-0" />{tx('people:looksAfter')}{' '}{data.shared_accounts.map((a, i) => <span key={a.id}><Link className="text-primary hover:underline" to={`/employees/shared/${a.id}`} title={a.email}>{a.name}</Link>{i < data.shared_accounts.length - 1 && ','}</span>)}</span>}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          {can('document.upload') && <Button variant="outline" size="sm" onClick={() => setUploading(true)}><FileUp className="h-4 w-4" />{tx('common:upload')}</Button>}
          <Button variant="outline" size="sm" onClick={() => setTab('discussion')}><MessageSquare className="h-4 w-4" />{tx('common:discuss')}</Button>
          {can('employee.manage') && <Button variant="outline" size="sm" onClick={() => setEditing(true)}><Pencil className="h-4 w-4" />{tx('common:edit')}</Button>}
          {e.active && (can('asset.edit') || can('record.edit')) && <Button variant="outline" size="sm" onClick={() => navigate('/quick-actions?tab=offboard')}>{tx('people:offboard')}</Button>}
        </div>
      </CardContent></Card>

      <Tabs value={tab} onChange={setTab} tabs={[
        ...(can('asset.view') ? [{ key: 'assets' as const, label: tx('common:assets'), count: data.assets.length }, { key: 'past' as const, label: tx('common:assignmentHistory'), count: data.asset_history.length }, { key: 'borrows' as const, label: tx('common:borrows'), count: data.borrows.length }] : []),
        ...(can('record.view') ? [{ key: 'seats' as const, label: tx('people:licenseSeats'), count: data.seats.length }] : []),
        ...(can('document.view') ? [{ key: 'documents' as const, label: tx('common:documents') }] : []),
        { key: 'discussion' as const, label: tx('common:discussion'), count: talk },
        { key: 'history' as const, label: tx('common:history') },
      ]} />
      {tab === 'assets' && <HeldAssets assets={data.assets} history={data.asset_history} borrows={data.borrows} onUnassign={can('asset.edit') ? setFreeing : undefined} />}
      {tab === 'past' && <AssignmentLog rows={data.asset_history} by="employee" />}
      {tab === 'borrows' && <BorrowLog borrows={data.borrows} by="employee" canManage={can('itlog.manage')} onReturn={setReturning} />}
      {tab === 'seats' && <HeldSeats seats={data.seats} />}
      {tab === 'documents' && <LinkedDocuments link={{ entity_type: 'employee', entity_id: id }} label={e.name} />}
      {tab === 'discussion' && <Discussion item={{ entity_type: 'employee', entity_id: id }} />}
      {tab === 'history' && <EntityHistory entity="employee" id={id} />}
      {uploading && <UploadDialog link={{ entity_type: 'employee', entity_id: id }} linkLabel={e.name} onClose={() => setUploading(false)} onUploaded={() => setTab('documents')} />}
      {returning && <ReturnDialog borrow={returning} onClose={() => setReturning(null)} />}
      {freeing && <UnassignDialog asset={freeing} holder={e.name} onClose={() => setFreeing(null)} />}
      {editing && <EmployeeFormDialog employee={e} onClose={() => setEditing(false)} />}
    </div>
  )
}
