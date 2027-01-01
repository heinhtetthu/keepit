import { tx } from '@/i18n'
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as Press } from 'react'
import { createPortal } from 'react-dom'
import { GripVertical } from 'lucide-react'
import { dropSpot, type ReferenceItem, type Spot } from '@workspace/core'
import { cn } from '@/lib/utils'

/** One layer, in pixels: how far sideways the pointer goes to move one layer in or out. */
const STEP = 20

interface Drag { ids: number[]; x: number; y: number; spot: Spot | null }

/**
 * Dragging places by their handle, with a mouse, a finger or the arrow keys. Dropping on a row puts
 * them inside it, between rows beside it, and moving left or right takes them out or further in.
 */
export function usePlaceDrag({ items, ids: together, isOpen, onDrop }: {
  items: ReferenceItem[]
  /** What moves when this one is dragged: itself, or everything ticked with it. */
  ids: (id: number) => number[]
  isOpen: (id: number) => boolean
  onDrop: (ids: number[], spot: Spot) => void
}) {
  const [drag, setDrag] = useState<Drag | null>(null)
  const stop = useRef<(() => void) | null>(null)
  const now = useRef({ items, isOpen, onDrop })
  now.current = { items, isOpen, onDrop }
  useEffect(() => () => stop.current?.(), [])

  const depthOf = (id: number | null): number => {
    const i = id === null ? undefined : now.current.items.find((x) => x.id === id)
    return i ? depthOf(i.parent_id) + 1 : 0
  }

  const start = (id: number, e: Press<HTMLButtonElement>) => {
    // Control-click on a Mac opens a menu, which would take the release with it.
    if (e.button !== 0 || !e.isPrimary || e.ctrlKey) return
    stop.current?.() // a drag that never got its end must not block the next one
    const grip = e.currentTarget, pointer = e.pointerId, from = { x: e.clientX, y: e.clientY }, ids = together(id), startDepth = depthOf(id) - 1
    let box: HTMLElement | null = grip.parentElement
    while (box && !(/(auto|scroll)/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight)) box = box.parentElement
    // Rows are found in their middle: the handle is at the edge, so going left leaves them.
    const own = grip.closest('[data-place]')!.getBoundingClientRect(), across = own.left + own.width / 2
    let at = from, moving = false, frame = 0, spot: Spot | null = null
    const look = () => {
      const row = document.elementFromPoint(across, at.y)?.closest<HTMLElement>('[data-place]')
      spot = null
      if (row) {
        const r = row.getBoundingClientRect(), part = (at.y - r.top) / r.height
        spot = dropSpot(now.current.items, ids, Number(row.dataset.place), part < 0.28 ? 'top' : part > 0.72 ? 'bottom' : 'middle', startDepth + Math.round((at.x - from.x) / STEP), now.current.isOpen)
      }
      setDrag({ ids, ...at, spot })
    }
    // Near the top or bottom edge the page scrolls by itself.
    const scroll = () => {
      if (box) {
        const r = box.getBoundingClientRect(), bar = document.querySelector('[data-bottom-nav]')?.getBoundingClientRect()
        const top = r.top + 48, bottom = (bar?.height ? Math.min(bar.top, r.bottom) : r.bottom) - 48
        const by = at.y < top ? at.y - top : at.y > bottom ? at.y - bottom : 0
        if (by) { box.scrollTop += Math.max(-14, Math.min(14, by / 4)); look() }
      }
      frame = requestAnimationFrame(scroll)
    }
    const move = (m: PointerEvent) => {
      if (m.pointerId !== pointer) return
      if (m.pointerType === 'mouse' && !(m.buttons & 1)) { finish(); return } // let go where the browser did not tell us
      at = { x: m.clientX, y: m.clientY }
      if (!moving) {
        if (Math.hypot(at.x - from.x, at.y - from.y) < 5) return
        moving = true
        frame = requestAnimationFrame(scroll)
      }
      look()
    }
    const end = () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', drop)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('blur', end)
      window.removeEventListener('contextmenu', noMenu, true)
      grip.removeEventListener('lostpointercapture', hold)
      document.removeEventListener('keydown', escape, true)
      stop.current = null
      setDrag(null)
    }
    const finish = () => { const to = moving ? spot : null; end(); if (to) now.current.onDrop(ids, to) }
    const drop = (u: PointerEvent) => { if (u.pointerId === pointer) finish() }
    const cancel = (c: PointerEvent) => { if (c.pointerId === pointer) end() }
    const noMenu = (c: Event) => c.preventDefault()
    // When the list is drawn again the row can move, and the browser lets go of its handle.
    const hold = () => { try { if (grip.isConnected) grip.setPointerCapture(pointer) } catch { /* already released */ } }
    const escape = (k: globalThis.KeyboardEvent) => { if (k.key === 'Escape') { k.stopPropagation(); end() } }
    hold()
    // On the window, not the handle: the release must arrive even when the handle is gone.
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', drop)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('blur', end)
    window.addEventListener('contextmenu', noMenu, true)
    grip.addEventListener('lostpointercapture', hold)
    document.addEventListener('keydown', escape, true)
    stop.current = end
  }

  const byKey = (item: ReferenceItem, e: KeyboardEvent) => {
    const to = e.key === 'ArrowUp' ? 'up' : e.key === 'ArrowDown' ? 'down' : e.key === 'ArrowLeft' ? 'out' : e.key === 'ArrowRight' ? 'in' : null
    if (!to) return
    e.preventDefault()
    const spot = step(items, item, to)
    if (!spot) return
    onDrop([item.id], spot)
    window.setTimeout(() => document.querySelector<HTMLElement>(`[data-grip="${item.id}"]`)?.focus(), 60)
  }

  const handle = (item: ReferenceItem) => (
    <button type="button" data-grip={item.id} aria-label={tx('settings:dragName', { name: item.name })} title={tx('settings:dragOrUseTheArrowKeys')}
      onPointerDown={(e) => start(item.id, e)} onKeyDown={(e) => byKey(item, e)}
      className={cn('-mx-1 flex h-8 w-6 shrink-0 touch-none select-none items-center justify-center rounded-md text-gray-400 hover:bg-gray-200/70 hover:text-gray-700', drag ? 'cursor-grabbing' : 'cursor-grab')}>
      <GripVertical className="h-4 w-4" />
    </button>
  )

  // ---- where it would land: a line between two rows, or a frame around the place it goes into
  const spot = drag?.spot
  const inside = (id: number | null): ReferenceItem[] => items.filter((i) => i.parent_id === id)
  let line: { row: number; edge: 'top' | 'bottom'; depth: number } | null = null
  if (spot) {
    const depth = depthOf(spot.parent)
    if (spot.before !== null) line = { row: spot.before, edge: 'top', depth }
    else {
      let last = inside(spot.parent).pop()
      if (last && (spot.parent === null || isOpen(spot.parent))) {
        for (let next = inside(last.id).pop(); next && isOpen(last.id); next = inside(last.id).pop()) last = next
        line = { row: last.id, edge: 'bottom', depth }
      }
    }
  }
  const mark = (id: number) => (
    <>
      {line?.row === id && <span aria-hidden="true" className={cn('pointer-events-none absolute right-4 z-10 h-0.5 rounded-full bg-primary', line.edge === 'top' ? '-top-px' : '-bottom-px')} style={{ left: `calc(3.5rem + ${line.depth * 1.25}rem)` }} />}
      {spot?.parent === id && <span aria-hidden="true" className="pointer-events-none absolute inset-0.5 rounded-lg border-2 border-primary/60 bg-primary/5" />}
    </>
  )
  const first = drag && items.find((i) => i.id === drag.ids[0])
  const target = spot?.parent ? items.find((i) => i.id === spot.parent) : null
  const ghost = drag && first && createPortal(
    <div aria-hidden="true" className="pointer-events-none fixed z-[90] max-w-[16rem] rounded-xl border bg-white px-3 py-2 shadow-pop"
      style={{ left: Math.max(8, Math.min(drag.x + 14, window.innerWidth - 264)), top: Math.min(drag.y + 14, window.innerHeight - 70) }}>
      <p className="truncate text-sm font-medium text-gray-900">{drag.ids.length > 1 ? tx('common:countSelected', { count: drag.ids.length }) : first.name}</p>
      {spot && <p className="truncate text-xs text-primary">{target ? tx('settings:insidePlace', { name: target.name }) : tx('settings:topLevel')}</p>}
    </div>, document.body)
  return { handle, mark, ghost, moving: drag?.ids }
}

/** One step with the arrow keys or the menu: up, down, into the one above, or out of the place it is in. */
export function step(items: ReferenceItem[], item: ReferenceItem, to: 'up' | 'down' | 'in' | 'out'): Spot | null {
  const beside = (i: ReferenceItem) => items.filter((x) => x.parent_id === i.parent_id)
  const all = beside(item), at = all.findIndex((i) => i.id === item.id)
  if (to === 'up') return at > 0 ? { parent: item.parent_id, before: all[at - 1].id } : null
  if (to === 'down') return at < all.length - 1 ? { parent: item.parent_id, before: all[at + 2]?.id ?? null } : null
  if (to === 'in') return at > 0 ? { parent: all[at - 1].id, before: null } : null
  const parent = items.find((i) => i.id === item.parent_id)
  if (!parent) return null
  const above = beside(parent)
  return { parent: parent.parent_id, before: above[above.findIndex((i) => i.id === parent.id) + 1]?.id ?? null }
}
