import { ReactNode, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'

const phone = () => window.matchMedia('(max-width: 639px)')
/** True on phone-sized screens, where menus open from the bottom instead of next to their button. */
export function useIsPhone() {
  return useSyncExternalStore((changed) => { const m = phone(); m.addEventListener('change', changed); return () => m.removeEventListener('change', changed) }, () => phone().matches)
}

/** A menu that comes up from the bottom edge. The list scrolls inside it; tap outside,
    swipe the top down or press Escape to close. */
export default function BottomSheet({ title, label, action, onClose, children, className }: {
  title?: ReactNode; label?: string; action?: ReactNode; onClose: () => void; children: ReactNode; className?: string
}) {
  const { t } = useTranslation()
  const panel = useRef<HTMLDivElement>(null)
  const [closing, setClosing] = useState(false)
  const [drag, setDrag] = useState(0)
  const from = useRef<number | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const close = useCallback(() => { setClosing(true); window.setTimeout(() => onCloseRef.current(), 160) }, [])

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    panel.current?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => {
      // A dropdown open inside the sheet, or a dialog under it, must not react to the same key.
      if (e.key !== 'Escape' || document.querySelector('[data-floating="true"]')) return
      e.stopImmediatePropagation(); close()
    }
    document.addEventListener('keydown', onKey, true)
    return () => { document.removeEventListener('keydown', onKey, true); if (before?.isConnected) before.focus({ preventScroll: true }) }
  }, [close])

  const end = () => {
    if (from.current === null) return
    from.current = null
    if (drag > 70) close(); else setDrag(0)
  }
  return createPortal(
    <div data-sheet className={cn('fixed inset-0 z-[92] flex items-end justify-center bg-gray-950/50 dark:bg-black/60', closing ? 'opacity-0 transition-opacity duration-150' : 'animate-fade-in')}
      onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) close() }}>
      <div ref={panel} role="dialog" aria-modal="true" aria-label={label ?? (typeof title === 'string' ? title : t('menu'))} tabIndex={-1}
        style={closing ? { transform: 'translateY(100%)' } : drag ? { transform: `translateY(${drag}px)` } : undefined}
        className={cn('flex max-h-[82dvh] w-full max-w-xl flex-col rounded-t-3xl border-t bg-white shadow-pop outline-none', from.current === null && 'transition-transform duration-150', !closing && 'animate-sheet-in', className)}>
        <div className="shrink-0 touch-none select-none px-5 pb-2 pt-2.5"
          onPointerDown={(e) => { if ((e.target as Element).closest('button,a')) return; from.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId) }}
          onPointerMove={(e) => { if (from.current !== null) setDrag(Math.max(0, e.clientY - from.current)) }}
          onPointerUp={end} onPointerCancel={end}>
          <div className="mx-auto h-1 w-10 rounded-full bg-gray-300" aria-hidden />
          {(title || action) && <div className="mt-3 flex items-center justify-between gap-3"><h2 className="min-w-0 truncate text-base font-semibold text-gray-900">{title}</h2>{action}</div>}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-[max(1rem,env(safe-area-inset-bottom))]">{children}</div>
      </div>
    </div>,
    document.body,
  )
}
