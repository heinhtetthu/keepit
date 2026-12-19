import { ReactNode, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { Crown, ShieldCheck, UserPlus } from 'lucide-react'
import { errorMessage } from '@workspace/core'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toaster'
import { useAuthStore } from '@/store/auth'
import { day } from '@/lib/billing'
import { Badge } from '@/components/ui/badge'
import { Panel } from '@/components/settings/kit'
import { ProfileSettings, SecuritySettings } from '../settings/AccountSettings'
import GeneralSettings from '../settings/GeneralSettings'
import AppearanceSettings from '../settings/AppearanceSettings'
import EmailSettingsSection from '../settings/EmailSettings'
import Notifications from '../Notifications'
import AiSettings from '../settings/AiSettings'
import { usePlatform, useRefreshPlatform } from './shared'

interface Admin { id: number; name: string; email: string; username: string | null; is_active: boolean; mfa: boolean; last_login: string | null; you: boolean; is_owner: boolean; invited: boolean }

function Admins() {
  const { data = [] } = usePlatform<Admin[]>('/admins')
  const refresh = useRefreshPlatform()
  const owner = useAuthStore((s) => !!s.user?.is_platform_owner)
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState({ name: '', email: '' })
  const [busy, setBusy] = useState(false)
  const act = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true)
    try { await fn(); toast.success(done); await refresh() } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(false) }
  }
  const invite = () => act(async () => { await api.post('/platform/admins', { name: form.name.trim(), email: form.email.trim() }); setForm({ name: '', email: '' }); setAdding(false) },
    'Invitation sent. They choose a password from the email, then set up an authenticator.')
  return (
    <Panel icon={ShieldCheck} title="Platform admins"
      description={owner ? 'Keepit staff who run the console. Invite them with an email that is not used in any workspace: platform admins never belong to customer workspaces.' : "Keepit staff who run the console. Only Keepit's owner adds or removes them."}
      footer={owner && !adding ? <Button onClick={() => setAdding(true)}><UserPlus className="mr-1.5 h-4 w-4" />Add platform admin</Button> : undefined}>
      {adding && (
        <form className="mb-4 space-y-4 rounded-xl border bg-gray-50 p-4" onSubmit={(e) => { e.preventDefault(); void invite() }}>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-2"><span className="block text-sm font-medium text-gray-800">Full name</span><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required autoFocus /></label>
            <label className="block space-y-2"><span className="block text-sm font-medium text-gray-800">Work email</span><Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="name@keepit.com" required /></label>
          </div>
          <p className="text-xs text-gray-500">They get full access to every workspace, payment and global setting. Each visit to a customer workspace still needs a reason and is shown to the customer.</p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setAdding(false)} disabled={busy}>Cancel</Button>
            <Button disabled={busy || !form.name.trim() || !form.email.includes('@')}>{busy ? 'Sending…' : 'Send invitation'}</Button>
          </div>
        </form>
      )}
      <ul className="divide-y rounded-lg border text-sm">
        {data.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3">
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-1.5 font-medium">
                {a.name}
                {a.is_owner && <Badge variant="default" className="gap-1"><Crown className="h-3 w-3" />Keepit owner</Badge>}
                {a.you && <Badge variant="secondary">You</Badge>}
                {a.invited && <Badge variant="warning">Invited</Badge>}
                {!a.is_active && <Badge variant="destructive">Off</Badge>}
              </p>
              <p className="truncate text-xs text-gray-500">{a.email}</p>
            </div>
            {!a.invited && <Badge variant={a.mfa ? 'success' : 'warning'}>{a.mfa ? 'Authenticator on' : 'No authenticator'}</Badge>}
            <span className="text-xs text-gray-400">{a.invited ? 'Has not accepted yet' : a.last_login ? `Last in ${day(a.last_login)}` : 'Never signed in'}</span>
            {owner && !a.is_owner && (
              <div className="flex gap-1">
                {a.invited ? <>
                  <Button size="xs" variant="outline" disabled={busy} onClick={() => act(() => api.post(`/platform/admins/${a.id}/resend`), 'Invitation sent again')}>Resend</Button>
                  <Button size="xs" variant="ghost" className="text-red-600" disabled={busy} onClick={() => window.confirm(`Withdraw the invitation to ${a.email}?`) && act(() => api.delete(`/platform/admins/${a.id}`), 'Invitation withdrawn')}>Withdraw</Button>
                </> : a.is_active
                  ? <Button size="xs" variant="ghost" className="text-red-600" disabled={busy} onClick={() => window.confirm(`Switch off ${a.name}? They are signed out at once and lose the console and any open support visit.`) && act(() => api.put(`/platform/admins/${a.id}`, { is_active: false }), `${a.name} switched off`)}>Switch off</Button>
                  : <Button size="xs" variant="outline" disabled={busy} onClick={() => act(() => api.put(`/platform/admins/${a.id}`, { is_active: true }), `${a.name} switched on`)}>Switch on</Button>}
              </div>
            )}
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
  admins: { title: 'Platform admins', description: 'Who runs Keepit, and who may open the console.', render: () => <Admins /> },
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
