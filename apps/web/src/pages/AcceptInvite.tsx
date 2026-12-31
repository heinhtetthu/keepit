import Rich from '@/i18n/Rich'
import { tx } from '@/i18n'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Building2 } from 'lucide-react'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import AuthLayout, { AuthHeading } from '@/components/AuthLayout'
import { enterSession } from '@/lib/workspaces'
import { keepLanguage } from '@/store/language'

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
    if (!token) { setLoadError(tx('account:thisLinkIsMissingItsToken')); return }
    api.get(`/auth/invitations/${encodeURIComponent(token)}`)
      .then((r) => setInvite(r.data))
      .catch((err) => setLoadError(err?.response?.data?.error?.message || tx('account:thisInvitationLinkIsInvalidOr')))
  }, [token])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (!invite?.existing_account && password !== confirm) return setError(tx('account:passwordsDoNotMatch'))
    setBusy(true)
    try {
      const r = await api.post('/auth/invitations/accept', { token, password, otp: otp || undefined })
      if (!invite?.existing_account) keepLanguage()
      await enterSession(r.data.access_token)
    } catch (err: any) {
      setError(err?.response?.data?.error?.message || tx('account:couldNotAcceptTheInvitation'))
      setBusy(false)
    }
  }

  return (
    <AuthLayout>
      <div>
        <AuthHeading title={tx('account:acceptYourInvitation')}
          subtitle={invite ? <><Rich k="account:joinWorkspaceNameAsEmail" v={{ workspace_name: invite.workspace_name, email: invite.email }} c={{ s: <span className="font-medium text-gray-900" /> }} /></> : undefined} />
      </div>
      <div>
        {loadError ? (
          <div className="space-y-3">
            <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{loadError}</p>
            <p className="text-sm"><Link className="text-primary hover:underline" to="/login">{tx('account:goToSignIn')}</Link></p>
          </div>
        ) : !invite ? <p className="text-sm text-gray-500">{tx('common:loading')}</p> : (
          <form className="space-y-4" onSubmit={submit}>
            {error && <p className="animate-pop-in rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
            {invite.existing_account ? (<>
              <p className="flex items-start gap-2 rounded-lg bg-primary-soft p-3 text-sm text-gray-700">
                <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                {tx('account:youAlreadyUseKeepitWithThis', { workspace_name: invite.workspace_name })}
              </p>
              <label className="block space-y-2"><span className="block text-sm font-medium text-gray-800">{tx('account:yourKeepitPassword')}</span>
                <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required autoFocus />
              </label>
              {invite.mfa && (
                <label className="block space-y-2"><span className="block text-sm font-medium text-gray-800">{tx('account:authenticatorOrRecoveryCode')}</span>
                  <Input value={otp} onChange={(e) => setOtp(e.target.value)} autoComplete="one-time-code" required />
                </label>
              )}
              <Button className="w-full" disabled={busy}>{busy ? tx('account:joining') : tx('account:joinWorkspaceName', { workspace_name: invite.workspace_name })}</Button>
              <p className="text-center text-xs text-gray-500"><Rich k="account:forgotItResetYourPasswordFrom" c={{ a: <Link className="text-primary hover:underline" to="/login" /> }} /></p>
            </>) : (<>
              <p className="text-sm text-gray-600">{tx('account:chooseAPasswordYouWillSign', { email: invite.email })}</p>
              <label className="block space-y-2"><span className="block text-sm font-medium text-gray-800">{tx('account:password')}</span>
                <Input type="password" autoComplete="new-password" placeholder={tx('account:n10OrMoreCharacters')} minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} required autoFocus /></label>
              <label className="block space-y-2"><span className="block text-sm font-medium text-gray-800">{tx('account:repeatPassword')}</span>
                <Input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required /></label>
              <Button className="w-full" disabled={busy}>{busy ? tx('account:joining') : tx('account:joinWorkspace')}</Button>
            </>)}
          </form>
        )}
      </div>
    </AuthLayout>
  )
}
