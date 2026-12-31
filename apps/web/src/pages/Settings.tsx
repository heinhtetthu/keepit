import { tx, said } from '@/i18n'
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
  { id: 'profile', group: tx('common:yourAccount'), title: tx('settings:profile'), description: tx('settings:yourNameUsernameAndPhoto'), icon: UserRound, allowed: () => true, render: () => <ProfileSettings /> },
  { id: 'security', group: tx('common:yourAccount'), title: tx('settings:passwordSecurity'), description: tx('settings:passwordAuthenticatorAppPasskeysAndAPI'), icon: KeyRound, allowed: () => true, render: () => <SecuritySettings /> },
  { id: 'plan', group: tx('settings:workspace'), title: tx('settings:planUsage'), description: tx('settings:freeOrProWhatYouUse'), icon: CreditCard, allowed: (h) => h('settings.view'), render: () => <PlanSettings /> },
  { id: 'general', group: tx('settings:workspace'), title: tx('settings:general'), description: tx('settings:workspaceNameTimezoneAndTheVersion'), icon: Building2, allowed: (h) => h('settings.view'), render: () => <GeneralSettings /> },
  { id: 'appearance', group: tx('settings:workspace'), title: tx('settings:appearance'), description: tx('settings:themePrimaryColourLogoAndFavicon'), icon: Palette, allowed: () => true, render: () => <AppearanceSettings />, feature: 'branding' },
  { id: 'currency', group: tx('settings:workspace'), title: tx('common:currency'), description: tx('settings:defaultCurrencyAndExchangeRatesFor'), icon: Banknote, allowed: (h) => h('settings.edit'), render: () => <CurrencySettings /> },
  { id: 'notifications', group: tx('settings:workspace'), title: tx('common:notifications'), description: tx('settings:telegramDeliveryAndTheDailyAsset'), icon: Bell, allowed: (h) => h('settings.view'), render: () => <NotificationsSettings /> },
  { id: 'email', group: tx('settings:workspace'), title: tx('common:email'), description: tx('settings:resendAPIKeyAndSenderFor'), icon: Mail, allowed: (_h, admin) => admin, render: () => <EmailSettingsSection />, feature: 'custom_email' },
  { id: 'sso', group: tx('settings:workspace'), title: tx('settings:singleSignOn'), description: tx('settings:signInWithMicrosoft365'), icon: LogIn, allowed: (_h, admin) => admin, render: () => <SsoSettingsSection />, feature: 'sso' },
  { id: 'ai', group: tx('settings:workspace'), title: tx('settings:ai'), description: tx('settings:providerForTheAskKeepitAssistant'), icon: Sparkles, allowed: (_h, admin) => admin, render: () => <AiSettings />, feature: 'ai' },
  { id: 'data', group: tx('settings:workspace'), title: tx('settings:yourData'), description: tx('settings:exportEverythingOrCloseTheWorkspace'), icon: DatabaseBackup, allowed: (_h, _a, owner) => owner, render: () => <YourDataSettings /> },
  { id: 'health', group: tx('settings:workspace'), title: tx('settings:systemHealth'), description: tx('settings:backupsWorkerEmailTelegramAndSecurity'), icon: Activity, allowed: (_h, admin) => admin, render: () => <div className="space-y-5"><SystemChecks /><SecurityHealth /></div> },
  { id: 'users', group: tx('common:people'), title: tx('settings:usersRoles'), description: tx('settings:whoCanSignInAndWhat'), icon: ShieldCheck, allowed: (h) => h('user.view'), render: () => <UsersPanel /> },
  { id: 'teams', group: tx('common:people'), title: tx('common:teams'), description: tx('settings:groupsYouCanMentionOrGive'), icon: UsersRound, allowed: (h) => h('user.view'), render: () => <TeamsSettings /> },
  { id: 'asset-lists', group: tx('common:assets'), title: tx('settings:lists'), description: tx('settings:locationsRegionsAssetTypesBrandsVendors'), icon: ListChecks, allowed: (h) => h('reference.manage'), render: () => <ListsSettings /> },
  { id: 'spec-templates', group: tx('common:assets'), title: tx('settings:specTemplates'), description: tx('settings:whichSpecificationFieldsEachAssetType'), icon: LayoutTemplate, allowed: (h) => h('reference.manage'), render: () => <SpecTemplatesSettings /> },
  { id: 'spec-values', group: tx('common:assets'), title: tx('settings:specValues'), description: tx('settings:dropdownValuesForCPURAMStorage'), icon: Cpu, allowed: (h) => h('reference.manage'), render: () => <SpecValuesSettings /> },
  { id: 'auto-numbers', group: tx('common:assets'), title: tx('settings:autoNumbers'), description: tx('settings:productNumbersLikeUPS260001'), icon: Hash, allowed: (h) => h('reference.manage'), render: () => <AutoNumbers /> },
]
const GROUPS = [tx('common:yourAccount'), tx('settings:workspace'), tx('common:people'), tx('common:assets')]
const GROUP_ICON: Record<string, typeof UserRound> = { [GROUPS[0]]: UserRound, [GROUPS[1]]: Building2, [GROUPS[2]]: UsersIcon, [GROUPS[3]]: Boxes }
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
    <nav aria-label={tx('settings:settingsSections')} className="space-y-5">
      {GROUPS.map((g) => {
        const items = visible.filter((s) => s.group === g)
        if (!items.length) return null
        return (
          <div key={g} className="space-y-0.5">
            <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-gray-400">{g}</p>
            {items.map((s) => (
              <NavLink key={s.id} to={`/settings/${s.id}`} className={({ isActive }) => cn('press flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm',
                isActive ? 'bg-primary-soft font-medium text-primary' : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900')}>
                <s.icon className="h-4 w-4 shrink-0" />{s.title}{locked(s) && <Lock className="ml-auto h-3.5 w-3.5 text-gray-400" aria-label={tx('common:pro')} />}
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
          <div><h1 className="text-2xl font-semibold tracking-tight text-gray-900">{tx('settings:settings')}</h1><p className="mt-1 text-sm text-gray-500">{tx('settings:everythingYouCanConfigureGroupedBy')}</p></div>
          <div className="relative ml-auto w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx('settings:searchSettings')} aria-label={tx('settings:searchSettings2')}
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
                    <span className="min-w-0 flex-1"><span className="flex items-center gap-1.5 text-sm font-semibold text-gray-900">{s.title}{locked(s) && <Lock className="h-3.5 w-3.5 text-gray-400" aria-label={tx('common:pro')} />}</span><span className="mt-0.5 block text-xs leading-relaxed text-gray-500">{s.description}</span></span>
                    <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-gray-300 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                  </Link>
                ))}
              </div>
            </section>
          )
        })}
        {!hits.length && <p className="rounded-xl border bg-white p-8 text-center text-sm text-gray-500">{tx('settings:noSettingsMatchValue', { value: q })}</p>}
      </div>
    )
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
      <aside className="hidden lg:block"><div className="sticky top-2">{nav}</div></aside>
      <div className="min-w-0 space-y-5">
        <div>
          <Link to="/settings" className="mb-2 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-900 lg:hidden"><ArrowLeft className="h-4 w-4" />{tx('settings:allSettings')}</Link>
          <p className="text-xs font-medium uppercase tracking-wider text-primary">{current.group}</p>
          <h1 className="mt-0.5 text-2xl font-semibold tracking-tight text-gray-900">{current.title}</h1>
          <p className="mt-1 text-sm text-gray-500">{current.description}</p>
        </div>
        {locked(current) && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-primary/20 bg-primary-soft p-3 text-sm">
            <Lock className="h-4 w-4 text-primary" />
            <span className="min-w-0 flex-1 max-sm:basis-[70%]">{tx('settings:featureIsProLocked', { feature: said(plan?.feature_labels[current.feature!]) })}</span>
            <Button size="sm" onClick={() => openUpgrade(tx('settings:featureIsPro', { feature: said(plan?.feature_labels[current.feature!]) }))}>{tx('settings:upgrade')}</Button>
          </div>
        )}
        <div key={current.id} className="animate-page-in space-y-4">{current.render()}</div>
      </div>
    </div>
  )
}
