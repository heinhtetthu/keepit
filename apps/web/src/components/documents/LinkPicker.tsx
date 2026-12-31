import { tx } from '@/i18n'
import { useState, type ReactNode } from 'react'
import { ArrowLeftRight, FileText, Laptop, Plus, UserRound, X } from 'lucide-react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useApi, useAsset, useEmployees } from '@workspace/core'
import Combobox from '@/components/ui/combobox'
import { useCan } from '@/components/assets/shared'
import type { EntityRef } from './DocumentDialogs'

export type LinkItem = EntityRef & { label?: string | null }

const KIND: Record<EntityRef['entity_type'], { icon: typeof Laptop; noun: string }> = {
  asset: { icon: Laptop, noun: tx('common:asset') }, employee: { icon: UserRound, noun: tx('common:employee') },
  record: { icon: FileText, noun: tx('common:record') }, borrow: { icon: ArrowLeftRight, noun: tx('documents:borrowEntry') },
}
const same = (a: EntityRef, b: EntityRef) => a.entity_type === b.entity_type && a.entity_id === b.entity_id

/** What a document belongs to: any number of assets and employees, plus records and borrows it already has. */
export default function LinkPicker({ value, onChange }: { value: LinkItem[]; onChange: (links: LinkItem[]) => void }) {
  const can = useCan()
  const add = (x: LinkItem) => { if (!value.some((v) => same(v, x))) onChange([...value, x]) }
  const of = (type: EntityRef['entity_type']) => value.filter((v) => v.entity_type === type)
  const onlyAsset = of('asset').length === 1 ? of('asset')[0].entity_id : 0
  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-gray-600">{tx('documents:linkedToCount', { count: value.length > 0 ? ` (${value.length})` : '' })}</p>
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {value.map((l) => {
            const { icon: Icon, noun } = KIND[l.entity_type]
            const name = l.label ?? `${noun} #${l.entity_id}`
            return (
              <li key={`${l.entity_type}:${l.entity_id}`} className="inline-flex max-w-full items-center gap-1.5 rounded-lg border bg-gray-50 py-1 pl-2 pr-1 text-sm text-gray-800">
                <Icon className="h-3.5 w-3.5 shrink-0 text-gray-400" aria-label={noun} /><span className="truncate">{name}</span>
                <button type="button" aria-label={tx('documents:unlinkName', { name })} onClick={() => onChange(value.filter((v) => !same(v, l)))} className="press rounded p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700"><X className="h-3.5 w-3.5" /></button>
              </li>
            )
          })}
        </ul>
      )}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {can('asset.view') && <AssetAdder taken={of('asset').map((v) => v.entity_id)} onAdd={(id, label) => add({ entity_type: 'asset', entity_id: id, label })} />}
        {can('employee.view') && <EmployeeAdder taken={of('employee').map((v) => v.entity_id)} onAdd={(id, label) => add({ entity_type: 'employee', entity_id: id, label })} />}
      </div>
      {!!onlyAsset && can('employee.view') && <HolderHint assetId={onlyAsset} value={value} onAdd={add} />}
      <Hint>{tx('documents:oneInvoiceCanCoverSeveralAssets')}</Hint>
    </div>
  )
}

const Hint = ({ children }: { children: ReactNode }) => <p className="text-xs text-gray-500">{children}</p>

/** Searches on the server, so it finds any asset however many there are. */
function AssetAdder({ taken, onAdd }: { taken: number[]; onAdd: (id: number, label: string) => void }) {
  const api = useApi()
  const [q, setQ] = useState('')
  const { data, isFetching } = useQuery({
    queryKey: ['assets', 'picker', q], queryFn: () => api.assets.list({ q: q || undefined, page_size: 50, sort: 'asset_type', order: 'asc' }), placeholderData: keepPreviousData,
  })
  return (
    <Combobox value={null} placeholder={tx('documents:addAnAsset')} searchPlaceholder={tx('documents:nameSerialNumberHolder')} onSearch={setQ} emptyText={isFetching ? tx('common:searching') : tx('common:noMatches2')}
      options={(data?.items ?? []).filter((a) => !taken.includes(a.id)).map((a) => ({ value: String(a.id), label: a.display_name, sublabel: [a.other_type_name || a.asset_type, a.employee?.name].filter(Boolean).join(' · ') }))}
      onChange={(v) => { const a = data?.items.find((x) => String(x.id) === v); if (a) onAdd(a.id, a.display_name) }} />
  )
}

function EmployeeAdder({ taken, onAdd }: { taken: number[]; onAdd: (id: number, label: string) => void }) {
  const { data = [] } = useEmployees()
  return (
    <Combobox value={null} placeholder={tx('documents:addAnEmployee')} searchPlaceholder={tx('documents:nameEmailOrUnit')}
      options={data.filter((e) => !taken.includes(e.id)).map((e) => ({ value: String(e.id), label: e.name, sublabel: [e.title, e.business_units.join(', ')].filter(Boolean).join(' · ') || undefined, keywords: `${e.email ?? ''}` }))}
      onChange={(v) => { const e = data.find((x) => String(x.id) === v); if (e) onAdd(e.id, e.name) }} />
  )
}

/** One tap to link the person who holds the asset too. */
function HolderHint({ assetId, value, onAdd }: { assetId: number; value: LinkItem[]; onAdd: (x: LinkItem) => void }) {
  const { data } = useAsset(assetId)
  const holder = data?.employee
  if (!holder || value.some((v) => v.entity_type === 'employee' && v.entity_id === holder.id)) return null
  return (
    <button type="button" onClick={() => onAdd({ entity_type: 'employee', entity_id: holder.id, label: holder.name })} className="press inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
      <Plus className="h-3.5 w-3.5" />{tx('documents:alsoLinkNameWhoHoldsIt', { name: holder.name })}
    </button>
  )
}
