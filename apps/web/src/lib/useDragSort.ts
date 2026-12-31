import { tx } from '@/i18n'
import { useEffect, useRef, useState, type PointerEvent } from 'react'

/**
 * Drag-to-reorder for a short list using pointer events, so it works with a mouse, a pen
 * and touch. Spread `rowProps(key)` on each row and `handleProps(key)` on its grip;
 * `dragging` and `over` let rows show where the item will land.
 */
export function useDragSort(order: string[], onChange: (next: string[]) => void) {
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const latest = useRef({ order, onChange, over })
  latest.current = { order, onChange, over }

  useEffect(() => {
    if (!dragging) return
    const move = (e: globalThis.PointerEvent) => {
      const row = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-drag-key]')
      const key = row?.dataset.dragKey
      if (key && key !== latest.current.over) setOver(key)
    }
    const up = () => {
      const { order: list, onChange: change, over: target } = latest.current
      if (target && target !== dragging) {
        const next = list.filter((k) => k !== dragging)
        next.splice(next.indexOf(target) + (list.indexOf(dragging) < list.indexOf(target) ? 1 : 0), 0, dragging)
        change(next)
      }
      setDragging(null); setOver(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    document.body.style.userSelect = 'none'
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      document.body.style.userSelect = ''
    }
  }, [dragging])

  return {
    dragging,
    over,
    rowProps: (key: string) => ({ 'data-drag-key': key }),
    handleProps: (key: string) => ({
      role: 'button' as const,
      'aria-label': tx('settings:dragToReorder'),
      style: { touchAction: 'none' as const },
      onPointerDown: (e: PointerEvent) => { e.preventDefault(); setDragging(key); setOver(key) },
    }),
  }
}
