import Rich from '@/i18n/Rich'
import { tx } from '@/i18n'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import Modal from '@/components/ui/modal'
import Avatar from '@/components/ui/avatar'
import { toast } from '@/components/ui/toaster'
import { apiError, todayLocal } from '@/lib/seats'
import { useSharedAccounts } from '@workspace/core'
import HandOver from '@/components/HandOver'
import { useAuthStore } from '../store/auth'
import type { Employee } from '../types'

interface Holding {
  record_id: number
  name: string
  record_type_name: string
  record_type_slug: string
  product: string | null
  since: string | null
}

/** Resignation flow: list what the person holds, release it all in one click. */
export default function OffboardDialog({ employee, onClose }: { employee: Employee; onClose: () => void }) {
  const qc = useQueryClient()
  const isAdmin = useAuthStore((s) => s.hasPermission('employee.manage'))
  const [date, setDate] = useState(todayLocal())
  const [deactivate, setDeactivate] = useState(isAdmin && employee.active)
  const [successor, setSuccessor] = useState<number | null>(null)
  const [error, setError] = useState('')

  const { data: holdings, isLoading } = useQuery<Holding[]>({
    queryKey: ['employee-holdings', employee.id],
    queryFn: async () => (await api.get(`/employees/${employee.id}/holdings`)).data,
  })

  const { data: accounts = [] } = useSharedAccounts()
  const mine = accounts.filter((a) => a.responsible.some((p) => p.id === employee.id))
    .map((a) => ({ ...a, others: a.responsible.filter((p) => p.active && p.id !== employee.id).map((p) => p.name) }))

  const release = useMutation({
    mutationFn: async () => (await api.post(`/employees/${employee.id}/release`, { effective_date: date, reason: 'Resignation', deactivate, hand_over_to: successor })).data,
    onSuccess: (res: { released: number }) => {
      for (const key of [['employees'], ['employee-holdings'], ['employee-overview'], ['shared-accounts'], ['shared-account'], ['free-licenses'], ['records'], ['records-summary'], ['record'], ['record-assignments']]) qc.invalidateQueries({ queryKey: key })
      toast.success(deactivate ? tx('people:nameCountSeatsUnassignedEmployeeDeactivated', { count: res.released, name: employee.name }) : tx('people:nameCountSeatsUnassigned', { count: res.released, name: employee.name }))
      onClose()
    },
    onError: (err) => setError(apiError(err, tx('people:offboardingFailed'))),
  })

  const count = holdings?.length ?? 0
  return (
    <Modal
      title={tx('people:offboardName', { name: employee.name })}
      subtitle={employee.email || undefined}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>{tx('common:cancel')}</Button>
          <Button variant="destructive" disabled={isLoading || release.isPending || (!count && !deactivate && !successor)} loading={release.isPending} onClick={() => release.mutate()}>
            {release.isPending ? count ? deactivate ? tx('common:working', { count }) : tx('common:working', { count }) : deactivate ? tx('common:working', { count }) : tx('common:working', { count }) : count ? deactivate ? tx('people:unassignCountSeats', { count }) : tx('people:unassignCountSeats', { count }) : deactivate ? tx('people:deactivate', { count }) : tx('people:handOver', { count })}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
        <div className="rounded-lg border">
          {isLoading ? (
            <p className="px-3 py-6 text-center text-sm text-gray-400">{tx('people:lookingUpTheirSeats')}</p>
          ) : count === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-gray-500">{tx('people:nameDoesntHoldAnySeats', { name: employee.name })}</p>
          ) : (
            <ul className="divide-y max-h-60 overflow-y-auto">
              {holdings!.map((h) => (
                <li key={h.record_id} className="flex items-center gap-3 px-3 py-2">
                  <Avatar name={employee.name} size="sm" />
                  <div className="min-w-0 flex-1">
                    <Link to={`/records/${h.record_type_slug}/${h.record_id}`} onClick={onClose} className="block truncate text-sm font-medium hover:underline">{h.product || h.name}</Link>
                    <p className="truncate text-xs text-gray-500">{h.since ? tx('people:recordTypeNameSinceSince', { record_type_name: h.record_type_name, since: h.since }) : h.record_type_name}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
        <p className="text-sm text-gray-600"><Rich k="people:theSeatsStayActiveAndBecome" c={{ b: <b /> }} /></p>
        {mine.length > 0 && <HandOver accounts={mine} leaving={employee.id} value={successor} onChange={setSuccessor} canManage={isAdmin} />}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="text-sm font-medium">{tx('common:lastDay')}</span>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          {isAdmin && employee.active && (
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <input type="checkbox" className="h-4 w-4 accent-primary" checked={deactivate} onChange={(e) => setDeactivate(e.target.checked)} />
              {tx('people:alsoDeactivateTheEmployee')}
            </label>
          )}
        </div>
      </div>
    </Modal>
  )
}
