import { useTranslation } from 'react-i18next'
import { Check, Globe } from 'lucide-react'
import Popover from '@/components/ui/popover'
import { offered, type Language } from '@/i18n/languages'
import { useLanguage } from '@/store/language'
import { cn } from '@/lib/utils'

/** Pick the language Keepit is shown in on this device; each one is written in its own script. */
export default function LanguageSelect({ className }: { className?: string }) {
  const { language, setLanguage } = useLanguage()
  return <LanguageChoice value={language} onChange={setLanguage} className={className} />
}

/** The same choice behind a globe icon, for a bar with little room. */
export function LanguageMenu({ className }: { className?: string }) {
  const { t } = useTranslation()
  const { language, setLanguage } = useLanguage()
  const name = offered.find((l) => l.code === language)?.name
  return (
    <Popover align="right" title={t('language.label')} className={className} panelClassName="w-44 p-1.5"
      trigger={<button type="button" aria-haspopup="true" aria-label={`${t('language.label')}: ${name}`} title={t('language.label')}
        className="press flex h-9 w-9 items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100 hover:text-gray-900"><Globe className="h-5 w-5" /></button>}>
      {(close) => (
        <div role="radiogroup" aria-label={t('language.label')} className="space-y-0.5">
          {offered.map((l) => (
            <button key={l.code} type="button" role="radio" aria-checked={language === l.code} lang={l.code}
              onClick={() => { close(); setLanguage(l.code as Language) }}
              className={cn('flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm max-sm:py-3',
                language === l.code ? 'bg-primary-soft font-medium text-primary' : 'text-gray-700 hover:bg-gray-100')}>
              {l.name}{language === l.code && <Check className="h-4 w-4 shrink-0" />}
            </button>
          ))}
        </div>
      )}
    </Popover>
  )
}

/** The same buttons for any language setting. */
export function LanguageChoice({ value, onChange, label, className }: { value: string; onChange: (l: Language) => void; label?: string; className?: string }) {
  const { t } = useTranslation()
  return (
    <div role="radiogroup" aria-label={label ?? t('language.label')} className={cn('grid auto-cols-fr grid-flow-col gap-1 rounded-lg bg-gray-100 p-1', className)}>
      {offered.map((l) => (
        <button key={l.code} type="button" role="radio" aria-checked={value === l.code} lang={l.code} onClick={() => onChange(l.code as Language)}
          className={cn('press flex items-center justify-center rounded-md py-1.5 text-xs font-medium',
            value === l.code ? 'bg-white text-gray-900 shadow-soft' : 'text-gray-500 hover:text-gray-800')}>
          {l.name}
        </button>
      ))}
    </div>
  )
}
