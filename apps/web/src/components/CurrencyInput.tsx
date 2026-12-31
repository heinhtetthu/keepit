import { tx } from '@/i18n'
import { useCurrency } from '@workspace/core'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

/** The workspace's default currency (Settings > Currency), once known. */
export const useDefaultCurrency = () => useCurrency().data?.default_currency ?? ''

/** Currency code next to an amount. Shows the default currency until another one is typed; '' means it was cleared. */
export default function CurrencyInput({ value, onChange, className }: { value: string | null | undefined; onChange: (code: string) => void; className?: string }) {
  const fallback = useDefaultCurrency()
  return (
    <Input aria-label={tx('common:currency')} maxLength={10} className={cn('w-24 shrink-0', className)} placeholder={fallback}
      value={value ?? fallback} onChange={(e) => onChange(e.target.value.toUpperCase())} />
  )
}
