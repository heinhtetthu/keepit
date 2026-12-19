import { useEffect, useState } from 'react'
import { NavLink, Navigate, Outlet, useLocation } from 'react-router-dom'
import {
  Bell, Building, CreditCard, Globe, KeyRound, Mail, Menu, Palette, ReceiptText, ShieldCheck, Sparkles, UserRound, X,
} from 'lucide-react'
import { BrandLogo } from '@/lib/branding'
import UserMenu from './UserMenu'
import ThemeToggle from './ThemeToggle'
import ErrorBoundary from './ErrorBoundary'
import ConnectionBanner from './ConnectionBanner'
import ForcePasswordChange from './ForcePasswordChange'
import { Toaster } from './ui/toaster'
import { cn } from '@/lib/utils'

type Item = { to: string; icon: typeof Building; label: string; end?: boolean }
const GROUPS: { label: string | null; items: Item[] }[] = [
  { label: null, items: [
    { to: '/platform', icon: Building, label: 'Workspaces', end: true },
    { to: '/platform/payments', icon: ReceiptText, label: 'Payments' },
    { to: '/platform/pricing', icon: CreditCard, label: 'Plans & payment' },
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
  const [drawer, setDrawer] = useState(false)
  useEffect(() => { setDrawer(false) }, [location.pathname])
  useEffect(() => { document.title = 'Platform · Keepit' }, [location.pathname])
  if (!location.pathname.startsWith('/platform')) return <Navigate to="/platform" replace />

  const nav = (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-16 shrink-0 items-center gap-2.5 px-4">
        <BrandLogo className="h-8 w-8 shrink-0" />
        <div className="min-w-0">
          <p className="truncate text-[15px] font-semibold leading-tight tracking-tight">Keepit</p>
          <p className="text-[11px] font-medium uppercase tracking-wider text-sidebar-muted">Platform console</p>
        </div>
        <button className="ml-auto rounded-lg p-1.5 text-sidebar-muted hover:bg-sidebar-hover lg:hidden" onClick={() => setDrawer(false)} aria-label="Close menu"><X className="h-5 w-5" /></button>
      </div>
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 pb-4 pt-1">
        {GROUPS.map((g) => (
          <div key={g.label ?? 'main'} className="space-y-0.5">
            {g.label && <p className="px-3 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-sidebar-muted/70">{g.label}</p>}
            {g.items.map((i) => (
              <NavLink key={i.to} to={i.to} end={i.end}
                className={({ isActive }) => cn('press flex items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] font-medium',
                  isActive || (i.end && location.pathname.startsWith('/platform/workspaces')) ? 'bg-primary/10 text-primary' : 'text-sidebar-muted hover:bg-sidebar-hover hover:text-sidebar-foreground')}>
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
      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 animate-fade-in bg-gray-950/60 backdrop-blur-sm" onClick={() => setDrawer(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] animate-slide-in-left shadow-pop">{nav}</aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <ConnectionBanner />
        <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-2 border-b bg-white/80 px-3 backdrop-blur-xl sm:px-5">
          <button onClick={() => setDrawer(true)} className="press rounded-lg p-2 text-gray-600 hover:bg-gray-100 lg:hidden" aria-label="Open menu"><Menu className="h-5 w-5" /></button>
          <span className="text-sm font-medium text-gray-500">Keepit platform</span>
          <div className="ml-auto flex items-center gap-1"><ThemeToggle /><UserMenu /></div>
        </header>
        <main className="flex-1 overflow-auto">
          <div key={location.pathname} className="page-enter mx-auto w-full max-w-[1400px] p-4 pb-16 sm:p-6">
            <ErrorBoundary resetKey={location.pathname}><Outlet /></ErrorBoundary>
          </div>
          <Toaster />
        </main>
      </div>
      <ForcePasswordChange />
    </div>
  )
}
