import { ReactNode, useMemo, useState } from 'react'
import { ChevronDown } from 'lucide-react'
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
      if (!rel.sections.length) rel.sections.push({ title: 'Changes', items: [] })
      rel.sections[rel.sections.length - 1].items.push(item[1])
    } else if (line.trim() && !rel.sections.length) rel.summary += (rel.summary ? ' ' : '') + line.trim()
  }
  return out
}

/** `code` and **bold** in a changelog line. */
function inline(text: string): ReactNode[] {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('`') ? <code key={i} className="rounded bg-gray-100 px-1 py-0.5 font-mono text-[11px]">{part.slice(1, -1)}</code>
      : part.startsWith('**') ? <b key={i}>{part.slice(2, -2)}</b> : part)
}

const fmt = (d: string) => { const t = new Date(`${d}T00:00:00`); return isNaN(t.getTime()) ? d : t.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) }

export function ReleaseHistory({ current }: { current?: string }) {
  const releases = useMemo(() => parse(changelog), [])
  const [open, setOpen] = useState<string | null>(releases[0]?.version ?? null)
  const [all, setAll] = useState(false)
  const shown = all ? releases : releases.slice(0, 8)
  return (
    <div className="space-y-2">
      <ul className="divide-y rounded-lg border">
        {shown.map((r) => {
          const expanded = open === r.version
          return (
            <li key={r.version}>
              <button type="button" onClick={() => setOpen(expanded ? null : r.version)} aria-expanded={expanded}
                className="press flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-gray-50">
                <span className="w-16 shrink-0 font-mono text-sm font-semibold tabular-nums">v{r.version}</span>
                <span className="w-28 shrink-0 text-xs text-gray-500">{fmt(r.date)}</span>
                <span className="min-w-0 flex-1 truncate text-sm text-gray-600">{r.summary}</span>
                {r.version === current && <Badge variant="success">Current</Badge>}
                <ChevronDown className={cn('h-4 w-4 shrink-0 text-gray-400 transition-transform', expanded && 'rotate-180')} />
              </button>
              {expanded && (
                <div className="space-y-3 px-3 pb-4 pl-[5.75rem] animate-pop-in">
                  {r.summary && <p className="text-sm text-gray-700">{inline(r.summary)}</p>}
                  {r.sections.map((s) => (
                    <div key={s.title}>
                      <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">{s.title}</p>
                      <ul className="mt-1 list-disc space-y-1 pl-4 text-sm text-gray-700">
                        {s.items.map((it, i) => <li key={i}>{inline(it)}</li>)}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {releases.length > 8 && (
        <button type="button" className="text-sm font-medium text-primary hover:underline" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${releases.length} releases`}
        </button>
      )}
    </div>
  )
}
