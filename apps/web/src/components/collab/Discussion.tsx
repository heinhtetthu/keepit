import { useState } from 'react'
import { CircleCheckBig, CornerDownRight, ListTodo, MessageSquare, Pencil, Plus, Trash2 } from 'lucide-react'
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
  return data ? data.comments.filter((c) => !c.removed).length + data.tasks.filter((t) => t.status !== 'done').length : undefined
}

/** Finished tasks shown before "Show all". */
const DONE_AT_FIRST = 5

/** What to send: the text, and the comment it answers. */
interface NewComment { body: string; to?: Comment }

function useAddComment(item: ItemRef) {
  const me = useAuthStore((s) => s.user)
  return useCollabMutation((api, v: NewComment) => api.collab.comment(item.entity_type, item.entity_id, v.body, v.to?.id), [
    { key: ['discussion', item.entity_type, item.entity_id], update: (old, { body, to }) => ({ ...old, comments: [...old.comments,
      { id: -Date.now(), body, parent_id: to ? to.parent_id ?? to.id : null, author_id: null, author_name: me?.name ?? 'You', created_at: new Date().toISOString(), edited_at: null, removed: false, can_edit: false, can_delete: false }] }) },
  ])
}

/** Comments and tasks on an asset, employee, record or document. */
export default function Discussion({ item }: { item: ItemRef }) {
  const { data, isLoading, error } = useDiscussion(item.entity_type, item.entity_id)
  const { data: directory } = useMentionDirectory(item.entity_type, item.entity_id)
  const [draft, setDraft] = useState<Draft>(emptyDraft)
  const [adding, setAdding] = useState(false)
  const [allDone, setAllDone] = useState(false)
  const add = useAddComment(item)
  const send = () => {
    const body = fromDraft(draft)
    if (!body || add.isPending) return
    const typed = draft
    setDraft(emptyDraft)  // the comment is already in the list below; the text comes back if it could not be sent
    add.mutate({ body }, {
      onSuccess: warnMissed,
      onError: (e) => { setDraft((now) => (now.text ? now : typed)); toast.error(errorMessage(e)) },
    })
  }
  if (isLoading) return <p className="py-8 text-center text-sm text-gray-400">Loading…</p>
  if (error || !data) return <p className="py-8 text-center text-sm text-gray-500">{errorMessage(error)}</p>
  const open = data.tasks.filter((t) => t.status !== 'done')
  const done = data.tasks.filter((t) => t.status === 'done').sort((a, b) => (b.completed_at ?? '9').localeCompare(a.completed_at ?? '9'))
  const here = new Set(data.comments.map((c) => c.id))
  const inThread = (c: Comment) => !!c.parent_id && here.has(c.parent_id)
  const threads = data.comments.filter((c) => !inThread(c)).sort((a, b) => b.created_at.localeCompare(a.created_at))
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
          <ul className="space-y-4">{threads.map((c) => <Thread key={c.id} root={c} replies={data.comments.filter((r) => r.parent_id === c.id)} item={item} />)}</ul>
        )}
      </section>
      <section aria-label="Tasks" className="min-w-0 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-900"><ListTodo className="h-4 w-4 text-gray-400" />Tasks</h3>
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}><Plus className="h-4 w-4" />Add task</Button>
        </div>
        {open.length === 0 ? <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-gray-400">Nothing to do here. Add a task to ask someone for a change.</p>
          : <ul className="space-y-2">{open.map((t) => <TaskCard key={t.id} task={t} />)}</ul>}
        {done.length > 0 && <div className="space-y-2 pt-3">
          <h4 className="flex items-center gap-2 text-sm font-semibold text-gray-900"><CircleCheckBig className="h-4 w-4 text-green-600" />Completed <span className="font-normal text-gray-400">{done.length}</span></h4>
          <ul className="space-y-2">{(allDone ? done : done.slice(0, DONE_AT_FIRST)).map((t) => <TaskCard key={t.id} task={t} />)}</ul>
          {done.length > DONE_AT_FIRST && <button type="button" onClick={() => setAllDone(!allDone)} aria-expanded={allDone} className="text-xs font-medium text-primary hover:underline">{allDone ? 'Show fewer' : `Show all ${done.length} completed`}</button>}
        </div>}
      </section>
      {adding && <TaskDialog item={{ ...item, label: data.label }} onClose={() => setAdding(false)} />}
    </div>
  )
}

function warnMissed(c: Comment) {
  if (c.not_notified?.length) toast.error(`Not notified, because they cannot open this item: ${c.not_notified.join(', ')}`)
}

/** A comment with its replies, oldest reply first. */
function Thread({ root, replies, item }: { root: Comment; replies: Comment[]; item: ItemRef }) {
  const { data: directory } = useMentionDirectory(item.entity_type, item.entity_id)
  const [to, setTo] = useState<Comment | null>(null)
  const [draft, setDraft] = useState<Draft>(emptyDraft)
  const add = useAddComment(item)
  const reply = (c: Comment) => {
    setTo(c)
    // Answering someone further down the thread: name them, so it is clear whose words these are about.
    const named = c.parent_id && !c.can_edit && directory?.people.some((p) => p.id === c.author_id && p.can_open)
    setDraft(named ? toDraft(`@[${c.author_name}](user:${c.author_id}) `) : emptyDraft)
  }
  const send = () => {
    const body = fromDraft(draft)
    if (!body || !to || add.isPending) return
    const typed = { to, draft }
    setTo(null)
    add.mutate({ body, to }, {
      onSuccess: warnMissed,
      onError: (e) => { setTo(typed.to); setDraft(typed.draft); toast.error(errorMessage(e)) },
    })
  }
  return (
    <li>
      <CommentRow comment={root} item={item} onReply={reply} />
      {(replies.length > 0 || to) && (
        <div className="ml-3.5 mt-3 space-y-3 border-l-2 border-gray-100 pl-4 sm:pl-6">
          {replies.length > 0 && <ul aria-label={`Replies to ${root.author_name}`} className="space-y-3">{replies.map((c) => <li key={c.id}><CommentRow comment={c} item={item} onReply={reply} /></li>)}</ul>}
          {to && (
            <div className="animate-page-in space-y-2">
              <MentionBox key={to.id} label={`Reply to ${to.author_name}`} value={draft} onChange={setDraft} directory={directory} onSubmit={send} autoFocus placeholder={`Reply to ${to.author_name}`} />
              <div className="flex justify-end gap-2"><Button size="xs" variant="outline" onClick={() => setTo(null)}>Cancel</Button><Button size="xs" disabled={!draft.text.trim()} onClick={send}>Reply</Button></div>
            </div>
          )}
        </div>
      )}
    </li>
  )
}

function CommentRow({ comment: c, item, onReply }: { comment: Comment; item: ItemRef; onReply: (c: Comment) => void }) {
  const { data: directory } = useMentionDirectory(item.entity_type, item.entity_id)
  const [draft, setDraft] = useState<Draft | null>(null)
  const { confirm, dialog } = useConfirm()
  const edit = useCollabMutation((api, body: string) => api.collab.editComment(c.id, body), [{ key: ['discussion', item.entity_type, item.entity_id], update: (old, body) => ({ ...old, comments: patchRows(old.comments, [c.id], (r) => ({ ...r, body })) }) }])
  const remove = useCollabMutation((api, _: void) => api.collab.removeComment(c.id), [{ key: ['discussion', item.entity_type, item.entity_id], update: (old) => (old.comments.some((r: Comment) => r.parent_id === c.id)
    ? { ...old, comments: patchRows(old.comments, [c.id], (r) => ({ ...r, body: '', removed: true, can_edit: false, can_delete: false })) }  // the replies stay
    : dropInside(old, 'comments', c.id)) }])
  const save = () => {
    const body = draft && fromDraft(draft)
    if (!body) return
    const typed = draft
    setDraft(null)
    edit.mutate(body, { onSuccess: warnMissed, onError: (e) => { setDraft(typed); toast.error(errorMessage(e)) } })
  }
  if (c.removed) return <p className="rounded-lg bg-gray-50 px-3 py-2 text-sm italic text-gray-400">This comment was deleted.</p>
  return (
    <div className="flex gap-3">
      <Avatar name={c.author_name} size="sm" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 truncate text-xs text-gray-500"><span className="text-sm font-medium text-gray-900">{c.author_name}</span> · {new Date(c.created_at).toLocaleString()}{c.edited_at && ' · edited'}</p>
          <RowMenu label="Comment actions" items={[
            { label: 'Edit', icon: <Pencil />, hidden: !c.can_edit, onSelect: () => setDraft(toDraft(c.body)) },
            { label: 'Delete', icon: <Trash2 />, danger: true, hidden: !c.can_delete, onSelect: () => confirm('Delete comment', 'Delete this comment? Replies to it stay. This cannot be undone.', () => remove.mutateAsync(undefined), 'Delete') },
          ]} />
        </div>
        {draft ? (
          <div className="mt-1 space-y-2">
            <MentionBox label="Edit comment" value={draft} onChange={setDraft} directory={directory} onSubmit={save} autoFocus />
            <div className="flex justify-end gap-2"><Button size="xs" variant="outline" onClick={() => setDraft(null)}>Cancel</Button><Button size="xs" disabled={!draft.text.trim()} onClick={save}>Save</Button></div>
          </div>
        ) : <>
          <MentionText body={c.body} />
          {c.id > 0 && <button type="button" onClick={() => onReply(c)} aria-label={`Reply to ${c.author_name}`} className="press mt-1 inline-flex items-center gap-1 rounded py-1 text-xs font-medium text-gray-500 hover:text-primary"><CornerDownRight className="h-3.5 w-3.5" />Reply</button>}
        </>}
      </div>
      {dialog}
    </div>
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
