import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Sparkles } from 'lucide-react'
import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'

/** Opens when the server answers 402 UPGRADE_REQUIRED (lib/api.ts), or from openUpgrade(). */
export default function UpgradeDialog() {
  const [message, setMessage] = useState<string | null>(null)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  useEffect(() => {
    const onUpgrade = (e: Event) => {
      setMessage((e as CustomEvent).detail?.message || 'This is part of Keepit Pro.')
      queryClient.invalidateQueries({ queryKey: ['workspace-plan'] })
    }
    window.addEventListener('keepit:upgrade', onUpgrade)
    return () => window.removeEventListener('keepit:upgrade', onUpgrade)
  }, [queryClient])
  if (message === null) return null
  return (
    <Modal
      title={<span className="inline-flex items-center gap-2"><Sparkles className="h-4 w-4 text-primary" />Upgrade to Keepit Pro</span>}
      onClose={() => setMessage(null)}
      size="sm"
      onTop
      footer={<>
        <Button variant="outline" onClick={() => setMessage(null)}>Not now</Button>
        <Button onClick={() => { setMessage(null); navigate('/settings/plan') }}>See plans</Button>
      </>}
    >
      <div className="space-y-3 text-sm text-gray-700">
        <p>{message}</p>
        <p className="text-gray-500">Pro is paid yearly and unlocks unlimited users, assets, records and documents, plus the AI assistant, API tokens, Sign in with Microsoft, your own branding, exports, Telegram reminders and email from your own domain.</p>
      </div>
    </Modal>
  )
}
