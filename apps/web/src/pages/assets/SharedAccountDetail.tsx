import { tx } from '@/i18n'
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, KeyRound, Mail, Pencil, Trash2 } from 'lucide-react'
import { errorMessage, useApi } from '@workspace/core'
import { Button } from '@/components/ui/button'
import { ItemUnavailable } from '@/pages/NotFound'
import { Card, CardContent } from '@/components/ui/card'
import RowMenu from '@/components/ui/menu'
import { toast } from '@/components/ui/toaster'
import { HeldSeats } from '@/components/assets/HeldItems'
import { Pill } from '@/components/assets/LogKit'
import { useCan, useConfirm } from '@/components/assets/shared'
import { AssignLicense, LicenseState, Responsible, SharedAccountForm, deleteText, useRefreshHolders } from '@/components/SharedAccounts'
import { SharedMark } from '@/lib/holders'
import { pushRecent } from '@/store/recent'

/** A generic account such as hr@: who looks after it and the licenses it holds. */
export default function SharedAccountDetail() {
  const id = Number(useParams().id)
  const navigate = useNavigate()
  const core = useApi()
  const can = useCan()
  const refresh = useRefreshHolders()
  const { confirm, dialog } = useConfirm()
  const [editing, setEditing] = useState(false)
  const [assigning, setAssigning] = useState(false)
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['shared-account', id], queryFn: () => core.sharedAccounts.get(id), enabled: id > 0, retry: 1 })
  useEffect(() => { if (data) pushRecent({ url: `/employees/shared/${id}`, label: data.account.name, sublabel: tx('common:sharedAccount'), kind: 'page', icon: null }) }, [data, id])
  if (isLoading) return <p className="p-8 text-center text-sm text-gray-400">{tx('common:loading')}</p>
  if (!data) return <ItemUnavailable error={error} onRetry={refetch} />
  const a = data.account
  const remove = () => confirm(tx('people:deleteSharedAccount'), deleteText(a), async () => {
    try { await core.sharedAccounts.remove(id); refresh(); toast.success(tx('people:nameDeleted', { name: a.name })); navigate('/employees?tab=shared', { replace: true }) } catch (e) { toast.error(errorMessage(e)) }
  }, tx('common:delete'))
  const facts = [[tx('people:license'), <LicenseState key="l" account={a} />], [tx('people:responsible'), <Responsible key="r" account={a} />], [tx('common:businessUnit'), a.business_unit || <span key="b" className="text-gray-400">{tx('common:notSet')}</span>]] as const
  return (
    <div className="space-y-4">
      <button onClick={() => navigate(-1)} className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800"><ArrowLeft className="h-4 w-4" />{tx('common:back')}</button>
      <Card><CardContent className="space-y-4 p-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
          <div className="flex min-w-0 flex-1 items-start gap-3 sm:gap-4">
            <SharedMark size="lg" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h1 className="min-w-0 break-words text-lg font-semibold leading-snug tracking-tight text-gray-900 sm:text-2xl">{a.name}</h1>
                <Pill tone="gray">{tx('common:sharedAccount')}</Pill>
              </div>
              <a className="mt-1 inline-flex max-w-full items-center gap-1.5 text-sm text-gray-500 hover:underline" href={`mailto:${a.email}`} title={a.email}><Mail className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{a.email}</span></a>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {can('record.edit') && <Button size="sm" variant={a.needs_license && !a.licenses ? 'default' : 'outline'} onClick={() => setAssigning(true)}><KeyRound className="h-4 w-4" />{tx('people:assignALicense')}</Button>}
            {can('employee.manage') && <Button variant="outline" size="sm" onClick={() => setEditing(true)}><Pencil className="h-4 w-4" />{tx('common:edit')}</Button>}
            {can('employee.manage') && <RowMenu label={tx('common:moreActions')} items={[{ label: tx('common:delete'), icon: <Trash2 />, danger: true, onSelect: remove }]} />}
          </div>
        </div>
        <dl className="grid gap-3 border-t pt-4 text-sm sm:grid-cols-3">
          {facts.map(([label, value]) => <div key={label} className="flex min-w-0 items-center justify-between gap-3 sm:block"><dt className="text-xs text-gray-500">{label}</dt><dd className="min-w-0 text-gray-900 sm:mt-1">{value}</dd></div>)}
          {a.notes && <div className="sm:col-span-3"><dt className="text-xs text-gray-500">{tx('common:notes')}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-gray-700">{a.notes}</dd></div>}
        </dl>
      </CardContent></Card>
      {can('record.view') && <HeldSeats seats={data.seats} empty={a.needs_license ? tx('people:thisAccountNeedsALicenseOf') : tx('people:licensesAssignedToThisAccountShow')} />}
      {editing && <SharedAccountForm account={a} onClose={() => setEditing(false)} />}
      {assigning && <AssignLicense account={a} onClose={() => setAssigning(false)} />}
      {dialog}
    </div>
  )
}
