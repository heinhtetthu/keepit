import type { ReferenceItem } from './types'

/** Where dragged places go: inside `parent` (null: the top level), right before `before` (null: at the end). */
export interface Spot { parent: number | null; before: number | null }

const LAYER = ' > '

/** The list after a move, in the order the server sends it, each value followed by what is inside it, with new paths. */
export function movePlaces(items: ReferenceItem[], ids: number[], { parent, before }: Spot): ReferenceItem[] {
  const moving = new Set(ids)
  const kids = new Map<number | null, ReferenceItem[]>()
  for (const i of items) if (!moving.has(i.id)) kids.set(i.parent_id, [...(kids.get(i.parent_id) ?? []), i])
  const there = [...(kids.get(parent) ?? [])]
  const at = before === null ? -1 : there.findIndex((i) => i.id === before)
  there.splice(at < 0 ? there.length : at, 0, ...items.filter((i) => moving.has(i.id)).map((i) => ({ ...i, parent_id: parent })))
  kids.set(parent, there)
  const walk = (id: number | null, above: string): ReferenceItem[] => (kids.get(id) ?? []).flatMap((i) => {
    const path = above + i.name
    return [path === i.path ? i : { ...i, path }, ...walk(i.id, path + LAYER)]
  })
  return walk(null, '')
}

/** What each place is used for is kept by path, so the numbers move along with it. */
export function moveUsage<T>(used: Record<string, T>, before: ReferenceItem[], after: ReferenceItem[]): Record<string, T> {
  const old = new Map(before.map((i) => [i.id, i.path.toLowerCase()]))
  const out: Record<string, T> = {}
  for (const i of after) { const n = used[old.get(i.id) ?? '']; if (n) out[i.path.toLowerCase()] = n }
  return out
}

/**
 * Where a drop lands. `over` is the row under the pointer and `part` the third of it that is hit;
 * `depth` is how deep the pointer has gone by moving sideways, which decides how far out of a
 * place to go below its last row. Null: dropping here changes nothing or is not possible.
 */
export function dropSpot(items: ReferenceItem[], ids: number[], over: number, part: 'top' | 'middle' | 'bottom', depth: number, open: (id: number) => boolean): Spot | null {
  const byId = new Map(items.map((i) => [i.id, i]))
  const beside = (i: ReferenceItem) => items.filter((x) => x.parent_id === i.parent_id)
  const depthOf = (i: ReferenceItem): number => { const p = i.parent_id === null ? undefined : byId.get(i.parent_id); return p ? depthOf(p) + 1 : 0 }
  const moving = new Set(ids)
  const inMoving = (i: ReferenceItem | undefined): boolean => !!i && (moving.has(i.id) || inMoving(i.parent_id === null ? undefined : byId.get(i.parent_id)))
  let row = byId.get(over)
  if (!row) return null
  // On itself: moving sideways takes it out of its place, or into the one above it.
  const self = inMoving(row)
  if (self) {
    while (row && !moving.has(row.id)) row = byId.get(row.parent_id!)
    if (!row) return null
    const d = depthOf(row)
    if (depth > d) {
      const above = beside(row).slice(0, beside(row).findIndex((x) => x.id === row!.id)).filter((x) => !moving.has(x.id)).pop()
      return above ? { parent: above.id, before: null } : null
    }
    if (depth >= d || row.parent_id === null) return null
    row = byId.get(row.parent_id)!
    while (row.parent_id !== null && depth < depthOf(row)) row = byId.get(row.parent_id)!
    part = 'bottom'
  }
  if (part === 'middle') return { parent: row.id, before: null }
  const next = (i: ReferenceItem) => { const all = beside(i).filter((x) => !moving.has(x.id) || x.id === i.id); return all[all.findIndex((x) => x.id === i.id) + 1]?.id ?? null }
  if (part === 'top') return { parent: row.parent_id, before: row.id }
  const inside = items.filter((i) => i.parent_id === row!.id && !moving.has(i.id))
  if (!self && inside.length && open(row.id)) return { parent: row.id, before: inside[0].id }
  while (!self && row.parent_id !== null && next(row) === null && depth < depthOf(row)) row = byId.get(row.parent_id)!
  return { parent: row.parent_id, before: next(row) }
}
