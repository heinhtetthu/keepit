import { cn } from '@/lib/utils'

/** On/off control. Clicks never reach the row or card behind it. */
export default function Switch({ checked, onChange, label, disabled, title }: {
  checked: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean; title?: string
}) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} title={title} disabled={disabled}
      onClick={(e) => { e.stopPropagation(); onChange(!checked) }}
      className={cn('relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:shadow-glow focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40',
        checked ? 'bg-primary' : 'bg-gray-300')}>
      <span className={cn('inline-block h-4 w-4 rounded-full bg-[#fff] shadow transition-transform', checked ? 'translate-x-[18px]' : 'translate-x-0.5')} />
    </button>
  )
}
