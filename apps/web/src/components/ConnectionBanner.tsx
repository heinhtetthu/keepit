import { useEffect, useState } from 'react'
import { WifiOff } from 'lucide-react'

/** Shows a strip while the browser is offline or the Keepit server cannot be reached. */
export default function ConnectionBanner() {
  const [offline, setOffline] = useState(typeof navigator !== 'undefined' && !navigator.onLine)
  const [serverDown, setServerDown] = useState(false)
  useEffect(() => {
    const on = () => setOffline(false)
    const off = () => setOffline(true)
    const down = () => setServerDown(true)
    const up = () => setServerDown(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    window.addEventListener('keepit:server-down', down)
    window.addEventListener('keepit:server-up', up)
    return () => {
      window.removeEventListener('online', on); window.removeEventListener('offline', off)
      window.removeEventListener('keepit:server-down', down); window.removeEventListener('keepit:server-up', up)
    }
  }, [])
  if (!offline && !serverDown) return null
  return (
    <div role="status" className="flex items-center justify-center gap-2 bg-amber-50 px-4 py-1.5 text-xs font-medium text-amber-800">
      <WifiOff className="h-3.5 w-3.5" />
      {offline ? 'You are offline. Changes will not be saved until the connection is back.' : 'Keepit cannot reach its server right now. Retrying automatically…'}
    </div>
  )
}
