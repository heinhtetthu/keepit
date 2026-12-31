import { tx, locale } from '@/i18n'
import { ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { BrandLogo, useBrandName } from '@/lib/branding'
import { cn } from '@/lib/utils'
import { offered } from '@/i18n/languages'
import LanguageSelect from './LanguageSelect'
import { MomentsPanel } from './auth/AuthPanels'

/** Sign-in, sign-up, invitation and password pages: a story panel on the left (large screens), the form on the right.
 *  `panel` replaces the default story (sign-up shows a live preview of the workspace being made). */
export default function AuthLayout({ children, panel }: { children: ReactNode; panel?: ReactNode }) {
  const brand = useBrandName()
  const { pathname } = useLocation()
  const switcher = pathname === '/login' || pathname === '/signup'
  return (
    <div className="grid min-h-[100dvh] bg-background lg:grid-cols-[1.05fr_1fr]">
      {panel ?? <MomentsPanel />}
      <div className="relative flex flex-col px-5 py-6 sm:px-10">
        <div aria-hidden className="pointer-events-none absolute right-0 top-0 h-72 w-72 rounded-full bg-primary/10 blur-3xl lg:hidden" />
        <header className="relative flex items-center justify-between gap-3">
          <Link to="/" className="flex items-center gap-2.5 font-semibold tracking-tight text-gray-900" title={tx('account:backToTheFrontPage')}><BrandLogo className="h-8 w-8" /><span className={switcher ? (locale() ? 'max-[440px]:sr-only' : 'max-[359px]:sr-only') : undefined}>{brand}</span></Link>
          {switcher && (
            <nav aria-label={tx('account:signInOrCreateAWorkspace')} className="flex rounded-xl bg-gray-100 p-1 text-[13px] sm:text-sm">
              {[{ to: '/login', label: tx('account:signIn') }, { to: '/signup', label: tx('account:createWorkspace') }].map((l) => (
                <Link key={l.to} to={l.to} aria-current={pathname === l.to ? 'page' : undefined}
                  className={cn('whitespace-nowrap rounded-lg px-2 py-1.5 font-medium transition-all sm:px-3', pathname === l.to ? 'bg-white text-gray-900 shadow-soft' : 'text-gray-500 hover:text-gray-800')}>{l.label}</Link>
              ))}
            </nav>
          )}
        </header>
        <main className="relative flex flex-1 items-center justify-center py-10">
          <div key={pathname} className="w-full max-w-[26rem] animate-page-in">{children}</div>
        </main>
        <footer className="relative flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-gray-500">
          {offered.length > 1 && <div className="flex basis-full justify-center"><LanguageSelect className="w-44" /></div>}
          <Link to="/terms" className="hover:text-gray-800">{tx('account:terms')}</Link>
          <Link to="/privacy" className="hover:text-gray-800">{tx('account:privacy')}</Link>
          <span>© {new Date().getFullYear()} {brand}</span>
        </footer>
      </div>
    </div>
  )
}

/** Page heading shared by the auth pages. */
export function AuthHeading({ title, subtitle }: { title: ReactNode; subtitle?: ReactNode }) {
  return (
    <div className="space-y-2 pb-6">
      <h1 className="text-[1.75rem] font-semibold leading-tight tracking-tight text-gray-900">{title}</h1>
      {subtitle && <p className="text-[15px] text-gray-500">{subtitle}</p>}
    </div>
  )
}
