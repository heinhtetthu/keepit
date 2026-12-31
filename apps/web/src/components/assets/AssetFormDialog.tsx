import { tx } from '@/i18n'
import CurrencyInput from '@/components/CurrencyInput'
import { useMemo, useState } from 'react'
import { ArrowLeft, Boxes, Wand2 } from 'lucide-react'
import { DEFAULT_SPEC_KEYS, errorMessage, specKey, specLabel, todayISO, useApi, useAssetMutation, useCurrency, useSerialSettings, useTemplates, type Asset, type AssetCreate } from '@workspace/core'
import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import ListPicker, { listSettingsPath, useList } from '@/components/ListPicker'
import { Link } from 'react-router-dom'
import { toast } from '@/components/ui/toaster'
import { EmployeePicker, Field, inputCls, useCan } from './shared'

type Form = Omit<AssetCreate, 'specs'> & { specs: Record<string, string> }

/** Create or edit an asset. A new asset starts by choosing its type (so it is never forgotten);
    the type stays editable afterwards. Spec fields follow the type's template. */
export default function AssetFormDialog({ asset, onClose, onSaved }: { asset?: Asset; onClose: () => void; onSaved?: (a: Asset) => void }) {
  const api = useApi()
  const { data: templates = [] } = useTemplates()
  const { data: serials = [] } = useSerialSettings()
  const { data: currency } = useCurrency()
  const [form, setForm] = useState<Form>(() => asset ? {
    asset_type: asset.asset_type, other_type_name: asset.other_type_name, brand: asset.brand, model: asset.model,
    serial_number: asset.serial_number, location: asset.location, specs: Object.fromEntries(Object.entries(asset.specs ?? {}).map(([k, v]) => [k, v ?? ''])),
    purchase_date: asset.purchase_date, purchase_cost: asset.purchase_cost, currency: asset.currency, supplier: asset.supplier,
    warranty_end_date: asset.warranty_end_date, notes: asset.notes,
  } : { asset_type: '', specs: {}, currency: undefined })
  const [step, setStep] = useState<'type' | 'details'>(asset ? 'details' : 'type')
  const types = useList('asset_type')
  const can = useCan()
  const [extraKey, setExtraKey] = useState('')
  const [extraKeys, setExtraKeys] = useState<string[]>([])
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }))

  const specKeys = useMemo(() => {
    const t = templates.find((x) => x.asset_type === form.asset_type)
    const base = t ? t.attributes : DEFAULT_SPEC_KEYS
    // Keep extra keys only when they hold a value, so switching type drops the old type's empty fields.
    return [...new Set([...base, ...Object.keys(form.specs).filter((k) => form.specs[k]), ...extraKeys])]
  }, [templates, form.asset_type, form.specs, extraKeys])
  const autoSerial = serials.find((s) => s.asset_type === form.asset_type && s.enabled)

  const save = useAssetMutation(async (a, _: void) => {
    const specs = Object.fromEntries(Object.entries(form.specs).filter(([, v]) => v !== ''))
    const body = { ...form, specs, purchase_cost: form.purchase_cost === '' ? null : form.purchase_cost, currency: form.currency || (form.purchase_cost ? currency?.default_currency : null) }
    return asset ? a.assets.update(asset.id, body) : a.assets.create(body as AssetCreate)
  })

  const pickType = (t: string) => { set('asset_type', t); setStep('details') }
  if (step === 'type') return (
    <Modal size="lg" title={tx('assets:addAsset')} subtitle={tx('assets:whatKindOfAssetIsIt')} onClose={onClose} footer={<Button variant="outline" onClick={onClose}>{tx('common:cancel')}</Button>}>
      {types.length ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {types.map((t, i) => (
            <button key={t.id} type="button" autoFocus={i === 0} onClick={() => pickType(t.name)}
              className="press card-hover flex items-center gap-2.5 rounded-xl border bg-white px-3 py-3 text-left text-sm font-medium text-gray-800 hover:border-primary/40 hover:text-primary">
              <Boxes className="h-4 w-4 shrink-0 text-gray-400" /><span className="truncate" title={t.name}>{t.name}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed p-6 text-center text-sm text-gray-500">
          {tx('assets:noAssetTypesYet')}{' '}
          {can('reference.manage') ? <Link className="font-medium text-primary hover:underline" to={listSettingsPath('asset_type')} onClick={onClose}>{tx('assets:addSomeInSettings')}</Link> : tx('assets:askAnAdministratorToAddSome')}
        </div>
      )}
      <p className="mt-3 text-xs text-gray-500">{tx('assets:youCanChangeTheTypeLater')}</p>
    </Modal>
  )

  return (
    <Modal size="lg" title={asset ? tx('assets:editAsset') : tx('assets:addAssetType', { asset_type: form.asset_type || tx('assets:asset') })} subtitle={asset?.display_name} onClose={onClose} footer={<>
      <Button variant="outline" onClick={onClose}>{tx('common:cancel')}</Button>
      <Button disabled={!form.asset_type || save.isPending} loading={save.isPending} onClick={() => save.mutate(undefined, {
        onSuccess: (a) => { toast.success(asset ? tx('assets:assetUpdated') : tx('assets:assetAdded')); onSaved?.(a); onClose() },
        onError: (e) => toast.error(errorMessage(e)),
      })}>{save.isPending ? asset ? tx('common:saving') : tx('common:saving') : asset ? tx('common:saveChanges') : tx('assets:addAsset')}</Button>
    </>}>
      {!asset && <button type="button" onClick={() => setStep('type')} className="press mb-3 inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-primary"><ArrowLeft className="h-3.5 w-3.5" />{tx('assets:chooseAnotherType')}</button>}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={tx('common:assetType')} required>
          <ListPicker kind="asset_type" noun={tx('assets:type')} value={form.asset_type} onChange={(v) => set('asset_type', v ?? '')} placeholder={tx('assets:laptopMonitor')} />
        </Field>
        {form.asset_type === 'Other' && <Field label={tx('assets:typeName')}><Input value={form.other_type_name ?? ''} onChange={(e) => set('other_type_name', e.target.value)} /></Field>}
        <Field label={tx('assets:brand')}><ListPicker kind="brand" noun={tx('assets:brand2')} value={form.brand} onChange={(v) => set('brand', v)} placeholder={tx('assets:brand')} /></Field>
        <Field label={tx('assets:model')}><Input value={form.model ?? ''} onChange={(e) => set('model', e.target.value)} /></Field>
        <Field label={tx('assets:serialProductNumber')}>
          <div className="flex gap-2">
            <Input value={form.serial_number ?? ''} onChange={(e) => set('serial_number', e.target.value)} />
            {autoSerial && (
              <Button type="button" variant="outline" size="icon" title={tx('assets:generateNextProductNumber')} onClick={async () => {
                try { set('serial_number', (await api.assets.generateSerial(form.asset_type)).serial) } catch (e) { toast.error(errorMessage(e)) }
              }}><Wand2 className="h-4 w-4" /></Button>
            )}
          </div>
        </Field>
        {asset && (asset.assignment_status === 'Assigned' || asset.assignment_status === 'Borrowed') ? (
          <Field label={tx('common:location')} hint={tx('assets:assignedAndBorrowedAssetsAreWith')}>
            <Input disabled value={tx('assets:withName', { name: asset.assignment_status === 'Assigned' ? asset.employee?.name ?? tx('assets:theHolder') : asset.borrower_name ?? tx('assets:theBorrower') })} />
          </Field>
        ) : <Field label={tx('common:location')}><ListPicker kind="location" noun={tx('assets:location')} value={form.location} onChange={(v) => set('location', v)} placeholder={tx('common:location')} /></Field>}
        <Field label={tx('assets:supplier')}><ListPicker kind="vendor" noun={tx('assets:vendor')} value={form.supplier} onChange={(v) => set('supplier', v)} placeholder={tx('common:vendor')} /></Field>
        <Field label={tx('assets:purchaseDate')}><Input type="date" value={form.purchase_date ?? ''} max={todayISO()} onChange={(e) => set('purchase_date', e.target.value || null)} /></Field>
        <Field label={tx('assets:warrantyEnds')}><Input type="date" value={form.warranty_end_date ?? ''} onChange={(e) => set('warranty_end_date', e.target.value || null)} /></Field>
        <Field label={tx('assets:purchaseCost')}>
          <div className="flex gap-2">
            <Input type="number" min="0" step="0.01" value={form.purchase_cost ?? ''} onChange={(e) => set('purchase_cost', e.target.value || null)} />
            <CurrencyInput value={form.currency} onChange={(v) => set('currency', v)} />
          </div>
        </Field>
        {!asset && <Field label={tx('assets:assignToOptional')}><EmployeePicker value={(form as AssetCreate).employee_id ?? null} onChange={(id) => setForm((f) => ({ ...f, employee_id: id }))} /></Field>}
      </div>

      <fieldset className="mt-4 rounded-lg border p-3">
        <legend className="px-1 text-xs font-medium text-gray-600">{tx('assets:specifications')}</legend>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {specKeys.map((k) => (
            <Field key={k} label={specLabel(k)}>
              <ListPicker kind={`spec:${k}`} noun={specLabel(k)} value={form.specs[k]} placeholder={tx('assets:chooseSpecLabel', { specLabel: specLabel(k) })}
                onChange={(v) => set('specs', { ...form.specs, [k]: v ?? '' })} />
            </Field>
          ))}
        </div>
        <div className="mt-3 flex gap-2">
          <input className={inputCls} placeholder={tx('assets:addAnotherAttributeEGColor')} value={extraKey} onChange={(e) => setExtraKey(e.target.value)} />
          <Button type="button" variant="outline" disabled={!extraKey.trim()} onClick={() => { const k = specKey(extraKey); if (k) setExtraKeys((x) => [...x, k]); setExtraKey('') }}>{tx('common:add')}</Button>
        </div>
      </fieldset>
      <Field label={tx('common:notes')} className="mt-3"><textarea className={`${inputCls} h-20`} value={form.notes ?? ''} onChange={(e) => set('notes', e.target.value)} /></Field>
    </Modal>
  )
}
