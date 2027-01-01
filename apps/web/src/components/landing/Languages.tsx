import i18next from 'i18next'
import { tx } from '@/i18n'
import { useState } from 'react'
import { LANGUAGES, type Language } from '@/i18n/languages'
import { cn } from '@/lib/utils'
import { SHOT, useZoom } from './hooks'
import { Checks, Reveal, ScreenCard } from './kit'

const SHOWN = LANGUAGES.filter((l) => l.ready)

/** The same screen in each language; visitors switch between them. Needs a language-<code>.webp for every ready language. */
export function Languages() {
  const zoom = useZoom()
  const [code, setCode] = useState<Language>(() => (i18next.language === 'my' ? 'en' : 'my'))
  const src = SHOT(`language-${code}`), alt = tx('landing:dashboardIn', { language: LANGUAGES.find((l) => l.code === code)?.name })
  return (
    <section id="languages" className="scroll-mt-16 px-5 py-14 sm:px-8 lg:py-20">
      <div className="mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-2">
        <Reveal>
          <p className="text-sm font-semibold uppercase tracking-wider text-primary">{tx('landing:languages')}</p>
          <h2 className="mt-3 text-3xl font-semibold tracking-tight text-gray-900">{tx('landing:everyoneReadsItInTheirOwn')}</h2>
          <p className="mt-4 text-base leading-relaxed text-gray-600">{tx('landing:languagesText')}</p>
          <Checks className="mt-6" items={[
            tx('landing:technicalTermsStayInEnglishSo'),
            tx('landing:namesNotesAndCommentsStayExactly'),
            tx('landing:languagesEmails'),
          ]} />
        </Reveal>
        <Reveal delay={100}>
          <div role="group" aria-label={tx('landing:showTheScreenIn')} className="mb-4 flex w-fit gap-1 rounded-xl border bg-gray-50 p-1">
            {SHOWN.map((l) => (
              <button key={l.code} type="button" lang={l.code} aria-pressed={code === l.code} onClick={() => setCode(l.code)}
                className={cn('rounded-lg px-4 py-1.5 text-sm font-medium transition-colors', code === l.code ? 'bg-white text-gray-900 shadow-soft' : 'text-gray-500 hover:text-gray-900')}>{l.name}</button>
            ))}
          </div>
          <ScreenCard>
            <button type="button" onClick={() => zoom(src, alt)} aria-label={tx('landing:enlarge', { title: alt })} className="relative block aspect-[16/10] w-full cursor-zoom-in overflow-hidden rounded-[15px]">
              {SHOWN.map((l) => (
                <img key={l.code} src={SHOT(`language-${l.code}`)} alt={code === l.code ? alt : ''} loading="lazy" decoding="async"
                  className={cn('absolute inset-0 h-full w-full object-cover object-top transition-opacity duration-300 motion-reduce:transition-none', code === l.code ? 'opacity-100' : 'opacity-0')} />
              ))}
            </button>
          </ScreenCard>
        </Reveal>
      </div>
    </section>
  )
}
