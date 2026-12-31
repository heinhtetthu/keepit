import { AtSign } from 'lucide-react'
import { useEmployees } from '@workspace/core'
import { Field } from '@/components/assets/shared'
import Combobox from '@/components/ui/combobox'

/** Offboarding: the person leaving looks after shared accounts. Someone can take their place;
    accounts nobody else looks after need it. */
export default function HandOver({ accounts, leaving, value, onChange, canManage }: {
  accounts: { id: number; name: string; email: string; others: string[] }[]; leaving: number; value: number | null; onChange: (id: number | null) => void; canManage: boolean
}) {
  const { data: people = [] } = useEmployees()
  const alone = accounts.filter((a) => !a.others.length)
  const shared = accounts.filter((a) => a.others.length)
  return (
    <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
      <div className="flex items-start gap-2.5 text-sm text-amber-900">
        <AtSign className="mt-0.5 h-4 w-4 shrink-0" />
        <div className="min-w-0 space-y-0.5">
          <p className="font-medium">Responsible for {accounts.length} shared account{accounts.length === 1 ? '' : 's'}</p>
          {alone.length > 0 && <p className="break-words text-xs">Nobody else looks after {alone.map((a) => `${a.name} (${a.email})`).join(', ')}.</p>}
          {shared.map((a) => <p key={a.id} className="break-words text-xs">{a.name} ({a.email}) is also looked after by {a.others.join(', ')}.</p>)}
        </div>
      </div>
      {canManage ? (
        <Field label={alone.length ? 'Who takes over?' : 'Who takes over? (optional)'}
          hint={value ? 'Takes this person\'s place on every account above. Others stay.' : alone.length ? 'Without someone, accounts nobody else looks after show under Nobody responsible.' : 'The others keep looking after them.'}>
          <Combobox value={value ? String(value) : null} onChange={(v) => onChange(v ? Number(v) : null)} placeholder="Choose an employee…" searchPlaceholder="Search by name or email…"
            options={people.filter((p) => p.id !== leaving).map((p) => ({ value: String(p.id), label: p.name, sublabel: p.title || undefined, keywords: p.email ?? '' }))} />
        </Field>
      ) : <p className="text-xs text-amber-900">Ask someone who manages employees to choose who takes over.</p>}
    </div>
  )
}
