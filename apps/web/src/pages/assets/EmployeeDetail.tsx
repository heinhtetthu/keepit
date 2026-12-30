import { useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, FileUp, Mail, MessageSquare, Pencil, Phone } from 'lucide-react'
import EmployeeFormDialog from '@/components/EmployeeFormDialog'
import { formatDate, useEmployeeOverview, type Borrow } from '@workspace/core'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import Avatar from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { pushRecent } from '@/store/recent'
import { ReturnDialog } from '@/components/assets/ActionDialogs'
import { AssignmentLog, BorrowLog } from '@/components/assets/AssetLogs'
import { HeldAssets, HeldSeats } from '@/components/assets/HeldItems'
import { EmptyState, Tabs, useCan } from '@/components/assets/shared'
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
  const { data, isLoading } = useEmployeeOverview(id)
  // Links can open a tab directly, e.g. /employees/12?tab=seats from a licence page.
  const [params, setParams] = useSearchParams()
  const asked = params.get('tab') as Tab | null
  const [tab, setTabState] = useState<Tab>(() => (asked && TABS.includes(asked) ? asked : can('asset.view') ? 'assets' : 'history'))
  const setTab = (t: Tab) => { setTabState(t); setParams((p) => { p.set('tab', t); return p }, { replace: true }) }
  useEffect(() => { if (asked && TABS.includes(asked) && asked !== tab) setTabState(asked) }, [asked]) // eslint-disable-line react-hooks/exhaustive-deps
  const [editing, setEditing] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [returning, setReturning] = useState<Borrow | null>(null)
  const talk = useDiscussionCount({ entity_type: 'employee', entity_id: id })
  useEffect(() => { if (data) pushRecent({ url: `/employees/${id}`, label: data.employee.name, sublabel: 'Employee', kind: 'page', icon: null }) }, [data, id])
  if (isLoading) return <p className="p-8 text-center text-sm text-gray-400">Loading…</p>
  if (!data) return <EmptyState title="Employee not found" />
  const e = data.employee
  const extra = e as { department?: string | null; country?: string | null }
  return (
    <div className="space-y-4">
      <button onClick={() => navigate(-1)} className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800"><ArrowLeft className="h-4 w-4" />Back</button>
      <Card><CardContent className="flex flex-wrap items-center gap-4 p-4">
        <Avatar name={e.name} size="lg" />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold tracking-tight text-gray-900">{e.name}</h1>
          <p className="text-sm text-gray-500">{[e.title, extra.department, (e.business_units ?? []).join(', ')].filter(Boolean).join(' · ') || '-'}</p>
          <div className="mt-1 flex flex-wrap gap-3 text-xs text-gray-500">
            {e.email && <a className="inline-flex items-center gap-1 hover:underline" href={`mailto:${e.email}`}><Mail className="h-3 w-3" />{e.email}</a>}
            {e.phone && <a className="inline-flex items-center gap-1 hover:underline" href={`tel:${e.phone}`}><Phone className="h-3 w-3" />{e.phone}</a>}
            {e.join_date && <span>Joined {formatDate(e.join_date)}</span>}
            {e.resignation_date && <span>Left {formatDate(e.resignation_date)}</span>}
            {(e.regions ?? []).length > 0 && <span>{(e.regions ?? []).join(', ')}</span>}
            {extra.country && <span>Country: {extra.country}</span>}
          </div>
        </div>
        {e.active ? <Badge variant="success">Active</Badge> : <Badge variant="secondary">Resigned</Badge>}
        {can('document.upload') && <Button variant="outline" size="sm" onClick={() => setUploading(true)}><FileUp className="h-4 w-4" />Upload</Button>}
        <Button variant="outline" size="sm" onClick={() => setTab('discussion')}><MessageSquare className="h-4 w-4" />Discuss</Button>
        {can('employee.manage') && <Button variant="outline" size="sm" onClick={() => setEditing(true)}><Pencil className="h-4 w-4" />Edit</Button>}
        {e.active && (can('asset.edit') || can('record.edit')) && <Button variant="outline" size="sm" onClick={() => navigate('/quick-actions?tab=offboard')}>Offboard…</Button>}
      </CardContent></Card>

      <Tabs value={tab} onChange={setTab} tabs={[
        ...(can('asset.view') ? [{ key: 'assets' as const, label: 'Assets', count: data.assets.length }, { key: 'past' as const, label: 'Assignment history', count: data.asset_history.length }, { key: 'borrows' as const, label: 'Borrows', count: data.borrows.length }] : []),
        ...(can('record.view') ? [{ key: 'seats' as const, label: 'License seats', count: data.seats.length }] : []),
        ...(can('document.view') ? [{ key: 'documents' as const, label: 'Documents' }] : []),
        { key: 'discussion' as const, label: 'Discussion', count: talk },
        { key: 'history' as const, label: 'History' },
      ]} />
      {tab === 'assets' && <HeldAssets assets={data.assets} history={data.asset_history} borrows={data.borrows} />}
      {tab === 'past' && <AssignmentLog rows={data.asset_history} by="employee" />}
      {tab === 'borrows' && <BorrowLog borrows={data.borrows} by="employee" canManage={can('itlog.manage')} onReturn={setReturning} />}
      {tab === 'seats' && <HeldSeats seats={data.seats} />}
      {tab === 'documents' && <LinkedDocuments link={{ entity_type: 'employee', entity_id: id }} label={e.name} />}
      {tab === 'discussion' && <Discussion item={{ entity_type: 'employee', entity_id: id }} />}
      {tab === 'history' && <EntityHistory entity="employee" id={id} />}
      {uploading && <UploadDialog link={{ entity_type: 'employee', entity_id: id }} linkLabel={e.name} onClose={() => setUploading(false)} onUploaded={() => setTab('documents')} />}
      {returning && <ReturnDialog borrow={returning} onClose={() => setReturning(null)} />}
      {editing && <EmployeeFormDialog employee={e} onClose={() => setEditing(false)} />}
    </div>
  )
}
