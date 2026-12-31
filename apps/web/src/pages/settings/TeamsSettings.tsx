import { tx } from '@/i18n'
import { useState } from 'react'
import { Check, Pencil, Plus, Search, Trash2, UsersRound } from 'lucide-react'
import { dropFrom, errorMessage, useCollabMutation, useMentionDirectory, useTeams, type Team } from '@workspace/core'
import Modal from '@/components/ui/modal'
import RowMenu from '@/components/ui/menu'
import Avatar from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toaster'
import { Panel } from '@/components/settings/kit'
import { EmptyState, Field, useCan, useConfirm } from '@/components/assets/shared'
import { cn } from '@/lib/utils'

/** Settings > Teams: groups of users to mention or give tasks to. A team never changes what its members can see. */
export default function TeamsSettings() {
  const { data: teams = [], isLoading } = useTeams()
  const manage = useCan()('user.edit')
  const [editing, setEditing] = useState<Team | 'new' | null>(null)
  const { confirm, dialog } = useConfirm()
  const remove = useCollabMutation((api, id: number) => api.teams.remove(id), dropFrom((id: number) => id, 'teams'))
  return (
    <Panel icon={UsersRound} title={tx('common:teams')} description={tx('users:mentionATeamInAComment')}
      actions={manage && <Button size="sm" onClick={() => setEditing('new')}><Plus className="h-4 w-4" />{tx('users:addTeam')}</Button>}>
      {isLoading ? <p className="text-sm text-gray-400">{tx('common:loading')}</p> : !teams.length ? (
        <EmptyState icon={<UsersRound className="h-6 w-6" />} title={tx('users:noTeamsYet')}>{manage ? tx('users:addOneForITHRFinance') : tx('users:aWorkspaceAdminCanAddTeams')}</EmptyState>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {teams.map((t) => (
            <li key={t.id} className="rounded-xl border p-4">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1"><p className="truncate font-medium text-gray-900">{t.name}</p>{t.description && <p className="text-xs text-gray-500">{t.description}</p>}</div>
                {manage && <RowMenu label={tx('common:actionsForName', { name: t.name })} items={[
                  { label: tx('common:edit'), icon: <Pencil />, onSelect: () => setEditing(t) },
                  { label: tx('common:delete'), icon: <Trash2 />, danger: true, onSelect: () => confirm(tx('users:deleteTeam'), tx('users:deleteNameItsMembersKeepTheir', { name: t.name }), () => remove.mutateAsync(t.id).then(() => toast.success(tx('users:teamDeleted'))), tx('common:delete')) },
                ]} />}
              </div>
              <ul className="mt-3 flex flex-wrap gap-1.5">
                {(t.members ?? []).map((m) => <li key={m.id} className="inline-flex items-center gap-1.5 rounded-full border bg-gray-50 py-0.5 pl-0.5 pr-2.5 text-xs text-gray-700"><Avatar name={m.name} size="sm" />{m.name}</li>)}
                {!t.members?.length && <li className="text-xs text-gray-400">{tx('users:nobodyInItYet')}</li>}
              </ul>
            </li>
          ))}
        </ul>
      )}
      {editing && <TeamDialog team={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {dialog}
    </Panel>
  )
}

function TeamDialog({ team, onClose }: { team: Team | null; onClose: () => void }) {
  const { data } = useMentionDirectory()
  const [name, setName] = useState(team?.name ?? '')
  const [description, setDescription] = useState(team?.description ?? '')
  const [ids, setIds] = useState<number[]>(() => (team?.members ?? []).map((m) => m.id))
  const [q, setQ] = useState('')
  const [error, setError] = useState('')
  const save = useCollabMutation((api, _: void) => {
    const body = { name: name.trim(), description: description.trim() || null, member_ids: ids }
    return team ? api.teams.update(team.id, body) : api.teams.create(body)
  })
  // Members who have not accepted their invite yet are not in the directory: keep them visible here.
  const everyone = [...(data?.people ?? []), ...(team?.members ?? []).filter((m) => !data?.people.some((p) => p.id === m.id))]
  const people = everyone.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()))
  const toggle = (id: number) => setIds((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]))
  return (
    <Modal title={team ? tx('users:editTeam') : tx('users:addTeam')} onClose={onClose} footer={<>
      <Button variant="outline" onClick={onClose}>{tx('common:cancel')}</Button>
      <Button disabled={!name.trim()} loading={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => { toast.success(team ? tx('users:teamSaved') : tx('users:teamAdded')); onClose() }, onError: (e) => setError(errorMessage(e)) })}>{tx('common:save')}</Button>
    </>}>
      <div className="space-y-4">
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <Field label={tx('common:name')} required><Input autoFocus value={name} maxLength={100} placeholder={tx('users:itSupport')} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label={tx('users:whatItIsFor')}><Input value={description} maxLength={300} onChange={(e) => setDescription(e.target.value)} /></Field>
        <div className="space-y-2">
          <p className="text-xs font-medium text-gray-600">{tx('users:peopleCount', { count: ids.length })}</p>
          <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" /><Input aria-label={tx('users:searchPeople')} className="pl-9" placeholder={tx('users:searchPeople2')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <ul className="max-h-60 divide-y overflow-auto rounded-lg border">
            {people.map((p) => {
              const on = ids.includes(p.id)
              return (
                <li key={p.id}><button type="button" role="checkbox" aria-checked={on} onClick={() => toggle(p.id)} className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-gray-50">
                  <span className={cn('flex h-4 w-4 shrink-0 items-center justify-center rounded border', on ? 'border-primary bg-primary text-primary-foreground' : 'border-gray-300')}>{on && <Check className="h-3 w-3" />}</span>
                  <Avatar name={p.name} size="sm" /><span className="truncate text-gray-900">{p.name}</span></button></li>
              )
            })}
            {!people.length && <li className="px-3 py-6 text-center text-sm text-gray-400">{tx('users:nobodyMatchesInvitePeopleInUsers')}</li>}
          </ul>
        </div>
      </div>
    </Modal>
  )
}
