import { tx } from '@/i18n'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { UsersRound } from 'lucide-react'
import type { MentionDirectory } from '@workspace/core'
import Avatar from '@/components/ui/avatar'
import { cn } from '@/lib/utils'

/* Mentions are stored as @[Name](user:5) or @[Name](team:3). While typing, people see "@Name";
   the box keeps track of who each name stands for and writes the stored form on save. */

type Picked = { label: string; token: string }
export interface Draft { text: string; picked: Picked[] }
export const emptyDraft: Draft = { text: '', picked: [] }

const TOKEN = /@\[([^\]\n]+)\]\((user|team):(\d+)\)/g
const clean = (name: string) => name.replace(/[[\]\n]/g, ' ').trim()
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Stored text -> what the box shows. */
export function toDraft(body: string): Draft {
  const picked: Picked[] = []
  const text = body.replace(TOKEN, (_m, name: string, kind: string, id: string) => `@${remember(picked, name, `${kind}:${id}`)}`)
  return { text, picked }
}

/** What the box shows -> stored text. */
export function fromDraft({ text, picked }: Draft): string {
  if (!picked.length) return text.trim()
  const by = new Map(picked.map((p) => [p.label, p.token]))
  const names = [...by.keys()].sort((a, b) => b.length - a.length).map(escapeRe)
  return text.replace(new RegExp(`@(${names.join('|')})(?![\\p{L}\\p{N}])`, 'gu'), (_m, label: string) => `@[${label}](${by.get(label)})`).trim()
}

/** Two people can share a name: the second one is shown with a number so each stays distinct. */
function remember(picked: Picked[], name: string, token: string): string {
  const same = picked.find((p) => p.token === token)
  if (same) return same.label
  const base = clean(name)
  let label = base
  for (let n = 2; picked.some((p) => p.label === label); n++) label = `${base} (${n})`
  picked.push({ label, token })
  return label
}

/** Comment text with mentions highlighted. */
export function MentionText({ body, className }: { body: string; className?: string }) {
  const parts: ReactNode[] = []
  let at = 0
  for (const m of body.matchAll(TOKEN)) {
    parts.push(body.slice(at, m.index))
    parts.push(<span key={m.index} className="rounded bg-primary-soft px-1 font-medium text-primary">@{m[1]}</span>)
    at = m.index + m[0].length
  }
  parts.push(body.slice(at))
  return <p className={cn('whitespace-pre-wrap break-words text-sm text-gray-800', className)}>{parts}</p>
}

interface Choice { token: string; name: string; sub?: string; team: boolean; blocked: boolean }

/** Text box where typing @ lists people and teams. */
export function MentionBox({ value, onChange, directory, placeholder, onSubmit, autoFocus, label }: {
  value: Draft; onChange: (d: Draft) => void; directory?: MentionDirectory; placeholder?: string
  /** Ctrl/Cmd + Enter. */
  onSubmit?: () => void; autoFocus?: boolean; label: string
}) {
  const box = useRef<HTMLTextAreaElement>(null)
  const [query, setQuery] = useState<{ from: number; q: string } | null>(null)
  const [active, setActive] = useState(0)
  const caret = useRef<number | null>(null)

  const choices = useMemo<Choice[]>(() => [
    ...(directory?.teams ?? []).map((t) => ({ token: `team:${t.id}`, name: t.name, sub: tx('collab:teamTotalPeople', { count: t.members?.length, total: t.members?.length ?? 0 }), team: true, blocked: !t.members?.length })),
    ...(directory?.people ?? []).map((p) => ({ token: `user:${p.id}`, name: p.name, sub: p.can_open ? undefined : tx('collab:cantOpenThisItem'), team: false, blocked: !p.can_open })),
  ], [directory])
  const needle = query?.q.toLowerCase() ?? ''
  const shown = query ? choices.filter((c) => c.name.toLowerCase().includes(needle))
    .sort((a, b) => Number(a.blocked) - Number(b.blocked) || Number(b.name.toLowerCase().startsWith(needle)) - Number(a.name.toLowerCase().startsWith(needle))).slice(0, 8) : []
  const usable = shown.filter((c) => !c.blocked)

  useEffect(() => { setActive(0) }, [needle])
  useEffect(() => {  // put the cursor back after a name is inserted
    if (caret.current === null || !box.current) return
    box.current.focus()
    box.current.setSelectionRange(caret.current, caret.current)
    caret.current = null
  }, [value.text])

  useEffect(() => {  // opened with text in it (an edit, a reply): write on from the end
    const el = box.current
    if (autoFocus && el) el.setSelectionRange(el.value.length, el.value.length)
  }, [autoFocus])

  const look = (el: HTMLTextAreaElement) => {
    const before = el.value.slice(0, el.selectionStart)
    const m = /(^|[\s(])@([^\n@]{0,40})$/u.exec(before)
    setQuery(m ? { from: before.length - m[2].length - 1, q: m[2] } : null)
  }
  const insert = (c: Choice) => {
    if (!query) return
    const picked = [...value.picked]
    const name = remember(picked, c.name, c.token)
    const head = `${value.text.slice(0, query.from)}@${name} `
    caret.current = head.length
    onChange({ text: head + value.text.slice(query.from + 1 + query.q.length).replace(/^ /, ''), picked })
    setQuery(null)
  }
  const openAt = () => {
    const el = box.current
    if (!el) return
    const at = el.selectionStart
    const pre = at > 0 && !/\s$/.test(value.text.slice(0, at)) ? ' @' : '@'
    caret.current = at + pre.length
    onChange({ ...value, text: value.text.slice(0, at) + pre + value.text.slice(at) })
    setQuery({ from: at + pre.length - 1, q: '' })
  }

  return (
    <div className="relative">
      <textarea ref={box} value={value.text} aria-label={label} placeholder={placeholder} autoFocus={autoFocus} rows={3} maxLength={4500}
        onChange={(e) => { onChange({ ...value, text: e.target.value }); look(e.target) }}
        onClick={(e) => look(e.currentTarget)} onBlur={() => window.setTimeout(() => setQuery(null), 150)}
        onKeyDown={(e) => {
          if (query && usable.length) {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => (a + 1) % usable.length); return }
            if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (a - 1 + usable.length) % usable.length); return }
            if ((e.key === 'Enter' && !e.metaKey && !e.ctrlKey) || e.key === 'Tab') { e.preventDefault(); insert(usable[Math.min(active, usable.length - 1)]); return }
          }
          if (query && e.key === 'Escape') { e.preventDefault(); e.nativeEvent.stopImmediatePropagation(); setQuery(null); return }
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); onSubmit?.() }
        }}
        className="block min-h-[76px] w-full resize-y rounded-lg border border-input bg-white px-3 py-2 pr-10 text-sm text-gray-900 shadow-soft placeholder:text-gray-400 focus-visible:border-primary focus-visible:shadow-glow focus-visible:outline-none" />
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={openAt} title={tx('collab:mentionSomeone')} aria-label={tx('collab:mentionSomeone')}
        className="press absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-md text-sm font-semibold text-gray-400 hover:bg-gray-100 hover:text-primary">@</button>
      {query && shown.length > 0 && (
        <ul role="listbox" aria-label={tx('collab:peopleAndTeams')} className="absolute inset-x-0 top-full z-20 mt-1 max-h-64 animate-pop-in overflow-auto rounded-xl border bg-white p-1 shadow-pop sm:right-auto sm:w-80">
          {shown.map((c) => (
            <li key={c.token} role="option" aria-selected={usable[active] === c}>
              <button type="button" disabled={c.blocked} onMouseDown={(e) => e.preventDefault()} onClick={() => insert(c)}
                className={cn('flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left', usable[active] === c && 'bg-gray-100', c.blocked ? 'opacity-50' : 'hover:bg-gray-100')}>
                {c.team ? <TeamIcon /> : <Avatar name={c.name} size="sm" />}
                <span className="min-w-0"><span className="block truncate text-sm text-gray-900">{c.name}</span>{c.sub && <span className="block truncate text-xs text-gray-500">{c.sub}</span>}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function TeamIcon() {
  return <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary"><UsersRound className="h-3.5 w-3.5" /></span>
}
