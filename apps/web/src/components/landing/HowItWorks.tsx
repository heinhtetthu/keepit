import { tx } from '@/i18n'
import { ReactNode, useEffect, useState } from 'react'
import { Check, Upload } from 'lucide-react'
import { cn } from '@/lib/utils'
import { reducedMotion, useInView } from './hooks'
import { TelegramMessage } from './kit'

const SAMPLE_FILE = 'assets.csv'

const STEPS: { title: string; text: string; time: string; visual: () => ReactNode }[] = [
  { title: tx('landing:createYourWorkspace'), time: tx('landing:n1Minute'), text: tx('landing:signUpWithYourWorkEmail'),
    visual: () => (
      <div className="mx-auto w-full max-w-sm rounded-2xl border bg-white p-6 shadow-pop">
        <p className="text-lg font-semibold text-gray-900">{tx('landing:createYourWorkspace')}</p>
        {[[tx('landing:company'), 'Northwind Trading'], [tx('landing:yourName'), 'Thandar Win'], [tx('landing:workEmail'), 'thandar@northwind.example']].map(([l, v]) => (
          <div key={l} className="mt-4"><p className="text-xs font-medium text-gray-500">{l}</p><div className="mt-1 rounded-lg border bg-gray-50 px-3 py-2 text-sm text-gray-800">{v}</div></div>
        ))}
        <div className="mt-5 rounded-lg bg-primary px-4 py-2.5 text-center text-sm font-medium text-primary-foreground">{tx('landing:createWorkspace')}</div>
        <p className="mt-3 text-center text-xs text-gray-500">{tx('landing:freeToStartNoCardNeeded2')}</p>
      </div>
    ) },
  { title: tx('landing:bringInWhatYouHave'), time: tx('landing:anAfternoon'), text: tx('landing:importTheCSVOrExcelFiles'),
    visual: () => (
      <div className="mx-auto w-full max-w-sm space-y-3">
        <div className="flex items-center gap-3 rounded-2xl border bg-white p-4 shadow-pop">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600"><Upload className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1"><p className="text-sm font-medium text-gray-900">{SAMPLE_FILE}</p><div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-gray-100"><div className="h-full w-full origin-left rounded-full bg-emerald-500 [animation:tour-progress_1.6s_ease-out]" /></div></div>
        </div>
        {[tx('landing:columnsMatchedBrandModelSerialHolder'), tx('landing:n427AssetsCheckedReadyToImport'), tx('landing:employeesImportedFromStaffXlsx')].map((t, i) => (
          <div key={t} className="flex items-center gap-2.5 rounded-xl border bg-white px-4 py-2.5 text-sm text-gray-700 animate-pop-in" style={{ animationDelay: `${300 + i * 250}ms` }}><Check className="h-4 w-4 text-emerald-500" />{t}</div>
        ))}
        <div className="flex items-center gap-2 rounded-xl border bg-white px-4 py-2.5 text-sm text-gray-700">
          <span className="flex -space-x-2">{['A', 'C', 'M'].map((c) => <span key={c} className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/15 text-[10px] font-semibold text-primary ring-2 ring-[#ffffff]">{c}</span>)}</span>{tx('landing:n3TeammatesInvited')}
        </div>
      </div>
    ) },
  { title: tx('landing:letKeepitKeepWatch'), time: tx('landing:everyDay'), text: tx('landing:remindersGoOutBeforeThingsExpire'),
    visual: () => (
      <div className="mx-auto w-full max-w-sm space-y-3">
        <div className="grid grid-cols-3 gap-2">
          {[[tx('landing:dueThisWeek'), '4', 'text-amber-600'], [tx('landing:overdueBorrows'), '11', 'text-red-600'], [tx('landing:autoRenewOn'), '36', 'text-emerald-600']].map(([l, v, c]) => (
            <div key={l} className="rounded-xl border bg-white p-3 shadow-soft"><p className="text-[11px] text-gray-500">{l}</p><p className={cn('mt-1 text-xl font-semibold tabular-nums', c)}>{v}</p></div>
          ))}
        </div>
        <TelegramMessage meta={tx('landing:n7DaysBefore')} className="p-4 shadow-pop">{tx('landing:microsoft365BusinessRenewsIn72')}</TelegramMessage>
      </div>
    ) },
]

export function HowItWorks() {
  const [ref, visible] = useInView<HTMLDivElement>()
  const [step, setStep] = useState(0)
  const [auto, setAuto] = useState(() => !reducedMotion())
  useEffect(() => {
    if (!auto || !visible) return
    const t = window.setTimeout(() => setStep((s) => (s + 1) % STEPS.length), 5000)
    return () => window.clearTimeout(t)
  }, [auto, visible, step])
  const S = STEPS[step]
  return (
    <div ref={ref} className="grid grid-cols-[minmax(0,1fr)] items-center gap-10 lg:grid-cols-2">
      <ol className="relative space-y-3">
        <span className="absolute bottom-8 left-[1.6rem] top-8 w-px bg-gray-200" aria-hidden />
        {STEPS.map((s, i) => (
          <li key={s.title} className="min-w-0">
            <button type="button" onClick={() => { setAuto(false); setStep(i) }} aria-current={i === step}
              className={cn('relative flex w-full gap-3 rounded-2xl border p-4 sm:gap-4 sm:p-5 text-left transition-all', i === step ? 'bg-white shadow-lift' : 'border-transparent hover:bg-white')}>
              <span className={cn('relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold transition-colors', i < step ? 'bg-emerald-500 text-[#ffffff]' : i === step ? 'bg-primary text-primary-foreground' : 'border bg-white text-gray-500')}>
                {i < step ? <Check className="h-4 w-4" /> : i + 1}
              </span>
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-2 text-base font-semibold text-gray-900">{s.title}<span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600">{s.time}</span></span>
                <span className={cn('mt-1.5 block text-sm leading-relaxed text-gray-600', i !== step && 'line-clamp-1')}>{s.text}</span>
              </span>
              {i === step && auto && visible && <span key={step} className="absolute inset-x-5 bottom-0 h-0.5 origin-left rounded-full bg-primary [animation:tour-progress_5s_linear]" />}
            </button>
          </li>
        ))}
      </ol>
      <div className="relative flex min-h-[26rem] items-center rounded-3xl bg-gradient-to-br from-primary/10 via-gray-50 to-gray-100 p-6 sm:p-10">
        <div key={step} className="w-full animate-page-in">{S.visual()}</div>
      </div>
    </div>
  )
}
