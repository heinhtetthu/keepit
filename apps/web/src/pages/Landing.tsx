import { useCallback, useEffect, useState } from 'react'
import { PRODUCT_NAME } from '@/lib/branding'
import { useEnglishPage } from '@/i18n/useEnglishPage'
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
  useEnglishPage()
  useEffect(() => { document.title = `${PRODUCT_NAME}: IT assets and renewals for your company` }, [])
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

          <Section id="tour" eyebrow="Take the tour" title="See Keepit the way your team will use it"
            intro="Real screens from a sample company. Follow the numbered spots, pick a screen, or use ← and → to move. Click a screen to see it full size.">
            <Tour />
          </Section>

          <Spotlight id="search" clip="search" eyebrow="Search" title="Find anything in a second"
            text="Type a model, a serial number, a person or a domain. Keepit searches assets, records, people and documents at once, from any page."
            points={['Press ⌘K (Ctrl K) anywhere', 'Results show who holds each asset', 'Jump straight to the page you need']} />

          <Spotlight id="renewals" flip clip="renewals" eyebrow="Renewals" title="No renewal slips through"
            text="Licenses, subscriptions, domains and contracts on one timeline, with what is overdue, due this week and due this month."
            points={['Telegram reminders (Pro), as many days ahead as you like', 'Auto-renewing items are marked, so nobody chases them', 'Renew in one click; the history keeps every term']} />

          <Languages />

          <Section tight id="features" eyebrow="Features" title="More than a list of things" className="bg-gray-50"
            intro="Built for the IT, admin and finance people who look after a company’s things, instead of spreadsheets, sticky notes and calendar reminders.">
            <Features />
          </Section>

          <Section tight id="clips" eyebrow="See it in action" title="A few seconds of Keepit at work" intro="Short clips of the real app. Click one to watch it larger.">
            <Clips />
          </Section>

          <Section tight id="how" eyebrow="How it works" title="Up and running this afternoon" className="bg-gray-50"
            intro="Three steps from sign-up to never missing a renewal. Click a step to see it.">
            <HowItWorks />
          </Section>

          <Section tight id="pricing" eyebrow="Pricing" title="Start free. Upgrade when your team does."
            intro="One yearly price for your whole company. Move the sliders to see which plan fits.">
            <Pricing />
          </Section>

          <Section tight id="faq" eyebrow="Questions" title="Good to know" className="bg-gray-50" intro="Pick a topic, or open any question.">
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
