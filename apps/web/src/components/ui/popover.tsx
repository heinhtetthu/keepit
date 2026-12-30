import { CSSProperties, ReactNode, RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import BottomSheet, { useIsPhone } from './sheet'

/** Slides an open panel sideways when it would run off a narrow screen. */
export function useKeepOnScreen(panel: RefObject<HTMLElement>, open: boolean) {
  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const el = panel.current
      const host = el?.offsetParent
      if (!el || !host) return
      // offsetLeft ignores the opening animation, unlike the panel's own rectangle.
      const left = host.getBoundingClientRect().left + el.offsetLeft
      const over = left + el.offsetWidth - (document.documentElement.clientWidth - 8)
      const shift = left < 8 ? 8 - left : over > 0 ? -Math.min(over, left - 8) : 0
      el.style.translate = shift ? `${shift}px 0` : ''
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [panel, open])
}

interface PopoverProps {
  trigger: ReactNode
  children: ReactNode | ((close: () => void) => ReactNode)
  align?: 'left' | 'right'
  panelClassName?: string
  className?: string
  /** Heading when it opens as a bottom sheet on phones. */
  title?: string
}

/** A panel next to its button; on phones it comes up from the bottom. */
export default function Popover({ trigger, children, align = 'left', panelClassName, className, title }: PopoverProps) {
  const [open, setOpen] = useState(false)
  const phone = useIsPhone()
  const rootRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  useKeepOnScreen(panelRef, open)
  // Room left below the trigger, so tall panels can cap their height and keep their buttons on screen.
  const [room, setRoom] = useState<number>()
  useLayoutEffect(() => {
    if (!open || !rootRef.current) return
    const measure = () => {
      // Stop above the phone/tablet bottom bar when it is showing.
      const bar = document.querySelector('[data-bottom-nav]')?.getBoundingClientRect()
      const floor = bar && bar.height > 0 ? bar.top : window.innerHeight
      setRoom(Math.max(240, floor - rootRef.current!.getBoundingClientRect().bottom - 16))
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [open])

  useEffect(() => {
    if (!open || phone) return
    const onClick = (e: MouseEvent) => {
      const target = e.target as Element
      // Dropdowns render their lists in a portal; clicks there belong to this popover.
      if (target.closest?.('[data-floating="true"]')) return
      if (rootRef.current && !rootRef.current.contains(target)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      // Let an open dropdown inside the panel handle Escape first.
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[data-floating="true"]')) return
      setOpen(false)
    }
    document.addEventListener('mousedown', onClick, true)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onClick, true)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, phone])

  const content = typeof children === 'function' ? children(() => setOpen(false)) : children
  return (
    <div ref={rootRef} className={cn('relative', className)}>
      <div onClick={() => setOpen((o) => !o)} className="cursor-pointer">{trigger}</div>
      {open && phone && <BottomSheet title={title} onClose={() => setOpen(false)}><div className={cn(panelClassName, 'max-h-none w-full max-w-none overflow-visible')}>{content}</div></BottomSheet>}
      {open && !phone && (
        <div ref={panelRef} style={room ? ({ '--popover-room': `${room}px` } as CSSProperties) : undefined} className={cn('absolute z-40 mt-1.5 animate-pop-in rounded-xl border bg-white shadow-pop', align === 'right' ? 'right-0 origin-top-right' : 'left-0 origin-top-left', panelClassName)}>
          {content}
        </div>
      )}
    </div>
  )
}
