import { Check, Factory, MapPin, Store, Tag, Globe2, Boxes } from 'lucide-react'
import { Panel } from '@/components/settings/kit'
import { VENDOR_ROLES } from '@/lib/vendors'
import { cn } from '@/lib/utils'
import ListEditor from './ListEditor'

/** The lists behind the asset dropdowns. */
export const LISTS = [
  { kind: 'asset_type', title: 'Asset types', noun: 'asset type', icon: Boxes, description: 'Set a useful life to get replacement dates and book values.' },
  { kind: 'brand', title: 'Brands', noun: 'brand', icon: Factory, description: 'Makers shown in the Brand dropdown.' },
  { kind: 'location', title: 'Locations', noun: 'location', icon: MapPin, description: 'Where unassigned assets are kept.' },
  { kind: 'region', title: 'Regions', noun: 'region', icon: Globe2, description: 'Regions for employees.' },
  { kind: 'vendor', title: 'Vendors', noun: 'vendor', icon: Store, description: 'Tag what each vendor does. Only Repair shops and Service centers appear in the repair form.' },
] as const

/** Settings > Lists. */
export default function ListsSettings() {
  return (
    <div className="grid items-start gap-4 xl:grid-cols-2">
      {LISTS.map((l) => (
        <Panel key={l.kind} icon={l.icon} title={l.title} description={l.description}>
          <ListEditor kind={l.kind} noun={l.noun} renderExtra={l.kind === 'vendor' ? vendorTags : l.kind === 'asset_type' ? usefulLife : undefined} />
        </Panel>
      ))}
    </div>
  )
}

const vendorTags = (i: { name: string; meta?: Record<string, unknown> | null }, save: (m: Record<string, unknown>) => void) => {
  const roles = (i.meta?.roles as string[] | undefined) ?? []
  return (
    <div className="mt-1 flex flex-wrap gap-1 pl-1.5" role="group" aria-label={`What ${i.name} does`}>
      {VENDOR_ROLES.map((r) => {
        const on = roles.includes(r.key)
        return (
          <button key={r.key} type="button" aria-pressed={on} onClick={() => save({ roles: on ? roles.filter((x) => x !== r.key) : [...roles, r.key] })}
            className={cn('press inline-flex items-center gap-0.5 rounded-full border px-2 py-0.5 text-[11px] transition-colors',
              on ? 'border-primary bg-primary-soft text-primary' : 'border-dashed text-gray-400 hover:border-gray-300 hover:text-gray-600')}>
            {on ? <Check className="h-3 w-3" /> : <Tag className="h-3 w-3" />}{r.label}
          </button>
        )
      })}
    </div>
  )
}

const usefulLife = (i: { name: string; meta?: Record<string, unknown> | null }, save: (m: Record<string, unknown>) => void) => {
  const life = i.meta?.useful_life_months as number | undefined
  return (
    <label className="mt-1 flex items-center gap-1.5 pl-1.5 text-[11px] text-gray-500">
      Useful life
      <input type="number" min={1} max={50} step={0.5} className="h-6 w-14 rounded-md border bg-white px-1.5 text-right text-xs tabular-nums outline-none focus:border-primary"
        defaultValue={life ? +(life / 12).toFixed(1) : ''} placeholder="-" aria-label={`Useful life of ${i.name} in years`}
        onBlur={(e) => {
          const m = e.target.value.trim() ? Math.round(Number(e.target.value) * 12) : null
          if (m !== (life ?? null) && (m === null || (m >= 1 && m <= 600))) save({ useful_life_months: m })
        }} />
      years
    </label>
  )
}
