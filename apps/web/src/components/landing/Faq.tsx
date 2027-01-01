import { tx } from '@/i18n'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { usePlans } from './hooks'

type Topic = 'start' | 'data' | 'billing' | 'teams'
const TOPICS: Record<Topic, string> = { start: tx('landing:gettingStarted'), data: tx('landing:dataSecurity'), billing: tx('landing:billing'), teams: tx('landing:signInTeams') }

function faq(grace: number): { t: Topic; q: string; a: string }[] {
  return [
    { t: 'start', q: tx('landing:doWeNeedToInstallAnything'), a: tx('landing:noKeepitRunsInTheBrowser') },
    { t: 'start', q: tx('landing:whatAboutLicensesForAddressesLike'), a: tx('landing:addThemAsSharedAccountsThey') },
    { t: 'start', q: tx('landing:canWeBringWhatWeAlready'), a: tx('landing:yesImportAssetsFromACSV') },
    { t: 'start', q: tx('landing:whichLanguagesDoesKeepitComeIn'), a: tx('landing:whichLanguagesAnswer') },
    { t: 'start', q: tx('landing:doesItUseOurLocalTime'), a: tx('landing:yesEachWorkspaceSetsItsOwn') },
    { t: 'data', q: tx('landing:isOurDataKeptApartFrom'), a: tx('landing:yesEachCompanyHasItsOwn') },
    { t: 'data', q: tx('landing:canKeepitStaffSeeOurData'), a: tx('landing:onlyDuringASupportVisitOpened') },
    { t: 'data', q: tx('landing:canWeTakeOurDataWith'), a: tx('landing:yesAnyTimeAndOnAny') },
    { t: 'data', q: tx('landing:whoInOurTeamCanSee'), a: tx('landing:eachPersonHasAnAssetsLevel') },
    { t: 'billing', q: tx('landing:howDoWePayForPro'), a: tx('landing:proIsPaidOnceAYear') },
    { t: 'billing', q: tx('landing:whatHappensIfProEnds'), a: tx('landing:proEndsAnswer', { count: grace }) },
    { t: 'billing', q: tx('landing:canWeRenewEarly'), a: tx('landing:yesRenewingEarlyAddsAYear') },
    { t: 'teams', q: tx('landing:canOnePersonUseSeveralCompanies'), a: tx('landing:yesUseTheSameEmailAnd') },
    { t: 'teams', q: tx('landing:canWeSignInWithMicrosoft'), a: tx('landing:onProConnectYourOwnMicrosoft') },
    { t: 'teams', q: tx('landing:howDoTeammatesJoin'), a: tx('landing:anAdminAddsThemInSettings') },
  ]
}

export function Faq() {
  const { data } = usePlans()
  const [topic, setTopic] = useState<Topic | 'All'>('All')
  const [open, setOpen] = useState<string | null>(null)
  const items = faq(data?.grace_days ?? 7).filter((f) => topic === 'All' || f.t === topic)
  return (
    <div className="grid gap-10 lg:grid-cols-[18rem_1fr]">
      <div className="lg:sticky lg:top-24 lg:self-start">
        <div className="flex flex-wrap gap-2 lg:flex-col lg:items-stretch">
          {(['All', ...Object.keys(TOPICS)] as (Topic | 'All')[]).map((t) => (
            <button key={t} type="button" onClick={() => { setTopic(t); setOpen(null) }}
              className={cn('rounded-full border px-4 py-2 text-left text-sm font-medium transition-colors lg:rounded-xl', topic === t ? 'border-primary/40 bg-primary/10 text-primary' : 'bg-white text-gray-600 hover:text-gray-900')}>
              {t === 'All' ? tx('landing:allTopics') : TOPICS[t]}<span className="ml-2 text-xs text-gray-400">{t === 'All' ? faq(0).length : faq(0).filter((f) => f.t === t).length}</span>
            </button>
          ))}
        </div>
        <div className="mt-6 hidden rounded-2xl bg-brand-gradient p-5 text-[#ffffff] lg:block">
          <p className="text-sm font-semibold">{tx('landing:seeItForYourself')}</p>
          <p className="mt-1 text-xs text-[#ffffffcc]">{tx('landing:theQuickestAnswerIsAFree')}</p>
          <Link to="/signup" className="press mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#ffffff] px-3 py-2 text-xs font-semibold text-[#1f2937]">{tx('landing:startFree')}<ArrowRight className="h-3.5 w-3.5" /></Link>
        </div>
      </div>
      <div className="space-y-3">
        {items.map((f) => {
          const isOpen = open === f.q
          return (
            <div key={f.q} className={cn('rounded-2xl border bg-white transition-shadow', isOpen && 'shadow-lift')}>
              <button type="button" onClick={() => setOpen(isOpen ? null : f.q)} aria-expanded={isOpen} className="flex w-full items-center gap-4 px-6 py-5 text-left">
                <span className="flex-1 text-base font-medium text-gray-900">{f.q}</span>
                <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition-all', isOpen ? 'rotate-45 border-primary bg-primary text-primary-foreground' : 'text-gray-500')}><Plus className="h-4 w-4" /></span>
              </button>
              <div className={cn('grid transition-[grid-template-rows] duration-300 ease-out', isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
                <div className="overflow-hidden"><p className="px-6 pb-5 text-sm leading-relaxed text-gray-600">{f.a}<span className="mt-3 block text-xs font-medium text-gray-400">{TOPICS[f.t]}</span></p></div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
