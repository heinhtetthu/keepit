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
  const save = useMutation({ mutationFn: (p: { username?: string; name?: string }) => api.put('/users/me/profile', p), onSuccess: async () => { setMsg({ ok: true, text: 'Profile updated.' }); await refreshMe() }, onError: (e) => fail(e, 'Failed to update profile') })
  const upload = useMutation({
    mutationFn: (file: File) => { const fd = new FormData(); fd.append('file', file); return api.put('/users/me/avatar', fd) },
    onSuccess: async () => { setMsg({ ok: true, text: 'Photo updated.' }); queryClient.invalidateQueries({ queryKey: ['me-avatar'] }); await refreshMe() }, onError: (e) => fail(e, 'Failed to upload photo'),
  })
  const remove = useMutation({ mutationFn: () => api.delete('/users/me/avatar'), onSuccess: async () => { setMsg({ ok: true, text: 'Photo removed.' }); queryClient.invalidateQueries({ queryKey: ['me-avatar'] }); await refreshMe() }, onError: (e) => fail(e, 'Failed to remove photo') })
  return (
    <Card className="settings-panel"><CardContent className="pt-5">
      <form className="divide-y" onSubmit={(e) => {
        e.preventDefault()
        const p: { username?: string; name?: string } = {}
        if (form.username !== (me?.username || '')) p.username = form.username.trim().toLowerCase()
        if (form.name !== (me?.name || '')) p.name = form.name.trim()
        if (!Object.keys(p).length) return setMsg({ ok: false, text: 'Nothing to update' })
        save.mutate(p)
      }}>
        {msg && <div className="pb-4"><Notice ok={msg.ok}>{msg.text}</Notice></div>}
        <Row label="Photo" hint="PNG, JPEG or WebP, up to 512 KB.">
          <div className="flex items-center gap-4">
            {avatar.data ? <img loading="lazy" decoding="async" src={avatar.data} alt="" className="h-16 w-16 rounded-full border object-cover" />
              : <div className="flex h-16 w-16 items-center justify-center rounded-full bg-brand-gradient text-xl font-semibold text-primary-foreground">{(me?.name || '?').charAt(0).toUpperCase()}</div>}
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}><Camera className="h-4 w-4" />Change</Button>
              {me?.has_avatar && <Button type="button" variant="ghost" size="sm" loading={remove.isPending} onClick={() => remove.mutate()}>Remove</Button>}
            </div>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload.mutate(f); e.target.value = '' }} />
          </div>
        </Row>
        <Row label="Display name"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></Row>
        <Row label="Username" hint="A short name shown in your workspace’s user list. You always sign in with your email.">
          <Input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} pattern="[a-zA-Z0-9._-]+" spellCheck={false} required />
        </Row>
        <Row label="Email" hint="Ask an administrator to change your sign-in email."><Input value={me?.email ?? ''} disabled /></Row>
        <div className="flex justify-end pt-4"><Button type="submit" loading={save.isPending}>{save.isPending ? 'Saving…' : 'Save profile'}</Button></div>
      </form>
    </CardContent></Card>
  )
}

export function SecuritySettings() {
  const [f, setF] = useState({ current_password: '', new_password: '', confirm: '' })
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const change = useMutation({
    mutationFn: (p: { current_password: string; new_password: string }) => api.put('/users/me/password', p),
    onSuccess: () => { setMsg({ ok: true, text: 'Password updated.' }); setF({ current_password: '', new_password: '', confirm: '' }) },
    onError: (err: any) => setMsg({ ok: false, text: err.response?.data?.error?.message || 'Failed to change password' }),
  })
  return (
    <>
      <Card className="settings-panel">
        <CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 text-base"><KeyRound className="h-4 w-4 text-primary" />Password</CardTitle></CardHeader>
        <CardContent>
          <form className="grid gap-3 xl:grid-cols-3" onSubmit={(e) => {
            e.preventDefault()
            if (f.new_password !== f.confirm) return setMsg({ ok: false, text: 'New passwords do not match' })
            change.mutate({ current_password: f.current_password, new_password: f.new_password })
          }}>
            {msg && <div className="xl:col-span-3"><Notice ok={msg.ok}>{msg.text}</Notice></div>}
            <Input type="password" autoComplete="current-password" placeholder="Current password" value={f.current_password} onChange={(e) => setF({ ...f, current_password: e.target.value })} required />
            <Input type="password" autoComplete="new-password" placeholder="New password" minLength={8} value={f.new_password} onChange={(e) => setF({ ...f, new_password: e.target.value })} required />
            <Input type="password" autoComplete="new-password" placeholder="Repeat new password" minLength={8} value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} required />
            <div className="flex justify-end xl:col-span-3"><Button type="submit" loading={change.isPending}>{change.isPending ? 'Updating…' : 'Update password'}</Button></div>
          </form>
        </CardContent>
      </Card>
      <MfaSettings />
      <div className="grid gap-4 xl:grid-cols-2"><PasskeysCard /><TokensCard /></div>
    </>
  )
}
