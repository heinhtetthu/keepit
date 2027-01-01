import { tx } from '@/i18n'
import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Upload } from 'lucide-react'
import { errorMessage } from '@workspace/core'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { toast } from '@/components/ui/toaster'
import { Row } from '@/components/settings/kit'
import { ThemeSegmented } from '@/components/ThemeToggle'
import LanguageSelect, { LanguageChoice } from '@/components/LanguageSelect'
import { offered } from '@/i18n/languages'
import { BrandLogo, DEFAULT_PRIMARY, brandCss, useBranding } from '@/lib/branding'
import { useAuthStore } from '@/store/auth'
import { cn } from '@/lib/utils'

/* Settings > Appearance: your theme and language, and the workspace colour, logo and favicon. */

const PRESETS = ['#3287f0', '#2563eb', '#4f46e5', '#7c3aed', '#0891b2', '#0d9488', '#16a34a', '#ea580c', '#e11d48', '#334155']

export default function AppearanceSettings() {
  const { t } = useTranslation()
  const canEdit = useAuthStore((s) => s.hasPermission('settings.edit'))
  const staff = useAuthStore((s) => !!s.user?.is_platform_admin) // the console is in English only
  return (
    <>
      <Card className="settings-panel"><CardContent className="pt-5">
        <Row label={t('theme.label')} hint={t('theme.hint')}>
          <ThemeSegmented className="max-w-sm" />
        </Row>
        {offered.length > 1 && !staff && (
          <Row label={t('language.label')} hint={t('language.hint')}>
            <LanguageSelect className="max-w-sm" />
          </Row>
        )}
        {offered.length > 1 && !staff && <EmailLanguage />}
      </CardContent></Card>
      {canEdit ? <BrandingCard /> : <p className="text-sm text-gray-500">{tx('account:workspaceColourLogoAndFaviconAre')}</p>}
    </>
  )
}

/** Emails have no screen to follow, so their language is a choice of its own, saved on the account. */
function EmailLanguage() {
  const { t } = useTranslation()
  const { user, setUser } = useAuthStore()
  const save = useMutation({
    mutationFn: async (language: string) => (await api.put('/users/me/preferences', { language })).data,
    onSuccess: (me) => { setUser(me); toast.success(t('language.emailsSaved')) },
    onError: (e) => toast.error(errorMessage(e)),
  })
  return (
    <Row label={t('language.emails')} hint={t('language.emailsHint')}>
      <LanguageChoice className="max-w-sm" label={t('language.emails')} value={save.isPending ? save.variables : user?.language ?? 'en'} onChange={(l) => save.mutate(l)} />
    </Row>
  )
}

function BrandingCard() {
  const qc = useQueryClient()
  const { data } = useBranding()
  const [color, setColor] = useState<string | null>(null)
  const current = color ?? data?.primary_color ?? DEFAULT_PRIMARY
  const valid = /^#[0-9a-fA-F]{6}$/.test(current)
  const refresh = (b: unknown) => qc.setQueriesData({ queryKey: ['branding'] }, b)
  const preview = (hex: string) => {
    if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return
    let tag = document.getElementById('brand-vars') as HTMLStyleElement | null
    if (!tag) { tag = document.createElement('style'); tag.id = 'brand-vars'; document.head.appendChild(tag) }
    tag.textContent = brandCss(hex)
  }
  const pick = (hex: string) => { setColor(hex); preview(hex) }
  const saveColor = useMutation({
    mutationFn: async (hex: string) => (await api.put('/settings/branding', { primary_color: hex })).data,
    onSuccess: (b) => { refresh(b); setColor(null); toast.success(tx('account:primaryColourSavedForEveryone')) },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const upload = useMutation({
    mutationFn: async ({ kind, file }: { kind: 'logo' | 'favicon'; file: File }) => {
      const fd = new FormData(); fd.append('file', file)
      return (await api.put(`/settings/branding/${kind}`, fd)).data
    },
    onSuccess: (b, v) => { refresh(b); toast.success(v.kind === 'logo' ? tx('account:logoUpdated') : tx('account:faviconUpdated')) },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const remove = useMutation({
    mutationFn: async (kind: 'logo' | 'favicon') => (await api.delete(`/settings/branding/${kind}`)).data,
    onSuccess: (b) => { refresh(b); toast.success(tx('account:resetDone')) },
  })
  const dirty = color !== null && color.toLowerCase() !== (data?.primary_color ?? DEFAULT_PRIMARY)

  const ImageRow = ({ kind, label, hint }: { kind: 'logo' | 'favicon'; label: string; hint: string }) => {
    const ref = useRef<HTMLInputElement>(null)
    const url = kind === 'logo' ? data?.logo_url : data?.favicon_url
    return (
      <Row label={label} hint={hint}>
        <div className="flex flex-wrap items-center gap-4">
          <div className={cn('flex shrink-0 items-center justify-center rounded-xl border bg-gray-50', kind === 'logo' ? 'h-16 w-16' : 'h-12 w-12')}>
            {url ? <img loading="lazy" decoding="async" src={url} alt="" className="max-h-[80%] max-w-[80%] object-contain" /> : kind === 'logo' ? <BrandLogo className="h-10 w-10" /> : <img loading="lazy" decoding="async" src="/favicon.svg" alt="" className="h-6 w-6" />}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" loading={upload.isPending} onClick={() => ref.current?.click()}><Upload className="h-4 w-4" />{tx('common:upload')}</Button>
            {url && <Button type="button" variant="ghost" size="sm" onClick={() => remove.mutate(kind)}>{tx('account:useDefault')}</Button>}
          </div>
          <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,image/x-icon,.ico" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) upload.mutate({ kind, file: f }); e.target.value = '' }} />
        </div>
      </Row>
    )
  }

  return (
    <Card className="settings-panel">
      <CardHeader className="pb-2"><CardTitle className="text-base">{tx('account:workspaceBrand')}</CardTitle>
        <p className="text-sm text-gray-500">{tx('account:appliesToEveryoneInThisWorkspace')}</p></CardHeader>
      <CardContent className="divide-y">
        <Row label={tx('account:primaryColour')} hint={tx('account:buttonsLinksHighlightsAndTheActive')}>
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={tx('account:presetColours')}>
              {PRESETS.map((hex) => (
                <button key={hex} type="button" role="radio" aria-checked={current.toLowerCase() === hex} aria-label={hex} onClick={() => pick(hex)}
                  className={cn('press h-8 w-8 rounded-full ring-offset-2 ring-offset-white transition', current.toLowerCase() === hex ? 'ring-2 ring-gray-900' : 'hover:scale-110')}
                  style={{ background: hex }} />
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="relative h-10 w-10 shrink-0 cursor-pointer overflow-hidden rounded-lg border shadow-soft" style={{ background: valid ? current : '#fff' }} title={tx('account:pickAnyColour')}>
                <input type="color" value={valid ? current : DEFAULT_PRIMARY} onChange={(e) => pick(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" aria-label={tx('account:customColour')} />
              </label>
              <Input className="w-32 font-mono uppercase" value={current} maxLength={7} onChange={(e) => { const v = e.target.value.startsWith('#') ? e.target.value : `#${e.target.value}`; setColor(v); preview(v) }} />
              <Button type="button" size="sm" disabled={!dirty || !valid || saveColor.isPending} loading={saveColor.isPending} onClick={() => saveColor.mutate(current)}>{tx('account:saveColour')}</Button>
              {dirty && <Button type="button" variant="ghost" size="sm" onClick={() => { setColor(null); preview(data?.primary_color ?? DEFAULT_PRIMARY) }}>{tx('common:cancel')}</Button>}
              {!dirty && (data?.primary_color ?? DEFAULT_PRIMARY) !== DEFAULT_PRIMARY && <Button type="button" variant="ghost" size="sm" onClick={() => { pick(DEFAULT_PRIMARY); saveColor.mutate(DEFAULT_PRIMARY) }}>{tx('account:resetToDefault')}</Button>}
            </div>
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed p-3">
              <span className="text-xs text-gray-500">{tx('common:preview')}</span>
              <Button size="sm" type="button">{tx('account:primary')}</Button>
              <Button size="sm" type="button" variant="soft">{tx('account:soft')}</Button>
              <span className="text-sm font-medium text-primary">{tx('account:linkText')}</span>
              <span className="rounded-lg bg-primary/10 px-2.5 py-1 text-sm font-medium text-primary">{tx('account:activeItem')}</span>
            </div>
          </div>
        </Row>
        <ImageRow kind="logo" label={tx('account:logo')} hint={tx('account:squareWorksBestPNGSVGJPEG')} />
        <ImageRow kind="favicon" label={tx('account:favicon')} hint={tx('account:theSmallIconInBrowserTabs')} />
      </CardContent>
    </Card>
  )
}
