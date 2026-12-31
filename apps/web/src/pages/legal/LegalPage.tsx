import { useEffect, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Check, FileText, Printer, ShieldCheck } from 'lucide-react'
import api from '@/lib/api'
import { BrandLogo, PRODUCT_NAME } from '@/lib/branding'
import { cn } from '@/lib/utils'
import { useEnglishPage } from '@/i18n/useEnglishPage'
import { scrollToSection, useActiveSection, usePlans } from '@/components/landing/hooks'
import { LEGAL_UPDATED, privacyPolicy, termsOfService, type Block, type LegalFacts } from './content'

const DOCS = {
  terms: { make: termsOfService, path: '/terms', icon: FileText, label: 'Terms of Service' },
  privacy: { make: privacyPolicy, path: '/privacy', icon: ShieldCheck, label: 'Privacy Policy' },
} as const

const updated = new Date(`${LEGAL_UPDATED}T00:00:00`).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })

function Blocks({ blocks }: { blocks: Block[] }) {
  return (
    <>
      {blocks.map((b, i) => typeof b === 'string'
        ? <p key={i}>{b}</p>
        : <ul key={i} className="space-y-2">{b.list.map((t) => <li key={t} className="flex gap-2.5"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary/60" />{t}</li>)}</ul>)}
    </>
  )
}

/** /terms and /privacy: readable signed in or out, linked from sign-up, the footer and Settings. */
export default function LegalPage({ doc }: { doc: keyof typeof DOCS }) {
  useEnglishPage()
  const { data: server } = useQuery<Omit<LegalFacts, 'grace_days'>>({ queryKey: ['legal'], queryFn: async () => (await api.get('/legal')).data, staleTime: 60 * 60_000 })
  const { data: plans } = usePlans()
  const facts: LegalFacts = { product: server?.product ?? PRODUCT_NAME, entity: server?.entity ?? null, contact_email: server?.contact_email ?? null, jurisdiction: server?.jurisdiction ?? null, grace_days: plans?.grace_days ?? 7 }
  const content = DOCS[doc].make(facts)
  const ids = useMemo(() => content.sections.map((s) => s.id), [content.sections])
  const active = useActiveSection(ids, '-80px 0px -75% 0px')
  const other = doc === 'terms' ? DOCS.privacy : DOCS.terms

  useEffect(() => { document.title = `${content.title} · ${facts.product}`; window.scrollTo(0, 0) }, [content.title, facts.product])

  return (
    <div className="min-h-[100dvh] bg-background text-gray-900">
      <header className="sticky top-0 z-30 border-b bg-white/90 backdrop-blur print:hidden">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-5 sm:px-8">
          <Link to="/" className="flex items-center gap-2 font-semibold"><BrandLogo className="h-7 w-7" />{facts.product}</Link>
          <nav className="ml-auto flex items-center gap-1 text-sm">
            {Object.entries(DOCS).map(([key, d]) => (
              <Link key={key} to={d.path} className={cn('rounded-lg px-3 py-1.5 font-medium', key === doc ? 'bg-primary/10 text-primary' : 'text-gray-600 hover:bg-gray-100')}>{d.label}</Link>
            ))}
          </nav>
        </div>
      </header>

      <div className="relative overflow-hidden border-b bg-gray-50 px-5 py-12 sm:px-8 print:border-0 print:bg-white print:py-4">
        <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-primary/10 blur-3xl print:hidden" />
        <div className="relative mx-auto max-w-6xl">
          <button type="button" onClick={() => (window.history.length > 1 ? window.history.back() : (window.location.href = '/'))} className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-900 print:hidden"><ArrowLeft className="h-4 w-4" />Back</button>
          <h1 className="mt-4 text-3xl font-semibold tracking-tight sm:text-4xl">{content.title}</h1>
          <p className="mt-2 text-sm text-gray-500">Last updated {updated}</p>
          <div className="mt-8 max-w-3xl rounded-2xl border bg-white p-6 shadow-soft">
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">In short</p>
            <ul className="mt-3 grid gap-3 text-sm text-gray-700 sm:grid-cols-2">
              {content.summary.map((t) => <li key={t} className="flex gap-2.5"><Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{t}</li>)}
            </ul>
            <p className="mt-4 text-xs text-gray-500">This summary helps you find your way. The full text below is what applies.</p>
          </div>
        </div>
      </div>

      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-12 sm:px-8 lg:grid-cols-[15rem_1fr]">
        <aside className="hidden lg:block print:hidden">
          <nav aria-label="Contents" className="sticky top-24 space-y-0.5 text-sm">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-400">Contents</p>
            {content.sections.map((s) => (
              <button key={s.id} type="button" onClick={() => scrollToSection(s.id)}
                className={cn('block w-full rounded-lg px-3 py-1.5 text-left transition-colors', active === s.id ? 'bg-primary/10 font-medium text-primary' : 'text-gray-600 hover:bg-gray-100')}>
                {s.title.replace(/^\d+\.\s*/, '')}
              </button>
            ))}
            <button type="button" onClick={() => window.print()} className="mt-4 flex items-center gap-2 px-3 py-1.5 text-gray-500 hover:text-gray-900"><Printer className="h-4 w-4" />Print or save as PDF</button>
          </nav>
        </aside>

        <article className="max-w-3xl space-y-10">
          {content.sections.map((s) => (
            <section key={s.id} id={s.id} className="scroll-mt-20">
              <h2 className="text-lg font-semibold tracking-tight text-gray-900">{s.title}</h2>
              <div className="mt-3 space-y-3 text-[15px] leading-relaxed text-gray-700"><Blocks blocks={s.blocks} /></div>
            </section>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-6 text-sm print:hidden">
            <Link to={other.path} className="inline-flex items-center gap-2 font-medium text-primary hover:underline"><other.icon className="h-4 w-4" />Read the {other.label}</Link>
            <Link to="/signup" className="press rounded-lg bg-primary px-4 py-2 font-medium text-primary-foreground hover:opacity-90">Create a free workspace</Link>
          </div>
        </article>
      </div>
    </div>
  )
}
