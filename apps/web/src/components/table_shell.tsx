import Rich from '@/i18n/Rich'
import { tx } from '@/i18n'
import { userKey } from '@/store/auth'
import { forwardRef, useEffect, useLayoutEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import Combobox from '@/components/ui/combobox'

/**
 * Shared table chrome:
 *  - scrollable table body with a sticky (fixed) header row inside the card
 *  - footer bar where rows-per-page + pagination stay docked bottom-right
 * The parent page keeps its own layout; use `maxH` classes for embedded cards
 * or `flex-1 min-h-0` inside a full-height flex page.
 */
export const PAGE_SIZE_OPTIONS = [5, 10, 25, 50, 100]

/** localStorage-backed rows-per-page. */
/** localStorage-backed rows-per-page; every list starts at 10. */
export function usePageSize(storageKey: string, initial = 10) {
  const [size, setSizeState] = useState<number>(initial)
  useEffect(() => {
    try {
      const saved = localStorage.getItem(userKey(`page-size-${storageKey}`))
      const n = saved ? Number(saved) : NaN
      if (PAGE_SIZE_OPTIONS.includes(n)) setSizeState(n)
    } catch {
      /* storage unavailable */
    }
  }, [storageKey])
  const setSize = (n: number) => {
    const v = PAGE_SIZE_OPTIONS.includes(n) ? n : initial
    setSizeState(v)
    try {
      localStorage.setItem(userKey(`page-size-${storageKey}`), String(v))
    } catch {
      /* storage unavailable */
    }
  }
  return [size, setSize] as const
}

export function TableCard({ children, header, footer, className }: {
  children: ReactNode
  header?: ReactNode
  footer?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border bg-white shadow-soft', className)}>
      {header}
      {children}
      {footer && (
        <div className="flex shrink-0 items-center gap-3 border-t bg-gray-50/70 px-3 py-2 sm:px-4">
          {footer}
        </div>
      )}
    </div>
  )
}

/** Scroll container for the table body - the window itself never scrolls for table content. */
/**
 * Caps a table's rows area at the space left on screen, so a long table scrolls
 * inside itself (sticky header, footer always visible) instead of running off
 * the page. Keeps at least 16rem so short screens can still scroll the page.
 */
function useFitToScreen(el: HTMLDivElement | null, enabled: boolean) {
  const [max, setMax] = useState<number>()
  useLayoutEffect(() => {
    if (!enabled || !el) return
    const measure = () => {
      const card = el.parentElement
      const below = card ? Math.max(0, card.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom) : 0
      const bar = document.querySelector('[data-bottom-nav]')?.getBoundingClientRect()
      const floor = bar && bar.height > 0 ? bar.top : window.innerHeight
      setMax(Math.max(256, Math.floor(floor - el.getBoundingClientRect().top - below - 16)))
    }
    measure()
    const ro = new ResizeObserver(measure)
    const host = el.parentElement?.parentElement
    if (host) ro.observe(host)
    window.addEventListener('resize', measure)
    return () => { ro.disconnect(); window.removeEventListener('resize', measure) }
  }, [el, enabled])
  return enabled && max ? { maxHeight: max } : undefined
}

/** Scrollable rows area of a table card. By default it fits the screen; pass fit={false} for embedded tables with their own max height. */
export const TableScrollArea = forwardRef<HTMLDivElement, { children: ReactNode; className?: string; style?: CSSProperties; fit?: boolean }>(
  function TableScrollArea({ children, className, style, fit = true }, ref) {
    const [el, setEl] = useState<HTMLDivElement | null>(null)
    const fitted = useFitToScreen(el, fit)
    const setRef = (node: HTMLDivElement | null) => {
      setEl(node)
      if (typeof ref === 'function') ref(node)
      else if (ref) ref.current = node
    }
    return (
      <div ref={setRef} style={{ ...fitted, ...style }} className={cn('min-h-0 overflow-auto overscroll-contain', className)}>
        {children}
      </div>
    )
  },
)

export function RowsPerPageSelect({ value, onChange }: {
  value: number
  onChange: (n: number) => void
}) {
  return (
    <div className="flex shrink-0 items-center gap-2 whitespace-nowrap text-xs text-gray-500">
      <span className="max-sm:sr-only">{tx('table:rowsPerPage')}</span>
      <span className="sm:hidden" aria-hidden="true">{tx('table:rows')}</span>
      <div className="w-[5.25rem]" aria-label={tx('table:rowsPerPage')}>
        <Combobox compact className="h-8 text-xs" value={String(value)} onChange={(v) => v && onChange(Number(v))}
          options={PAGE_SIZE_OPTIONS.map((n) => ({ value: String(n), label: String(n) }))} />
      </div>
    </div>
  )
}

export function MiniPager({ page, pages, onPage }: {
  page: number
  pages: number
  onPage: (n: number) => void
}) {
  return (
    <div className="flex items-center gap-1 shrink-0">
      <button
        className="p-2 sm:p-1.5 rounded-md text-gray-400 hover:bg-gray-100 disabled:opacity-30 disabled:cursor-default"
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
        aria-label={tx('table:previousPage')}
      >
        <ChevronLeft className="h-4 w-4" />
      </button>
      <span className="text-xs text-gray-500 px-1 whitespace-nowrap">
        <Rich k="table:pagePageOfPages" v={{ page, pages }} c={{ s: <span className="font-medium text-gray-700" /> }} />
      </span>
      <button
        className="p-2 sm:p-1.5 rounded-md text-gray-400 hover:bg-gray-100 disabled:opacity-30 disabled:cursor-default"
        disabled={page >= pages}
        onClick={() => onPage(page + 1)}
        aria-label={tx('table:nextPage')}
      >
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  )
}

export function TableFooterInfo({ shown, total, noun }: {
  shown: number
  total: number
  noun?: string
}) {
  return (
    <p className="text-xs sm:text-sm text-gray-500">
      <Rich k="table:showingShownOfTotalValue" v={{ shown, total, value: noun ? ` ${noun}` : '' }} c={{ s: <span className="font-medium text-gray-700" /> }} />
    </p>
  )
}

/**
 * Sticky header: apply to every `<th>` so the header row stays fixed while the
 * table body scrolls inside TableScrollArea. Frozen cells pass their `left`
 * offset (from DynamicTable's measuring logic) as `left` to pin both axes.
 */
export const TH_STICKY = 'sticky top-0 z-10 bg-gray-50/95 backdrop-blur text-[11px] uppercase tracking-wider [&_button]:uppercase [&_button]:tracking-wider'


/** Standard table footer: count on the left; rows-per-page and pager on one line, on the right. */
export function TablePager({ shown, total, noun, page, pages, onPage, pageSize, onPageSize }: {
  shown: number
  total: number
  noun?: string
  page: number
  pages: number
  onPage: (n: number) => void
  pageSize?: number
  onPageSize?: (n: number) => void
}) {
  return (
    <div className="flex w-full min-w-0 items-center gap-3">
      <div className="hidden min-w-0 truncate sm:block"><TableFooterInfo shown={shown} total={total} noun={noun} /></div>
      <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 whitespace-nowrap sm:ml-auto sm:w-auto sm:shrink-0 sm:flex-nowrap sm:justify-end">
        {pageSize !== undefined && onPageSize && <RowsPerPageSelect value={pageSize} onChange={onPageSize} />}
        <MiniPager page={page} pages={Math.max(1, pages)} onPage={onPage} />
      </div>
    </div>
  )
}
