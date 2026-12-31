import { tx } from '@/i18n'
import { ComponentType, lazy, useEffect, useRef, useState } from 'react'
import { useIsFetching, useIsMutating } from '@tanstack/react-query'
import { create } from 'zustand'
import { BrandLogo } from '@/lib/branding'
import { cn } from '@/lib/utils'

/** Page code still downloading (a lazy route). Bumped by <PageLoader>, read by <TopProgress>. */
const useRouteLoads = create<{ n: number; add: (d: number) => void }>((set) => ({ n: 0, add: (d) => set((s) => ({ n: Math.max(0, s.n + d) })) }))

/** React.lazy that lights the progress bar while the code downloads and retries once on a flaky network.
 *  Navigations run as transitions, so the old page stays up meanwhile; the bar shows that something is on its way. */
export function lazyPage<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(async () => {
    const { add } = useRouteLoads.getState()
    add(1)
    try {
      return await load().catch(() => new Promise<{ default: T }>((ok, fail) => window.setTimeout(() => load().then(ok, fail), 1000)))
    } finally { add(-1) }
  })
}

function useRouteLoading() {
  const add = useRouteLoads((s) => s.add)
  useEffect(() => { add(1); return () => add(-1) }, [add])
}

/** True while something the person is waiting for is in flight: a page, a first load of data, or a save. */
function useBusy() {
  const pages = useRouteLoads((s) => s.n)
  // Only loads with nothing on screen yet: background refreshes and polling stay quiet.
  const loading = useIsFetching({ predicate: (q) => q.state.status === 'pending' && q.state.fetchStatus === 'fetching' })
  const saving = useIsMutating()
  return pages + loading + saving > 0
}

const SHOW_AFTER_MS = 120 // Fast responses never flash the bar.

/** A thin bar across the top of the window that creeps forward while Keepit works, then completes and fades. */
export function TopProgress() {
  const busy = useBusy()
  const [width, setWidth] = useState(0)
  const [visible, setVisible] = useState(false)
  const timers = useRef<number[]>([])

  useEffect(() => {
    const clear = () => { timers.current.forEach((t) => window.clearTimeout(t)); timers.current = [] } // also clears intervals (shared id pool)
    clear()
    if (busy) {
      timers.current.push(window.setTimeout(() => {
        setVisible(true); setWidth(12)
        // Ease towards 90% without ever reaching it: the last stretch belongs to "done".
        timers.current.push(window.setInterval(() => setWidth((w) => w + (90 - w) * 0.08), 200))
      }, SHOW_AFTER_MS))
    } else {
      setWidth((w) => (w > 0 ? 100 : 0))
      timers.current.push(window.setTimeout(() => { setVisible(false); timers.current.push(window.setTimeout(() => setWidth(0), 250)) }, 250))
    }
    return clear
  }, [busy])

  return (
    <div aria-hidden className={cn('pointer-events-none fixed inset-x-0 top-0 z-[100] h-[3px] transition-opacity duration-300', visible ? 'opacity-100' : 'opacity-0')}>
      <div className="relative h-full bg-primary shadow-[0_0_10px_hsl(var(--primary)/0.7)] transition-[width] duration-300 ease-out" style={{ width: `${width}%` }}>
        <span className="absolute right-0 top-0 h-full w-24 animate-[progress-shine_1.2s_ease-in-out_infinite] bg-gradient-to-r from-transparent to-white/70" />
      </div>
    </div>
  )
}

/** Shown in the content area while a page's code downloads; the sidebar and header stay put. */
export function PageLoader() {
  useRouteLoading()
  const [late, setLate] = useState(false)
  useEffect(() => { const t = window.setTimeout(() => setLate(true), 400); return () => window.clearTimeout(t) }, [])
  if (!late) return null // Most pages arrive before a skeleton is worth showing.
  return (
    <div role="status" aria-label={tx('nav:loadingPage')} className="animate-page-in space-y-6">
      <div className="space-y-2"><div className="skeleton h-7 w-56 rounded-lg" /><div className="skeleton h-4 w-80 rounded" /></div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-24 rounded-2xl" />)}</div>
      <div className="skeleton h-72 rounded-2xl" />
    </div>
  )
}

/** Full-window loader for the very first screen (signing in, or a page outside the app frame). */
export function AppLoader({ label = tx('nav:loadingKeepit') }: { label?: string }) {
  useRouteLoading()
  return (
    <div role="status" aria-label={label} className="flex min-h-[100dvh] flex-col items-center justify-center gap-5 bg-background">
      <div className="relative">
        <span className="absolute inset-0 animate-ping rounded-2xl bg-primary/20" />
        <BrandLogo className="relative h-12 w-12" />
      </div>
      <div className="h-1 w-40 overflow-hidden rounded-full bg-gray-200">
        <div className="h-full w-1/3 animate-[progress-slide_1.1s_ease-in-out_infinite] rounded-full bg-primary" />
      </div>
    </div>
  )
}

/** A small spinner for buttons and inline waits. */
export function Spinner({ className }: { className?: string }) {
  return <span aria-hidden className={cn('inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent', className)} />
}
