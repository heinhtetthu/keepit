import type { QueryClient, QueryKey } from '@tanstack/react-query'

/** One cached list or item to change right away; `key` matches every query that starts with it. */
export interface Patch<V> { key: QueryKey; update: (old: any, vars: V) => unknown }
type Snapshot = [QueryKey, unknown][]

/**
 * Show a change before the server answers. Spread into useMutation:
 * the cache is patched on click, put back if the server refuses, and reloaded when it is done.
 */
export function optimistic<V>(qc: QueryClient, patches: Patch<V>[], onRefused?: (error: unknown) => void) {
  return {
    onMutate: async (vars: V): Promise<Snapshot> => {
      // Only stop reads that are already on their way: their older answer must not overwrite the change.
      await Promise.all(patches.map((p) => qc.cancelQueries({ queryKey: p.key })))
      const before = patches.flatMap((p) => qc.getQueriesData({ queryKey: p.key }))
      for (const p of patches) qc.setQueriesData({ queryKey: p.key }, (old: unknown) => (old === undefined ? old : p.update(old, vars)))
      return before
    },
    onError: (error: unknown, _vars: V, before: Snapshot | undefined) => {
      for (const [key, data] of before ?? []) qc.setQueryData(key, data)
      onRefused?.(error)
    },
    onSettled: () => { for (const p of patches) void qc.invalidateQueries({ queryKey: p.key }) },
  }
}

type Row = { id: number }
type Page = { items: Row[]; total?: number }
const isPage = (d: unknown): d is Page => !!d && Array.isArray((d as Page).items)

/** Change the rows of a cached list or page (or a single cached item) whose id matches. */
export function patchRows(old: any, ids: number[], change: (row: any) => any): any {
  const map = (rows: Row[]) => rows.map((r) => (ids.includes(r.id) ? change(r) : r))
  if (Array.isArray(old)) return map(old)
  if (isPage(old)) return { ...old, items: map(old.items) }
  if (old && typeof old === 'object' && ids.includes(old.id)) return change(old)
  return old
}

/** Take rows out of a cached list or page. */
export function dropRows(old: any, ids: number[]): any {
  if (Array.isArray(old)) return old.filter((r: Row) => !ids.includes(r.id))
  if (!isPage(old)) return old
  const items = old.items.filter((r) => !ids.includes(r.id))
  return { ...old, items, ...(typeof old.total === 'number' ? { total: Math.max(0, old.total - (old.items.length - items.length)) } : {}) }
}

/** Patches that take a deleted (or restored) row out of these lists; `id` finds the row in what was passed to the mutation. */
export function dropFrom<V>(id: (vars: V) => number | number[], ...lists: string[]): Patch<V>[] {
  return lists.map((k) => ({ key: [k], update: (old, vars) => dropRows(old, [id(vars)].flat()) }))
}

/** Take a row out of the named list inside a cached item, e.g. a repair on its asset. */
export function dropInside(old: any, list: string, id: number): any {
  return Array.isArray(old?.[list]) ? { ...old, [list]: old[list].filter((r: Row) => r.id !== id) } : old
}
