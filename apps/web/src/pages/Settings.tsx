import { ReactNode, useState } from 'react'
import { Link, NavLink, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  Activity, ArrowLeft, Banknote, Bell, Boxes, Building2, ChevronRight, Cpu, Hash, KeyRound, LayoutTemplate, ListChecks,
  CreditCard, DatabaseBackup, Lock, LogIn, Mail, Palette, Search, ShieldCheck, Sparkles, UserRound, Users as UsersIcon, UsersRound,
} from 'lucide-react'
import PlanSettings from './settings/PlanSettings'
import { openUpgrade, usePlan, type PlanFeature } from '@/lib/plan'
import { Button } from '@/components/ui/button'
import { useAuthStore } from '../store/auth'
import UsersPanel from './Users'
import TeamsSettings from './settings/TeamsSettings'
import { SecurityHealth } from '../components/OperationsPanel'
import SystemChecks from '../components/SystemChecks'
import { ProfileSettings, SecuritySettings } from './settings/AccountSettings'
import GeneralSettings from './settings/GeneralSettings'
import AppearanceSettings from './settings/AppearanceSettings'
import CurrencySettings from './settings/CurrencySettings'
import NotificationsSettings from './settings/NotificationsSettings'
import EmailSettingsSection from './settings/EmailSettings'
import SsoSettingsSection from './settings/SsoSettings'
import AiSettings from './settings/AiSettings'
import ListsSettings from './settings/ListsSettings'
import { SpecTemplatesSettings, SpecValuesSettings } from './settings/SpecSettings'
import AutoNumbers from './settings/AutoNumbers'
import NotFound from './NotFound'
import YourDataSettings from './settings/YourDataSettings'
import { cn } from '@/lib/utils'

/* Settings shell: overview grid and per-section pages. Each section lives in pages/settings/. */

type Section = {
  id: string; group: string; title: string; description: string; icon: typeof UserRound
  allowed: (has: (p: string) => boolean, admin: boolean, owner: boolean) => boolean; render: () => ReactNode
  /** Pro-only: shown with a lock on Free (the server refuses saving it). */
  feature?: PlanFeature
}

const SECTIONS: Section[] = [
  { id: 'profile', group: 'Your account', title: 'Profile', description: 'Your name, username and photo.', icon: UserRound, allowed: () => true, render: () => <ProfileSettings /> },
  { id: 'security', group: 'Your account', title: 'Password & security', description: 'Password, authenticator app, passkeys and API tokens.', icon: KeyRound, allowed: () => true, render: () => <SecuritySettings /> },
  { id: 'plan', group: 'Workspace', title: 'Plan & usage', description: 'Free or Pro, what you use and what Pro adds.', icon: CreditCard, allowed: (h) => h('settings.view'), render: () => <PlanSettings /> },
  { id: 'general', group: 'Workspace', title: 'General', description: 'Workspace name, timezone and the version you are running.', icon: Building2, allowed: (h) => h('settings.view'), render: () => <GeneralSettings /> },
  { id: 'appearance', group: 'Workspace', title: 'Appearance', description: 'Theme, primary colour, logo and favicon.', icon: Palette, allowed: () => true, render: () => <AppearanceSettings />, feature: 'branding' },
  { id: 'currency', group: 'Workspace', title: 'Currency', description: 'Default currency and exchange rates for costs.', icon: Banknote, allowed: (h) => h('settings.edit'), render: () => <CurrencySettings /> },
  { id: 'notifications', group: 'Workspace', title: 'Notifications', description: 'Telegram delivery and the daily asset digest.', icon: Bell, allowed: (h) => h('settings.view'), render: () => <NotificationsSettings /> },
  { id: 'email', group: 'Workspace', title: 'Email', description: 'Resend API key and sender for emails.', icon: Mail, allowed: (_h, admin) => admin, render: () => <EmailSettingsSection />, feature: 'custom_email' },
  { id: 'sso', group: 'Workspace', title: 'Single sign-on', description: 'Sign in with Microsoft 365.', icon: LogIn, allowed: (_h, admin) => admin, render: () => <SsoSettingsSection />, feature: 'sso' },
  { id: 'ai', group: 'Workspace', title: 'AI', description: 'Provider for the Ask Keepit assistant.', icon: Sparkles, allowed: (_h, admin) => admin, render: () => <AiSettings />, feature: 'ai' },
  { id: 'data', group: 'Workspace', title: 'Your data', description: 'Export everything, or close the workspace. Owner only.', icon: DatabaseBackup, allowed: (_h, _a, owner) => owner, render: () => <YourDataSettings /> },
  { id: 'health', group: 'Workspace', title: 'System health', description: 'Backups, worker, email, Telegram and security at a glance.', icon: Activity, allowed: (_h, admin) => admin, render: () => <div className="space-y-5"><SystemChecks /><SecurityHealth /></div> },
  { id: 'users', group: 'People', title: 'Users & roles', description: 'Who can sign in and what each role may do.', icon: ShieldCheck, allowed: (h) => h('user.view'), render: () => <UsersPanel /> },
  { id: 'teams', group: 'People', title: 'Teams', description: 'Groups you can mention or give a task to.', icon: UsersRound, allowed: (h) => h('user.view'), render: () => <TeamsSettings /> },
  { id: 'asset-lists', group: 'Assets', title: 'Lists', description: 'Locations, regions, asset types, brands, vendors and write-off reasons.', icon: ListChecks, allowed: (h) => h('reference.manage'), render: () => <ListsSettings /> },
  { id: 'spec-templates', group: 'Assets', title: 'Spec templates', description: 'Which specification fields each asset type shows.', icon: LayoutTemplate, allowed: (h) => h('reference.manage'), render: () => <SpecTemplatesSettings /> },
  { id: 'spec-values', group: 'Assets', title: 'Spec values', description: 'Dropdown values for CPU, RAM, storage and other specs.', icon: Cpu, allowed: (h) => h('reference.manage'), render: () => <SpecValuesSettings /> },
  { id: 'auto-numbers', group: 'Assets', title: 'Auto numbers', description: 'Product numbers like UPS-26-0001 for gear without a serial.', icon: Hash, allowed: (h) => h('reference.manage'), render: () => <AutoNumbers /> },
]
const GROUPS = ['Your account', 'Workspace', 'People', 'Assets']
const GROUP_ICON: Record<string, typeof UserRound> = { 'Your account': UserRound, Workspace: Building2, People: UsersIcon, Assets: Boxes }
const LEGACY_TABS: Record<string, string> = { account: 'profile', users: 'users', system: 'general' }

export default function Settings() {
  const { section } = useParams()
  const [sp] = useSearchParams()
  const navigate = useNavigate()
  const has = useAuthStore((s) => s.hasPermission)
  const admin = useAuthStore((s) => !!s.user?.is_superuser)
  const owner = useAuthStore((s) => !!s.user?.is_owner && !s.user?.support)
  const [q, setQ] = useState('')
  const visible = SECTIONS.filter((s) => s.allowed(has, admin, owner))
  const { data: plan } = usePlan()
  const locked = (s: Section) => !!(s.feature && plan && !plan.features[s.feature])

  const legacy = sp.get('tab')
  if (!section && legacy && LEGACY_TABS[legacy]) return <Navigate to={`/settings/${LEGACY_TABS[legacy]}`} replace />
  if (section === 'employees') return <Navigate to="/employees" replace />
  const current = visible.find((s) => s.id === section)
  if (section && !current) return <NotFound />

  const nav = (
    <nav aria-label="Settings sections" className="space-y-5">
      {GROUPS.map((g) => {
        const items = visible.filter((s) => s.group === g)
        if (!items.length) return null
        return (
          <div key={g} className="space-y-0.5">
            <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-gray-400">{g}</p>
            {items.map((s) => (
              <NavLink key={s.id} to={`/settings/${s.id}`} className={({ isActive }) => cn('press flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm',
                isActive ? 'bg-primary-soft font-medium text-primary' : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900')}>
                <s.icon className="h-4 w-4 shrink-0" />{s.title}{locked(s) && <Lock className="ml-auto h-3.5 w-3.5 text-gray-400" aria-label="Pro" />}
              </NavLink>
            ))}
          </div>
        )
      })}
    </nav>
  )

  /* Overview: searchable card grid grouped like the sidebar. */
  if (!current) {
    const needle = q.trim().toLowerCase()
    const hits = visible.filter((s) => !needle || `${s.title} ${s.description} ${s.group}`.toLowerCase().includes(needle))
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-end gap-4">
          <div><h1 className="text-2xl font-semibold tracking-tight text-gray-900">Settings</h1><p className="mt-1 text-sm text-gray-500">Everything you can configure, grouped by who it affects.</p></div>
          <div className="relative ml-auto w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search settings…" aria-label="Search settings"
              onKeyDown={(e) => { if (e.key === 'Enter' && hits[0]) navigate(`/settings/${hits[0].id}`) }}
              className="h-10 w-full rounded-xl border border-input bg-white pl-9 pr-3 text-sm text-gray-900 shadow-soft outline-none transition focus:border-primary focus:shadow-glow" />
          </div>
        </div>
        {GROUPS.map((g) => {
          const items = hits.filter((s) => s.group === g)
          if (!items.length) return null
          const GI = GROUP_ICON[g]
          return (
            <section key={g} className="space-y-3">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-gray-700"><GI className="h-4 w-4 text-gray-400" />{g}</h2>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {items.map((s, i) => (
                  <Link key={s.id} to={`/settings/${s.id}`} style={{ animationDelay: `${i * 30}ms` }}
                    className="card-hover group flex animate-page-in items-start gap-3 rounded-xl border bg-white p-4 shadow-soft [animation-fill-mode:both] hover:border-primary/30">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary"><s.icon className="h-5 w-5" /></span>
                    <span className="min-w-0 flex-1"><span className="flex items-center gap-1.5 text-sm font-semibold text-gray-900">{s.title}{locked(s) && <Lock className="h-3.5 w-3.5 text-gray-400" aria-label="Pro" />}</span><span className="mt-0.5 block text-xs leading-relaxed text-gray-500">{s.description}</span></span>
                    <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-gray-300 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                  </Link>
                ))}
              </div>
            </section>
          )
        })}
        {!hits.length && <p className="rounded-xl border bg-white p-8 text-center text-sm text-gray-500">No settings match “{q}”.</p>}
      </div>
    )
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
      <aside className="hidden lg:block"><div className="sticky top-2">{nav}</div></aside>
      <div className="min-w-0 space-y-5">
        <div>
          <Link to="/settings" className="mb-2 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-900 lg:hidden"><ArrowLeft className="h-4 w-4" />All settings</Link>
          <p className="text-xs font-medium uppercase tracking-wider text-primary">{current.group}</p>
          <h1 className="mt-0.5 text-2xl font-semibold tracking-tight text-gray-900">{current.title}</h1>
          <p className="mt-1 text-sm text-gray-500">{current.description}</p>
        </div>
        {locked(current) && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-primary/20 bg-primary-soft p-3 text-sm">
            <Lock className="h-4 w-4 text-primary" />
            <span className="min-w-0 flex-1 max-sm:basis-[70%]">{plan?.feature_labels[current.feature!]} is part of Keepit Pro. You can look around, but saving needs Pro.</span>
            <Button size="sm" onClick={() => openUpgrade(`${plan?.feature_labels[current.feature!]} is part of Keepit Pro.`)}>Upgrade</Button>
          </div>
        )}
        <div key={current.id} className="animate-page-in space-y-4">{current.render()}</div>
      </div>
    </div>
  )
}
