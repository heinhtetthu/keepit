import { tx } from '@/i18n'
import { ReactNode, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { errorMessage } from '@workspace/core'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import Modal from '@/components/ui/modal'
import { Notice } from '@/components/settings/kit'

export interface Proof { password: string; code: string }

/** Asks for the password (and the authenticator code, when the person has one) before something sensitive. */
export default function ConfirmItsYou({ children, action, onConfirm, onClose }: {
  children: ReactNode; action: string; onConfirm: (proof: Proof) => Promise<unknown>; onClose: () => void
}) {
  const { data: mfa } = useQuery<{ enabled: boolean }>({ queryKey: ['step-up-mfa'], queryFn: async () => (await api.get('/security/mfa')).data, gcTime: 0 })
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const ready = password.length > 0 && !!mfa && (!mfa.enabled || code.trim().length > 0)
  const go = async () => {
    setBusy(true); setError(null)
    try { await onConfirm({ password, code: code.trim() }); onClose() }
    catch (e) { setError(errorMessage(e)); setBusy(false) }
  }
  return (
    <Modal title={tx('settings:confirmItsYou')} onClose={onClose} size="sm"
      footer={<><Button variant="ghost" onClick={onClose}>{tx('common:cancel')}</Button>
        <Button disabled={!ready} loading={busy} onClick={go}>{action}</Button></>}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (ready && !busy) go() }}>
        <div className="text-sm text-gray-600">{children}</div>
        {error && <Notice>{error}</Notice>}
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-gray-900">{tx('settings:yourPassword')}</span>
          <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" autoFocus />
        </label>
        {mfa?.enabled && (
          <label className="block space-y-1 text-sm">
            <span className="font-medium text-gray-900">{tx('settings:authenticatorCode')}</span>
            <Input value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" inputMode="numeric" />
          </label>
        )}
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}
