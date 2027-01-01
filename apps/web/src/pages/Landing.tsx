import { tx } from '@/i18n'
import { useCallback, useEffect, useState } from 'react'
import { PRODUCT_NAME } from '@/lib/branding'
import { BackToTop, DotNav, Footer, Nav } from '@/components/landing/Chrome'
import { Faq } from '@/components/landing/Faq'
import { Features } from '@/components/landing/Features'
import { HowItWorks } from '@/components/landing/HowItWorks'
import { ZoomContext } from '@/components/landing/hooks'
import { Languages } from '@/components/landing/Languages'
import { Lightbox, Section } from '@/components/landing/kit'
import { Pricing } from '@/components/landing/Pricing'
import { Clips, Cta, Hero, PainPoints, Spotlight } from '@/components/landing/Showcase'
import { Tour } from '@/components/landing/Tour'

/** The public front page (signed out at /): what Keepit is, what it costs, and how to start.
 *  Sections live in components/landing; their order and titles are SECTIONS in landing/hooks.ts. */
export default function Landing() {
  useEffect(() => { document.title = tx('landing:pageTitle', { app: PRODUCT_NAME }) }, [])
  const [zoom, setZoom] = useState<{ src: string; alt: string } | null>(null)
  const open = useCallback((src: string, alt: string) => setZoom({ src, alt }), [])

  return (
    <ZoomContext.Provider value={open}>
      <div className="min-h-[100dvh] bg-background text-gray-900">
        <Nav />
        <DotNav />
        <main>
          <Hero />
          <PainPoints />

          <Section id="tour" eyebrow={tx('landing:takeTheTour')} title={tx('landing:seeKeepitTheWayYourTeam')}
            intro={tx('landing:realScreensFromASampleCompany')}>
            <Tour />
          </Section>

          <Spotlight id="search" clip="search" eyebrow={tx('landing:search')} title={tx('landing:findAnythingInASecond')}
            text={tx('landing:typeAModelASerialNumber')}
            points={[tx('landing:pressKCtrlKAnywhere'), tx('landing:resultsShowWhoHoldsEachAsset'), tx('landing:jumpStraightToThePageYou')]} />

          <Spotlight id="renewals" flip clip="renewals" eyebrow={tx('landing:renewals')} title={tx('landing:noRenewalSlipsThrough')}
            text={tx('landing:licensesSubscriptionsDomainsAndContractsOn')}
            points={[tx('landing:telegramRemindersProAsManyDays'), tx('landing:autoRenewingItemsAreMarkedSo'), tx('landing:renewInOneClickTheHistory')]} />

          <Languages />

          <Section tight id="features" eyebrow={tx('landing:features')} title={tx('landing:moreThanAListOfThings')} className="bg-gray-50"
            intro={tx('landing:builtForTheITAdminAnd')}>
            <Features />
          </Section>

          <Section tight id="clips" eyebrow={tx('landing:seeItInAction')} title={tx('landing:aFewSecondsOfKeepitAt')} intro={tx('landing:shortClipsOfTheRealApp')}>
            <Clips />
          </Section>

          <Section tight id="how" eyebrow={tx('landing:howItWorks')} title={tx('landing:upAndRunningThisAfternoon')} className="bg-gray-50"
            intro={tx('landing:threeStepsFromSignUpTo')}>
            <HowItWorks />
          </Section>

          <Section tight id="pricing" eyebrow={tx('landing:pricing')} title={tx('landing:startFreeUpgradeWhenYourTeam')}
            intro={tx('landing:oneYearlyPriceForYourWhole')}>
            <Pricing />
          </Section>

          <Section tight id="faq" eyebrow={tx('landing:questions')} title={tx('landing:goodToKnow')} className="bg-gray-50" intro={tx('landing:pickATopicOrOpenAny')}>
            <Faq />
          </Section>

          <Cta />
        </main>
        <Footer />
        <BackToTop />
        {zoom && <Lightbox src={zoom.src} alt={zoom.alt} onClose={() => setZoom(null)} />}
      </div>
    </ZoomContext.Provider>
  )
}
