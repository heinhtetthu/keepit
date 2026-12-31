import { tx } from '@/i18n'
import { useState } from 'react'
import { errorMessage, useCollabMutation, useMentionDirectory, type CollabEntity, type Task } from '@workspace/core'
import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import Avatar from '@/components/ui/avatar'
import Combobox, { type ComboOption } from '@/components/ui/combobox'
import { toast } from '@/components/ui/toaster'
import { Field } from '@/components/assets/shared'
import { useAuthStore } from '@/store/auth'
import { cn } from '@/lib/utils'
import { ACTIONS } from './actions'
import { TeamIcon } from './mentions'

export interface ItemRef { entity_type: CollabEntity; entity_id: number; label?: string }

/** Give someone (or a team) something to do, on an item or on its own. */
export default function TaskDialog({ item, task, onClose }: { item?: ItemRef; task?: Task; onClose: () => void }) {
  const me = useAuthStore((s) => s.user)
  const on = task ? (task.entity_type && task.entity_id ? { entity_type: task.entity_type, entity_id: task.entity_id, label: task.entity_label ?? undefined } : undefined) : item
  const { data: dir } = useMentionDirectory(on?.entity_type, on?.entity_id)
  const [f, setF] = useState({
    title: task?.title ?? '', details: task?.details ?? '', action: task?.action ?? 'update', due_date: task?.due_date ?? '',
    assignee: task?.assignee_user_id ? `user:${task.assignee_user_id}` : task?.assignee_team_id ? `team:${task.assignee_team_id}` : '',
  })
  const [error, setError] = useState('')
  const save = useCollabMutation((api, _: void) => {
    const [kind, id] = f.assignee.split(':')
    const body = {
      title: f.title.trim(), details: f.details.trim() || null, action: f.action, due_date: f.due_date || null,
      assignee_user_id: kind === 'user' ? Number(id) : null, assignee_team_id: kind === 'team' ? Number(id) : null,
    }
    return task ? api.tasks.update(task.id, body) : api.tasks.create({ ...body, ...(on ? { entity_type: on.entity_type, entity_id: on.entity_id } : {}) })
  })
  const people = [...(dir?.people ?? [])].sort((a, b) => Number(b.id === me?.id) - Number(a.id === me?.id))
  const options: ComboOption[] = [
    ...(dir?.teams ?? []).filter((t) => t.members?.length).map((t) => ({ value: `team:${t.id}`, label: t.name, sublabel: tx('collab:teamValue', { value: t.members!.map((m) => m.name).join(', ') }), leading: <TeamIcon /> })),
    ...people.filter((p) => p.can_open).map((p) => ({ value: `user:${p.id}`, label: p.id === me?.id ? tx('collab:nameMe', { name: p.name }) : p.name, leading: <Avatar name={p.name} size="sm" /> })),
  ]
  const hiddenPeople = people.filter((p) => !p.can_open).length

  const submit = () => {
    setError('')
    save.mutate(undefined, {
      onSuccess: (t) => {
        toast.success(task ? tx('collab:taskUpdated') : t.assignee_name ? tx('collab:taskGivenToAssigneeName', { assignee_name: t.assignee_name }) : tx('collab:taskAdded'))
        if (t.not_notified?.length) toast.error(tx('collab:notNotifiedBecauseTheyCannotOpen', { not_notified: t.not_notified.join(', ') }))
        onClose()
      },
      onError: (e) => setError(errorMessage(e)),
    })
  }

  return (
    <Modal title={task ? tx('collab:editTask') : tx('common:newTask')} subtitle={on?.label ? tx('collab:onLabel', { label: on.label }) : undefined} onClose={onClose} footer={<>
      <Button variant="outline" onClick={onClose}>{tx('common:cancel')}</Button>
      <Button disabled={!f.title.trim()} loading={save.isPending} onClick={submit}>{task ? tx('common:save') : tx('collab:addTask')}</Button>
    </>}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (f.title.trim()) submit() }}>
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div role="radiogroup" aria-label={tx('collab:whatKindOfChange')} className="flex flex-wrap gap-1.5">
          {ACTIONS.map((a) => (
            <button key={a.id} type="button" role="radio" aria-checked={f.action === a.id} onClick={() => setF({ ...f, action: a.id })}
              className={cn('press inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm [&_svg]:h-3.5 [&_svg]:w-3.5',
                f.action === a.id ? 'border-primary bg-primary-soft font-medium text-primary' : 'text-gray-600 hover:bg-gray-50')}><a.icon />{a.label}</button>
          ))}
        </div>
        <Field label={tx('collab:whatNeedsDoing')} required><Input autoFocus value={f.title} maxLength={255} placeholder={ACTIONS.find((a) => a.id === f.action)?.example} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={tx('collab:whoDoesIt')} hint={hiddenPeople ? tx('collab:countPeopleAreNotListedThey', { count: hiddenPeople }) : tx('collab:aPersonOrATeam')}>
            <Combobox options={options} value={f.assignee || null} onChange={(v) => setF({ ...f, assignee: v ?? '' })} placeholder={tx('common:nobodyYet')} searchPlaceholder={tx('collab:searchPeopleAndTeams')} />
          </Field>
          <Field label={tx('common:dueDate')} hint={tx('collab:theyAreRemindedOnTheDay')}><Input type="date" value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} /></Field>
        </div>
        {f.assignee && <button type="button" className="text-xs text-primary hover:underline" onClick={() => setF({ ...f, assignee: '' })}>{tx('collab:leaveItUnassigned')}</button>}
        <Field label={tx('common:details')}>
          <textarea value={f.details} maxLength={5000} rows={3} onChange={(e) => setF({ ...f, details: e.target.value })} placeholder={tx('collab:anythingTheyNeedToKnow')}
            className="block w-full rounded-lg border border-input bg-white px-3 py-2 text-sm text-gray-900 shadow-soft placeholder:text-gray-400 focus-visible:border-primary focus-visible:shadow-glow focus-visible:outline-none" />
        </Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}
