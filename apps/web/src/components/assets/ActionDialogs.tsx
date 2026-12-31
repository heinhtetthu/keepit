import CurrencyInput from '@/components/CurrencyInput'
import { isRepairVendor } from '@/lib/vendors'
import { useMemo, useState } from 'react'
import {
  BODY_CONDITIONS, REPAIR_STATUSES, TASK_STATUSES, BODY_CONDITIONS as STATUSES, errorMessage, maintenanceChecklist,
  formatDate, todayISO, useAsset, useAssetMutation, useAssets, useCurrency, useReference, useRepairLog, patchRows, type Asset, type Borrow, type Maintenance, type Repair,
} from '@workspace/core'
import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import Combobox from '@/components/ui/combobox'
import { toast } from '@/components/ui/toaster'
import { EmployeePicker, Field, inputCls } from './shared'
import ListPicker, { useList } from '@/components/ListPicker'
import ITLogItemPicker, { type LendItem } from './ITLogItemPicker'
import { cn } from '@/lib/utils'

const done = (msg: string, close: () => void) => ({ onSuccess: () => { toast.success(msg); close() }, onError: (e: unknown) => toast.error(errorMessage(e)) })

export function AssignDialog({ asset, onClose }: { asset: Asset; onClose: () => void }) {
  const [employeeId, setEmployeeId] = useState<number | null>(null)
  const [date, setDate] = useState(todayISO())
  const [remark, setRemark] = useState('')
  const m = useAssetMutation((a, _: void) => a.assets.assign(asset.id, { employee_id: employeeId, effective_date: date, remark: remark || undefined }))
  return (
    <Modal title={asset.employee ? 'Reassign asset' : 'Assign asset'} subtitle={asset.display_name} onClose={onClose} footer={<>
      <Button variant="outline" onClick={onClose}>Cancel</Button>
      <Button disabled={!employeeId || m.isPending} loading={m.isPending} onClick={() => m.mutate(undefined, done(asset.employee ? 'Asset reassigned' : 'Asset assigned', onClose))}>{asset.employee ? 'Reassign' : 'Assign'}</Button>
    </>}>
      <div className="space-y-3">
        {asset.employee && <p className="text-sm text-gray-600">Currently held by <b>{asset.employee.name}</b>.</p>}
        <Field label="New holder"><EmployeePicker value={employeeId} onChange={setEmployeeId} /></Field>
        <Field label="Effective date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Remark"><Input value={remark} onChange={(e) => setRemark(e.target.value)} placeholder="Optional" /></Field>
      </div>
    </Modal>
  )
}

/** Take an asset back from its holder. */
export function UnassignDialog({ asset, holder, onClose }: { asset: Pick<Asset, 'id' | 'display_name'>; holder?: string; onClose: () => void }) {
  const [date, setDate] = useState(todayISO())
  const [location, setLocation] = useState<string | null>(null)
  const m = useAssetMutation((a, _: void) => a.assets.assign(asset.id, { employee_id: null, effective_date: date, location: location || undefined }))
  return (
    <Modal title="Unassign asset" subtitle={asset.display_name} onClose={onClose} footer={<>
      <Button variant="outline" onClick={onClose}>Cancel</Button>
      <Button variant="destructive" loading={m.isPending} disabled={!date || m.isPending} onClick={() => m.mutate(undefined, done('Asset unassigned', onClose))}>Unassign</Button>
    </>}>
      <div className="space-y-3">
        <p className="text-sm text-gray-600"><b className="text-gray-900">{holder ?? 'The holder'}</b> no longer has this asset. It becomes available for someone else, and the assignment history is kept.</p>
        <Field label="Returned on"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Where is it kept now?"><ListPicker kind="location" noun="location" value={location} onChange={(v) => setLocation(v ?? null)} placeholder="Optional" /></Field>
      </div>
    </Modal>
  )
}

/** Why an asset is written off: the usual reasons to click, or a searchable list when there are many. */
export function ReasonPicker({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  const reasons = useList('write_off_reason')
  if (!reasons.length || reasons.length > 14) return <ListPicker kind="write_off_reason" noun="reason" value={value} onChange={onChange} />
  const shown = value && !reasons.some((r) => r.name === value) ? [value, ...reasons.map((r) => r.name)] : reasons.map((r) => r.name)
  return (
    <div role="radiogroup" aria-label="Reason" className="flex flex-wrap gap-1.5">
      {shown.map((r) => (
        <button key={r} type="button" role="radio" aria-checked={value === r} onClick={() => onChange(r)}
          className={cn('press rounded-full border px-3 py-1.5 text-sm transition-colors', value === r ? 'border-primary bg-primary-soft font-medium text-primary' : 'bg-white text-gray-700 hover:bg-gray-50')}>{r}</button>
      ))}
    </div>
  )
}

/** Write assets off, saying why. For one that is written off already it changes the reason. */
export function WriteOffDialog({ ids, asset, onClose, onDone }: { ids: number[]; asset?: Asset; onClose: () => void; onDone?: () => void }) {
  const editing = asset?.condition_status === 'Written-Off'
  const [reason, setReason] = useState<string | null>(asset?.write_off_reason ?? null)
  const [note, setNote] = useState(asset?.write_off_note ?? '')
  const [on, setOn] = useState(asset?.written_off_on ?? (editing ? '' : todayISO()))
  const body = { write_off_reason: reason, write_off_note: note.trim() || null, written_off_on: on || null }
  const gone = { ...body, condition_status: 'Written-Off' as const, assignment_status: 'Unassigned' as const, employee: null, employee_id: null }
  const m = useAssetMutation<void, unknown>((a) => (editing ? a.assets.update(asset.id, body) : ids.length === 1 ? a.assets.retire(ids[0], body) : a.assets.bulkRetire({ ids, ...body })), [
    { key: ['assets'], update: (old) => patchRows(old, ids, (r) => ({ ...r, ...gone })) },
    ...ids.map((id) => ({ key: ['asset', id], update: (old: any) => (old ? { ...old, ...gone } : old) })),
  ])
  const many = ids.length > 1
  return (
    <Modal title={editing ? 'Why was it written off?' : many ? `Write off ${ids.length} assets` : 'Write off asset'} subtitle={asset?.display_name} onClose={onClose} footer={<>
      <Button variant="outline" onClick={onClose}>Cancel</Button>
      <Button variant={editing ? 'default' : 'destructive'} disabled={!reason || m.isPending} loading={m.isPending}
        onClick={() => m.mutate(undefined, done(editing ? 'Reason saved' : many ? 'Assets written off' : 'Asset written off', () => { onDone?.(); onClose() }))}>{editing ? 'Save' : 'Write off'}</Button>
    </>}>
      <div className="space-y-4">
        {!editing && <p className="text-sm text-gray-600">{many ? 'They leave' : 'It leaves'} the asset list and {many ? 'their holders no longer have them' : 'its holder no longer has it'}. The history is kept, and you can bring {many ? 'them' : 'it'} back into use later.</p>}
        <div className="space-y-1.5"><p className="text-xs font-medium text-gray-600">What happened?<span className="text-red-500"> *</span></p><ReasonPicker value={reason} onChange={setReason} /></div>
        <Field label="Written off on"><Input type="date" value={on} max={todayISO()} onChange={(e) => setOn(e.target.value)} /></Field>
        <Field label="Note"><Input value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} placeholder="Optional, such as who it was given to" /></Field>
      </div>
    </Modal>
  )
}

export function RepairDialog({ asset, repair, onClose }: { asset: Pick<Asset, 'id' | 'display_name'>; repair?: Repair; onClose: () => void }) {
  const { data: ref } = useReference()
  const { data: cur } = useCurrency()
  const repairVendors = (ref?.vendor ?? []).filter(isRepairVendor)
  const [f, setF] = useState({
    repair_date: repair?.repair_date ?? todayISO(), issue: repair?.issue ?? '', status: repair?.status ?? 'In Progress',
    cost: repair?.cost ?? '', currency: (repair?.currency ?? null) as string | null, vendor: repair?.vendor ?? '', warranty: repair?.warranty ?? '', notes: repair?.notes ?? '',
  })
  const m = useAssetMutation((a, _: void) => {
    const body = { ...f, cost: f.cost || null, currency: f.currency || (f.cost ? cur?.default_currency : null), vendor: f.vendor || null,
      warranty: f.warranty || null, notes: f.notes || null, status: f.status as Repair['status'] }
    return repair ? a.assets.updateRepair(asset.id, repair.id, body) : a.assets.addRepair(asset.id, body)
  })
  return (
    <Modal title={repair ? 'Edit repair' : 'Log repair'} subtitle={asset.display_name} onClose={onClose} footer={<>
      <Button variant="outline" onClick={onClose}>Cancel</Button>
      <Button disabled={!f.issue.trim() || m.isPending} loading={m.isPending} onClick={() => m.mutate(undefined, {
        onSuccess: (saved) => {
          toast.success(repair ? 'Repair updated' : 'Repair logged')
          // A loaner was lent while this device was away: remind to collect it now the repair is done.
          for (const l of (saved as Repair & { open_loaners?: { item_name: string; borrower_name: string }[] }).open_loaners ?? []) {
            toast.info(`Repair done: collect the loaner ${l.item_name} from ${l.borrower_name} (IT Logs > Borrows > Return).`)
          }
          onClose()
        },
        onError: (e: unknown) => toast.error(errorMessage(e)),
      })}>Save</Button>
    </>}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Date" required><Input type="date" value={f.repair_date} onChange={(e) => setF({ ...f, repair_date: e.target.value })} /></Field>
        <Field label="Status"><Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as Repair['status'] })}>{REPAIR_STATUSES.map((s) => <option key={s}>{s}</option>)}</Select></Field>
        <Field label="Issue / work done" required className="sm:col-span-2"><textarea className={`${inputCls} h-20`} value={f.issue} onChange={(e) => setF({ ...f, issue: e.target.value })} /></Field>
        <Field label="Repair shop" hint={repairVendors.length ? undefined : 'No vendor is tagged Repair shop or Service center yet (Settings > Lists).'}>
          <ListPicker kind="vendor" noun="repair shop" value={f.vendor} onChange={(v) => setF({ ...f, vendor: v ?? '' })} placeholder="Repair shop"
            filter={isRepairVendor} newMeta={{ roles: ['repair_shop'] }} />
        </Field>
        <Field label="Cost"><div className="flex gap-2"><Input type="number" min="0" step="0.01" value={f.cost ?? ''} onChange={(e) => setF({ ...f, cost: e.target.value })} /><CurrencyInput value={f.currency} onChange={(v) => setF({ ...f, currency: v })} /></div></Field>
        <Field label="Repair warranty"><Input value={f.warranty ?? ''} onChange={(e) => setF({ ...f, warranty: e.target.value })} placeholder="e.g. 30 days" /></Field>
        <Field label="Notes"><Input value={f.notes ?? ''} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      </div>
      <p className="mt-3 text-xs text-gray-500">An in-progress repair marks the asset <b>In Repair</b>; completing every repair returns it to Operational.</p>
    </Modal>
  )
}

export function MaintenanceDialog({ asset, entry, onClose }: { asset: Pick<Asset, 'id' | 'display_name' | 'asset_type'>; entry?: Maintenance; onClose: () => void }) {
  const list = maintenanceChecklist(asset.asset_type)
  const initial = entry?.components ?? [...list.hardware.map((c) => ({ component: c, status: 'Good' })), ...list.software.map((c) => ({ component: c, status: 'Done' }))]
  const [f, setF] = useState({
    maintenance_date: entry?.maintenance_date ?? todayISO(), operating_system: entry?.operating_system ?? '',
    body_condition: entry?.body_condition ?? 'Good', asset_status: entry?.asset_status ?? 'Operational', notes: entry?.notes ?? '',
  })
  const [components, setComponents] = useState(initial)
  const m = useAssetMutation((a, _: void) => {
    const body = { ...f, operating_system: f.operating_system || null, notes: f.notes || null, components, body_condition: f.body_condition as Maintenance['body_condition'] }
    return entry ? a.assets.updateMaintenance(asset.id, entry.id, body) : a.assets.addMaintenance(asset.id, body)
  })
  const isTask = (c: string) => list.software.includes(c)
  return (
    <Modal size="lg" title={entry ? 'Edit maintenance' : 'Log maintenance'} subtitle={asset.display_name} onClose={onClose} footer={<>
      <Button variant="outline" onClick={onClose}>Cancel</Button>
      <Button loading={m.isPending} onClick={() => m.mutate(undefined, done('Maintenance saved', onClose))}>Save</Button>
    </>}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field label="Date" required><Input type="date" value={f.maintenance_date} onChange={(e) => setF({ ...f, maintenance_date: e.target.value })} /></Field>
        <Field label="Operating system"><ListPicker kind="spec:os" noun="operating system" value={f.operating_system} onChange={(v) => setF({ ...f, operating_system: v ?? '' })} /></Field>
        <Field label="Body condition"><Select value={f.body_condition} onChange={(e) => setF({ ...f, body_condition: e.target.value as typeof f.body_condition })}>{BODY_CONDITIONS.map((o) => <option key={o}>{o}</option>)}</Select></Field>
      </div>
      {components.length > 0 && (
        <div className="mt-4 divide-y rounded-lg border">
          {components.map((c, i) => (
            <div key={c.component} className="flex items-center gap-3 px-3 py-1.5">
              <span className="flex-1 text-sm text-gray-700">{c.component}</span>
              <Select className="h-8 w-40" value={c.status} onChange={(e) => setComponents(components.map((x, j) => j === i ? { ...x, status: e.target.value } : x))}>
                {(isTask(c.component) ? TASK_STATUSES : STATUSES).map((s) => <option key={s}>{s}</option>)}
              </Select>
            </div>
          ))}
        </div>
      )}
      <Field label="Notes" className="mt-3"><textarea className={`${inputCls} h-16`} value={f.notes ?? ''} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
    </Modal>
  )
}

/** Lend an item (create) or fix any detail of an existing borrow entry (edit). */
export function BorrowDialog({ asset, borrow, onClose }: { asset?: Pick<Asset, 'id' | 'display_name'>; borrow?: Borrow; onClose: () => void }) {
  const editing = !!borrow
  const [item, setItem] = useState<LendItem>(borrow ? (borrow.asset_id ? { kind: 'asset', id: borrow.asset_id } : { kind: 'other' }) : asset ? { kind: 'asset', id: asset.id } : null)
  const [employeeId, setEmployeeId] = useState<number | null>(borrow?.employee_id ?? null)
  // Why it is lent: the person asked (borrow), or IT covers while their own device is away (loaner).
  const [kind, setKind] = useState<'borrow' | 'loaner'>((borrow?.kind as 'borrow' | 'loaner') ?? 'borrow')
  const [coversRepair, setCoversRepair] = useState<number | null>(borrow?.covers_repair_id ?? null)
  const { data: openRepairs } = useRepairLog({ status: 'In Progress', page_size: 200 })
  const [f, setF] = useState({
    item_name: borrow && !borrow.asset_id ? borrow.item_name : '',
    borrower_name: borrow && !borrow.employee_id ? borrow.borrower_name : '',
    borrowed_date: borrow?.borrowed_date ?? todayISO(), expected_return_date: borrow?.expected_return_date ?? '',
    returned_date: borrow?.returned_date ?? '', notes: borrow?.notes ?? '',
  })
  const today = todayISO()
  const current = useMemo(() => (borrow?.asset_id ? {
    id: borrow.asset_id, asset_type: borrow.asset_type ?? 'Asset', other_type_name: null, brand: null, model: null,
    serial_number: borrow.serial_number ?? null, display_name: borrow.item_name,
  } : null), [borrow])
  const other = item?.kind === 'other'
  const assetId = item?.kind === 'asset' ? item.id : null
  const dateError = f.expected_return_date && f.expected_return_date < f.borrowed_date ? 'Expected return cannot be before the borrow date'
    : f.returned_date && f.returned_date < f.borrowed_date ? 'Return date cannot be before the borrow date'
      : f.returned_date && f.returned_date > today ? 'Return date cannot be in the future' : ''
  const m = useAssetMutation((a, _: void) => {
    const who = { employee_id: employeeId, borrower_name: employeeId ? null : f.borrower_name.trim() || null }
    const dates = { borrowed_date: f.borrowed_date, expected_return_date: f.expected_return_date || null }
    const reason = { kind, covers_repair_id: kind === 'loaner' ? coversRepair : null }
    if (borrow) {
      return a.borrows.update(borrow.id, { ...reason,
        asset_id: assetId, ...(other ? { item_name: f.item_name.trim() } : {}), ...who,
        ...(employeeId ? {} : { borrower_email: null }), ...dates, returned_date: f.returned_date || null, notes: f.notes.trim() || null,
      })
    }
    return a.borrows.create({ asset_id: assetId, item_name: other ? f.item_name.trim() : null, ...who, ...dates, ...reason, notes: f.notes.trim() || null })
  })
  const fixedAsset = !!asset && !borrow
  const missingItem = !fixedAsset && (!item || (other && !f.item_name.trim()))
  return (
    <Modal title={editing ? 'Edit borrow entry' : 'Lend item'} subtitle={fixedAsset ? asset.display_name : editing ? borrow.item_name : 'An asset we have, or anything else (cable, adapter…)'} onClose={onClose} footer={<>
      <Button variant="outline" onClick={onClose}>Cancel</Button>
      <Button disabled={m.isPending || missingItem || (!employeeId && !f.borrower_name.trim()) || !f.borrowed_date || !!dateError}
        onClick={() => m.mutate(undefined, done(editing ? 'Borrow entry updated' : 'Borrow logged', onClose))}>Save</Button>
    </>}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Reason" className="sm:col-span-2" hint={kind === 'loaner' ? 'A temporary device while theirs is away, e.g. in repair. Shown as a loaner in IT Logs and on the asset.' : 'The person asked to borrow it.'}>
          <div role="radiogroup" className="grid h-10 grid-cols-2 gap-1 rounded-lg bg-gray-100 p-1">
            {([['borrow', 'Borrow'], ['loaner', 'Temporary replacement']] as const).map(([k, label]) => (
              <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}
                className={cn('press rounded-md text-sm font-medium', kind === k ? 'bg-white text-gray-900 shadow-soft' : 'text-gray-500')}>{label}</button>
            ))}
          </div>
        </Field>
        {!fixedAsset && <Field label="Item" required className="sm:col-span-2"
          hint={editing && borrow.returned_date === null && item?.kind === 'asset' && item.id !== borrow.asset_id ? 'The old asset becomes available again and the new one is marked Borrowed.' : undefined}>
          <ITLogItemPicker value={item} onChange={setItem} current={current} />
        </Field>}
        {!fixedAsset && other && <Field label="Item name" required className="sm:col-span-2">
          <Input autoFocus value={f.item_name} onChange={(e) => setF({ ...f, item_name: e.target.value })} placeholder="e.g. HDMI cable, USB-C adapter" />
        </Field>}
        <Field label="Employee" className="sm:col-span-2"><EmployeePicker value={employeeId} onChange={setEmployeeId} includeInactive={editing} /></Field>
        {kind === 'loaner' && (
          <Field label="Covers the repair of" className="sm:col-span-2" hint="Optional. When that repair is marked complete, Keepit reminds you to collect this loaner.">
            <Combobox value={coversRepair ? String(coversRepair) : null} onChange={(v) => setCoversRepair(v ? Number(v) : null)} placeholder="Pick a device in repair…"
              options={(openRepairs?.items ?? []).map((r) => ({ value: String(r.id), label: r.asset_name ?? `Repair #${r.id}`, sublabel: `${r.issue}${r.vendor ? ` · ${r.vendor}` : ''}` }))} />
          </Field>
        )}
        {!employeeId && <Field label="…or borrower name" className="sm:col-span-2"><Input value={f.borrower_name} onChange={(e) => setF({ ...f, borrower_name: e.target.value })} placeholder="Guest, contractor…" /></Field>}
        <Field label="Borrowed on" required><Input type="date" value={f.borrowed_date} onChange={(e) => setF({ ...f, borrowed_date: e.target.value })} /></Field>
        <Field label="Expected return"><Input type="date" min={f.borrowed_date} value={f.expected_return_date} onChange={(e) => setF({ ...f, expected_return_date: e.target.value })} /></Field>
        {editing && <Field label="Returned on" hint={borrow.returned_date ? 'Clear it to mark the item as still out.' : 'Leave empty while the item is still out.'}>
          <Input type="date" min={f.borrowed_date} max={today} value={f.returned_date} onChange={(e) => setF({ ...f, returned_date: e.target.value })} />
        </Field>}
        <Field label="Notes" className="sm:col-span-2"><textarea className={`${inputCls} h-16`} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        {dateError && <p className="text-sm text-red-600 sm:col-span-2">{dateError}</p>}
      </div>
    </Modal>
  )
}

const RETURN_CONDITIONS = ['Good', 'Fair', 'Damaged', 'Missing parts']

/** Mark a borrowed item returned on a chosen date (not before it was borrowed, not in the future). */
export function ReturnDialog({ borrow, onClose }: { borrow: Pick<Borrow, 'id' | 'item_name' | 'borrower_name' | 'borrowed_date'>; onClose: () => void }) {
  const today = todayISO()
  const [date, setDate] = useState(today < borrow.borrowed_date ? borrow.borrowed_date : today)
  const [condition, setCondition] = useState('')
  const [notes, setNotes] = useState('')
  const m = useAssetMutation((a, _: void) => a.borrows.return(borrow.id, date, { condition: condition || null, notes: notes.trim() || null }))
  const error = !date ? 'Pick the return date' : date < borrow.borrowed_date ? `Cannot be before the borrow date (${formatDate(borrow.borrowed_date)})` : date > today ? 'Cannot be in the future' : ''
  return (
    <Modal title="Return item" subtitle={`${borrow.item_name} · ${borrow.borrower_name}`} onClose={onClose} footer={<>
      <Button variant="outline" onClick={onClose}>Cancel</Button>
      <Button disabled={!!error || m.isPending} loading={m.isPending} onClick={() => m.mutate(undefined, done('Marked returned', onClose))}>Mark returned</Button>
    </>}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Returned on" required hint={`Borrowed ${formatDate(borrow.borrowed_date)}`}>
          <Input type="date" min={borrow.borrowed_date} max={today} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Condition"><Select value={condition} onChange={(e) => setCondition(e.target.value)}><option value="">Not recorded</option>{RETURN_CONDITIONS.map((c) => <option key={c}>{c}</option>)}</Select></Field>
        <Field label="Notes" className="sm:col-span-2"><textarea className={`${inputCls} h-16`} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional, e.g. charger missing" /></Field>
        {error && <p className="text-sm text-red-600 sm:col-span-2">{error}</p>}
      </div>
      <p className="mt-3 text-xs text-gray-500">The condition and notes are added to the entry&apos;s notes. A returned asset becomes available again.</p>
    </Modal>
  )
}

/** Log a repair or maintenance check from anywhere: pick the asset, then fill in the form. */
export function LogForAssetDialog({ kind, onClose }: { kind: 'repair' | 'maintenance'; onClose: () => void }) {
  const [assetId, setAssetId] = useState<number | null>(null)
  const [picked, setPicked] = useState(false)
  const { data } = useAssets({ page_size: 500, sort: 'brand', order: 'asc' })
  const { data: asset } = useAsset(picked && assetId ? assetId : 0)
  if (picked && asset) return kind === 'repair' ? <RepairDialog asset={asset} onClose={onClose} /> : <MaintenanceDialog asset={asset} onClose={onClose} />
  return (
    <Modal title={kind === 'repair' ? 'Log a repair' : 'Log maintenance'} subtitle="Which asset?" onClose={onClose}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={!assetId || picked} onClick={() => setPicked(true)}>{picked ? 'Opening…' : 'Continue'}</Button></>}>
      <Combobox value={assetId ? String(assetId) : null} onChange={(v) => setAssetId(v ? Number(v) : null)} placeholder="Search by brand, model or serial…"
        options={(data?.items ?? []).map((a) => ({ value: String(a.id), label: a.display_name, sublabel: [a.asset_type, a.serial_number, a.employee?.name].filter(Boolean).join(' · ') }))} />
    </Modal>
  )
}
