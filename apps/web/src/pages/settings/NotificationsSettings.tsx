import { tx } from '@/i18n'
import { Link } from 'react-router-dom'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Row } from '@/components/settings/kit'
import { useAuthStore } from '@/store/auth'
import AssetDigest from './AssetDigest'
import { useAppSettings } from './useAppSettings'

/** Settings > Notifications: Telegram delivery status and the daily asset digest. */
export default function NotificationsSettings() {
  const { data: settings } = useAppSettings()
  const canEdit = useAuthStore((s) => s.hasPermission('settings.edit'))
  const hasPermission = useAuthStore((s) => s.hasPermission)
  return (
    <>
      <Card className="settings-panel"><CardContent className="pt-5">
        <Row label={tx('settings:telegramDelivery')} hint={tx('settings:remindersAndTheAssetDigestAre')}>
          <div className="flex flex-wrap items-center gap-3">
            <Badge variant={settings?.telegram_configured ? 'success' : 'warning'}>{settings?.telegram_configured ? tx('settings:configured') : tx('settings:notConfigured')}</Badge>
            {hasPermission('notification.view') && <Link to="/notifications" className="text-sm text-primary hover:underline">{tx('settings:manageBotsRecipients')}</Link>}
          </div>
          {!settings?.telegram_configured && <p className="mt-2 text-xs text-gray-500">{tx('settings:addATelegramBotUnderNotifications')}</p>}
        </Row>
      </CardContent></Card>
      {canEdit && <AssetDigest />}
    </>
  )
}
