import Rich from '@/i18n/Rich'
import { tx } from '@/i18n'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Cpu, GripVertical, LayoutTemplate, ListPlus, Plus, RotateCcw, Sparkles, Trash2 } from 'lucide-react'
import {
  DEFAULT_SPEC_KEYS, errorMessage, keys, specKey, specLabel, specOptions, useApi, useReference, useTemplates, type ReferenceItem,
} from '@workspace/core'
import CsvTransfer from '@/components/CsvTransfer'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import Modal from '@/components/ui/modal'
import { useDragSort } from '@/lib/useDragSort'
import { toast } from '@/components/ui/toaster'
import { Empty, Panel } from '@/components/settings/kit'
import { cn } from '@/lib/utils'
import ListEditor from './ListEditor'

/** Values already saved on assets, per spec key. */
function useUsedSpecs() {
  const core = useApi()
  return useQuery({ queryKey: ['asset-spec-values'], queryFn: () => core.assets.specValues(), staleTime: 60_000 }).data ?? {}
}

/** Every spec field in use: the standard ones, template fields, fields on assets and fields with a list. */
function useSpecKeys(used: Record<string, string[]>) {
  const { data: ref } = useReference()
  const { data: templates = [] } = useTemplates()
  return useMemo(() => {
    const listed = Object.keys((ref as Record<string, unknown> | undefined) ?? {}).filter((k) => k.startsWith('spec:')).map((k) => k.slice(5))
    return [...new Set([...DEFAULT_SPEC_KEYS, ...templates.flatMap((t) => t.attributes), ...Object.keys(used), ...listed])]
  }, [ref, templates, used])
}

function SideList<T extends string>({ label, items, value, onChange, badge, nameOf = (v) => v }: {
  label: string; items: T[]; value: T; onChange: (v: T) => void; badge: (v: T) => React.ReactNode; nameOf?: (v: T) => string
}) {
  return (
    <nav aria-label={label} className="rounded-xl border bg-white p-1.5 shadow-soft">
      <p className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wider text-gray-400">{label}</p>
      {/* Chips on narrower screens, a vertical list beside the panel on wide ones. */}
      <ul className="flex flex-wrap gap-1 p-1 xl:block xl:max-h-[28rem] xl:space-y-0.5 xl:overflow-auto xl:p-0">
        {items.map((k) => (
          <li key={k}>
            <button onClick={() => onChange(k)} aria-current={k === value}
              className={cn('press flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm xl:w-full xl:py-2', k === value ? 'bg-primary-soft font-medium text-primary' : 'text-gray-700 hover:bg-gray-100')}>
              <span className="min-w-0 flex-1 truncate" title={nameOf(k)}>{nameOf(k)}</span>
              {badge(k)}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  )
}

/** Settings > Spec values: the values offered in each spec dropdown on the asset form. */
export function SpecValuesSettings() {
  const core = useApi()
  const qc = useQueryClient()
  const { data: ref } = useReference()
  const used = useUsedSpecs()
  const specKeys = useSpecKeys(used)
  const [key, setKey] = useState(specKeys[0])
  const kind = `spec:${key}`
  const items: ReferenceItem[] = (ref as Record<string, ReferenceItem[]> | undefined)?.[kind] ?? []
  const names = new Set(items.map((i) => i.name.toLowerCase()))
  const suggested = specOptions(key, []).filter((v) => !names.has(v.toLowerCase()))
  const missingUsed = (used[key] ?? []).filter((v) => !names.has(v.toLowerCase()))
  const count = (k: string) => ((ref as Record<string, ReferenceItem[]> | undefined)?.[`spec:${k}`] ?? []).length
  const add = (values: string[], done: 'settings:valuesAdded' | 'settings:commonAdded') => core.reference.bulkAdd(kind, values)
    .then((r) => { toast.success(tx(done, { count: r.added })); qc.invalidateQueries({ queryKey: keys.reference }) })
    .catch((e) => toast.error(errorMessage(e)))

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[220px_1fr]">
      <SideList label={tx('settings:specFields')} nameOf={specLabel} items={specKeys} value={key} onChange={setKey}
        badge={(k) => <span className={cn('rounded-full px-1.5 text-[11px] tabular-nums', count(k) ? 'bg-gray-100 text-gray-600' : 'text-amber-600')}>{count(k) || tx('common:empty')}</span>} />
      <Panel key={kind} icon={Cpu} title={tx('settings:speclabelValues', { specLabel: specLabel(key) })}
        description={tx('settings:theSpecLabelDropdownOnTheAsset', { specLabel: specLabel(key) })}
        actions={<>
          {missingUsed.length > 0 && <Button size="sm" variant="outline" onClick={() => add(missingUsed, 'settings:valuesAdded')}><ListPlus className="h-3.5 w-3.5 sm:mr-1.5" />{tx('settings:addCountUsedOnAssets', { count: missingUsed.length })}</Button>}
          {suggested.length > 0 && <Button size="sm" variant="outline" onClick={() => add(suggested, 'settings:commonAdded')}><Sparkles className="h-3.5 w-3.5 sm:mr-1.5" />{tx('settings:addCommonValuesCount', { count: suggested.length })}</Button>}
        </>}>
        <ListEditor kind={kind} noun={tx('settings:speclabelValue', { specLabel: specLabel(key) })} inUse={new Set(used[key] ?? [])} maxHeight="max-h-[26rem]" />
        <p className="mt-3 text-xs text-gray-500"><Rich k="settings:whichFieldsAnAssetTypeShows" c={{ a: <Link to="/settings/spec-templates" className="text-primary hover:underline" /> }} /></p>
      </Panel>
    </div>
  )
}

/** Settings > Spec templates: which spec fields each asset type shows, in which order. */
export function SpecTemplatesSettings() {
  const core = useApi()
  const qc = useQueryClient()
  const { data: ref } = useReference()
  const { data: templates = [] } = useTemplates()
  const used = useUsedSpecs()
  const allKeys = useSpecKeys(used)
  const types = (ref?.asset_type ?? []).map((t) => t.name)
  const [type, setType] = useState('')
  useEffect(() => { if (!type && types.length) setType(types.includes('Laptop') ? 'Laptop' : types[0]) }, [types, type])
  const saved = templates.find((t) => t.asset_type === type)
  const [order, setOrder] = useState<string[]>([])
  const [on, setOn] = useState<Set<string>>(new Set())
  const [custom, setCustom] = useState('')
  useEffect(() => {
    const chosen = saved?.attributes ?? DEFAULT_SPEC_KEYS
    setOn(new Set(chosen)); setOrder([...new Set([...chosen, ...allKeys])])
  }, [type, saved, allKeys.join()]) // eslint-disable-line react-hooks/exhaustive-deps
  const chosen = order.filter((k) => on.has(k))
  const dirty = chosen.join() !== (saved?.attributes ?? DEFAULT_SPEC_KEYS).join()
  const refresh = () => qc.invalidateQueries({ queryKey: keys.templates })
  const move = (k: string, d: -1 | 1) => {
    const i = order.indexOf(k), j = i + d
    if (j < 0 || j >= order.length) return
    const next = [...order]; [next[i], next[j]] = [next[j], next[i]]; setOrder(next)
  }
  const addField = () => {
    const k = specKey(custom)
    if (!k) return
    if (!/^[A-Za-z][A-Za-z0-9_]{0,24}$/.test(k)) return toast.error(tx('settings:startWithALetterUseLetters'))
    setOrder((o) => (o.includes(k) ? o : [...o, k])); setOn((s) => new Set([...s, k])); setCustom('')
  }
  const drag = useDragSort(order, setOrder)
  const [deleting, setDeleting] = useState(false)
  const save = () => core.assets.saveTemplate(type, chosen).then(() => { toast.success(tx('settings:typeTemplateSaved', { type })); refresh() }).catch((e) => toast.error(errorMessage(e)))
  const reset = () => core.assets.deleteTemplate(type).then(() => { toast.success(tx('settings:typeUsesTheStandardFieldsAgain', { type })); refresh() }).catch((e) => toast.error(errorMessage(e)))

  if (!types.length) return <Empty icon={LayoutTemplate} title={tx('settings:noAssetTypesYet')}><Rich k="settings:addAssetTypesInListsFirst" c={{ a: <Link to="/settings/asset-lists" className="text-primary hover:underline" /> }} /></Empty>
  return (
    <div className="grid items-start gap-4 xl:grid-cols-[220px_1fr]">
      <SideList label={tx('settings:assetTypes')} items={types} value={type} onChange={setType}
        badge={(t) => templates.some((x) => x.asset_type === t) ? <span className="rounded-full bg-primary-soft px-1.5 text-[11px] text-primary">{tx('settings:custom2')}</span> : <span className="text-[11px] text-gray-400">{tx('settings:standard')}</span>} />
      {type && (
        <Panel icon={LayoutTemplate} title={tx('settings:typeFields', { type })}
          description={saved ? tx('settings:thisTypeHasItsOwnFields') : tx('settings:thisTypeShowsTheStandardFields')}
          actions={<>
            <Button size="sm" variant="outline" onClick={() => setDeleting(true)}><Trash2 className="h-3.5 w-3.5 sm:mr-1.5" /><span className="max-sm:sr-only">{tx('settings:deleteFields')}</span></Button>
            <CsvTransfer base="/assets/templates" noun={tx('settings:specTemplates2')} invalidate={[['asset-templates']]} columns={['asset_type', 'attributes']} example="Laptop,cpu | gpu | ram | storage | screenSize | os" />
          </>}
          footer={<>
            {saved && <Button variant="ghost" className="mr-auto" onClick={reset}><RotateCcw className="h-3.5 w-3.5 sm:mr-1.5" />{tx('settings:useStandardFields')}</Button>}
            <Button disabled={!dirty} onClick={save}>{tx('settings:saveTemplate')}</Button>
          </>}>
          <ul className="divide-y rounded-lg border">
            {order.map((k, i) => {
              const checked = on.has(k)
              return (
                <li key={k} {...drag.rowProps(k)} className={cn('flex items-center gap-3 px-3 py-2', !checked && 'bg-gray-50/60', drag.dragging === k && 'opacity-40',
                  drag.over === k && drag.dragging !== k && 'shadow-[inset_0_2px_0_rgb(var(--c-primary))]')}>
                  <span {...drag.handleProps(k)} className="-ml-1 shrink-0 cursor-grab rounded p-0.5 text-gray-300 hover:bg-gray-100 hover:text-gray-500 active:cursor-grabbing"><GripVertical className="h-4 w-4" /></span>
                  <input type="checkbox" className="h-4 w-4 accent-[rgb(var(--c-primary))]" checked={checked} aria-label={tx('settings:showSpecLabel', { specLabel: specLabel(k) })}
                    onChange={() => setOn((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })} />
                  <span className={cn('min-w-0 flex-1 text-sm', checked ? 'text-gray-900' : 'text-gray-400')}>{specLabel(k)}</span>
                  <Link to="/settings/spec-values" className="hidden shrink-0 whitespace-nowrap text-[11px] text-gray-400 hover:text-primary sm:inline">
                    {tx('settings:countValues', { count: ((ref as Record<string, unknown[]> | undefined)?.[`spec:${k}`] ?? []).length })}
                  </Link>
                  <span className="flex">
                    <button className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-30" disabled={i === 0} aria-label={tx('settings:moveSpecLabelUp', { specLabel: specLabel(k) })} onClick={() => move(k, -1)}><ArrowUp className="h-3.5 w-3.5" /></button>
                    <button className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-30" disabled={i === order.length - 1} aria-label={tx('settings:moveSpecLabelDown', { specLabel: specLabel(k) })} onClick={() => move(k, 1)}><ArrowDown className="h-3.5 w-3.5" /></button>
                  </span>
                </li>
              )
            })}
          </ul>
          <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); addField() }}>
            <Input placeholder={tx('settings:newFieldEGColorOr')} value={custom} onChange={(e) => setCustom(e.target.value)} aria-label={tx('settings:newSpecField')} />
            <Button type="submit" variant="outline" disabled={!custom.trim()}><Plus className="h-4 w-4 sm:mr-1" /><span className="max-sm:sr-only">{tx('common:addField')}</span></Button>
          </form>
          <p className="mt-2 text-xs text-gray-500">{chosen.length ? tx('settings:countOfCount2FieldsShownOn', { count: chosen.length, count2: order.length, type }) : tx('settings:noFieldsTickedTheTypeForm', { type })}</p>
        </Panel>
      )}
      {deleting && <DeleteFieldsDialog keys={allKeys.filter((k) => !DEFAULT_SPEC_KEYS.includes(k))} used={used} onClose={() => setDeleting(false)} />}
    </div>
  )
}

/** Delete custom spec fields everywhere. The server refuses fields still filled in on any asset. */
function DeleteFieldsDialog({ keys: fieldKeys, used, onClose }: { keys: string[]; used: Record<string, string[]>; onClose: () => void }) {
  const core = useApi()
  const qc = useQueryClient()
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const run = () => {
    setBusy(true)
    core.reference.removeSpecFields([...picked])
      .then(() => { toast.success(tx('settings:countFieldsDeleted', { count: picked.size })); qc.invalidateQueries({ queryKey: keys.templates }); qc.invalidateQueries({ queryKey: keys.reference }); onClose() })
      .catch((e) => toast.error(errorMessage(e)))
      .finally(() => setBusy(false))
  }
  return (
    <Modal title={tx('settings:deleteSpecFields')} subtitle={tx('settings:removesTheFieldFromEveryTemplate')} onClose={onClose} footer={<>
      <Button variant="outline" onClick={onClose}>{tx('common:cancel')}</Button>
      <Button variant="destructive" disabled={!picked.size || busy} onClick={run}>{busy ? tx('common:deleting') : picked.size ? tx('settings:deleteCount', { count: picked.size }) : tx('common:delete')}</Button>
    </>}>
      {fieldKeys.length ? (
        <ul className="divide-y rounded-lg border">
          {fieldKeys.map((k) => (
            <li key={k}>
              <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm">
                <input type="checkbox" className="h-4 w-4 accent-[rgb(var(--c-primary))]" checked={picked.has(k)}
                  onChange={() => setPicked((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })} />
                <span className="flex-1">{specLabel(k)}</span>
                {used[k]?.length ? <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] text-amber-700">{tx('settings:onAssets')}</span> : <span className="text-[11px] text-gray-400">{tx('settings:unused')}</span>}
              </label>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-gray-500">{tx('settings:noCustomFieldsYetTheStandard')}</p>}
      <p className="mt-3 text-xs text-gray-500">{tx('settings:fieldsStillFilledInOnAssets')}</p>
    </Modal>
  )
}
