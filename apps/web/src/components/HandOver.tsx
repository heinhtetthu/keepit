import { AtSign } from 'lucide-react'
import { useEmployees } from '@workspace/core'
import { Field } from '@/components/assets/shared'
import Combobox from '@/components/ui/combobox'

/** Offboarding: the person leaving is responsible for shared accounts, so someone else should take them over. */
export default function HandOver({ accounts, leaving, value, onChange, canManage }: {
  accounts: { id: number; name: string; email: string }[]; leaving: number; value: number | null; onChange: (id: number | null) => void; canManage: boolean
}) {
  const { data: people = [] } = useEmployees()
  return (
    <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
      <div className="flex items-start gap-2.5 text-sm text-amber-900">
        <AtSign className="mt-0.5 h-4 w-4 shrink-0" />
        <div className="min-w-0">
          <p className="font-medium">Responsible for {accounts.length} shared account{accounts.length === 1 ? '' : 's'}</p>
          <p className="break-words text-xs">{accounts.map((a) => `${a.name} (${a.email})`).join(', ')}</p>
        </div>
      </div>
      {canManage ? (
        <Field label="Who takes over?" hint={value ? undefined : 'Without someone, they show under Nobody responsible.'}>
          <Combobox value={value ? String(value) : null} onChange={(v) => onChange(v ? Number(v) : null)} placeholder="Choose an employee…" searchPlaceholder="Search by name or email…"
            options={people.filter((p) => p.id !== leaving).map((p) => ({ value: String(p.id), label: p.name, sublabel: p.title || undefined, keywords: p.email ?? '' }))} />
        </Field>
      ) : <p className="text-xs text-amber-900">Ask someone who manages employees to choose who takes over.</p>}
    </div>
  )
}
