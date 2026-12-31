import { tx } from '@/i18n'
import { ReactNode, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Plus, Search, Trash2 } from 'lucide-react'
import { errorMessage, keys, useApi, type ReferenceItem } from '@workspace/core'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toaster'
import { useList } from '@/components/ListPicker'
import { cn } from '@/lib/utils'

/**
 * Add, rename and delete the values of one managed list (reference_items of `kind`).
 * Pasting several lines into the add box adds them all at once. Tick values to delete several;
 * the server refuses values still used by assets (or repairs, employees) and says where.
 */
export default function ListEditor({ kind, noun, inUse, renderExtra, maxHeight = 'max-h-80', placeholder }: {
  kind: string
  /** Singular, lower case: "brand", "CPU value". */
  noun: string
  /** Values used by assets, marked "In use". */
  inUse?: Set<string>
  /** Per-item controls under the name (vendor tags, useful life). */
  renderExtra?: (item: ReferenceItem, save: (meta: Record<string, unknown>) => void) => ReactNode
  maxHeight?: string
  placeholder?: string
}) {
  const core = useApi()
  const qc = useQueryClient()
  const items = useList(kind)
  const [name, setName] = useState('')
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const refresh = () => qc.invalidateQueries({ queryKey: keys.reference })
  const run = (p: Promise<unknown>, msg: string) => p.then(() => { toast.success(msg); return refresh() }).catch((e) => toast.error(errorMessage(e)))
  const needle = q.trim().toLowerCase()
  const shown = needle ? items.filter((i) => i.name.toLowerCase().includes(needle)) : items
  const selected = items.filter((i) => picked.has(i.id))
  const allShown = shown.length > 0 && shown.every((i) => picked.has(i.id))
  const toggle = (id: number) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const deleteSelected = () => core.reference.removeMany(kind, selected.map((i) => i.id))
    .then(() => { toast.success(tx('settings:countDeleted', { count: selected.length })); setPicked(new Set()); return refresh() })
    .catch((e) => toast.error(errorMessage(e)))

  const addMany = (names: string[]) => {
    const clean = [...new Set(names.map((n) => n.trim()).filter(Boolean))]
    if (!clean.length) return
    if (clean.length === 1) return run(core.reference.add(kind, clean[0]), tx('settings:pathAdded', { path: clean[0] })).then(() => setName(''))
    return core.reference.bulkAdd(kind, clean)
      .then((r) => { toast.success(r.added ? r.added < clean.length ? tx('settings:addedAddedCountAlreadyInThe', { added: r.added, count: clean.length - r.added }) : tx('settings:addedAdded', { added: r.added }) : tx('settings:allOfThemAreAlreadyIn')); setName(''); return refresh() })
      .catch((e) => toast.error(errorMessage(e)))
  }

  return (
    <div className="space-y-3">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void addMany([name]) }}>
        <Input placeholder={placeholder ?? tx('settings:addANoun', { noun })} value={name} onChange={(e) => setName(e.target.value)} aria-label={tx('settings:addANoun', { noun })}
          onPaste={(e) => {
            const text = e.clipboardData.getData('text')
            if (text.includes('\n')) { e.preventDefault(); void addMany(text.split(/\r?\n/)) }
          }} />
        <Button type="submit" variant="outline" disabled={!name.trim()}><Plus className="h-4 w-4 sm:mr-1" /><span className="max-sm:sr-only">{tx('common:add')}</span></Button>
      </form>
      {items.length > 8 && (
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
          <Input className="h-8 pl-8 text-sm" placeholder={tx('settings:searchCountValues', { count: items.length })} value={q} onChange={(e) => setQ(e.target.value)} aria-label={tx('settings:searchNounList', { noun })} />
        </div>
      )}
      {items.length > 0 && (
        <div className="flex h-8 items-center gap-2 px-3 text-xs text-gray-500">
          <input type="checkbox" className="h-3.5 w-3.5 accent-[rgb(var(--c-primary))]" checked={allShown} aria-label={tx('settings:selectAllShown')}
            onChange={() => setPicked((s) => { const n = new Set(s); shown.forEach((i) => (allShown ? n.delete(i.id) : n.add(i.id))); return n })} />
          {selected.length ? <>
            <span>{tx('common:countSelected', { count: selected.length })}</span>
            <Button size="sm" variant="outline" className="ml-auto h-7 border-red-200 text-red-600 hover:bg-red-50" onClick={deleteSelected}><Trash2 className="h-3.5 w-3.5 sm:mr-1" />{tx('settings:deleteCount', { count: selected.length })}</Button>
            <Button size="sm" variant="ghost" className="h-7" onClick={() => setPicked(new Set())}>{tx('common:clear')}</Button>
          </> : <span>{tx('settings:selectAll')}</span>}
        </div>
      )}
      <ul className={cn('divide-y overflow-auto rounded-lg border', maxHeight)}>
        {shown.map((i) => (
          <li key={i.id} className="group px-3 py-1.5">
            <div className="flex items-center gap-2">
              <input type="checkbox" className="h-3.5 w-3.5 shrink-0 accent-[rgb(var(--c-primary))]" checked={picked.has(i.id)} onChange={() => toggle(i.id)} aria-label={tx('settings:selectName', { name: i.name })} />
              <input className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1.5 py-1 text-sm text-gray-900 outline-none hover:border-gray-200 focus:border-primary"
                defaultValue={i.name} aria-label={tx('settings:renameName', { name: i.name })}
                onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
                onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== i.name) void run(core.reference.update(kind, i.id, v, i.meta), tx('settings:renamed')); else e.target.value = i.name }} />
              {inUse?.has(i.name) && <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] text-gray-500">{tx('settings:inUse')}</span>}
              <button className="shrink-0 rounded-md p-1 text-gray-300 hover:bg-red-50 hover:text-red-600 group-hover:text-gray-500" aria-label={tx('common:deleteName', { name: i.name })} title={tx('common:delete')}
                onClick={() => run(core.reference.remove(kind, i.id), tx('settings:nameDeleted', { name: i.name }))}><Trash2 className="h-4 w-4" /></button>
            </div>
            {renderExtra?.(i, (meta) => void run(core.reference.update(kind, i.id, i.name, { ...(i.meta ?? {}), ...meta }), tx('settings:saved')))}
          </li>
        ))}
        {!shown.length && <li className="px-3 py-6 text-center text-xs text-gray-400">{items.length ? tx('common:noMatches') : tx('settings:noNounSYetAddOne')}</li>}
      </ul>
      <p className="text-[11px] text-gray-400">{tx('settings:countValuesClickANameTo', { count: items.length })}</p>
    </div>
  )
}
