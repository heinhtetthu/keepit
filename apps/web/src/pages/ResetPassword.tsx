import { tx, said } from '@/i18n'
import { useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CheckCircle2 } from 'lucide-react'
import api from '@/lib/api'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import AuthLayout, { AuthHeading } from '@/components/AuthLayout'

/** Choose a new password after "Forgot password?". It applies in every workspace the email belongs to. */
export default function ResetPassword() {
  const [sp] = useSearchParams()
  const token = sp.get('token') ?? ''
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [state, setState] = useState<{ ok?: string; error?: string }>({})
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)  // blocks a second click before React has disabled the button

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (sending.current) return
    if (password !== confirm) return setState({ error: tx('account:passwordsDoNotMatch') })
    sending.current = true
    setBusy(true)
    setState({})
    try { setState({ ok: said((await api.post('/auth/password-reset/confirm', { token, password })).data.message) }) }
    catch (err: any) { setState({ error: err.response?.data?.error?.message || tx('account:couldNotReachKeepitCheckYour') }) }
    finally { sending.current = false; setBusy(false) }
  }

  return (
    <AuthLayout>
      <div><AuthHeading title={state.ok ? tx('account:passwordUpdated') : tx('account:chooseANewPassword')} subtitle={state.ok ? undefined : tx('account:itWorksInEveryWorkspaceYou')} /></div>
      <div>
        {state.ok ? (
          <div className="space-y-4">
            <p role="status" className="flex items-start gap-2 rounded-lg bg-green-50 p-3 text-sm text-green-700"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />{state.ok}</p>
            <Link to="/login" className={buttonVariants({ className: 'w-full' })}>{tx('account:signIn')}</Link>
          </div>
        ) : (
          <form className="space-y-3" onSubmit={submit}>
            {!token && <p className="text-sm text-red-600">{tx('account:thisLinkIsMissingItsToken2')}</p>}
            {state.error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{state.error} <Link className="font-medium underline" to="/login">{tx('account:goToSignIn')}</Link></p>}
            <Input type="password" autoComplete="new-password" aria-label={tx('account:newPassword')} placeholder={tx('account:newPassword10Characters')} minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} required />
            <Input type="password" autoComplete="new-password" aria-label={tx('account:repeatNewPassword')} placeholder={tx('account:repeatNewPassword')} value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
            <Button className="w-full" disabled={!token || busy} loading={busy}>{busy ? tx('common:saving') : tx('account:savePassword')}</Button>
          </form>
        )}
      </div>
    </AuthLayout>
  )
}
