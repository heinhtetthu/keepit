import { tx } from '@/i18n'
import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AtSign } from 'lucide-react'
import { useSharedAccounts } from '@workspace/core'
import api from '@/lib/api'
import Avatar from '@/components/ui/avatar'
import type { ComboOption } from '@/components/ui/combobox'
import { cn } from '@/lib/utils'
import type { Employee } from '../types'

/** Who can hold a license: an employee, or a shared account such as hr@. */
export interface Holder {
  /** Unique across both lists: "5" is an employee, "shared:5" a shared account. */
  key: string
  shared: boolean
  id: number
  name: string
  email: string | null
  business_units: string[]
}

export const holderIds = (h: Holder | null | undefined) =>
  ({ employee_id: h && !h.shared ? h.id : null, shared_account_id: h?.shared ? h.id : null })

/** Round mark of a shared account, where a person has their initials. */
export function SharedMark({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  return (
    <span className={cn('inline-flex shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary',
      size === 'sm' ? 'h-7 w-7' : size === 'lg' ? 'h-11 w-11' : 'h-8 w-8')}>
      <AtSign className={size === 'lg' ? 'h-5 w-5' : 'h-3.5 w-3.5'} />
    </span>
  )
}

export function useHolders(enabled = true) {
  const { data: employees = [] } = useQuery<Employee[]>({ queryKey: ['employees'], queryFn: async () => (await api.get('/employees')).data, enabled, retry: 1 })
  const { data: accounts = [] } = useSharedAccounts(enabled)
  return useMemo(() => {
    const holders: Holder[] = [
      ...employees.map((e) => ({ key: String(e.id), shared: false, id: e.id, name: e.name, email: e.email, business_units: e.business_units || [] })),
      ...accounts.map((a) => ({ key: `shared:${a.id}`, shared: true, id: a.id, name: a.name, email: a.email, business_units: a.business_unit ? [a.business_unit] : [] })),
    ].sort((a, b) => a.name.localeCompare(b.name))
    const options: ComboOption[] = holders.map((h) => ({
      value: h.key, label: h.name,
      sublabel: [h.shared && tx('common:shared'), h.email, h.business_units.join(', ')].filter(Boolean).join(' · ') || undefined,
      keywords: `${h.email ?? ''} ${h.business_units.join(' ')} ${h.shared ? tx('people:sharedAccount') : ''}`,
      leading: h.shared ? <SharedMark size="sm" /> : <Avatar name={h.name} size="sm" />,
    }))
    const byKey = new Map(holders.map((h) => [h.key, h]))
    return { employees, accounts, holders, options, byKey: (key: string | null | undefined) => (key ? byKey.get(key) ?? null : null) }
  }, [employees, accounts])
}
