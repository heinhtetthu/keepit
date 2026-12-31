import { tx } from '@/i18n'
import { offered } from '@/i18n/languages'
import { writeDate } from '@workspace/core'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Building2, History, Info } from 'lucide-react'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import SearchableSelect from '@/components/SearchableSelect'
import { Notice, Panel, Row, Rows } from '@/components/settings/kit'
import { BrandLogo } from '@/lib/branding'
import { useAuthStore } from '@/store/auth'
import { useAppSettings } from './useAppSettings'
import { ReleaseHistory } from './ReleaseHistory'

const fmtDay = (iso: string) => writeDate(new Date(iso.length === 10 ? `${iso}T00:00:00` : iso), { day: 'numeric', month: 'long', year: 'numeric' })

/** Settings > General: workspace name, timezone and language, and which version is running. */
export default function GeneralSettings() {
  const qc = useQueryClient()
  const canEdit = useAuthStore((s) => s.hasPermission('settings.edit'))
  const { data: settings } = useAppSettings()
  const { data: timezones = [] } = useQuery<string[]>({ queryKey: ['timezones'], queryFn: async () => (await api.get('/settings/timezones')).data })
  const [form, setForm] = useState<{ app_name: string; timezone: string; language: string } | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const values = form ?? { app_name: settings?.app_name ?? '', timezone: settings?.timezone ?? '', language: settings?.language ?? 'en' }
  const dirty = !!form && (form.app_name !== settings?.app_name || form.timezone !== settings?.timezone || form.language !== settings?.language)
  const save = useMutation({
    mutationFn: (p: { app_name: string; timezone: string; language: string }) => api.put('/settings', p),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['app-settings'] }); qc.invalidateQueries({ queryKey: ['application-calendar'] }); setForm(null); setMsg({ ok: true, text: tx('settings:settingsSaved') }) },
    onError: (err: any) => setMsg({ ok: false, text: err.response?.data?.error?.message || tx('settings:failedToSaveSettings') }),
  })
  return (
    <div className="space-y-4">
      <form onSubmit={(e) => { e.preventDefault(); save.mutate({ app_name: values.app_name.trim(), timezone: values.timezone.trim(), language: values.language }) }}>
        <Panel icon={Building2} title={tx('settings:workspace')} description={tx('settings:appliesToEveryoneInThisWorkspace')}
          footer={canEdit ? <Button type="submit" disabled={!dirty || save.isPending} loading={save.isPending}>{save.isPending ? tx('common:saving') : tx('common:saveChanges')}</Button> : undefined}>
          {msg && <div className="mb-4"><Notice ok={msg.ok}>{msg.text}</Notice></div>}
          <Rows>
            <Row label={tx('settings:workspaceName')} hint={tx('settings:shownInTheSidebarAndIn')}>
              <Input value={values.app_name} disabled={!canEdit} onChange={(e) => setForm({ ...values, app_name: e.target.value })} placeholder={tx('settings:keepit')} />
            </Row>
            <Row label={tx('settings:timezone')} hint={tx('settings:decidesWhatTodayIsForRenewals')}>
              <SearchableSelect value={values.timezone} disabled={!canEdit}
                options={[...new Set([...timezones, values.timezone].filter(Boolean))].map((value) => ({ value, label: value.replace(/_/g, ' ') }))}
                onChange={(value) => setForm({ ...values, timezone: String(value) })} placeholder={tx('settings:searchTimezones')} />
            </Row>
            <Row label={tx('settings:workspaceLanguage')} hint={tx('settings:workspaceLanguageHint')}>
              <Select value={values.language} disabled={!canEdit} aria-label={tx('settings:workspaceLanguage')} onChange={(e) => setForm({ ...values, language: e.target.value })}>
                {offered.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
              </Select>
            </Row>
          </Rows>
        </Panel>
      </form>

      <Panel icon={Info} title={tx('settings:about')} description={tx('settings:whichVersionOfKeepitYouAre')}>
        <div className="flex flex-wrap items-center gap-4">
          <BrandLogo className="h-12 w-12" />
          <div className="min-w-0 flex-1 max-sm:basis-[70%]">
            <p className="text-lg font-semibold text-gray-900">{['Keepit', settings?.version && `v${settings.version}`].filter(Boolean).join(' ')}</p>
            <p className="text-xs text-gray-500">
              {[settings?.released && tx('settings:released', { day: fmtDay(settings.released) }), tx('settings:webAppBuilt', { day: fmtDay(__BUILD_TIME__) })].filter(Boolean).join(' · ')}
            </p>
          </div>
        </div>
        <p className="mt-3 text-xs text-gray-500">{tx('settings:theVersionGoesUpWithEvery')}</p>
      </Panel>

      <Panel icon={History} title={tx('settings:releaseHistory')} description={tx('settings:everyKeepitReleaseNewestFirstOpen')}>
        <ReleaseHistory current={settings?.version} />
      </Panel>
    </div>
  )
}
