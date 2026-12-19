import { CSSProperties, ReactNode, useEffect } from 'react'
import { Check, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useInView } from './hooks'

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

export function BrowserBar({ label, dark }: { label: string; dark?: boolean }) {
  return (
    <div className={cn('flex items-center gap-1.5 border-b px-4 py-2.5', dark ? 'border-[#ffffff1a] bg-[#ffffff0d]' : 'bg-gray-50')}>
      <span className="h-2.5 w-2.5 rounded-full bg-red-300" /><span className="h-2.5 w-2.5 rounded-full bg-amber-300" /><span className="h-2.5 w-2.5 rounded-full bg-emerald-300" />
      <span className={cn('ml-3 truncate text-xs', dark ? 'text-[#ffffff80]' : 'text-gray-400')}>{label}</span>
    </div>
  )
}

/** A screen in a browser frame; click to see it full size. */
export function Screen({ src, alt, label, onOpen, className, eager }: { src: string; alt: string; label: string; onOpen?: () => void; className?: string; eager?: boolean }) {
  return (
    <figure className={cn('overflow-hidden rounded-2xl border bg-white shadow-pop', className)}>
      <BrowserBar label={label} />
      <button type="button" onClick={onOpen} disabled={!onOpen} className="group relative block w-full cursor-zoom-in disabled:cursor-default" aria-label={onOpen ? `Enlarge: ${alt}` : undefined}>
        <img src={src} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async" className="block aspect-[16/10] w-full object-cover object-top" />
        {onOpen && <span className="absolute bottom-3 right-3 rounded-full bg-[#111827cc] px-2.5 py-1 text-[11px] font-medium text-[#ffffff] opacity-0 transition-opacity group-hover:opacity-100">Click to enlarge</span>}
      </button>
    </figure>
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
      <button type="button" onClick={onClose} className="absolute right-5 top-5 rounded-full bg-[#ffffff1f] p-2 text-[#ffffff] hover:bg-[#ffffff33]" aria-label="Close"><X className="h-5 w-5" /></button>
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
      <p className="flex items-center gap-2 text-xs font-medium text-gray-900"><TelegramIcon className="h-4 w-4" />Keepit bot{meta && <span className="font-normal text-gray-500">· {meta}</span>}</p>
      <p className="mt-1.5 text-xs leading-relaxed text-gray-700">{children}</p>
    </div>
  )
}
