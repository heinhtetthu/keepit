import { tx } from '@/i18n'
import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Camera, KeyRound } from 'lucide-react'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Notice, Row } from '@/components/settings/kit'
import MfaSettings from '@/components/MfaSettings'
import { PasskeysCard, TokensCard } from '@/components/AccountExtras'
import { useAuthStore } from '@/store/auth'

/* Settings > Profile and Password & security (your own account). */

export function ProfileSettings() {
  const queryClient = useQueryClient()
  const { user: me, setUser } = useAuthStore()
  const [form, setForm] = useState(() => ({ username: me?.username || '', name: me?.name || '' }))
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const refreshMe = async () => setUser((await api.get('/auth/me')).data)
  const fail = (err: any, fallback: string) => setMsg({ ok: false, text: err.response?.data?.error?.message || fallback })
  const avatar = useQuery({ queryKey: ['me-avatar'], queryFn: async () => URL.createObjectURL((await api.get('/users/me/avatar', { responseType: 'blob' })).data), enabled: !!me?.has_avatar, retry: false })
  const save = useMutation({ mutationFn: (p: { username?: string; name?: string }) => api.put('/users/me/profile', p), onSuccess: async () => { setMsg({ ok: true, text: tx('account:profileUpdated') }); await refreshMe() }, onError: (e) => fail(e, tx('account:failedToUpdateProfile')) })
  const upload = useMutation({
    mutationFn: (file: File) => { const fd = new FormData(); fd.append('file', file); return api.put('/users/me/avatar', fd) },
    onSuccess: async () => { setMsg({ ok: true, text: tx('account:photoUpdated') }); queryClient.invalidateQueries({ queryKey: ['me-avatar'] }); await refreshMe() }, onError: (e) => fail(e, tx('account:failedToUploadPhoto')),
  })
  const remove = useMutation({ mutationFn: () => api.delete('/users/me/avatar'), onSuccess: async () => { setMsg({ ok: true, text: tx('account:photoRemoved') }); queryClient.invalidateQueries({ queryKey: ['me-avatar'] }); await refreshMe() }, onError: (e) => fail(e, tx('account:failedToRemovePhoto')) })
  return (
    <Card className="settings-panel"><CardContent className="pt-5">
      <form className="divide-y" onSubmit={(e) => {
        e.preventDefault()
        const p: { username?: string; name?: string } = {}
        if (form.username !== (me?.username || '')) p.username = form.username.trim().toLowerCase()
        if (form.name !== (me?.name || '')) p.name = form.name.trim()
        if (!Object.keys(p).length) return setMsg({ ok: false, text: tx('account:nothingToUpdate') })
        save.mutate(p)
      }}>
        {msg && <div className="pb-4"><Notice ok={msg.ok}>{msg.text}</Notice></div>}
        <Row label={tx('account:photo')} hint={tx('account:pngJPEGOrWebPUpTo')}>
          <div className="flex items-center gap-4">
            {avatar.data ? <img loading="lazy" decoding="async" src={avatar.data} alt="" className="h-16 w-16 rounded-full border object-cover" />
              : <div className="flex h-16 w-16 items-center justify-center rounded-full bg-brand-gradient text-xl font-semibold text-primary-foreground">{(me?.name || '?').charAt(0).toUpperCase()}</div>}
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}><Camera className="h-4 w-4" />{tx('common:change')}</Button>
              {me?.has_avatar && <Button type="button" variant="ghost" size="sm" loading={remove.isPending} onClick={() => remove.mutate()}>{tx('common:remove')}</Button>}
            </div>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload.mutate(f); e.target.value = '' }} />
          </div>
        </Row>
        <Row label={tx('common:displayName')}><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></Row>
        <Row label={tx('common:username')} hint={tx('account:aShortNameShownInYour')}>
          <Input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} pattern="[a-zA-Z0-9._-]+" spellCheck={false} required />
        </Row>
        <Row label={tx('common:email')} hint={tx('account:askAnAdministratorToChangeYour')}><Input value={me?.email ?? ''} disabled /></Row>
        <div className="flex justify-end pt-4"><Button type="submit" loading={save.isPending}>{save.isPending ? tx('common:saving') : tx('account:saveProfile')}</Button></div>
      </form>
    </CardContent></Card>
  )
}

export function SecuritySettings() {
  const [f, setF] = useState({ current_password: '', new_password: '', confirm: '' })
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const change = useMutation({
    mutationFn: (p: { current_password: string; new_password: string }) => api.put('/users/me/password', p),
    onSuccess: () => { setMsg({ ok: true, text: tx('account:passwordUpdated2') }); setF({ current_password: '', new_password: '', confirm: '' }) },
    onError: (err: any) => setMsg({ ok: false, text: err.response?.data?.error?.message || tx('account:failedToChangePassword') }),
  })
  return (
    <>
      <Card className="settings-panel">
        <CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 text-base"><KeyRound className="h-4 w-4 text-primary" />{tx('account:password')}</CardTitle></CardHeader>
        <CardContent>
          <form className="grid gap-3 xl:grid-cols-3" onSubmit={(e) => {
            e.preventDefault()
            if (f.new_password !== f.confirm) return setMsg({ ok: false, text: tx('account:newPasswordsDoNotMatch') })
            change.mutate({ current_password: f.current_password, new_password: f.new_password })
          }}>
            {msg && <div className="xl:col-span-3"><Notice ok={msg.ok}>{msg.text}</Notice></div>}
            <Input type="password" autoComplete="current-password" placeholder={tx('common:currentPassword')} value={f.current_password} onChange={(e) => setF({ ...f, current_password: e.target.value })} required />
            <Input type="password" autoComplete="new-password" placeholder={tx('account:newPassword')} minLength={8} value={f.new_password} onChange={(e) => setF({ ...f, new_password: e.target.value })} required />
            <Input type="password" autoComplete="new-password" placeholder={tx('account:repeatNewPassword')} minLength={8} value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} required />
            <div className="flex justify-end xl:col-span-3"><Button type="submit" loading={change.isPending}>{change.isPending ? tx('account:updating') : tx('account:updatePassword')}</Button></div>
          </form>
        </CardContent>
      </Card>
      <MfaSettings />
      <div className="grid gap-4 xl:grid-cols-2"><PasskeysCard /><TokensCard /></div>
    </>
  )
}
