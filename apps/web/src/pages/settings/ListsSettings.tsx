import { tx } from '@/i18n'
import { useSearchParams } from 'react-router-dom'
import { Boxes, Factory, Globe2, MapPin, PackageX, Store, type LucideIcon } from 'lucide-react'
import Combobox from '@/components/ui/combobox'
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

/** Settings > Lists: pick a list at the top, work on it below over the whole width. */
export default function ListsSettings() {
  const [params, setParams] = useSearchParams()
  const list = LISTS.find((l) => l.kind === params.get('list')) ?? LISTS[0]
  const options = LISTS.map((l) => ({ value: l.kind, label: l.title, leading: <l.icon className="h-4 w-4 shrink-0 text-primary" /> }))
  return (
    <ManagedList key={list.kind} list={list} picker={
      <div role="group" aria-label={tx('settings:chooseAList')} className="w-full shrink-0 sm:w-72">
        <Combobox hideSearch className="font-medium" options={options} value={list.kind} onChange={(kind) => kind && setParams((p) => { p.set('list', kind); return p }, { replace: true })} />
      </div>
    } />
  )
}
