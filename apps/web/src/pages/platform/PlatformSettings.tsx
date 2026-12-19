import { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { ShieldCheck } from 'lucide-react'
import { day } from '@/lib/billing'
import { Badge } from '@/components/ui/badge'
import { Panel } from '@/components/settings/kit'
import { ProfileSettings, SecuritySettings } from '../settings/AccountSettings'
import GeneralSettings from '../settings/GeneralSettings'
import AppearanceSettings from '../settings/AppearanceSettings'
import EmailSettingsSection from '../settings/EmailSettings'
import Notifications from '../Notifications'
import AiSettings from '../settings/AiSettings'
import { usePlatform } from './shared'

interface Admin { id: number; name: string; email: string; username: string | null; is_active: boolean; mfa: boolean; last_login: string | null; you: boolean }

function Admins() {
  const { data = [] } = usePlatform<Admin[]>('/admins')
  return (
    <Panel icon={ShieldCheck} title="Platform admins" description="Keepit staff who can open this console. They are added only from the server, with app.tools.create_platform_admin, and cannot belong to customer workspaces.">
      <ul className="divide-y rounded-lg border text-sm">
        {data.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
            <span className="font-medium">{a.name}</span>
            <span className="text-gray-500">{a.email}</span>
            {a.you && <Badge variant="secondary">You</Badge>}
            {!a.is_active && <Badge variant="destructive">Off</Badge>}
            <Badge variant={a.mfa ? 'success' : 'warning'}>{a.mfa ? 'Authenticator on' : 'No authenticator'}</Badge>
            <span className="ml-auto text-xs text-gray-400">{a.last_login ? `Last in ${day(a.last_login)}` : 'Never signed in'}</span>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

const SECTIONS: Record<string, { title: string; description: string; render: () => ReactNode }> = {
  general: { title: 'Platform', description: "Keepit's own name and timezone, the version running, and the release history.", render: () => <GeneralSettings /> },
  branding: { title: 'Sign-in page branding', description: 'The colour and logo on the shared sign-in and sign-up pages. Each workspace sets its own inside the app.', render: () => <AppearanceSettings /> },
  email: { title: 'Keepit email sender', description: 'Sends sign-up, invitation, payment and renewal emails for every workspace that has no sender of its own.', render: () => <EmailSettingsSection /> },
  alerts: { title: 'Staff alerts', description: "Keepit's own Telegram bots, and the staff who hear about new payment slips and sign-ups. Customer workspaces never see these.", render: () => <Notifications staff /> },
  ai: { title: 'AI for staff', description: "Keepit's own AI provider keys, used while you test or support a workspace. Each customer workspace keeps its own keys.", render: () => <AiSettings /> },
  admins: { title: 'Platform admins', description: 'Who runs Keepit.', render: () => <Admins /> },
  profile: { title: 'Profile', description: 'Your name, username and photo.', render: () => <ProfileSettings /> },
  security: { title: 'Password & security', description: 'Your password and authenticator app. The console needs an authenticator.', render: () => <SecuritySettings /> },
}

/** Global settings: Keepit-wide, kept apart from any workspace's settings. */
export default function PlatformSettings({ section }: { section: string }) {
  const s = SECTIONS[section]
  if (!s) return <Navigate to="/platform/settings/general" replace />
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-primary">{['profile', 'security'].includes(section) ? 'Your account' : 'Global settings'}</p>
        <h1 className="text-xl font-semibold">{s.title}</h1>
        <p className="text-sm text-gray-500">{s.description}</p>
      </div>
      {s.render()}
    </div>
  )
}
