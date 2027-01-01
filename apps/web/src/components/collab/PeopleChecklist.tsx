import { tx } from '@/i18n'
import { useState } from 'react'
import { Check, Search } from 'lucide-react'
import { useMentionDirectory } from '@workspace/core'
import Avatar from '@/components/ui/avatar'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

/** Tick several people of this workspace. `known`: people already picked, kept visible even when they
 *  are not in the directory (they have not accepted their invitation yet). */
export default function PeopleChecklist({ ids, onChange, known = [] }: { ids: number[]; onChange: (ids: number[]) => void; known?: { id: number; name: string }[] }) {
  const { data } = useMentionDirectory()
  const [q, setQ] = useState('')
  const everyone = [...(data?.people ?? []), ...known.filter((m) => !data?.people.some((p) => p.id === m.id))]
  const people = everyone.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <>
      <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" /><Input aria-label={tx('users:searchPeople')} className="pl-9" placeholder={tx('users:searchPeople2')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <ul className="max-h-60 divide-y overflow-auto rounded-lg border">
        {people.map((p) => {
          const on = ids.includes(p.id)
          return (
            <li key={p.id}><button type="button" role="checkbox" aria-checked={on} onClick={() => onChange(on ? ids.filter((x) => x !== p.id) : [...ids, p.id])} className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-gray-50">
              <span className={cn('flex h-4 w-4 shrink-0 items-center justify-center rounded border', on ? 'border-primary bg-primary text-primary-foreground' : 'border-gray-300')}>{on && <Check className="h-3 w-3" />}</span>
              <Avatar name={p.name} size="sm" /><span className="truncate text-gray-900">{p.name}</span></button></li>
          )
        })}
        {!people.length && <li className="px-3 py-6 text-center text-sm text-gray-400">{tx('users:nobodyMatchesInvitePeopleInUsers')}</li>}
      </ul>
    </>
  )
}
