import { tx } from '@/i18n'
import { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import type { LucideIcon } from 'lucide-react'
import BottomSheet from '@/components/ui/sheet'
import { cn } from '@/lib/utils'

export interface MoreItem { to: string; icon: LucideIcon; label: string; end?: boolean; active?: boolean; badge?: ReactNode }

/** Every page of the app, from the tab bar's More button. Phones and tablets have no sidebar. */
export default function MoreMenu({ groups, onClose, wide = false }: {
  groups: { label: string | null; items: MoreItem[] }[]; onClose: () => void
  /** Long names: one per row on phones instead of two. */
  wide?: boolean
}) {
  return (
    <BottomSheet title={tx('nav:menu')} onClose={onClose}>
      <nav aria-label={tx('nav:allPages')} className="space-y-4 px-1 pb-2">
        {groups.map((g) => (
          <section key={g.label ?? 'top'}>
            {g.label && <h3 className="px-1 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-gray-500">{g.label}</h3>}
            <div className={cn('grid gap-2', wide ? 'sm:grid-cols-2' : 'grid-cols-2')}>
              {g.items.map((i) => (
                <NavLink key={i.to} to={i.to} end={i.end} onClick={onClose}
                  className={({ isActive }) => cn('press flex min-h-[3rem] min-w-0 items-center gap-2.5 rounded-xl border px-3 text-sm font-medium max-[359px]:gap-1.5 max-[359px]:px-2 max-[359px]:text-[13px]',
                    isActive || i.active ? 'border-primary/30 bg-primary-soft text-primary' : 'bg-gray-50/70 text-gray-800 hover:bg-gray-100')}>
                  <i.icon className="h-[18px] w-[18px] shrink-0 opacity-80" />
                  <span className="min-w-0 truncate">{i.label}</span>
                  {i.badge && <span className="ml-auto shrink-0">{i.badge}</span>}
                </NavLink>
              ))}
            </div>
          </section>
        ))}
      </nav>
    </BottomSheet>
  )
}
