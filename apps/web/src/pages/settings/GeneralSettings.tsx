import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Building2, History, Info } from 'lucide-react'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import SearchableSelect from '@/components/SearchableSelect'
import { Notice, Panel, Row, Rows } from '@/components/settings/kit'
import { BrandLogo } from '@/lib/branding'
import { useAuthStore } from '@/store/auth'
import { useAppSettings } from './useAppSettings'
import { ReleaseHistory } from './ReleaseHistory'

const fmtDay = (iso: string) => new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })

/** Settings > General: workspace name and timezone, and which version is running. */
export default function GeneralSettings() {
  const qc = useQueryClient()
  const canEdit = useAuthStore((s) => s.hasPermission('settings.edit'))
  const { data: settings } = useAppSettings()
  const { data: timezones = [] } = useQuery<string[]>({ queryKey: ['timezones'], queryFn: async () => (await api.get('/settings/timezones')).data })
  const [form, setForm] = useState<{ app_name: string; timezone: string } | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const values = form ?? { app_name: settings?.app_name ?? '', timezone: settings?.timezone ?? '' }
  const dirty = !!form && (form.app_name !== settings?.app_name || form.timezone !== settings?.timezone)
  const save = useMutation({
    mutationFn: (p: { app_name: string; timezone: string }) => api.put('/settings', p),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['app-settings'] }); qc.invalidateQueries({ queryKey: ['application-calendar'] }); setForm(null); setMsg({ ok: true, text: 'Settings saved.' }) },
    onError: (err: any) => setMsg({ ok: false, text: err.response?.data?.error?.message || 'Failed to save settings' }),
  })
  return (
    <div className="space-y-4">
      <form onSubmit={(e) => { e.preventDefault(); save.mutate({ app_name: values.app_name.trim(), timezone: values.timezone.trim() }) }}>
        <Panel icon={Building2} title="Workspace" description="Applies to everyone in this workspace."
          footer={canEdit ? <Button type="submit" disabled={!dirty || save.isPending} loading={save.isPending}>{save.isPending ? 'Saving…' : 'Save changes'}</Button> : undefined}>
          {msg && <div className="mb-4"><Notice ok={msg.ok}>{msg.text}</Notice></div>}
          <Rows>
            <Row label="Workspace name" hint="Shown in the sidebar and in the emails Keepit sends for this workspace.">
              <Input value={values.app_name} disabled={!canEdit} onChange={(e) => setForm({ ...values, app_name: e.target.value })} placeholder="Keepit" />
            </Row>
            <Row label="Timezone" hint="Decides what 'today' is for renewals, reminders and warranty dates.">
              <SearchableSelect value={values.timezone} disabled={!canEdit}
                options={[...new Set([...timezones, values.timezone].filter(Boolean))].map((value) => ({ value, label: value.replace(/_/g, ' ') }))}
                onChange={(value) => setForm({ ...values, timezone: String(value) })} placeholder="Search timezones" />
            </Row>
          </Rows>
        </Panel>
      </form>

      <Panel icon={Info} title="About" description="Which version of Keepit you are using, and what changed in each release.">
        <div className="flex flex-wrap items-center gap-4">
          <BrandLogo className="h-12 w-12" />
          <div className="min-w-0 flex-1 max-sm:basis-[70%]">
            <p className="text-lg font-semibold text-gray-900">Keepit {settings?.version ? `v${settings.version}` : ''}</p>
            <p className="text-xs text-gray-500">
              {settings?.released ? `Released ${fmtDay(settings.released)}` : ''}
              {settings?.released ? ' · ' : ''}Web app built {fmtDay(__BUILD_TIME__)}
            </p>
          </div>
        </div>
        <p className="mt-3 text-xs text-gray-500">The version goes up with every release: the middle number for new features, the last number for fixes.</p>
      </Panel>

      <Panel icon={History} title="Release history" description="Every Keepit release, newest first. Open one to see what was added, changed and fixed.">
        <ReleaseHistory current={settings?.version} />
      </Panel>
    </div>
  )
}
