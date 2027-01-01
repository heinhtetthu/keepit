import { tx } from '@/i18n'
import { ReactNode, useEffect, useState } from 'react'
import { BellRing, Boxes, Building2, Check, FileText, Fingerprint, KeyRound, ListPlus, LockKeyhole, MessagesSquare, PieChart, Plus, ScrollText, ShieldCheck, Sparkles, UserMinus, Users } from 'lucide-react'
import { cn } from '@/lib/utils'
import { reducedMotion, useInView } from './hooks'
import { Reveal, TelegramMessage } from './kit'

const ASK = [
  { q: tx('landing:howManyAssetsDoWeHave'), a: tx('landing:n427Assets260Assigned162Free') },
  { q: tx('landing:whichBorrowedItemsAreOverdue'), a: tx('landing:n11BorrowsAreOverdueTheFirst') },
  { q: tx('landing:whichWarrantiesExpireSoon'), a: tx('landing:n12WarrantiesEndInTheNext') },
  { q: tx('landing:howDoIOffboardSomeone'), a: tx('landing:openQuickActionsOffboardingAndPick') },
]

const REMINDERS = [
  { t: tx('landing:microsoft365BusinessRenewsIn73'), d: tx('landing:n7DaysBefore') },
  { t: tx('landing:northwindExampleRenewsTomorrow'), d: tx('landing:n1DayBefore') },
  { t: tx('landing:adobeAcrobatForLucasReidEnds'), d: tx('landing:onTheDay') },
]

function AskDemo() {
  const [ref, visible] = useInView<HTMLDivElement>()
  const [i, setI] = useState(0)
  const [typing, setTyping] = useState(true)
  useEffect(() => {
    if (!visible || reducedMotion()) { setTyping(false); return }
    setTyping(true)
    const a = window.setTimeout(() => setTyping(false), 1100)
    const b = window.setTimeout(() => setI((n) => (n + 1) % ASK.length), 4600)
    return () => { window.clearTimeout(a); window.clearTimeout(b) }
  }, [i, visible])
  const m = ASK[i]
  return (
    <div ref={ref} className="mt-5 space-y-3 rounded-xl border bg-gray-50 p-4">
      <div key={`q${i}`} className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-primary px-3.5 py-2 text-sm text-primary-foreground animate-pop-in">{m.q}</div>
      <div className="flex gap-2">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><Sparkles className="h-3.5 w-3.5" /></span>
        {typing
          ? <div className="flex items-center gap-1 rounded-2xl rounded-bl-md bg-white px-3.5 py-3 shadow-soft">{[0, 150, 300].map((d) => <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-gray-400" style={{ animationDelay: `${d}ms` }} />)}</div>
          : <div key={`a${i}`} className="max-w-[85%] rounded-2xl rounded-bl-md bg-white px-3.5 py-2 text-sm text-gray-700 shadow-soft animate-pop-in">{m.a}</div>}
      </div>
      <div className="flex flex-wrap gap-1.5 pt-1">
        {ASK.map((x, n) => (
          <button key={x.q} type="button" onClick={() => setI(n)} className={cn('rounded-full border px-2.5 py-1 text-xs transition-colors', n === i ? 'border-primary/40 bg-primary/10 text-primary' : 'bg-white text-gray-600 hover:text-gray-900')}>{x.q}</button>
        ))}
      </div>
    </div>
  )
}

function OffboardDemo() {
  const [ref, seen] = useInView<HTMLDivElement>()
  const steps = [tx('landing:return3Assets'), tx('landing:close1OpenBorrow'), tx('landing:release2LicenseSeats'), tx('landing:deactivateChloeTurner')]
  const [done, setDone] = useState(0)
  useEffect(() => {
    if (!seen) { setDone(0); return }
    if (reducedMotion()) { setDone(steps.length); return }
    if (done >= steps.length) { const t = window.setTimeout(() => setDone(0), 2600); return () => window.clearTimeout(t) }
    const t = window.setTimeout(() => setDone((d) => d + 1), 700)
    return () => window.clearTimeout(t)
  }, [seen, done, steps.length])
  return (
    <div ref={ref} className="mt-5 space-y-2">
      {steps.map((s, i) => (
        <div key={s} className={cn('flex items-center gap-2.5 rounded-lg border px-3 py-2 text-sm transition-colors duration-300', i < done ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'bg-white text-gray-600')}>
          <span className={cn('flex h-5 w-5 items-center justify-center rounded-full transition-colors', i < done ? 'bg-emerald-500 text-[#ffffff]' : 'border bg-white')}>{i < done && <Check className="h-3 w-3" />}</span>{s}
        </div>
      ))}
    </div>
  )
}

function BarsDemo() {
  const [ref, seen] = useInView<HTMLDivElement>(true)
  const bars = [38, 62, 45, 80, 55, 92, 70]
  return (
    <div ref={ref} className="mt-5 flex h-28 items-end gap-2 rounded-xl border bg-gray-50 px-4 pb-3 pt-4">
      {bars.map((h, i) => (
        <span key={i} className="flex-1 rounded-t-md bg-primary/70 transition-all duration-1000 ease-out motion-reduce:transition-none" style={{ height: seen ? `${h}%` : '6%', transitionDelay: `${i * 80}ms` }} />
      ))}
    </div>
  )
}

function Card({ className, icon: Icon, title, text, children, tag }: { className?: string; icon: typeof Boxes; title: string; text: string; children?: ReactNode; tag?: string }) {
  return (
    <div className={cn('card-hover flex flex-col rounded-2xl border bg-white p-6', className)}>
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><Icon className="h-5 w-5" /></span>
        <h3 className="text-base font-semibold text-gray-900">{title}</h3>
        {tag && <span className="ml-auto rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">{tag}</span>}
      </div>
      <p className="mt-3 text-sm leading-relaxed text-gray-600">{text}</p>
      {children}
    </div>
  )
}

/** Names from the sample company, the same in every language. */
const DEMO = { reporter: 'Lucas Reid', helper: 'Priya Nair', team: '@IT support' }

export function Features() {
  return (
    <div className="grid gap-5 lg:grid-cols-6">
      <Reveal className="lg:col-span-4"><Card className="h-full" icon={Sparkles} title={tx('landing:askKeepit')} text={tx('landing:askInPlainWordsAndGet')}>
        <AskDemo />
      </Card></Reveal>
      <Reveal className="lg:col-span-2" delay={80}><Card className="h-full" icon={BellRing} title={tx('landing:telegramReminders')} tag="Pro" text={tx('landing:theRightPeopleHearBeforeAnything')}>
        <div className="mt-5 space-y-2">
          {REMINDERS.map((m, i) => <TelegramMessage key={m.t} meta={m.d} className="bg-gray-50 animate-pop-in" style={{ animationDelay: `${i * 120}ms` }}>{m.t}</TelegramMessage>)}
        </div>
      </Card></Reveal>
      <Reveal className="lg:col-span-2"><Card className="h-full" icon={UserMinus} title={tx('landing:offboardingInOneStep')} text={tx('landing:whenSomeoneLeavesKeepitShowsWhat')}>
        <OffboardDemo />
      </Card></Reveal>
      <Reveal className="lg:col-span-2" delay={80}><Card className="h-full" icon={PieChart} title={tx('landing:reportsInAClick')} text={tx('landing:inventoryWhoHoldsWhatRenewalForecasts')}>
        <BarsDemo />
        <p className="mt-3 text-xs text-gray-500">{tx('landing:onScreenForEveryoneCSVExcel')}</p>
      </Card></Reveal>
      <Reveal className="lg:col-span-2" delay={160}><Card className="h-full" icon={FileText} title={tx('landing:documentsWhereTheyBelong')} text={tx('landing:uploadInvoicesWarrantiesAndContractsFrom')}>
        <div className="mt-5 space-y-2">
          {[{ f: 'Dell invoice.pdf', to: 'Dell Vostro 3520' }, { f: 'M365 agreement.pdf', to: tx('landing:expiresJan14') }, { f: 'Warranty card.jpg', to: 'HP LaserJet M404' }].map((d) => (
            <div key={d.f} className="flex items-center gap-2.5 rounded-lg border bg-white px-3 py-2 text-sm">
              <FileText className="h-4 w-4 text-gray-400" /><span className="truncate font-medium text-gray-800">{d.f}</span><span className="ml-auto shrink-0 text-xs text-gray-500">{d.to}</span>
            </div>
          ))}
        </div>
      </Card></Reveal>
      <Reveal className="lg:col-span-3"><Card className="h-full" icon={MessagesSquare} title={tx('landing:workItOutTogether')} text={tx('landing:commentOnAnyAssetPersonRenewal')}>
        <div className="mt-5 space-y-2 text-sm">
          <div className="rounded-lg border bg-white px-3 py-2 text-gray-700"><b className="font-medium text-gray-900">{DEMO.reporter}</b> {tx('landing:theBatteryDrainsInTwoHours')} <span className="rounded bg-primary/10 px-1 font-medium text-primary">{DEMO.team}</span> {tx('landing:canSomeoneCheckIt')}</div>
          <div className="ml-6 rounded-lg border bg-white px-3 py-2 text-gray-700"><b className="font-medium text-gray-900">{DEMO.helper}</b> {tx('landing:batteryHealthIsAt61I')}</div>
          <div className="flex items-center gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-800"><Check className="h-4 w-4 shrink-0" /><span className="min-w-0">{tx('landing:addThePurchaseInvoiceDoneBy')}</span></div>
        </div>
      </Card></Reveal>
      <Reveal className="lg:col-span-3" delay={80}><Card className="h-full" icon={ListPlus} title={tx('landing:aWholeBatchInOneGo')} text={tx('landing:boughtTenLicensesFillInWhat')}>
        <div className="mt-5 space-y-2 text-sm">
          <div className="rounded-lg bg-gray-50 px-3 py-2 text-gray-700">{tx('landing:microsoft365BusinessStandardYearlyExpires')}</div>
          {[['Chloe Turner', 'Summit'], ['Rafael Tan', 'Harbor'], ['Julia Sato', 'Northwind']].map(([n, u]) => (
            <div key={n} className="flex items-center gap-2.5 rounded-lg border bg-white px-3 py-2">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[10px] font-semibold text-primary">{n[0]}</span><span className="truncate font-medium text-gray-800">{n}</span><span className="ml-auto shrink-0 text-xs text-gray-500">{u}</span>
            </div>
          ))}
        </div>
      </Card></Reveal>
      <Reveal className="lg:col-span-3"><Card className="h-full" icon={ShieldCheck} title={tx('landing:secureByDefault')} text={tx('landing:builtSoACompanysDataStays')}>
        <ul className="mt-5 grid gap-2 sm:grid-cols-2">
          {[
            { i: LockKeyhole, t: tx('landing:eachCompanysDataKeptApartBy') },
            { i: Fingerprint, t: tx('landing:passkeysAndAuthenticatorApps') },
            { i: KeyRound, t: tx('landing:signInWithMicrosoft365Pro') },
            { i: Users, t: tx('landing:accessPerPersonDownToEach') },
            { i: ScrollText, t: tx('landing:aTamperEvidentActivityLog') },
            { i: ShieldCheck, t: tx('landing:supportOpensYourWorkspaceOnlyWith') },
          ].map((x) => <li key={x.t} className="flex gap-2.5 rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-700"><x.i className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{x.t}</li>)}
        </ul>
      </Card></Reveal>
      <Reveal className="lg:col-span-3" delay={80}><Card className="h-full" icon={Building2} title={tx('landing:oneLoginSeveralCompanies')} text={tx('landing:runITForAGroupOf')}>
        <div className="mt-5 rounded-xl border bg-white p-2 shadow-soft">
          {[{ n: 'Northwind Trading', p: 'Pro', on: true }, { n: 'Harbor Logistics', p: 'Free' }].map((w) => (
            <div key={w.n} className={cn('flex items-center gap-3 rounded-lg px-3 py-2', w.on && 'bg-primary/10')}>
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gray-100 text-xs font-semibold text-gray-700">{w.n[0]}</span>
              <span className="text-sm font-medium text-gray-900">{w.n}</span>
              <span className="ml-auto text-xs text-gray-500">{w.p}</span>{w.on && <Check className="h-4 w-4 text-primary" />}
            </div>
          ))}
          <div className="mt-1 flex items-center gap-3 border-t px-3 pb-1 pt-2.5 text-sm text-gray-600"><Plus className="h-4 w-4" />{tx('landing:createAWorkspace')}</div>
        </div>
      </Card></Reveal>
    </div>
  )
}
