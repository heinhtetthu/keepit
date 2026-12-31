import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Plus, Settings2 } from 'lucide-react'
import { errorMessage, keys, useApi, useReference, type ReferenceItem } from '@workspace/core'
import Combobox from '@/components/ui/combobox'
import { toast } from '@/components/ui/toaster'
import { useAuthStore } from '@/store/auth'

/** Where each list is managed in Settings. */
export const listSettingsPath = (kind: string) => (kind.startsWith('spec:') ? '/settings/spec-values' : `/settings/asset-lists?list=${kind}`)

/** The items of one managed list (Settings > Lists or Spec values). */
export function useList(kind: string): ReferenceItem[] {
  const { data } = useReference()
  return (data as Record<string, ReferenceItem[]> | undefined)?.[kind] ?? []
}

/**
 * Dropdown over one managed list. Only values from the list are offered; a saved
 * value that is no longer in it still shows. People who manage lists can add a
 * missing value straight from the dropdown, which adds it to the list for everyone.
 */
export default function ListPicker({ kind, value, onChange, placeholder, noun, filter, newMeta, className }: {
  kind: string
  value: string | null | undefined
  onChange: (value: string | null) => void
  placeholder?: string
  /** Singular name for messages, e.g. "brand". */
  noun?: string
  /** Narrow the list (e.g. repair vendors only). */
  filter?: (item: ReferenceItem) => boolean
  /** Meta for values added from here (e.g. vendor roles). */
  newMeta?: Record<string, unknown>
  className?: string
}) {
  const core = useApi()
  const qc = useQueryClient()
  const canManage = useAuthStore((s) => s.hasPermission('reference.manage'))
  const items = useList(kind)
  const what = noun ?? 'value'
  const options = useMemo(() => {
    const list = (filter ? items.filter(filter) : items).map((i) => ({ value: i.path, label: i.path }))
    return value && !list.some((o) => o.value === value) ? [{ value, label: value, sublabel: 'not in the list' }, ...list] : list
  }, [items, filter, value])

  const pick = async (v: string | null, custom?: boolean) => {
    if (!custom || !v) return onChange(v)
    try {
      const { path } = await core.reference.add(kind, v, newMeta)
      await qc.invalidateQueries({ queryKey: keys.reference })
      toast.success(`“${path}” added to the list`)
      onChange(path)
    } catch (e) { toast.error(errorMessage(e)) }
  }

  return (
    <Combobox className={className} value={value || null} onChange={pick} options={options} placeholder={placeholder ?? `Choose a ${what}`}
      searchPlaceholder={canManage ? `Search or add a ${what}…` : `Search ${what}s…`}
      allowCustom={canManage}
      customLabel={(t) => <span className="inline-flex items-center gap-1.5 text-primary"><Plus className="h-3.5 w-3.5" />Add “{t}” to the list</span>}
      emptyText={items.length ? 'No matches' : `The ${what} list is empty`}
      footer={canManage ? <Link to={listSettingsPath(kind)} className="inline-flex items-center gap-1 hover:text-primary"><Settings2 className="h-3.5 w-3.5" />Manage this list</Link>
        : !items.length ? 'Ask an administrator to add values in Settings.' : undefined} />
  )
}
