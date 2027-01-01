import { tx } from '@/i18n'
import { CSSProperties, ReactNode, useEffect } from 'react'
import { Check, X } from 'lucide-react'
import { PRODUCT_NAME } from '@/lib/branding'
import { cn } from '@/lib/utils'
import { useInView } from './hooks'

const BOT = `${PRODUCT_NAME} bot`

/** Fades content up as it scrolls into view. */
export function Reveal({ children, className, delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const [ref, seen] = useInView<HTMLDivElement>(true)
  return (
    <div ref={ref} style={{ transitionDelay: `${delay}ms` }}
      className={cn('transition-all duration-700 ease-out motion-reduce:transition-none', seen ? 'translate-y-0 opacity-100' : 'translate-y-6 opacity-0 motion-reduce:translate-y-0 motion-reduce:opacity-100', className)}>
      {children}
    </div>
  )
}

/** A titled page section. `tight` uses less space above and below. */
export function Section({ id, eyebrow, title, intro, children, className, tight }: { id: string; eyebrow: string; title: ReactNode; intro?: ReactNode; children: ReactNode; className?: string; tight?: boolean }) {
  return (
    <section id={id} className={cn('scroll-mt-16 px-5 sm:px-8', tight ? 'py-14 lg:py-20' : 'py-20 lg:py-28', className)}>
      <div className="mx-auto max-w-6xl">
        <Reveal className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-semibold uppercase tracking-wider text-primary">{eyebrow}</p>
          <h2 className="mt-3 text-3xl font-semibold tracking-tight text-gray-900 sm:text-4xl">{title}</h2>
          {intro && <p className="mt-4 text-base leading-relaxed text-gray-600">{intro}</p>}
        </Reveal>
        <div className={tight ? 'mt-10' : 'mt-14'}>{children}</div>
      </div>
    </section>
  )
}

/** A list with check marks. */
export function Checks({ items, className, muted }: { items: string[]; className?: string; muted?: boolean }) {
  return (
    <ul className={cn('space-y-2.5 text-sm text-gray-700', className)}>
      {items.map((t) => <li key={t} className="flex gap-2.5"><Check className={cn('mt-0.5 h-4 w-4 shrink-0', muted ? 'text-gray-400' : 'text-primary')} />{t}</li>)}
    </ul>
  )
}

/** A screen on one of the app's cards, with a flat block of the brand colour set off behind it. */
export function ScreenCard({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('relative', className)}>
      <div aria-hidden className="absolute inset-0 translate-x-2 translate-y-2 rounded-2xl bg-primary/20 sm:translate-x-4 sm:translate-y-4" />
      <div className="relative rounded-2xl border bg-white shadow-soft">{children}</div>
    </div>
  )
}

/** A real product screen in a card; click to see it full size. */
export function Screen({ src, alt, onOpen, className, eager }: { src: string; alt: string; onOpen?: () => void; className?: string; eager?: boolean }) {
  return (
    <ScreenCard className={className}>
      <button type="button" onClick={onOpen} disabled={!onOpen} className="group relative block w-full cursor-zoom-in overflow-hidden rounded-[15px] disabled:cursor-default" aria-label={onOpen ? tx('landing:enlarge', { title: alt }) : undefined}>
        <img src={src} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async" className="block aspect-[16/10] w-full object-cover object-top" />
        {onOpen && <span className="absolute bottom-3 right-3 rounded-full bg-[#111827cc] px-2.5 py-1 text-[11px] font-medium text-[#ffffff] opacity-0 transition-opacity group-hover:opacity-100">{tx('landing:clickToEnlarge')}</span>}
      </button>
    </ScreenCard>
  )
}

/** Full-size view of a screen or clip. Escape or a click closes it. */
export function Lightbox({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])
  return (
    <div role="dialog" aria-modal="true" aria-label={alt} onClick={onClose} className="fixed inset-0 z-50 flex items-center justify-center bg-[#0b1020d9] p-4 backdrop-blur-sm animate-pop-in">
      <img src={src} alt={alt} className="max-h-[92vh] max-w-[96vw] rounded-xl shadow-pop" />
      <button type="button" onClick={onClose} className="absolute right-5 top-5 rounded-full bg-[#ffffff1f] p-2 text-[#ffffff] hover:bg-[#ffffff33]" aria-label={tx('landing:close')}><X className="h-5 w-5" /></button>
    </div>
  )
}

/** Telegram's mark: a white paper plane on its blue circle. */
export function TelegramIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <circle cx="12" cy="12" r="12" fill="#229ED9" />
      <path fill="#ffffff" d="M5.43 11.87l11.05-4.26c.51-.19.96.12.8.9l-1.88 8.86c-.14.63-.51.78-1.04.49l-2.87-2.12-1.39 1.33c-.15.15-.28.28-.57.28l.2-2.92 5.32-4.8c.23-.2-.05-.32-.36-.12l-6.57 4.14-2.83-.89c-.62-.19-.63-.62.13-.92z" />
    </svg>
  )
}

/** A Telegram message from the Keepit bot. */
export function TelegramMessage({ children, meta, className, style }: { children: ReactNode; meta?: string; className?: string; style?: CSSProperties }) {
  return (
    <div className={cn('rounded-xl border bg-white p-3', className)} style={style}>
      <p className="flex items-center gap-2 text-xs font-medium text-gray-900"><TelegramIcon className="h-4 w-4" />{BOT}{meta && <span className="font-normal text-gray-500">· {meta}</span>}</p>
      <p className="mt-1.5 text-xs leading-relaxed text-gray-700">{children}</p>
    </div>
  )
}
