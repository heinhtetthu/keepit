import { MouseEvent, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ArrowUp, Menu, X } from 'lucide-react'
import { BrandLogo, PRODUCT_NAME } from '@/lib/branding'
import { cn } from '@/lib/utils'
import { MENU, SECTIONS, scrollToSection, useActiveSection, useScrolledPast } from './hooks'

/** An in-page link that scrolls smoothly instead of jumping. */
function SectionLink({ id, className, children, onClick }: { id: string; className?: string; children: React.ReactNode; onClick?: () => void }) {
  const go = (e: MouseEvent) => { e.preventDefault(); onClick?.(); scrollToSection(id) }
  return <a href={`#${id}`} onClick={go} className={className}>{children}</a>
}

export function Nav() {
  const [open, setOpen] = useState(false)
  const scrolled = useScrolledPast(8)
  return (
    <header className={cn('sticky top-0 z-40 transition-colors', scrolled || open ? 'border-b bg-white/90 backdrop-blur' : 'bg-transparent')}>
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-5 sm:px-8">
        <SectionLink id="top" className="flex items-center gap-2.5 font-semibold tracking-tight text-gray-900"><BrandLogo className="h-8 w-8" />{PRODUCT_NAME}</SectionLink>
        <nav className="hidden items-center gap-6 text-sm text-gray-600 md:flex">
          {MENU.map((n) => <SectionLink key={n.id} id={n.id} className="hover:text-gray-900">{n.label}</SectionLink>)}
        </nav>
        <div className="ml-auto hidden items-center gap-2 md:flex">
          <Link to="/login" className="rounded-lg px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100">Sign in</Link>
          <Link to="/signup" className="press inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow-soft hover:opacity-90">Start free<ArrowRight className="h-4 w-4" /></Link>
        </div>
        <button type="button" className="ml-auto rounded-lg p-2 text-gray-700 md:hidden" onClick={() => setOpen(!open)} aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open}>
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>
      {open && (
        <div className="space-y-1 border-t px-5 pb-5 pt-3 md:hidden animate-pop-in">
          {MENU.map((n) => <SectionLink key={n.id} id={n.id} onClick={() => setOpen(false)} className="block rounded-lg px-3 py-2.5 text-sm text-gray-700 hover:bg-gray-100">{n.label}</SectionLink>)}
          <div className="grid grid-cols-2 gap-2 pt-2">
            <Link to="/login" className="rounded-lg border px-3 py-2.5 text-center text-sm font-medium text-gray-800">Sign in</Link>
            <Link to="/signup" className="rounded-lg bg-primary px-3 py-2.5 text-center text-sm font-medium text-primary-foreground">Start free</Link>
          </div>
        </div>
      )}
    </header>
  )
}

const SECTION_IDS = SECTIONS.map((s) => s.id)

/** Dots on the right edge. The current section's dot is highlighted; one label at a time fades in
 *  beside the dot under the pointer (or keyboard focus), and briefly beside the new section as the visitor scrolls. */
export function DotNav() {
  const active = useActiveSection(SECTION_IDS)
  const [hovered, setHovered] = useState<string | null>(null)
  const [flash, setFlash] = useState<string | null>(null)
  useEffect(() => {
    setFlash(active)
    const t = window.setTimeout(() => setFlash(null), 1400)
    return () => window.clearTimeout(t)
  }, [active])
  const shown = hovered ?? flash

  return (
    <nav aria-label="Page sections" className="fixed right-4 top-1/2 z-30 hidden -translate-y-1/2 lg:block" onMouseLeave={() => setHovered(null)}>
      <ul className="flex flex-col items-center gap-0.5">
        {SECTIONS.map((s) => {
          const on = s.id === active
          return (
            <li key={s.id} className="relative">
              <button type="button" onClick={() => scrollToSection(s.id)} aria-label={s.label} aria-current={on ? 'true' : undefined}
                onMouseEnter={() => setHovered(s.id)} onFocus={() => setHovered(s.id)} onBlur={() => setHovered(null)}
                className="flex h-6 w-6 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
                <span className={cn('block rounded-full transition-all duration-300',
                  on ? 'h-2.5 w-2.5 bg-primary ring-4 ring-primary/15' : s.id === hovered ? 'h-2 w-2 bg-gray-500' : 'h-1.5 w-1.5 bg-gray-300')} />
              </button>
              <span aria-hidden className={cn('pointer-events-none absolute right-8 top-1/2 -translate-y-1/2 whitespace-nowrap rounded-md bg-gray-900 px-2 py-1 text-[11px] font-medium text-white shadow-soft transition-all duration-300',
                s.id === shown ? 'translate-x-0 opacity-100' : 'translate-x-1 opacity-0')}>{s.label}</span>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

/** A small round button that appears once the visitor has scrolled down. */
export function BackToTop() {
  const show = useScrolledPast(900)
  return (
    <button type="button" onClick={() => scrollToSection('top')} aria-label="Back to top" tabIndex={show ? 0 : -1}
      className={cn('fixed bottom-5 right-5 z-30 flex h-10 w-10 items-center justify-center rounded-full border bg-white text-gray-700 shadow-lift transition-all duration-300 hover:text-primary',
        show ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-3 opacity-0')}>
      <ArrowUp className="h-4 w-4" />
    </button>
  )
}

export function Footer() {
  const columns: { title: string; links: { label: string; section?: string; to?: string }[] }[] = [
    { title: 'Product', links: [...MENU, SECTIONS.find((s) => s.id === 'clips')!].map((s) => ({ label: s.label, section: s.id })) },
    { title: 'Get started', links: [{ label: 'Create a workspace', to: '/signup' }, { label: 'Sign in', to: '/login' }, { label: 'Forgot your password?', to: '/login' }, { label: 'Terms of Service', to: '/terms' }, { label: 'Privacy Policy', to: '/privacy' }] },
    { title: 'Built for', links: ['IT teams', 'Admin & HR', 'Finance', 'Groups of companies'].map((label) => ({ label })) },
  ]
  return (
    <footer className="border-t bg-gray-50 px-5 pt-14 sm:px-8">
      <div className="mx-auto grid max-w-6xl gap-10 md:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div>
          <span className="flex items-center gap-2.5 text-lg font-semibold text-gray-900"><BrandLogo className="h-8 w-8" />{PRODUCT_NAME}</span>
          <p className="mt-3 max-w-xs text-sm leading-relaxed text-gray-600">Everything your company owns. Who has it. When it renews.</p>
          <Link to="/signup" className="press mt-5 inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow-soft hover:opacity-90">Start free<ArrowRight className="h-4 w-4" /></Link>
        </div>
        {columns.map((c) => (
          <div key={c.title}>
            <p className="text-xs font-semibold uppercase tracking-wider text-gray-400">{c.title}</p>
            <ul className="mt-4 space-y-2.5 text-sm text-gray-600">
              {c.links.map((l) => (
                <li key={l.label}>
                  {l.to ? <Link to={l.to} className="hover:text-gray-900">{l.label}</Link>
                    : l.section ? <SectionLink id={l.section} className="hover:text-gray-900">{l.label}</SectionLink>
                      : l.label}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <p className="mx-auto mt-12 max-w-6xl border-t py-6 text-xs text-gray-500">© {new Date().getFullYear()} {PRODUCT_NAME}. Each company’s data stays in its own workspace.</p>
    </footer>
  )
}
