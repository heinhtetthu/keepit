import { tx } from '@/i18n'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { RefreshCcw, ScrollText, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAuthStore } from '../store/auth'

/* Activity: one header that names the current section, then that section's table. */
const sections: { to: string; label: string; icon: typeof Trash2; description: string; systemAdminOnly?: boolean; permission?: string }[] = [
  { to: '/audit-logs', label: tx('activity:auditLog'), icon: ScrollText, description: tx('activity:whoChangedWhatClickAnEntry'), systemAdminOnly: true },
  { to: '/audit-logs/auto-renewals', label: tx('activity:autoRenewals'), icon: RefreshCcw, description: tx('activity:recordsRenewedAutomatically'), permission: 'record.view' },
  { to: '/audit-logs/trash', label: tx('activity:trash'), icon: Trash2, description: tx('activity:deletedRecordsAssetsDocumentsAndBorrow') },
]

export default function ActivityLayout() {
  const isSystemAdmin = useAuthStore(s => s.user?.is_superuser)
  const can = useAuthStore(s => s.hasPermission)
  const { pathname } = useLocation()
  const current = sections.find(x => x.to === pathname.replace(/\/$/, '')) ?? sections[0]

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <div className="flex shrink-0 flex-wrap items-center gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3 max-sm:basis-full">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-white"><current.icon className="h-5 w-5 text-gray-600" /></div>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold tracking-tight text-gray-900 sm:text-2xl">{current.label}</h1>
            <p className="truncate text-sm text-gray-500">{current.description}</p>
          </div>
        </div>
      <nav aria-label={tx('activity:activitySections')} className="flex max-w-full shrink-0 max-sm:w-full max-sm:[&>a]:flex-1 max-sm:[&>a]:justify-center gap-1 overflow-x-auto rounded-lg bg-gray-100 p-1">
        {sections.filter(section => (!section.systemAdminOnly || isSystemAdmin) && (!section.permission || can(section.permission))).map(section => (
          <NavLink key={section.to} to={section.to} end className={({ isActive }) => cn(
            'press inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
            isActive ? 'bg-white text-gray-900 shadow-soft' : 'text-gray-500 hover:text-gray-900',
          )}>
            <section.icon className="hidden h-3.5 w-3.5 sm:block" />{section.label}
          </NavLink>
        ))}
      </nav>
      </div>
      <div className="min-h-0 min-w-0 flex-1"><Outlet /></div>
    </div>
  )
}
