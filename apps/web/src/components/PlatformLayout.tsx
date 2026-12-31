import { useEffect, useState } from 'react'
import { NavLink, Navigate, Outlet, useLocation } from 'react-router-dom'
import {
  Bell, Building, CreditCard, Globe, KeyRound, Mail, Menu, Palette, ReceiptText, ShieldCheck, Sparkles, UserRound,
} from 'lucide-react'
import { BrandLogo } from '@/lib/branding'
import MoreMenu from './MoreMenu'
import UserMenu from './UserMenu'
import ThemeToggle from './ThemeToggle'
import NotFound from '@/pages/NotFound'
import ErrorBoundary from './ErrorBoundary'
import ConnectionBanner from './ConnectionBanner'
import ForcePasswordChange from './ForcePasswordChange'
import { Toaster } from './ui/toaster'
import { cn } from '@/lib/utils'

type Item = { to: string; icon: typeof Building; label: string; short?: string; end?: boolean }
const GROUPS: { label: string | null; items: Item[] }[] = [
  { label: null, items: [
    { to: '/platform', icon: Building, label: 'Workspaces', end: true },
    { to: '/platform/payments', icon: ReceiptText, label: 'Payments' },
    { to: '/platform/pricing', icon: CreditCard, label: 'Plans & payment', short: 'Plans' },
  ] },
  { label: 'Global settings', items: [
    { to: '/platform/settings/general', icon: Globe, label: 'Platform' },
    { to: '/platform/settings/branding', icon: Palette, label: 'Sign-in page branding' },
    { to: '/platform/settings/email', icon: Mail, label: 'Keepit email sender' },
    { to: '/platform/settings/alerts', icon: Bell, label: 'Staff alerts' },
    { to: '/platform/settings/ai', icon: Sparkles, label: 'AI for staff' },
    { to: '/platform/settings/admins', icon: ShieldCheck, label: 'Platform admins' },
  ] },
  { label: 'Your account', items: [
    { to: '/platform/settings/profile', icon: UserRound, label: 'Profile' },
    { to: '/platform/settings/security', icon: KeyRound, label: 'Password & security' },
  ] },
]

/** The platform admin console's own shell: only Keepit-wide menus, never a workspace's.
    Staff see workspace menus only while visiting a workspace as support. */
export default function PlatformLayout() {
  const location = useLocation()
  const [more, setMore] = useState(false)
  useEffect(() => { setMore(false) }, [location.pathname])
  useEffect(() => { document.title = 'Platform · Keepit' }, [location.pathname])
  // Staff start here; a workspace's own pages are not theirs to open outside a support visit.
  if (['/', '/dashboard'].includes(location.pathname)) return <Navigate to="/platform" replace />
  const inConsole = /^\/platform(\/|$)/.test(location.pathname)

  const onWorkspace = (i: Item) => !!i.end && location.pathname.startsWith('/platform/workspaces')
  const nav = (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-16 shrink-0 items-center gap-2.5 px-4">
        <BrandLogo className="h-8 w-8 shrink-0" />
        <div className="min-w-0">
          <p className="truncate text-[15px] font-semibold leading-tight tracking-tight">Keepit</p>
          <p className="text-[11px] font-medium uppercase tracking-wider text-sidebar-muted">Platform console</p>
        </div>
      </div>
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 pb-4 pt-1">
        {GROUPS.map((g) => (
          <div key={g.label ?? 'main'} className="space-y-0.5">
            {g.label && <p className="px-3 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-sidebar-muted/70">{g.label}</p>}
            {g.items.map((i) => (
              <NavLink key={i.to} to={i.to} end={i.end}
                className={({ isActive }) => cn('press flex items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] font-medium',
                  isActive || onWorkspace(i) ? 'bg-primary/10 text-primary' : 'text-sidebar-muted hover:bg-sidebar-hover hover:text-sidebar-foreground')}>
                <i.icon className="h-[18px] w-[18px] shrink-0" /><span className="truncate">{i.label}</span>
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
    </div>
  )

  return (
    <div className="flex h-[100dvh] bg-background">
      <aside className="hidden w-64 shrink-0 border-r border-sidebar-border lg:block">{nav}</aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <ConnectionBanner />
        <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-2 border-b bg-white/80 px-3 backdrop-blur-xl sm:px-5">
          <BrandLogo className="h-7 w-7 shrink-0 lg:hidden" />
          <span className="text-sm font-medium text-gray-500">Keepit platform</span>
          <div className="ml-auto flex items-center gap-1"><ThemeToggle /><UserMenu /></div>
        </header>
        <main className="flex-1 overflow-auto">
          <div key={location.pathname} className="page-enter w-full p-4 pb-28 sm:p-6 lg:pb-8">
            <ErrorBoundary resetKey={location.pathname}>{inConsole ? <Outlet /> : <NotFound />}</ErrorBoundary>
          </div>
          <Toaster />
        </main>
      </div>
      <nav data-bottom-nav className="fixed inset-x-0 bottom-0 z-40 border-t bg-white/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden" aria-label="Quick navigation">
        <div className="mx-auto grid h-16 max-w-md grid-cols-4 items-center">
          {GROUPS[0].items.map((i) => (
            <NavLink key={i.to} to={i.to} end={i.end} className={({ isActive }) => cn('flex flex-col items-center gap-0.5 text-[10.5px] font-medium', isActive || onWorkspace(i) ? 'text-primary' : 'text-gray-500')}><i.icon className="h-5 w-5" />{i.short ?? i.label}</NavLink>
          ))}
          <button onClick={() => setMore(true)} aria-haspopup="dialog" aria-expanded={more} className={cn('flex flex-col items-center gap-0.5 text-[10.5px] font-medium', more || location.pathname.startsWith('/platform/settings') ? 'text-primary' : 'text-gray-500')}><Menu className="h-5 w-5" />More</button>
        </div>
      </nav>
      {more && <MoreMenu wide onClose={() => setMore(false)} groups={GROUPS.map((g) => ({ ...g, items: g.items.map((i) => ({ ...i, active: onWorkspace(i) })) }))} />}
      <ForcePasswordChange />
    </div>
  )
}
