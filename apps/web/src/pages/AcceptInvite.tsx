import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Building2 } from 'lucide-react'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { CardContent, CardHeader } from '@/components/ui/card'
import AuthLayout, { AuthHeading } from '@/components/AuthLayout'
import { enterSession } from '@/lib/workspaces'

interface Invitation { email: string; name: string; workspace_name: string; existing_account: boolean; mfa: boolean }

/** /accept-invite: new people choose a password; people who already use Keepit confirm theirs. Both land signed in. */
export default function AcceptInvite() {
  const [sp] = useSearchParams()
  const token = sp.get('token') ?? ''
  const [invite, setInvite] = useState<Invitation | null>(null)
  const [loadError, setLoadError] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [otp, setOtp] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!token) { setLoadError('This link is missing its token. Open the link from the email again.'); return }
    api.get(`/auth/invitations/${encodeURIComponent(token)}`)
      .then((r) => setInvite(r.data))
      .catch((err) => setLoadError(err?.response?.data?.error?.message || 'This invitation link is invalid or has expired.'))
  }, [token])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (!invite?.existing_account && password !== confirm) return setError('Passwords do not match')
    setBusy(true)
    try {
      const r = await api.post('/auth/invitations/accept', { token, password, otp: otp || undefined })
      await enterSession(r.data.access_token)
    } catch (err: any) {
      setError(err?.response?.data?.error?.message || 'Could not accept the invitation')
      setBusy(false)
    }
  }

  return (
    <AuthLayout>
      <CardHeader>
        <AuthHeading title="Accept your invitation"
          subtitle={invite ? <>Join <span className="font-medium text-gray-900">{invite.workspace_name}</span> as {invite.email}</> : undefined} />
      </CardHeader>
      <CardContent>
        {loadError ? (
          <div className="space-y-3">
            <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{loadError}</p>
            <p className="text-sm"><Link className="text-primary hover:underline" to="/login">Go to sign in</Link></p>
          </div>
        ) : !invite ? <p className="text-sm text-gray-500">Loading…</p> : (
          <form className="space-y-4" onSubmit={submit}>
            {error && <p className="animate-pop-in rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
            {invite.existing_account ? (<>
              <p className="flex items-start gap-2 rounded-lg bg-primary-soft p-3 text-sm text-gray-700">
                <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                You already use Keepit with this email. Confirm your password to add {invite.workspace_name} to your workspaces; you can switch between them from your account menu.
              </p>
              <label className="block space-y-2"><span className="block text-sm font-medium text-gray-800">Your Keepit password</span>
                <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required autoFocus />
              </label>
              {invite.mfa && (
                <label className="block space-y-2"><span className="block text-sm font-medium text-gray-800">Authenticator or recovery code</span>
                  <Input value={otp} onChange={(e) => setOtp(e.target.value)} autoComplete="one-time-code" required />
                </label>
              )}
              <Button className="w-full" disabled={busy}>{busy ? 'Joining…' : `Join ${invite.workspace_name}`}</Button>
              <p className="text-center text-xs text-gray-500">Forgot it? <Link className="text-primary hover:underline" to="/login">Reset your password</Link> from the sign-in page, then open this link again.</p>
            </>) : (<>
              <p className="text-sm text-gray-600">Choose a password. You will sign in with {invite.email}.</p>
              <label className="block space-y-2"><span className="block text-sm font-medium text-gray-800">Password</span>
                <Input type="password" autoComplete="new-password" placeholder="10 or more characters" minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} required autoFocus /></label>
              <label className="block space-y-2"><span className="block text-sm font-medium text-gray-800">Repeat password</span>
                <Input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required /></label>
              <Button className="w-full" disabled={busy}>{busy ? 'Joining…' : 'Join workspace'}</Button>
            </>)}
          </form>
        )}
      </CardContent>
    </AuthLayout>
  )
}
