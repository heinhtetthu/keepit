import { tx, said } from '@/i18n'
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, ChevronRight, ChevronsDownUp, ChevronsUpDown, Copy, CornerDownRight, CornerLeftUp, FolderInput, Pencil, Plus, Search, Tag, Trash2 } from 'lucide-react'
import { errorMessage, keys, movePlaces, moveUsage, useApi, useInvalidateAssets, type ReferenceItem, type Spot } from '@workspace/core'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import Combobox from '@/components/ui/combobox'
import Modal from '@/components/ui/modal'
import RowMenu from '@/components/ui/menu'
import { toast } from '@/components/ui/toaster'
import { useList } from '@/components/ListPicker'
import { useConfirm } from '@/components/assets/shared'
import { VENDOR_ROLES } from '@/lib/vendors'
import { cn } from '@/lib/utils'
import type { ListInfo } from './ListsSettings'
import { step, usePlaceDrag } from './placeDrag'

const TOP = '__top__'
const usageText = (u: Record<string, number>) => Object.entries(u).filter(([, n]) => n)
  .map(([what, n]) => said(`${n} ${n === 1 ? what.replace(/s$/, '') : what}`)).join(', ')

/**
 * One list, on its own: add (or paste several), search, rename, delete, and for locations and
 * regions put values inside each other by dragging, and duplicate them. Renaming or moving a place changes the assets and
 * employees that use it; the server refuses to delete values in use and says where.
 */
export default function ManagedList({ list, picker }: { list: ListInfo; picker: ReactNode }) {
  const { kind, noun, nouns, layers } = list
  const core = useApi()
  const qc = useQueryClient()
  const invalidateAssets = useInvalidateAssets()
  const items = useList(kind)
  const { data: used = {} } = useQuery({ queryKey: ['reference-usage', kind], queryFn: () => core.reference.usage(kind) })
  const [name, setName] = useState('')
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [flipped, setFlipped] = useState<Set<number>>(new Set())
  const [allOpen, setAllOpen] = useState<boolean | null>(null)
  const [renaming, setRenaming] = useState<number | null>(null)
  const [addingIn, setAddingIn] = useState<number | null>(null)
  const [tagging, setTagging] = useState<number | null>(null)
  const [moving, setMoving] = useState<ReferenceItem[] | null>(null)
  const { confirm, dialog } = useConfirm()

  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: keys.reference }), qc.invalidateQueries({ queryKey: ['reference-usage', kind] }), layers ? invalidateAssets() : null])
  const run = (p: Promise<unknown>, msg: string) => p.then(() => { toast.success(msg); return refresh() }).catch((e) => toast.error(errorMessage(e)))

  // ---- layers: who is inside whom, how deep, and what is used at or below each value
  const tree = useMemo(() => {
    const kids = new Map<number, ReferenceItem[]>()
    for (const i of items) if (i.parent_id) kids.set(i.parent_id, [...(kids.get(i.parent_id) ?? []), i])
    const byId = new Map(items.map((i) => [i.id, i]))
    const above = (i: ReferenceItem): number[] => { const p = i.parent_id ? byId.get(i.parent_id) : undefined; return p ? [...above(p), p.id] : [] }
    const inside = (id: number): ReferenceItem[] => (kids.get(id) ?? []).flatMap((k) => [k, ...inside(k.id)])
    return { kids, above, inside }
  }, [items])
  const total = (i: ReferenceItem) => {
    const sum: Record<string, number> = {}
    for (const x of [i, ...tree.inside(i.id)]) for (const [what, n] of Object.entries(used[x.path.toLowerCase()] ?? {})) sum[what] = (sum[what] ?? 0) + n
    return sum
  }
  const needle = q.trim().toLowerCase()
  const openByDefault = allOpen ?? items.length <= 40
  const isOpen = (id: number) => !!needle || openByDefault !== flipped.has(id)
  const setOpen = (id: number, open: boolean) => setFlipped((s) => { const n = new Set(s); if (open === openByDefault) n.delete(id); else n.add(id); return n })
  const shown = useMemo(() => {
    if (!needle) return items
    const keep = new Set<number>()
    // A match brings along what it is inside, so you can see where it is.
    for (const i of items) if (i.name.toLowerCase().includes(needle)) { keep.add(i.id); tree.above(i).forEach((id) => keep.add(id)) }
    return items.filter((i) => keep.has(i.id))
  }, [items, needle, tree])
  const rows = shown.filter((i) => tree.above(i).every(isOpen))
  const hasLayers = tree.kids.size > 0

  // ---- actions
  const add = async (names: string[], parent: number | null = null) => {
    const clean = [...new Set(names.map((n) => n.trim()).filter(Boolean))]
    if (!clean.length) return false
    try {
      if (clean.length === 1) toast.success(tx('settings:pathAdded', { path: (await core.reference.add(kind, clean[0], undefined, parent)).path }))
      else {
        const { added } = await core.reference.bulkAdd(kind, clean, parent)
        toast.success(added ? added < clean.length ? tx('settings:addedAddedCountAlreadyInThe', { added, count: clean.length - added }) : tx('settings:addedAdded', { added }) : tx('settings:allOfThemAreAlreadyIn'))
      }
      if (parent) setOpen(parent, true)
      void refresh()
      return true
    } catch (e) { toast.error(errorMessage(e)); return false }
  }
  const pasted = (e: React.ClipboardEvent, parent: number | null = null) => {
    const text = e.clipboardData.getData('text')
    if (text.trim().includes('\n')) { e.preventDefault(); void add(text.split(/\r?\n/), parent) }
  }
  const remove = async (gone: ReferenceItem[]) => {
    const ids = new Set(gone.flatMap((i) => [i.id, ...tree.inside(i.id).map((x) => x.id)]))
    const before = qc.getQueryData<Record<string, ReferenceItem[]>>(keys.reference)
    if (before) qc.setQueryData(keys.reference, { ...before, [kind]: before[kind].filter((i) => !ids.has(i.id)) })
    try {
      await core.reference.removeMany(kind, gone.map((i) => i.id))
      setPicked(new Set())
      toast.success(gone.length === 1 ? tx('settings:nameDeleted', { name: gone[0].name }) : tx('settings:countDeleted', { count: gone.length }))
      void refresh()
    } catch (e) { qc.setQueryData(keys.reference, before); toast.error(errorMessage(e)) }
  }
  const askRemove = (gone: ReferenceItem[]) => {
    const extra = new Set(gone.flatMap((i) => tree.inside(i.id).map((x) => x.id)))
    gone.forEach((i) => extra.delete(i.id))
    confirm(gone.length === 1 ? tx('settings:deleteName', { name: gone[0].name }) : tx('settings:deleteCountNouns', { count: gone.length, nouns }),
      [extra.size > 0 && tx('settings:thisAlsoDeletesTheSizeNoun', { size: extra.size, noun: extra.size === 1 ? noun : nouns }), gone.length + extra.size > 1 ? tx('settings:nothingIsDeletedIfAnyOf') : tx('settings:itIsOnlyDeletedIfNothing')].filter(Boolean).join(' '),
      () => remove(gone), tx('common:delete'))
  }
  const toggle = (id: number) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const selected = items.filter((i) => picked.has(i.id))
  const allShown = rows.length > 0 && rows.every((i) => picked.has(i.id))
  const saveMeta = (i: ReferenceItem, meta: Record<string, unknown>) => void run(core.reference.update(kind, i.id, i.name, { ...(i.meta ?? {}), ...meta }), tx('settings:saved'))
  const rename = (i: ReferenceItem, to: string) => {
    setRenaming(null)
    if (to.trim() && to.trim() !== i.name) void run(core.reference.update(kind, i.id, to.trim(), i.meta), tx('settings:renamed'))
  }

  // ---- dragging: the list and the numbers change at once, the server follows (one move after the other)
  type Move = { ids: number[]; spot: Spot }
  const moves = useMutation({
    mutationKey: ['reference-move', kind], scope: { id: `reference-move-${kind}` },
    mutationFn: ({ ids, spot }: Move) => core.reference.move(kind, ids, spot.parent, spot.before),
    onMutate: async ({ ids, spot }) => {
      await Promise.all([qc.cancelQueries({ queryKey: keys.reference }), qc.cancelQueries({ queryKey: ['reference-usage', kind] })])
      const lists = qc.getQueryData<Record<string, ReferenceItem[]>>(keys.reference)
      if (!lists) return
      const after = movePlaces(lists[kind], ids, spot)
      qc.setQueryData(keys.reference, { ...lists, [kind]: after })
      qc.setQueryData<Record<string, Record<string, number>>>(['reference-usage', kind], (u) => u && moveUsage(u, lists[kind], after))
      if (spot.parent !== null) setOpen(spot.parent, true)
    },
    onSuccess: ({ moved }, { ids, spot }) => {
      if (!moved) return  // only the order changed, which the list shows
      const what = ids.length === 1 ? items.find((i) => i.id === ids[0])?.name ?? '' : tx('common:countSelected', { count: ids.length })
      const into = items.find((i) => i.id === spot.parent)
      toast.success(into ? tx('settings:whatIsNowInsidePlace', { what, place: into.path }) : tx('settings:whatIsNowAtTheTop', { what }))
    },
    onError: (e) => toast.error(errorMessage(e)),
    onSettled: () => { if (qc.isMutating({ mutationKey: ['reference-move', kind] }) === 1) void refresh() },
  })
  const place = (ids: number[], spot: Spot) => {
    const after = movePlaces(items, ids, spot)
    if (after.some((i, n) => i.id !== items[n].id || i.parent_id !== items[n].parent_id)) moves.mutate({ ids, spot })
  }
  const canDrag = !!layers && !needle && items.length > 1
  const drag = usePlaceDrag({
    items, isOpen, onDrop: place,
    // What is inside a ticked place goes along with it.
    ids: (id) => (picked.has(id) ? selected.filter((i) => !tree.above(i).some((a) => picked.has(a))).map((i) => i.id) : [id]),
  })
  const lifted = (i: ReferenceItem) => !!drag.moving && [i.id, ...tree.above(i)].some((id) => drag.moving!.includes(id))
  const moveOut = (i: ReferenceItem) => { const spot = step(items, i, 'out'); if (spot) place([i.id], spot) }
  const duplicate = (i: ReferenceItem) => void core.reference.duplicate(kind, i.id)
    .then(async (made) => { toast.success(tx('settings:pathAdded', { path: made.path })); await refresh(); setRenaming(made.id) })
    .catch((e) => toast.error(errorMessage(e)))

  return (
    <section className="min-w-0 rounded-xl border bg-white shadow-soft">
      <header className="flex flex-col gap-x-4 gap-y-2 px-4 pb-3 pt-4 sm:flex-row sm:items-center sm:px-5">
        {picker}
        <p className="min-w-0 flex-1 text-xs leading-relaxed text-gray-500">{list.description}</p>
      </header>

      <div className="space-y-3 border-b px-4 pb-4 sm:px-5">
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void add([name]).then((ok) => ok && setName('')) }}>
          <Input placeholder={tx('settings:addANounEGExample', { noun, example: list.example })} value={name} onChange={(e) => setName(e.target.value)} onPaste={pasted} aria-label={tx('settings:addANoun', { noun })} />
          <Button type="submit" disabled={!name.trim()}><Plus className="h-4 w-4 sm:mr-1" /><span className="max-sm:sr-only">{tx('common:add')}</span></Button>
        </form>
        <p className="text-xs text-gray-500">{layers ? tx('settings:useToAddLayersInOne', { noun }) : tx('settings:toAddManyPasteAList', { noun })}{canDrag && ` ${tx('settings:dragByTheHandleToMove', { noun })}`}</p>
      </div>

      {items.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b bg-gray-50/60 px-4 py-2 sm:px-5">
          <label className="flex cursor-pointer items-center gap-2 text-xs text-gray-500">
            <input type="checkbox" className="h-4 w-4 accent-primary" checked={allShown} onChange={() => setPicked(allShown ? new Set() : new Set(rows.map((i) => i.id)))} />{tx('settings:selectAll')}
          </label>
          {hasLayers && !needle && (
            <button type="button" className="press inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-gray-500 hover:bg-gray-100 hover:text-gray-900"
              onClick={() => { setAllOpen(!openByDefault); setFlipped(new Set()) }}>
              {openByDefault ? <><ChevronsDownUp className="h-3.5 w-3.5" />{tx('settings:collapseAll')}</> : <><ChevronsUpDown className="h-3.5 w-3.5" />{tx('settings:expandAll')}</>}
            </button>
          )}
          <div className="relative ml-auto w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
            <Input className="h-9 pl-8 text-sm" placeholder={tx('settings:searchCountNoun', { count: items.length, noun: items.length === 1 ? noun : nouns })} value={q} onChange={(e) => setQ(e.target.value)} aria-label={tx('settings:searchNouns', { nouns })} />
          </div>
        </div>
      )}

      <ul className="divide-y">
        {rows.map((i) => {
          const kids = tree.kids.get(i.id)?.length ?? 0
          const depth = tree.above(i).length
          const uses = usageText(total(i))
          return (
            <li key={i.id}>
              <div data-place={i.id} className={cn('group relative flex min-h-[48px] items-center gap-2 px-4 py-1.5 sm:px-5', picked.has(i.id) ? 'bg-primary-soft/60' : !drag.moving && 'hover:bg-gray-50', lifted(i) && 'opacity-40')}>
                {drag.mark(i.id)}
                {canDrag && drag.handle(i)}
                <input type="checkbox" className="h-4 w-4 shrink-0 accent-primary" checked={picked.has(i.id)} onChange={() => toggle(i.id)} aria-label={tx('settings:selectPath', { path: i.path })} />
                {hasLayers && (
                  <span className="flex shrink-0 items-center" style={{ paddingLeft: `${depth * 1.25}rem` }}>
                    {kids ? (
                      <button type="button" aria-expanded={isOpen(i.id)} aria-label={`${isOpen(i.id) ? tx('settings:collapse') : tx('settings:expand')} ${i.name}`} onClick={() => setOpen(i.id, !isOpen(i.id))}
                        className="press flex h-7 w-7 items-center justify-center rounded-md text-gray-500 hover:bg-gray-200/70">
                        <ChevronRight className={cn('h-4 w-4 transition-transform', isOpen(i.id) && 'rotate-90')} />
                      </button>
                    ) : <span className="h-7 w-7" />}
                  </span>
                )}
                <div className="min-w-0 flex-1 sm:flex sm:flex-wrap sm:items-center sm:gap-x-3">
                  {renaming === i.id ? <Inline value={i.name} label={tx('settings:renameName', { name: i.name })} onSave={(v) => rename(i, v)} onCancel={() => setRenaming(null)} /> : (
                    <button type="button" title={tx('settings:clickToRename')} onClick={() => setRenaming(i.id)}
                      className={cn('max-w-full break-words rounded-md text-left text-sm text-gray-900 hover:text-primary', kids > 0 && 'font-medium')}>{i.name}</button>
                  )}
                  <p className="text-xs text-gray-500">{[kids > 0 && !isOpen(i.id) && tx('settings:insideCount', { count: tree.inside(i.id).length }), uses || (kids ? null : tx('settings:notUsed'))].filter(Boolean).join(' · ')}</p>
                  {kind === 'vendor' && <Tags item={i} open={tagging === i.id} onOpen={() => setTagging(tagging === i.id ? null : i.id)} save={(m) => saveMeta(i, m)} />}
                  {kind === 'asset_type' && <UsefulLife item={i} save={(m) => saveMeta(i, m)} />}
                </div>
                {layers && (
                  <Button type="button" size="sm" variant="ghost" className="shrink-0 text-gray-500 max-sm:hidden" onClick={() => { setAddingIn(i.id); setOpen(i.id, true) }}>
                    <Plus className="mr-1 h-3.5 w-3.5" />{tx('settings:addInside')}
                  </Button>
                )}
                <RowMenu label={tx('common:actionsForName', { name: i.name })} items={[
                  { label: tx('settings:addInside'), icon: <CornerDownRight />, onSelect: () => { setAddingIn(i.id); setOpen(i.id, true) }, hidden: !layers },
                  { label: tx('settings:rename'), icon: <Pencil />, onSelect: () => setRenaming(i.id) },
                  { label: tx('settings:duplicate'), icon: <Copy />, onSelect: () => duplicate(i), hidden: !layers },
                  { label: tx('settings:whatTheyDo'), icon: <Tag />, onSelect: () => setTagging(i.id), hidden: kind !== 'vendor' },
                  { label: tx('settings:moveTo'), icon: <FolderInput />, onSelect: () => setMoving([i]), hidden: !layers },
                  { label: tx('settings:moveOutOfName', { name: items.find((p) => p.id === i.parent_id)?.name ?? '' }), icon: <CornerLeftUp />, onSelect: () => moveOut(i), hidden: !layers || i.parent_id === null },
                  { label: tx('common:delete'), icon: <Trash2 />, danger: true, divider: true, onSelect: () => askRemove([i]) },
                ]} />
              </div>
              {addingIn === i.id && (
                <AddInside depth={depth + 1} parent={i.name} onPaste={(e) => pasted(e, i.id)} onAdd={(v) => add([v], i.id)} onClose={() => setAddingIn(null)} />
              )}
            </li>
          )
        })}
        {!rows.length && (
          <li className="px-5 py-12 text-center text-sm text-gray-500">
            {items.length ? tx('settings:noMatches') : <>{layers ? tx('settings:noNounsYetStartWithThe', { nouns }) : tx('settings:noNounsYetAddTheFirst', { nouns })}</>}
          </li>
        )}
      </ul>

      {selected.length > 0 && createPortal(
        <div className="fixed bottom-20 left-1/2 z-[80] flex max-w-[calc(100vw-1rem)] -translate-x-1/2 animate-sheet-up items-center gap-1.5 rounded-xl border bg-white/95 px-3 py-2 shadow-xl backdrop-blur lg:bottom-4">
          <span className="mr-1 whitespace-nowrap text-sm font-semibold">{tx('common:countSelected', { count: selected.length })}</span>
          {layers && <Button size="sm" variant="outline" onClick={() => setMoving(selected)}><FolderInput className="mr-1 h-3.5 w-3.5 max-sm:hidden" />{tx('settings:move')}</Button>}
          <Button size="sm" variant="outline" className="text-red-600 hover:bg-red-50" onClick={() => askRemove(selected)}><Trash2 className="mr-1 h-3.5 w-3.5 max-sm:hidden" />{tx('common:delete')}</Button>
          <Button size="sm" variant="ghost" className="text-gray-500" onClick={() => setPicked(new Set())}>{tx('common:clear')}</Button>
        </div>, document.body)}
      {moving && <MoveDialog moving={moving} items={items} inside={(id) => tree.inside(id)} noun={noun} nouns={nouns} onClose={() => setMoving(null)}
        onMove={(to) => { setMoving(null); if (to) setOpen(to, true); void run(core.reference.move(kind, moving.map((i) => i.id), to).then(() => setPicked(new Set())), tx('settings:moved')) }} />}
      {drag.ghost}
      {dialog}
    </section>
  )
}

/** A name being edited in place: Enter or leaving saves, Escape cancels. */
function Inline({ value, label, onSave, onCancel }: { value: string; label: string; onSave: (v: string) => void; onCancel: () => void }) {
  const [v, setV] = useState(value)
  return <Input autoFocus className="h-9 w-full sm:w-72" value={v} aria-label={label} onFocus={(e) => e.target.select()} onChange={(e) => setV(e.target.value)} onBlur={() => onSave(v)}
    onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.stopPropagation(); onCancel() } }} />
}

/** The box under a place that adds to it; it stays open to add several in a row. */
function AddInside({ depth, parent, onAdd, onPaste, onClose }: { depth: number; parent: string; onAdd: (v: string) => Promise<boolean>; onPaste: (e: React.ClipboardEvent) => void; onClose: () => void }) {
  const [v, setV] = useState('')
  return (
    <form className="flex items-center gap-2 bg-primary-soft/40 px-4 py-2 sm:pl-[var(--indent)] sm:pr-5" style={{ '--indent': `calc(2.75rem + ${depth} * 1.25rem)` } as CSSProperties}
      onSubmit={(e) => { e.preventDefault(); if (v.trim()) void onAdd(v).then((ok) => ok && setV('')) }}>
      <Input autoFocus className="h-9 min-w-0 flex-1 bg-white" placeholder={tx('settings:addInsideParent', { parent })} aria-label={tx('settings:addInsideParent', { parent })} value={v} onChange={(e) => setV(e.target.value)} onPaste={onPaste}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }} />
      <Button type="submit" size="sm" disabled={!v.trim()}>{tx('common:add')}</Button>
      <Button type="button" size="sm" variant="ghost" className="text-gray-500" onClick={onClose}>{tx('common:done')}</Button>
    </form>
  )
}

function MoveDialog({ moving, items, inside, noun, nouns, onMove, onClose }: {
  moving: ReferenceItem[]; items: ReferenceItem[]; inside: (id: number) => ReferenceItem[]; noun: string; nouns: string; onMove: (to: number | null) => void; onClose: () => void
}) {
  const [to, setTo] = useState<string | null>(null)
  const banned = new Set(moving.flatMap((i) => [i.id, ...inside(i.id).map((x) => x.id)]))
  const options = [{ value: TOP, label: tx('settings:topLevel') }, ...items.filter((i) => !banned.has(i.id)).map((i) => ({ value: String(i.id), label: i.path }))]
  return (
    <Modal title={moving.length === 1 ? tx('settings:moveName', { name: moving[0].name }) : tx('settings:moveCountNouns', { count: moving.length, nouns })} onClose={onClose} footer={<>
      <Button variant="outline" onClick={onClose}>{tx('common:cancel')}</Button>
      <Button disabled={!to} onClick={() => onMove(to === TOP ? null : Number(to))}>{tx('settings:move')}</Button>
    </>}>
      <div className="space-y-3">
        <p className="text-sm text-gray-600">{tx('settings:everythingInsideMovesAlongAndWhatever', { noun })}</p>
        <div className="space-y-1"><p className="text-xs font-medium text-gray-600">{tx('settings:putItInside')}</p>
          <Combobox options={options} value={to} onChange={(v) => setTo(v)} placeholder={tx('settings:chooseANoun', { noun })} searchPlaceholder={tx('settings:searchNouns2', { nouns })} /></div>
      </div>
    </Modal>
  )
}

/** What a vendor does: chosen tags, and all of them to tick while open. */
function Tags({ item, open, onOpen, save }: { item: ReferenceItem; open: boolean; onOpen: () => void; save: (m: Record<string, unknown>) => void }) {
  const roles = (item.meta?.roles as string[] | undefined) ?? []
  const chip = 'inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px]'
  let body: ReactNode
  if (open) body = <>
    {VENDOR_ROLES.map((r) => {
      const on = roles.includes(r.key)
      return (
        <button key={r.key} type="button" aria-pressed={on} onClick={() => save({ roles: on ? roles.filter((x) => x !== r.key) : [...roles, r.key] })}
          className={cn(chip, 'press', on ? 'border-primary bg-primary-soft text-primary' : 'border-dashed text-gray-600 hover:border-gray-300')}>
          {on ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}{r.label}
        </button>
      )
    })}
    <button type="button" className="press px-1.5 text-xs font-medium text-primary" onClick={onOpen}>{tx('common:done')}</button>
  </>
  else body = <>
    {VENDOR_ROLES.filter((r) => roles.includes(r.key)).map((r) => <span key={r.key} className={cn(chip, 'bg-gray-50 text-gray-600')}>{r.label}</span>)}
    <button type="button" className={cn(chip, 'press border-dashed text-gray-500 hover:text-gray-900')} onClick={onOpen}><Tag className="h-3 w-3" />{roles.length ? tx('common:edit') : tx('settings:sayWhatTheyDo')}</button>
  </>
  return <div className="flex flex-wrap items-center gap-1 max-sm:mt-1" role="group" aria-label={tx('settings:whatNameDoes', { name: item.name })}>{body}</div>
}

function UsefulLife({ item, save }: { item: ReferenceItem; save: (m: Record<string, unknown>) => void }) {
  const life = item.meta?.useful_life_months as number | undefined
  return (
    <label className="flex items-center gap-1.5 text-xs text-gray-500 max-sm:mt-1 sm:ml-auto">
      {tx('settings:usefulLife')}
      <input type="number" min={1} max={50} step={0.5} className="h-8 w-16 rounded-lg border bg-white px-2 text-right text-sm tabular-nums text-gray-900 outline-none focus:border-primary"
        key={life ?? 'none'} defaultValue={life ? +(life / 12).toFixed(1) : ''} placeholder="-" aria-label={tx('settings:usefulLifeOfNameInYears', { name: item.name })}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
        onBlur={(e) => {
          const m = e.target.value.trim() ? Math.round(Number(e.target.value) * 12) : null
          if (m !== (life ?? null) && (m === null || (m >= 1 && m <= 600))) save({ useful_life_months: m })
        }} />
      {tx('settings:years')}
    </label>
  )
}
