import { ReactNode } from 'react'
import { CheckCircle2, CircleSlash, AlertTriangle } from 'lucide-react'
import { cn } from '@/lib/utils'

/* Building blocks shared by every Settings section, so they all look alike:
   a Panel (card with icon, title, short description, optional status and footer),
   Rows (label on the left, control on the right) and numbered Steps. */

export type Tone = 'ok' | 'warn' | 'off'

export function StatusPill({ tone, children }: { tone: Tone; children: ReactNode }) {
  const Icon = tone === 'ok' ? CheckCircle2 : tone === 'warn' ? AlertTriangle : CircleSlash
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
      tone === 'ok' ? 'bg-green-50 text-green-700' : tone === 'warn' ? 'bg-amber-50 text-amber-800' : 'bg-gray-100 text-gray-600')}>
      <Icon className="h-3.5 w-3.5" />{children}
    </span>
  )
}

export function Panel({ icon: Icon, title, description, status, actions, footer, children, className, bodyClassName }: {
  icon?: typeof CheckCircle2
  title: ReactNode
  description?: ReactNode
  status?: ReactNode
  /** Small buttons at the top right (e.g. Import / Export). */
  actions?: ReactNode
  /** Bottom bar, right aligned (Save buttons). */
  footer?: ReactNode
  children?: ReactNode
  className?: string
  bodyClassName?: string
}) {
  return (
    <section className={cn('settings-panel overflow-hidden rounded-xl border bg-white shadow-soft', className)}>
      <header className="flex flex-wrap items-start gap-3 px-5 pb-3 pt-4">
        {Icon && <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary"><Icon className="h-4 w-4" /></span>}
        <div className="min-w-0 flex-1 basis-56">
          <h2 className="text-sm font-semibold text-gray-900">{title}</h2>
          {description && <p className="mt-0.5 text-xs leading-relaxed text-gray-500">{description}</p>}
        </div>
        {(status || actions) && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}{status}</div>}
      </header>
      {children && <div className={cn('px-5 pb-5', bodyClassName)}>{children}</div>}
      {footer && <footer className="flex flex-wrap items-center justify-end gap-2 border-t bg-gray-50/60 px-5 py-3">{footer}</footer>}
    </section>
  )
}

/** Label and help on the left, control on the right; stacks when the panel is narrow (container query in index.css). */
export function Row({ label, hint, children, className }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn('settings-row grid gap-2 py-4 first:pt-0 last:pb-0', className)}>
      <div><p className="text-sm font-medium text-gray-900">{label}</p>{hint && <p className="mt-0.5 text-xs leading-relaxed text-gray-500">{hint}</p>}</div>
      <div className="min-w-0 self-center">{children}</div>
    </div>
  )
}

export function Rows({ children }: { children: ReactNode }) {
  return <div className="divide-y">{children}</div>
}

/** Numbered how-to steps. */
export function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="space-y-2">
      {items.map((s, i) => (
        <li key={i} className="flex gap-2.5 text-xs leading-relaxed text-gray-600">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary-soft text-[11px] font-semibold text-primary">{i + 1}</span>
          <span className="pt-0.5">{s}</span>
        </li>
      ))}
    </ol>
  )
}

/** Big friendly empty state inside a panel. */
export function Empty({ icon: Icon, title, children }: { icon: typeof CheckCircle2; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-1 rounded-lg border border-dashed px-4 py-8 text-center">
      <Icon className="h-6 w-6 text-gray-300" />
      <p className="text-sm font-medium text-gray-700">{title}</p>
      {children && <div className="max-w-sm text-xs text-gray-500">{children}</div>}
    </div>
  )
}

/** Inline success / error message. */
export function Notice({ ok, children }: { ok?: boolean; children: ReactNode }) {
  return <div role="status" className={cn('animate-pop-in rounded-lg p-3 text-sm', ok ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700')}>{children}</div>
}
