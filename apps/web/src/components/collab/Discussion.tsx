import { useState } from 'react'
import { ListTodo, MessageSquare, Pencil, Plus, Trash2 } from 'lucide-react'
import { dropInside, errorMessage, patchRows, useCollabMutation, useDiscussion, useMentionDirectory, type Comment } from '@workspace/core'
import Modal from '@/components/ui/modal'
import RowMenu from '@/components/ui/menu'
import Avatar from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { useAuthStore } from '@/store/auth'
import { toast } from '@/components/ui/toaster'
import { useConfirm } from '@/components/assets/shared'
import { MentionBox, MentionText, emptyDraft, fromDraft, toDraft, type Draft } from './mentions'
import TaskCard from './TaskCard'
import TaskDialog, { type ItemRef } from './TaskDialog'

/** Number for the tab label: open tasks plus comments. */
export function useDiscussionCount(ref: ItemRef) {
  const { data } = useDiscussion(ref.entity_type, ref.entity_id)
  return data ? data.comments.length + data.tasks.filter((t) => t.status !== 'done').length : undefined
}

/** Comments and tasks on an asset, employee, record or document. */
export default function Discussion({ item }: { item: ItemRef }) {
  const { data, isLoading, error } = useDiscussion(item.entity_type, item.entity_id)
  const { data: directory } = useMentionDirectory(item.entity_type, item.entity_id)
  const [draft, setDraft] = useState<Draft>(emptyDraft)
  const [adding, setAdding] = useState(false)
  const me = useAuthStore((s) => s.user)
  const [showDone, setShowDone] = useState(false)
  const add = useCollabMutation((api, body: string) => api.collab.comment(item.entity_type, item.entity_id, body), [
    { key: ['discussion', item.entity_type, item.entity_id], update: (old, body) => ({ ...old, comments: [...old.comments,
      { id: -Date.now(), body, author_name: me?.name ?? 'You', created_at: new Date().toISOString(), edited_at: null, can_edit: false, can_delete: false }] }) },
  ])
  const send = () => {
    const body = fromDraft(draft)
    if (!body || add.isPending) return
    const typed = draft
    setDraft(emptyDraft)  // the comment is already in the list below; the text comes back if it could not be sent
    add.mutate(body, {
      onSuccess: warnMissed,
      onError: (e) => { setDraft((now) => (now.text ? now : typed)); toast.error(errorMessage(e)) },
    })
  }
  if (isLoading) return <p className="py-8 text-center text-sm text-gray-400">Loading…</p>
  if (error || !data) return <p className="py-8 text-center text-sm text-gray-500">{errorMessage(error)}</p>
  const open = data.tasks.filter((t) => t.status !== 'done')
  const done = data.tasks.filter((t) => t.status === 'done')
  return (
    <div className="grid animate-page-in items-start gap-6 lg:grid-cols-[1.2fr_1fr]">
      <section aria-label="Comments" className="min-w-0 space-y-4">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-900"><MessageSquare className="h-4 w-4 text-gray-400" />Comments</h3>
        <div className="space-y-2">
          <MentionBox label="Write a comment" value={draft} onChange={setDraft} directory={directory} onSubmit={send} placeholder="Write a comment. Type @ to mention a person or team." />
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-gray-400">People you mention see it in their Inbox.</p>
            <Button size="sm" disabled={!draft.text.trim()} onClick={send}>Comment</Button>
          </div>
        </div>
        {data.comments.length === 0 ? <p className="rounded-xl border border-dashed py-6 text-center text-sm text-gray-400">No comments yet.</p> : (
          <ul className="space-y-4">{[...data.comments].sort((a, b) => b.created_at.localeCompare(a.created_at)).map((c) => <CommentRow key={c.id} comment={c} item={item} />)}</ul>
        )}
      </section>
      <section aria-label="Tasks" className="min-w-0 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-900"><ListTodo className="h-4 w-4 text-gray-400" />Tasks</h3>
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}><Plus className="h-4 w-4" />Add task</Button>
        </div>
        {open.length === 0 ? <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-gray-400">Nothing to do here. Add a task to ask someone for a change.</p>
          : <ul className="space-y-2">{open.map((t) => <TaskCard key={t.id} task={t} />)}</ul>}
        {done.length > 0 && <>
          <button type="button" onClick={() => setShowDone(!showDone)} aria-expanded={showDone} className="text-xs font-medium text-primary hover:underline">{showDone ? 'Hide' : 'Show'} {done.length} done</button>
          {showDone && <ul className="space-y-2">{done.map((t) => <TaskCard key={t.id} task={t} />)}</ul>}
        </>}
      </section>
      {adding && <TaskDialog item={{ ...item, label: data.label }} onClose={() => setAdding(false)} />}
    </div>
  )
}

function warnMissed(c: Comment) {
  if (c.not_notified?.length) toast.error(`Not notified, because they cannot open this item: ${c.not_notified.join(', ')}`)
}

function CommentRow({ comment: c, item }: { comment: Comment; item: ItemRef }) {
  const { data: directory } = useMentionDirectory(item.entity_type, item.entity_id)
  const [draft, setDraft] = useState<Draft | null>(null)
  const { confirm, dialog } = useConfirm()
  const edit = useCollabMutation((api, body: string) => api.collab.editComment(c.id, body), [{ key: ['discussion', item.entity_type, item.entity_id], update: (old, body) => ({ ...old, comments: patchRows(old.comments, [c.id], (r) => ({ ...r, body })) }) }])
  const remove = useCollabMutation((api, _: void) => api.collab.removeComment(c.id), [{ key: ['discussion', item.entity_type, item.entity_id], update: (old) => dropInside(old, 'comments', c.id) }])
  const save = () => {
    const body = draft && fromDraft(draft)
    if (!body) return
    const typed = draft
    setDraft(null)
    edit.mutate(body, { onSuccess: warnMissed, onError: (e) => { setDraft(typed); toast.error(errorMessage(e)) } })
  }
  return (
    <li className="flex gap-3">
      <Avatar name={c.author_name} size="sm" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 truncate text-xs text-gray-500"><span className="text-sm font-medium text-gray-900">{c.author_name}</span> · {new Date(c.created_at).toLocaleString()}{c.edited_at && ' · edited'}</p>
          <RowMenu label="Comment actions" items={[
            { label: 'Edit', icon: <Pencil />, hidden: !c.can_edit, onSelect: () => setDraft(toDraft(c.body)) },
            { label: 'Delete', icon: <Trash2 />, danger: true, hidden: !c.can_delete, onSelect: () => confirm('Delete comment', 'Delete this comment? This cannot be undone.', () => remove.mutateAsync(undefined), 'Delete') },
          ]} />
        </div>
        {draft ? (
          <div className="mt-1 space-y-2">
            <MentionBox label="Edit comment" value={draft} onChange={setDraft} directory={directory} onSubmit={save} autoFocus />
            <div className="flex justify-end gap-2"><Button size="xs" variant="outline" onClick={() => setDraft(null)}>Cancel</Button><Button size="xs" disabled={!draft.text.trim()} onClick={save}>Save</Button></div>
          </div>
        ) : <MentionText body={c.body} />}
      </div>
      {dialog}
    </li>
  )
}

/** The same panel in a dialog, for lists and documents. */
export function DiscussionDialog({ item, onClose }: { item: ItemRef; onClose: () => void }) {
  return (
    <Modal size="xl" title="Discussion" subtitle={item.label} onClose={onClose} footer={<Button variant="outline" onClick={onClose}>Close</Button>}>
      <div className="min-h-[20rem]"><Discussion item={item} /></div>
    </Modal>
  )
}
