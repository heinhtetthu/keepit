import { tx } from '@/i18n'
import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Copy, ExternalLink, ShieldCheck } from 'lucide-react'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui/toaster'
import { Field } from '@/components/assets/shared'
import { Switch } from '@/components/DynamicTable'

interface Sso { enabled: boolean; ready: boolean; tenant_id: string | null; client_id: string | null; has_secret: boolean; redirect_uri: string; sign_in_link: string | null }

/** Settings > Single sign-on: Microsoft 365 (Entra ID) app registration details. */
export default function SsoSettingsSection() {
  const qc = useQueryClient()
  const { data } = useQuery<Sso>({ queryKey: ['sso-settings'], queryFn: async () => (await api.get('/settings/sso')).data })
  const [f, setF] = useState({ enabled: false, tenant_id: '', client_id: '', client_secret: '' })
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (data) setF({ enabled: data.enabled, tenant_id: data.tenant_id ?? '', client_id: data.client_id ?? '', client_secret: '' }) }, [data])

  const save = async () => {
    setBusy(true)
    try {
      const { data: saved } = await api.put('/settings/sso', { ...f, client_secret: f.client_secret.trim() || null })
      qc.setQueryData(['sso-settings'], saved)
      setF((x) => ({ ...x, client_secret: '' }))
      toast.success(saved.enabled ? tx('settings:signInWithMicrosoftIsOn') : tx('settings:singleSignOnSettingsSaved'))
    } catch (e: any) { toast.error(e.response?.data?.error?.message || tx('settings:couldNotSave')) } finally { setBusy(false) }
  }
  const copy = () => data && navigator.clipboard?.writeText(data.redirect_uri).then(() => toast.success(tx('settings:redirectURICopied')))

  return (
    <Card><CardContent className="space-y-4 p-4">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary"><ShieldCheck className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-gray-900">{tx('settings:signInWithMicrosoft3652')}</p>
          <p className="text-xs text-gray-500">{tx('settings:peopleSignInWithTheirWork')}</p>
        </div>
        {data?.ready && <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700"><CheckCircle2 className="h-3.5 w-3.5" />{tx('common:on')}</span>}
      </div>
      <ol className="list-decimal space-y-1 rounded-lg bg-gray-50 p-3 pl-7 text-xs text-gray-600">
        <li>{tx('settings:inTheMicrosoftEntraAdminCenter')}</li>
        <li>{tx('settings:addAWebRedirectURIAnd')}</li>
        <li>{tx('settings:underCertificatesSecretsCreateAClient')}</li>
        <li>{tx('settings:copyTheDirectoryTenantIDAnd')}</li>
      </ol>
      <Field label={tx('settings:redirectURI')} hint={tx('settings:copyThisIntoTheAppRegistration')}>
        <div className="flex gap-2"><Input readOnly value={data?.redirect_uri ?? ''} className="font-mono text-xs" /><Button type="button" variant="outline" size="icon" onClick={copy} aria-label={tx('settings:copyRedirectURI')}><Copy className="h-4 w-4" /></Button></div>
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={tx('settings:directoryTenantID')}><Input value={f.tenant_id} onChange={(e) => setF({ ...f, tenant_id: e.target.value })} placeholder={tx('settings:xxxxxxxxXxxxOrYourcompanyOnmicrosoftCom')} /></Field>
        <Field label={tx('settings:applicationClientID')}><Input value={f.client_id} onChange={(e) => setF({ ...f, client_id: e.target.value })} placeholder={tx('settings:xxxxxxxxXxxxXxxxXxxxXxxxxxxxxxxx')} /></Field>
        <Field label={tx('settings:clientSecret')} hint={data?.has_secret ? tx('settings:aSecretIsSavedPasteA') : tx('settings:theSecretValueNotItsID')} className="sm:col-span-2">
          <Input type="password" autoComplete="off" value={f.client_secret} onChange={(e) => setF({ ...f, client_secret: e.target.value })} placeholder={data?.has_secret ? '••••••••••••' : tx('settings:pasteTheClientSecret')} />
        </Field>
      </div>
      {data?.ready && data.sign_in_link && (
        <Field label={tx('settings:yourSignInLink')} hint={tx('settings:peopleSignInWithMicrosoftBy')}>
          <div className="flex gap-2"><Input readOnly value={data.sign_in_link} className="font-mono text-xs" /><Button type="button" variant="outline" size="icon" onClick={() => navigator.clipboard?.writeText(data.sign_in_link!).then(() => toast.success(tx('settings:linkCopied')))} aria-label={tx('settings:copySignInLink')}><Copy className="h-4 w-4" /></Button></div>
        </Field>
      )}
      <div className="flex flex-wrap items-center gap-3 border-t pt-3">
        <label className="flex items-center gap-2 text-sm"><Switch checked={f.enabled} onChange={(v) => setF({ ...f, enabled: v })} label={tx('settings:allowSignInWithMicrosoft')} />{tx('settings:letYourPeopleSignInWith')}</label>
        <a className="ml-auto inline-flex items-center gap-1 text-xs text-primary hover:underline" href="https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade" target="_blank" rel="noreferrer noopener">{tx('settings:openEntraAdminCenter')}{' '}<ExternalLink className="h-3 w-3" /></a>
        <Button disabled={busy} onClick={save}>{busy ? tx('common:saving') : tx('common:save')}</Button>
      </div>
    </CardContent></Card>
  )
}
