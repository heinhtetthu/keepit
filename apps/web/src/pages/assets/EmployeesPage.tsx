import { useSearchParams } from 'react-router-dom'
import { useRememberedParams } from '@/lib/session-state'
import { Users } from 'lucide-react'
import EmployeesPanel, { type EmployeesSection } from '../Employees'
import { useCan } from '@/components/assets/shared'
import { cn } from '@/lib/utils'

const HINTS: Record<EmployeesSection, string> = {
  employees: 'Everyone who can hold assets or license seats. Open a person to see everything they hold.',
  shared: 'Accounts such as hr@ that hold licenses but are not employees.',
  units: 'Business units employees and records belong to.',
  departments: 'Departments employees work in. Renaming one updates every employee in it.',
}
const SECTIONS: { key: EmployeesSection; label: string }[] = [
  { key: 'employees', label: 'Directory' },
  { key: 'shared', label: 'Shared accounts' },
  { key: 'units', label: 'Business units' },
  { key: 'departments', label: 'Departments' },
]

/** Employee directory: shared by assets, license seats and offboarding. */
export default function EmployeesPage() {
  const can = useCan()
  const [sp, setSp] = useSearchParams()
  useRememberedParams('employees-page', ['tab'])
  const manage = can('employee.manage')
  const asked = sp.get('tab') as EmployeesSection | null
  // Everyone who sees employees sees shared accounts; the master lists are for those who manage them.
  const sections = SECTIONS.filter((s) => manage || s.key === 'employees' || s.key === 'shared')
  const tab: EmployeesSection = asked && sections.some((s) => s.key === asked) ? asked : 'employees'
  const current = SECTIONS.find((s) => s.key === tab)!
  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <div className="flex shrink-0 flex-wrap items-center gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3 max-md:basis-full">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-white"><Users className="h-5 w-5 text-gray-600" /></div>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold tracking-tight text-gray-900 sm:text-2xl">{tab === 'employees' ? 'Employees' : current.label}</h1>
            <p className="truncate text-sm text-gray-500">
              {HINTS[tab]}
            </p>
          </div>
        </div>
        <div role="tablist" className="flex max-w-full overflow-x-auto rounded-lg max-md:w-full bg-gray-100 p-1 text-sm">
          {sections.map((s) => (
            <button key={s.key} role="tab" aria-selected={tab === s.key} onClick={() => setSp({ tab: s.key }, { replace: true })}
              className={cn('press whitespace-nowrap rounded-md px-3 py-1.5 max-md:flex-1 max-md:px-2 font-medium', tab === s.key ? 'bg-white text-gray-900 shadow-soft' : 'text-gray-500 hover:text-gray-800')}>
              {s.label}
            </button>
          ))}
        </div>
      </div>
      <div key={tab} className="flex min-h-0 flex-1 animate-page-in flex-col"><EmployeesPanel show={tab} /></div>
    </div>
  )
}
