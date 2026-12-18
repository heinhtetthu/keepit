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
    .then(() => { toast.success(`${selected.length} deleted`); setPicked(new Set()); return refresh() })
    .catch((e) => toast.error(errorMessage(e)))

  const addMany = (names: string[]) => {
    const clean = [...new Set(names.map((n) => n.trim()).filter(Boolean))]
    if (!clean.length) return
    if (clean.length === 1) return run(core.reference.add(kind, clean[0]), `“${clean[0]}” added`).then(() => setName(''))
    return core.reference.bulkAdd(kind, clean)
      .then((r) => { toast.success(r.added ? `${r.added} added${r.added < clean.length ? `, ${clean.length - r.added} already in the list` : ''}` : 'All of them are already in the list'); setName(''); return refresh() })
      .catch((e) => toast.error(errorMessage(e)))
  }

  return (
    <div className="space-y-3">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void addMany([name]) }}>
        <Input placeholder={placeholder ?? `Add a ${noun}`} value={name} onChange={(e) => setName(e.target.value)} aria-label={`Add a ${noun}`}
          onPaste={(e) => {
            const text = e.clipboardData.getData('text')
            if (text.includes('\n')) { e.preventDefault(); void addMany(text.split(/\r?\n/)) }
          }} />
        <Button type="submit" variant="outline" disabled={!name.trim()}><Plus className="h-4 w-4 sm:mr-1" /><span className="hidden sm:inline">Add</span></Button>
      </form>
      {items.length > 8 && (
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
          <Input className="h-8 pl-8 text-sm" placeholder={`Search ${items.length} values…`} value={q} onChange={(e) => setQ(e.target.value)} aria-label={`Search ${noun} list`} />
        </div>
      )}
      {items.length > 0 && (
        <div className="flex h-8 items-center gap-2 px-3 text-xs text-gray-500">
          <input type="checkbox" className="h-3.5 w-3.5 accent-[rgb(var(--c-primary))]" checked={allShown} aria-label="Select all shown"
            onChange={() => setPicked((s) => { const n = new Set(s); shown.forEach((i) => (allShown ? n.delete(i.id) : n.add(i.id))); return n })} />
          {selected.length ? <>
            <span>{selected.length} selected</span>
            <Button size="sm" variant="outline" className="ml-auto h-7 border-red-200 text-red-600 hover:bg-red-50" onClick={deleteSelected}><Trash2 className="h-3.5 w-3.5 sm:mr-1" />Delete {selected.length}</Button>
            <Button size="sm" variant="ghost" className="h-7" onClick={() => setPicked(new Set())}>Clear</Button>
          </> : <span>Select all</span>}
        </div>
      )}
      <ul className={cn('divide-y overflow-auto rounded-lg border', maxHeight)}>
        {shown.map((i) => (
          <li key={i.id} className="group px-3 py-1.5">
            <div className="flex items-center gap-2">
              <input type="checkbox" className="h-3.5 w-3.5 shrink-0 accent-[rgb(var(--c-primary))]" checked={picked.has(i.id)} onChange={() => toggle(i.id)} aria-label={`Select ${i.name}`} />
              <input className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1.5 py-1 text-sm text-gray-900 outline-none hover:border-gray-200 focus:border-primary"
                defaultValue={i.name} aria-label={`Rename ${i.name}`}
                onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
                onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== i.name) void run(core.reference.update(kind, i.id, v, i.meta), 'Renamed'); else e.target.value = i.name }} />
              {inUse?.has(i.name) && <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] text-gray-500">In use</span>}
              <button className="shrink-0 rounded-md p-1 text-gray-300 hover:bg-red-50 hover:text-red-600 group-hover:text-gray-500" aria-label={`Delete ${i.name}`} title="Delete"
                onClick={() => run(core.reference.remove(kind, i.id), `“${i.name}” deleted`)}><Trash2 className="h-4 w-4" /></button>
            </div>
            {renderExtra?.(i, (meta) => void run(core.reference.update(kind, i.id, i.name, { ...(i.meta ?? {}), ...meta }), 'Saved'))}
          </li>
        ))}
        {!shown.length && <li className="px-3 py-6 text-center text-xs text-gray-400">{items.length ? 'No matches' : `No ${noun}s yet. Add one above, or paste a list (one per line).`}</li>}
      </ul>
      <p className="text-[11px] text-gray-400">{items.length} {items.length === 1 ? 'value' : 'values'}. Click a name to rename it. Paste several lines to add them all. Values in use can't be deleted.</p>
    </div>
  )
}
