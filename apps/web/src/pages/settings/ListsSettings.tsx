import { tx } from '@/i18n'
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
  { kind: 'location', title: tx('settings:locations'), noun: tx('settings:location'), nouns: tx('settings:locations2'), icon: MapPin, layers: true, example: tx('settings:headOfficeITCabinet'),
    description: tx('settings:whereUnassignedAssetsAreKeptPut') },
  { kind: 'region', title: tx('settings:regions'), noun: tx('settings:region'), nouns: tx('settings:regions2'), icon: Globe2, layers: true, example: tx('settings:indiaKolkata'),
    description: tx('settings:whereEmployeesWorkPutCitiesInside') },
  { kind: 'asset_type', title: tx('settings:assetTypes'), noun: tx('settings:assetType'), nouns: tx('settings:assetTypes2'), icon: Boxes, example: 'Laptop',
    description: tx('settings:whatYouKeepTrackOfA') },
  { kind: 'brand', title: tx('settings:brands'), noun: tx('settings:brand'), nouns: tx('settings:brands2'), icon: Factory, example: tx('settings:dell'), description: tx('settings:makersShownInTheBrandDropdown') },
  { kind: 'vendor', title: tx('settings:vendors'), noun: tx('settings:vendor'), nouns: tx('settings:vendors2'), icon: Store, example: tx('settings:cityComputers'),
    description: tx('settings:whoYouBuyFromAndWho') },
  { kind: 'write_off_reason', title: tx('settings:writeOffReasons'), noun: tx('settings:reason'), nouns: tx('settings:reasons2'), icon: PackageX, example: tx('settings:donated'),
    description: tx('settings:whatCanHappenToAnAsset') },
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
      <div ref={row} role="tablist" aria-label={tx('settings:lists')} className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] max-xl:-mx-1 max-xl:px-1 xl:sticky xl:top-2 xl:flex-col xl:gap-0.5 xl:rounded-xl xl:border xl:bg-white xl:p-1.5 xl:shadow-soft">
        {LISTS.map((l) => {
          const on = l.kind === list.kind
          return (
            <button key={l.kind} type="button" role="tab" aria-selected={on} data-active={on || undefined}
              onClick={() => setParams((p) => { p.set('list', l.kind); return p }, { replace: true })}
              className={cn('press flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm xl:whitespace-normal max-xl:border max-xl:bg-white',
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
