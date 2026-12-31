import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Boxes, Factory, Globe2, MapPin, PackageX, Store, type LucideIcon } from 'lucide-react'
import { useReference } from '@workspace/core'
import { useActiveTabInView } from '@/components/data-table/Toolbar'
import { cn } from '@/lib/utils'
import ManagedList from './ManagedList'

export interface ListInfo {
  kind: string
  title: string
  /** Singular and plural, lower case. */
  noun: string
  nouns: string
  icon: LucideIcon
  description: string
  /** Values can sit inside each other. */
  layers?: boolean
  /** What to type, shown in the add box. */
  example: string
}

/** The lists behind the asset and employee dropdowns. */
export const LISTS: ListInfo[] = [
  { kind: 'location', title: 'Locations', noun: 'location', nouns: 'locations', icon: MapPin, layers: true, example: 'Head Office > IT Cabinet',
    description: 'Where unassigned assets are kept. Put rooms, cabinets and drawers inside a building.' },
  { kind: 'region', title: 'Regions', noun: 'region', nouns: 'regions', icon: Globe2, layers: true, example: 'India > Kolkata',
    description: 'Where employees work. Put cities inside a country.' },
  { kind: 'asset_type', title: 'Asset types', noun: 'asset type', nouns: 'asset types', icon: Boxes, example: 'Laptop',
    description: 'What you keep track of. A useful life gives replacement dates and book values.' },
  { kind: 'brand', title: 'Brands', noun: 'brand', nouns: 'brands', icon: Factory, example: 'Dell', description: 'Makers shown in the Brand dropdown.' },
  { kind: 'vendor', title: 'Vendors', noun: 'vendor', nouns: 'vendors', icon: Store, example: 'City Computers',
    description: 'Who you buy from and who repairs. Only vendors tagged Repair shop or Service center appear in the repair form.' },
  { kind: 'write_off_reason', title: 'Write-off reasons', noun: 'reason', nouns: 'reasons', icon: PackageX, example: 'Donated',
    description: 'What can happen to an asset you no longer have. Asked when one is written off.' },
]

/** Settings > Lists: pick a list on the left (on top on small screens), work on it on the right. */
export default function ListsSettings() {
  const [params, setParams] = useSearchParams()
  const list = LISTS.find((l) => l.kind === params.get('list')) ?? LISTS[0]
  const { data } = useReference()
  const counts = useMemo(() => Object.fromEntries(LISTS.map((l) => [l.kind, data?.[l.kind as keyof typeof data]?.length])), [data])
  const row = useActiveTabInView(list.kind)
  return (
    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[232px_minmax(0,1fr)]">
      <div ref={row} role="tablist" aria-label="Lists" className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] max-xl:-mx-1 max-xl:px-1 xl:sticky xl:top-2 xl:flex-col xl:gap-0.5 xl:rounded-xl xl:border xl:bg-white xl:p-1.5 xl:shadow-soft">
        {LISTS.map((l) => {
          const on = l.kind === list.kind
          return (
            <button key={l.kind} type="button" role="tab" aria-selected={on} data-active={on || undefined}
              onClick={() => setParams((p) => { p.set('list', l.kind); return p }, { replace: true })}
              className={cn('press flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm max-xl:border max-xl:bg-white',
                on ? 'bg-primary-soft font-medium text-primary max-xl:border-primary/30 max-xl:bg-primary-soft' : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900')}>
              <l.icon className="h-4 w-4 shrink-0" /><span className="flex-1">{l.title}</span>
              <span className={cn('text-xs tabular-nums', on ? 'text-primary' : 'text-gray-400')}>{counts[l.kind] ?? ''}</span>
            </button>
          )
        })}
      </div>
      <ManagedList key={list.kind} list={list} />
    </div>
  )
}
