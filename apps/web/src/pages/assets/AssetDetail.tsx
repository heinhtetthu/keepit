import { bookValue, lifecycleStage } from '@/lib/lifecycle'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, FileUp, MessageSquare, Pencil, QrCode, UserMinus } from 'lucide-react'
import { errorMessage, formatDate, formatMoney, specLabel, daysUntil, dropFrom, dropInside, useAsset, useAssetMutation, type Borrow, type Maintenance, type Repair } from '@workspace/core'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import RowMenu from '@/components/ui/menu'
import { toast } from '@/components/ui/toaster'
import { pushRecent } from '@/store/recent'
import AssetFormDialog from '@/components/assets/AssetFormDialog'
import QrDialog from '@/components/assets/QrDialog'
import { AssignDialog, BorrowDialog, MaintenanceDialog, RepairDialog, ReturnDialog, UnassignDialog, WriteOffDialog } from '@/components/assets/ActionDialogs'
import { AssignmentLog, BorrowLog, MaintenanceLog, RepairLog } from '@/components/assets/AssetLogs'
import { AssignmentBadge, ConditionBadge, EmptyState, Tabs, useCan, useConfirm } from '@/components/assets/shared'
import { LinkedDocuments, UploadDialog } from '@/components/documents/DocumentDialogs'
import Discussion, { useDiscussionCount } from '@/components/collab/Discussion'
import EntityHistory from '@/components/history/EntityHistory'

const TABS = ['assignments', 'repairs', 'maintenance', 'borrows', 'documents', 'discussion', 'activity'] as const
type Tab = typeof TABS[number]

export default function AssetDetail() {
  const id = Number(useParams().id)
  const navigate = useNavigate()
  const can = useCan()
  const { data: a, isLoading, error } = useAsset(id)
  // Links can open a tab directly, e.g. /assets/12?tab=discussion from the bell.
  const [params, setParams] = useSearchParams()
  const tab = TABS.find((t) => t === params.get('tab')) ?? 'assignments'
  const setTab = (t: Tab) => setParams((p) => { p.set('tab', t); return p }, { replace: true })
  const talk = useDiscussionCount({ entity_type: 'asset', entity_id: id })
  const [dialog, setDialog] = useState<null | 'edit' | 'assign' | 'unassign' | 'repair' | 'maintenance' | 'borrow' | 'qr' | 'upload' | 'writeoff'>(null)
  const [repair, setRepair] = useState<Repair | null>(null)
  const [maint, setMaint] = useState<Maintenance | null>(null)
  const [returning, setReturning] = useState<Borrow | null>(null)
  const { confirm, dialog: confirmDialog } = useConfirm()
  const setCondition = useAssetMutation((api, condition_status: 'Operational' | 'Repair Needed') => api.assets.update(id, { condition_status }), [{ key: ['asset', id], update: (old, condition_status) => ({ ...old, condition_status, write_off_reason: null, write_off_note: null, written_off_on: null }) }])
  const markCondition = (c: 'Operational' | 'Repair Needed') => setCondition.mutate(c, { onSuccess: () => toast.success(c !== 'Operational' ? 'Marked as repair needed' : a?.condition_status === 'Written-Off' ? 'Back in use' : 'Marked as working'), onError: (e) => toast.error(errorMessage(e)) })
  const remove = useAssetMutation((api, _: void) => api.assets.remove(id), dropFrom(() => id, 'assets'))
  const restore = useAssetMutation((api, _: void) => api.assets.restore(id), [{ key: ['asset', id], update: (old) => ({ ...old, deleted_at: null }) }])
  const delRepair = useAssetMutation((api, rid: number) => api.assets.deleteRepair(id, rid), [{ key: ['asset', id], update: (old, rid) => dropInside(old, 'repairs', rid) }])
  const delMaint = useAssetMutation((api, mid: number) => api.assets.deleteMaintenance(id, mid), [{ key: ['asset', id], update: (old, mid) => dropInside(old, 'maintenance', mid) }])
  const delAssignment = useAssetMutation((api, aid: number) => api.assets.deleteAssignment(id, aid), [{ key: ['asset', id], update: (old, aid) => dropInside(old, 'assignments', aid) }])

  useEffect(() => {
    if (a) pushRecent({ url: `/assets/${a.id}`, label: a.display_name, sublabel: a.asset_type, kind: 'page', icon: null })
  }, [a])

  if (isLoading) return <p className="p-8 text-center text-sm text-gray-400">Loading…</p>
  if (error || !a) return <EmptyState title="Asset not found"><Link className="text-primary hover:underline" to="/assets">Back to assets</Link></EmptyState>

  const deleted = !!a.deleted_at
  const writtenOff = a.condition_status === 'Written-Off'
  const warrantyLeft = daysUntil(a.warranty_end_date)
  const specs = Object.entries(a.specs ?? {}).filter(([, v]) => v)
  const openBorrow = a.borrows.find((b) => !b.returned_date)

  return (
    <div className="space-y-4">
      <button onClick={() => navigate(-1)} className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800"><ArrowLeft className="h-4 w-4" />Back</button>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-gray-900">{[a.brand, a.model].filter(Boolean).join(' ') || a.asset_type}</h1>
          <p className="text-sm text-gray-500">{a.other_type_name || a.asset_type}{a.serial_number && ` · ${a.serial_number}`}</p>
          <div className="mt-2 flex flex-wrap gap-1.5"><AssignmentBadge status={a.assignment_status} /><ConditionBadge status={a.condition_status} reason={a.write_off_reason} />{deleted && <span className="text-xs text-red-600">In trash</span>}</div>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setDialog('qr')}><QrCode className="h-4 w-4" />QR</Button>
          {!deleted && can('document.upload') && <Button variant="outline" size="sm" onClick={() => setDialog('upload')}><FileUp className="h-4 w-4" />Upload</Button>}
          {!deleted && <Button variant="outline" size="sm" onClick={() => setTab('discussion')}><MessageSquare className="h-4 w-4" />Discuss</Button>}
          {deleted ? can('asset.delete') && <Button size="sm" onClick={() => restore.mutate(undefined, { onSuccess: () => toast.success('Restored'), onError: (e) => toast.error(errorMessage(e)) })}>Restore</Button> : <>
            {can('asset.edit') && <Button variant="outline" size="sm" onClick={() => setDialog('edit')}><Pencil className="h-4 w-4" />Edit</Button>}
            {can('asset.edit') && a.employee && a.assignment_status !== 'Borrowed' && <Button variant="outline" size="sm" className="text-red-600 hover:bg-red-50" onClick={() => setDialog('unassign')}><UserMinus className="h-4 w-4 max-sm:hidden" />Unassign</Button>}
            {can('asset.edit') && !writtenOff && a.assignment_status !== 'Borrowed' && <Button size="sm" onClick={() => setDialog('assign')}>{a.employee ? 'Reassign' : 'Assign'}</Button>}
            <RowMenu items={[
              { label: 'Log repair', onSelect: () => { setRepair(null); setDialog('repair') }, hidden: !can('itlog.manage') },
              { label: 'Log maintenance', onSelect: () => { setMaint(null); setDialog('maintenance') }, hidden: !can('itlog.manage') },
              { label: 'Lend (borrow)', onSelect: () => setDialog('borrow'), hidden: !can('itlog.manage') || a.assignment_status !== 'Unassigned' || a.condition_status !== 'Operational' },
              { label: 'Mark repair needed', onSelect: () => markCondition('Repair Needed'), hidden: !can('asset.edit') || a.condition_status !== 'Operational' },
              { label: 'Mark as working', onSelect: () => markCondition('Operational'), hidden: !can('asset.edit') || a.condition_status !== 'Repair Needed' },
              { label: 'Return borrowed item', onSelect: () => openBorrow && setReturning(openBorrow), hidden: !can('itlog.manage') || !openBorrow },
              { label: 'Bring back into use', onSelect: () => markCondition('Operational'), hidden: !can('asset.edit') || !writtenOff },
              { label: writtenOff ? 'Write-off reason' : 'Write off', divider: true, hidden: !can('asset.edit'), onSelect: () => setDialog('writeoff') },
              { label: 'Move to trash', danger: true, hidden: !can('asset.delete'), onSelect: () => confirm('Delete asset', 'Move this asset to trash? You can restore it later.', () => remove.mutateAsync(undefined).then(() => navigate('/assets')), 'Delete') },
            ]} />
          </>}
        </div>
      </div>

      {writtenOff && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm">
          <div className="min-w-0 flex-1 max-sm:basis-full">
            <p className="font-medium text-red-700">Written off{a.written_off_on && ` on ${formatDate(a.written_off_on)}`}{a.write_off_reason && `: ${a.write_off_reason}`}</p>
            {(a.write_off_note || !a.write_off_reason) && <p className="mt-0.5 whitespace-pre-wrap break-words text-gray-600">{a.write_off_note || 'No reason was recorded.'}</p>}
          </div>
          {can('asset.edit') && !deleted && <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => setDialog('writeoff')}>{a.write_off_reason ? 'Change' : 'Add a reason'}</Button>
            <Button size="sm" variant="outline" onClick={() => markCondition('Operational')}>Bring back into use</Button>
          </div>}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <Card className="md:col-span-2"><CardContent className="grid grid-cols-2 gap-x-6 gap-y-3 p-4 text-sm sm:grid-cols-3">
          <Info label="Holder">{a.employee ? <Link className="text-primary hover:underline" to={`/employees/${a.employee.id}`}>{a.employee.name}</Link> : '-'}</Info>
          <Info label="Replacement due">{a.replacement_due
            ? <span className={lifecycleStage(a).tone}>{formatDate(a.replacement_due)} · {lifecycleStage(a).label}</span>
            : <span className="text-gray-400" title="Set a useful life for this asset type in Settings > Lists">Not set</span>}</Info>
          <Info label="Book value">{bookValue(a) != null ? `${bookValue(a)!.toLocaleString(undefined, { maximumFractionDigits: 2 })}${a.currency ? ` ${a.currency}` : ''}` : '-'}</Info>
          <Info label="Location">{a.assignment_status === 'Assigned' ? <span className="text-gray-500">With {a.employee?.name ?? 'the holder'}</span>
            : a.assignment_status === 'Borrowed' ? <span className="text-gray-500">With {a.borrower_name ?? 'the borrower'}
              {openBorrow?.kind === 'loaner' && <> (loaner{openBorrow.covers_asset_name ? <> while <Link className="hover:underline" to={`/assets/${openBorrow.covers_asset_id}`}>{openBorrow.covers_asset_name}</Link> is in repair</> : ''})</>}</span>
            : a.location || '-'}</Info>
          <Info label="Supplier">{a.supplier || '-'}</Info>
          <Info label="Purchased">{formatDate(a.purchase_date)}</Info>
          <Info label="Cost">{formatMoney(a.purchase_cost, a.currency)}</Info>
          <Info label="Warranty"><span className={warrantyLeft !== null && warrantyLeft >= 0 && warrantyLeft <= 30 ? 'font-medium text-amber-700' : ''}>{formatDate(a.warranty_end_date)}{warrantyLeft !== null && warrantyLeft >= 0 && ` (${warrantyLeft}d)`}{warrantyLeft !== null && warrantyLeft < 0 && ' (expired)'}</span></Info>
          {a.notes && <div className="col-span-full"><Info label="Notes"><span className="whitespace-pre-wrap">{a.notes}</span></Info></div>}
        </CardContent></Card>
        <Card><CardContent className="p-4 text-sm">
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-gray-400">Specifications</p>
          {specs.length ? <dl className="space-y-1.5">{specs.map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt className="text-gray-500">{specLabel(k)}</dt><dd className="text-right text-gray-900">{v}</dd></div>)}</dl> : <p className="text-gray-400">None recorded</p>}
        </CardContent></Card>
      </div>

      <Tabs value={tab} onChange={setTab} tabs={[
        { key: 'assignments', label: 'Assignments', count: a.assignments.length }, { key: 'repairs', label: 'Repairs', count: a.repairs.length },
        { key: 'maintenance', label: 'Maintenance', count: a.maintenance.length }, { key: 'borrows', label: 'Borrows', count: a.borrows.length },
        ...(can('document.view') ? [{ key: 'documents' as const, label: 'Documents' }] : []),
        ...(deleted ? [] : [{ key: 'discussion' as const, label: 'Discussion', count: talk }]),
        { key: 'activity' as const, label: 'History' },
      ]} />

      {tab === 'assignments' && (
        <AssignmentLog rows={a.assignments} by="asset" onDelete={can('asset.edit')
          ? (h) => confirm('Delete history entry', 'Remove this past assignment from the history?', () => delAssignment.mutateAsync(h.id), 'Delete') : undefined} />
      )}
      {tab === 'repairs' && (
        <RepairLog repairs={a.repairs} canManage={can('itlog.manage') && !deleted}
          onAdd={() => { setRepair(null); setDialog('repair') }} onEdit={(r) => { setRepair(r); setDialog('repair') }}
          onDelete={(r) => confirm('Delete repair', 'Delete this repair entry?', () => delRepair.mutateAsync(r.id), 'Delete')} />
      )}
      {tab === 'maintenance' && (
        <MaintenanceLog entries={a.maintenance} canManage={can('itlog.manage') && !deleted}
          onAdd={() => { setMaint(null); setDialog('maintenance') }} onEdit={(m) => { setMaint(m); setDialog('maintenance') }}
          onDelete={(m) => confirm('Delete maintenance', 'Delete this maintenance entry?', () => delMaint.mutateAsync(m.id), 'Delete')} />
      )}
      {tab === 'borrows' && (
        <BorrowLog borrows={a.borrows} canManage={can('itlog.manage') && !deleted} canLend={a.assignment_status === 'Unassigned' && !writtenOff}
          onLend={() => setDialog('borrow')} onReturn={setReturning} />
      )}
      {tab === 'documents' && <LinkedDocuments link={{ entity_type: 'asset', entity_id: a.id }} label={a.display_name} />}
      {tab === 'discussion' && !deleted && <Discussion item={{ entity_type: 'asset', entity_id: a.id }} />}
      {tab === 'activity' && <EntityHistory entity="asset" id={a.id} />}

      {dialog === 'edit' && <AssetFormDialog asset={a} onClose={() => setDialog(null)} />}
      {dialog === 'writeoff' && <WriteOffDialog ids={[a.id]} asset={a} onClose={() => setDialog(null)} />}
      {dialog === 'assign' && <AssignDialog asset={a} onClose={() => setDialog(null)} />}
      {dialog === 'unassign' && <UnassignDialog asset={a} holder={a.employee?.name} onClose={() => setDialog(null)} />}
      {dialog === 'repair' && <RepairDialog asset={a} repair={repair ?? undefined} onClose={() => setDialog(null)} />}
      {dialog === 'maintenance' && <MaintenanceDialog asset={a} entry={maint ?? undefined} onClose={() => setDialog(null)} />}
      {dialog === 'borrow' && <BorrowDialog asset={a} onClose={() => setDialog(null)} />}
      {returning && <ReturnDialog borrow={returning} onClose={() => setReturning(null)} />}
      {dialog === 'upload' && <UploadDialog link={{ entity_type: 'asset', entity_id: a.id }} linkLabel={a.display_name} onClose={() => setDialog(null)} onUploaded={() => setTab('documents')} />}
      {dialog === 'qr' && <QrDialog id={a.id} label={a.display_name} onClose={() => setDialog(null)} />}
      {confirmDialog}
    </div>
  )
}

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><p className="text-xs text-gray-500">{label}</p><div className="text-gray-900">{children}</div></div>
}
