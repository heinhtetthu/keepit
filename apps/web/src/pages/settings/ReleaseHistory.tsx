import { tx } from '@/i18n'
import { writeDate } from '@workspace/core'
import { ReactNode, useMemo, useState } from 'react'
import { ChevronDown, Code2, Sparkles, Wrench, Zap, ShieldCheck, Minus } from 'lucide-react'
import changelog from '../../../../../CHANGELOG.md?raw'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

interface Release { version: string; date: string; summary: string; sections: { title: string; items: string[] }[] }

/** CHANGELOG.md ("## X.Y.Z - YYYY-MM-DD", "### Added", "- item") as releases, newest first. */
function parse(md: string): Release[] {
  const out: Release[] = []
  let rel: Release | null = null
  for (const raw of md.split('\n')) {
    const line = raw.trimEnd()
    const head = line.match(/^## (\S+)\s*-\s*(\S+)/)
    if (head) { rel = { version: head[1], date: head[2], summary: '', sections: [] }; out.push(rel); continue }
    if (!rel) continue
    const sec = line.match(/^### (.+)/)
    if (sec) { rel.sections.push({ title: sec[1], items: [] }); continue }
    const item = line.match(/^\s*[-*] (.+)/)
    if (item) {
      if (!rel.sections.length) rel.sections.push({ title: tx('common:changes'), items: [] })
      rel.sections[rel.sections.length - 1].items.push(item[1])
    } else if (line.trim() && !rel.sections.length) rel.summary += (rel.summary ? ' ' : '') + line.trim()
  }
  return out
}

/** `code` and **bold** in a changelog line; a leading "Topic: …" becomes the item's title. */
function inline(text: string): ReactNode[] {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('`') ? <code key={i} className="rounded bg-gray-100 px-1 py-0.5 font-mono text-[11px]">{part.slice(1, -1)}</code>
      : part.startsWith('**') ? <b key={i}>{part.slice(2, -2)}</b> : part)
}

const fmt = (d: string) => { const t = new Date(`${d}T00:00:00`); return isNaN(t.getTime()) ? d : writeDate(t, { day: 'numeric', month: 'short', year: 'numeric' }) }

const KINDS: Record<string, { label: string; icon: typeof Sparkles; tone: string }> = {
  added: { label: tx('settings:new'), icon: Sparkles, tone: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  changed: { label: tx('settings:improved'), icon: Zap, tone: 'bg-blue-50 text-blue-700 ring-blue-200' },
  fixed: { label: tx('settings:fixed'), icon: Wrench, tone: 'bg-amber-50 text-amber-700 ring-amber-200' },
  security: { label: tx('settings:security'), icon: ShieldCheck, tone: 'bg-violet-50 text-violet-700 ring-violet-200' },
  removed: { label: tx('settings:removed'), icon: Minus, tone: 'bg-gray-100 text-gray-600 ring-gray-200' },
}
const kindOf = (title: string) => KINDS[title.toLowerCase()] ?? { label: title, icon: Sparkles, tone: 'bg-gray-100 text-gray-700 ring-gray-200' }

/** API routes, migrations and similar notes for developers: folded away under "Technical notes". */
const technical = (item: string) => /^`|^Migrations? `|^(GET|POST|PUT|PATCH|DELETE) /.test(item.trim())

/** "Topic: rest of the line" → a bold topic, then the rest. */
function Item({ text }: { text: string }) {
  const m = text.match(/^([^:`]{3,60}):\s+(.+)$/)
  return (
    <li className="relative pl-4 text-sm leading-relaxed text-gray-700 before:absolute before:left-0 before:top-[0.6rem] before:h-1.5 before:w-1.5 before:rounded-full before:bg-gray-300">
      {m ? <><span className="font-medium text-gray-900">{inline(m[1])}</span>: {inline(m[2])}</> : inline(text)}
    </li>
  )
}

function ReleaseCard({ r, current, latest, expanded, onToggle }: { r: Release; current: boolean; latest: boolean; expanded: boolean; onToggle: () => void }) {
  const [tech, setTech] = useState(false)
  const groups = r.sections.map((s) => ({ ...s, kind: kindOf(s.title), main: s.items.filter((i) => !technical(i)) })).filter((g) => g.main.length)
  const techItems = r.sections.flatMap((s) => s.items.filter(technical))
  return (
    <li className="relative pl-8">
      <span className={cn('absolute left-[5px] top-5 h-3.5 w-3.5 rounded-full border-2 border-white ring-2', current ? 'bg-primary ring-primary/30' : 'bg-gray-300 ring-gray-100')} />
      <div className={cn('rounded-xl border bg-white transition-shadow', expanded && 'shadow-sm')}>
        <button type="button" onClick={onToggle} aria-expanded={expanded} className="press flex w-full items-start gap-3 px-4 py-3.5 text-left">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-semibold tabular-nums text-gray-900">v{r.version}</span>
              <span className="text-xs text-gray-400">{fmt(r.date)}</span>
              {current && <Badge variant="success">{tx('settings:youreOnThis')}</Badge>}
              {latest && !current && <Badge variant="secondary">{tx('settings:latest')}</Badge>}
            </div>
            {r.summary && <p className={cn('mt-1 text-sm text-gray-600', !expanded && 'line-clamp-1')}>{inline(r.summary)}</p>}
            {!expanded && groups.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {groups.map((g) => <span key={g.title} className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset', g.kind.tone)}><g.kind.icon className="h-3 w-3" />{g.main.length} {g.kind.label.toLowerCase()}</span>)}
              </div>
            )}
          </div>
          <ChevronDown className={cn('mt-0.5 h-4 w-4 shrink-0 text-gray-400 transition-transform', expanded && 'rotate-180')} />
        </button>
        {expanded && (
          <div className="space-y-4 border-t px-4 pb-4 pt-3.5 animate-pop-in">
            {groups.map((g) => (
              <section key={g.title}>
                <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ring-1 ring-inset', g.kind.tone)}><g.kind.icon className="h-3 w-3" />{g.kind.label}</span>
                <ul className="mt-2 space-y-1.5">{g.main.map((it, i) => <Item key={i} text={it} />)}</ul>
              </section>
            ))}
            {techItems.length > 0 && (
              <div>
                <button type="button" onClick={() => setTech(!tech)} className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-500 hover:text-gray-800">
                  <Code2 className="h-3.5 w-3.5" />{tech ? tx('settings:hideTechnicalNotesCount', { count: techItems.length }) : tx('settings:showTechnicalNotesCount', { count: techItems.length })}
                </button>
                {tech && <ul className="mt-2 space-y-1.5 rounded-lg bg-gray-50 p-3">{techItems.map((it, i) => <Item key={i} text={it} />)}</ul>}
              </div>
            )}
          </div>
        )}
      </div>
    </li>
  )
}

export function ReleaseHistory({ current }: { current?: string }) {
  const releases = useMemo(() => parse(changelog), [])
  const [open, setOpen] = useState<string | null>(releases[0]?.version ?? null)
  const [all, setAll] = useState(false)
  const shown = all ? releases : releases.slice(0, 6)
  return (
    <div className="space-y-3">
      <ol className="relative space-y-3 before:absolute before:bottom-4 before:left-[11px] before:top-5 before:w-px before:bg-gray-200">
        {shown.map((r, i) => (
          <ReleaseCard key={r.version} r={r} current={r.version === current} latest={i === 0}
            expanded={open === r.version} onToggle={() => setOpen(open === r.version ? null : r.version)} />
        ))}
      </ol>
      {releases.length > 6 && (
        <button type="button" className="ml-8 text-sm font-medium text-primary hover:underline" onClick={() => setAll(!all)}>
          {all ? tx('settings:showFewer') : tx('settings:showAllCountReleases', { count: releases.length })}
        </button>
      )}
    </div>
  )
}
