import { Monitor, Moon, Sun } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useTheme, type ThemeMode } from '@/store/theme'
import { cn } from '@/lib/utils'

const MODES: { mode: ThemeMode; icon: typeof Sun }[] = [
  { mode: 'light', icon: Sun },
  { mode: 'dark', icon: Moon },
  { mode: 'system', icon: Monitor },
]

/** Segmented Light / Dark / System switch. */
export function ThemeSegmented({ className }: { className?: string }) {
  const { t } = useTranslation()
  const { mode, setMode } = useTheme()
  return (
    <div role="radiogroup" aria-label={t('theme.label')} className={cn('grid grid-cols-3 gap-1 rounded-lg bg-gray-100 p-1', className)}>
      {MODES.map((m) => (
        <button key={m.mode} role="radio" aria-checked={mode === m.mode} onClick={() => setMode(m.mode)}
          className={cn('press flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium',
            mode === m.mode ? 'bg-white text-gray-900 shadow-soft' : 'text-gray-500 hover:text-gray-800')}>
          <m.icon className="h-3.5 w-3.5" />{t(`theme.${m.mode}`)}
        </button>
      ))}
    </div>
  )
}

/** One-click light/dark flip for the top bar. */
export default function ThemeToggle() {
  const { t } = useTranslation()
  const { setMode } = useTheme()
  const dark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  return (
    <button onClick={() => setMode(dark ? 'light' : 'dark')} title={t(dark ? 'theme.useLight' : 'theme.useDark')} aria-label={t(dark ? 'theme.useLight' : 'theme.useDark')}
      className="press relative inline-flex h-9 w-9 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-900">
      <Sun className={cn('absolute h-[18px] w-[18px] transition-all duration-300', dark ? 'rotate-90 scale-0 opacity-0' : 'rotate-0 scale-100 opacity-100')} />
      <Moon className={cn('absolute h-[18px] w-[18px] transition-all duration-300', dark ? 'rotate-0 scale-100 opacity-100' : '-rotate-90 scale-0 opacity-0')} />
    </button>
  )
}
