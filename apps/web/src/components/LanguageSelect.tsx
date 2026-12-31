import { useTranslation } from 'react-i18next'
import { offered, type Language } from '@/i18n/languages'
import { useLanguage } from '@/store/language'
import { cn } from '@/lib/utils'

/** Pick the language Keepit is shown in; each one is written in its own script. */
export default function LanguageSelect({ className }: { className?: string }) {
  const { t } = useTranslation()
  const { language, setLanguage } = useLanguage()
  return (
    <div role="radiogroup" aria-label={t('language.label')} className={cn('grid auto-cols-fr grid-flow-col gap-1 rounded-lg bg-gray-100 p-1', className)}>
      {offered.map((l) => (
        <button key={l.code} type="button" role="radio" aria-checked={language === l.code} lang={l.code} onClick={() => setLanguage(l.code as Language)}
          className={cn('press flex items-center justify-center rounded-md py-1.5 text-xs font-medium',
            language === l.code ? 'bg-white text-gray-900 shadow-soft' : 'text-gray-500 hover:text-gray-800')}>
          {l.name}
        </button>
      ))}
    </div>
  )
}
