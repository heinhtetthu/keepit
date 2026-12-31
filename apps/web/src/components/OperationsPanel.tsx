import { tx, said, shown, locale } from '@/i18n'
import { writeDateTime } from '@workspace/core'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, ChevronDown, FileCheck2, HardDrive, Lock, RotateCcw, Server, ShieldCheck } from 'lucide-react'
import { ago } from '@/components/SystemChecks'
import { cn } from '@/lib/utils'
import api from '@/lib/api'
import { useAuthStore } from '../store/auth'

export function NotificationHealth() {
  const user = useAuthStore(s => s.user)
  const { data, error } = useQuery({ queryKey: ['notification-health', user?.id], queryFn: async () => (await api.get('/operations/notifications')).data, refetchInterval: 30000 })
  return <section className="rounded-lg border bg-white p-4 space-y-3"><h2 className="font-semibold">{tx('settings:reminderDeliveryHealth')}</h2>{error && <p role="alert" className="text-red-700 text-sm">{tx('settings:couldNotLoadWorkerHealth')}</p>}{data && <>
    <div className="flex flex-wrap gap-3 text-sm">{Object.entries(data.workers).map(([kind, info]: [string, any]) => <span key={kind} className={`rounded px-3 py-2 ${info.healthy ? 'bg-green-50 text-green-800' : 'bg-amber-50 text-amber-900'}`}>{kind === 'schedule' ? tx('settings:scheduler') : kind === 'reports' ? tx('settings:reportWorker') : tx('settings:telegramDispatcher')}: {info.healthy ? tx('settings:healthy') : tx('common:needsAttention')}<span className="block text-xs">{tx('settings:lastSuccess', { time: info.last_success ? writeDateTime(new Date(info.last_success)) : tx('common:notRecorded') })}</span></span>)}</div>
    <dl className="flex flex-wrap gap-4 text-sm">{['pending', 'processing', 'retry', 'failed', 'sent', 'cancelled'].map(status => <div key={status}><dt className="text-gray-500 capitalize">{shown(status)}</dt><dd className="font-semibold">{data.counts[status] || 0}</dd></div>)}<div><dt className="text-gray-500">{tx('settings:oldestDueJob')}</dt><dd className="font-semibold">{tx('settings:oldestDueAgeSecondsMin', { oldest_due_age_seconds: Math.floor(data.oldest_due_age_seconds / 60) })}</dd></div></dl>
    {data.attention.map((message: string) => <p key={message} role="status" className="rounded bg-amber-50 p-2 text-sm text-amber-900">{said(message)}</p>)}
    <p className="text-xs text-gray-500">{said(data.scope)} {said(data.semantics)}</p>
  </>}</section>
}

type Tone = 'ok' | 'warn' | 'fail'
const TONE: Record<Tone, string> = { ok: 'border-green-200 bg-green-50/50 text-green-700', warn: 'border-amber-200 bg-amber-50/50 text-amber-700', fail: 'border-red-200 bg-red-50/50 text-red-700' }

function hoursSince(iso?: string | null) {
  return iso ? (Date.now() - new Date(iso).getTime()) / 3_600_000 : null
}

function Tile({ icon: Icon, label, value, sub, tone }: { icon: typeof Lock; label: string; value: string; sub?: string; tone: Tone }) {
  return (
    <div className={cn('rounded-lg border p-3', TONE[tone])}>
      <span className="flex items-center gap-1.5 text-xs font-medium"><Icon className="h-3.5 w-3.5" />{label}</span>
      <span className="mt-1 block text-sm font-semibold text-gray-900">{value}</span>
      {sub && <span className="block text-[11px] text-gray-500">{sub}</span>}
    </div>
  )
}

/** Security and recovery: environment, encryption, backups, restore test, warnings and audit-trail integrity. */
export function SecurityHealth() {
  const user = useAuthStore(s => s.user)
  const { data: integrity } = useQuery({ queryKey: ['audit-integrity', user?.id], queryFn: async () => (await api.get('/security/audit-integrity')).data, enabled: !!user?.is_superuser, refetchInterval: 60000 })
  const { data, error } = useQuery({ queryKey: ['security-health', user?.id], queryFn: async () => (await api.get('/operations/security')).data, enabled: !!user?.is_superuser, refetchInterval: 60000 })
  const [showWarnings, setShowWarnings] = useState(true)
  if (!user?.is_superuser) return null
  const backupH = hoursSince(data?.backup?.last_success)
  const restoreH = hoursSince(data?.backup?.last_restore_verified)
  const invalid: number = integrity?.invalid_ids?.length ?? 0
  const unsigned: number = integrity?.unsigned_historical ?? 0
  const checked: number = integrity?.checked ?? 0
  const signed = Math.max(0, checked - unsigned - invalid)
  const pct = (n: number) => (checked ? `${(n / checked) * 100}%` : '0%')
  return (
    <section className="space-y-3 rounded-xl border bg-white p-4 shadow-soft">
      <header className="flex items-center gap-2">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary-soft text-primary"><ShieldCheck className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-gray-900">{tx('settings:securityAndRecovery')}</h2>
          <p className="text-xs text-gray-500">{tx('settings:canThisInstallationBeTrustedAnd')}</p>
        </div>
      </header>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{tx('settings:couldNotLoadSecurityHealth')}</p>}
      {data && <>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <Tile icon={Server} label={tx('settings:environment')} value={data.environment === 'production' ? tx('settings:production') : data.environment} tone={data.environment === 'production' ? 'ok' : 'warn'}
            sub={data.admin_mfa_enforced ? tx('settings:admin2FAEnforced') : tx('settings:admin2FAOptional')} />
          <Tile icon={Lock} label={tx('settings:dataEncryption')} value={data.data_encryption_configured ? tx('settings:configured') : tx('settings:missing')} tone={data.data_encryption_configured ? 'ok' : 'fail'}
            sub={tx('settings:secretFieldsAndTokens')} />
          <Tile icon={HardDrive} label={tx('settings:lastEncryptedBackup')} value={ago(data.backup.last_success)} tone={backupH === null || data.backup.error ? 'fail' : backupH < 26 ? 'ok' : backupH < 50 ? 'warn' : 'fail'}
            sub={data.backup.last_success ? writeDateTime(new Date(data.backup.last_success)) : tx('common:notRecorded')} />
          <Tile icon={RotateCcw} label={tx('settings:lastVerifiedRestore')} value={ago(data.backup.last_restore_verified)} tone={restoreH === null ? 'fail' : restoreH < 168 ? 'ok' : 'warn'}
            sub={data.backup.last_restore_verified ? writeDateTime(new Date(data.backup.last_restore_verified)) : tx('common:notRecorded')} />
        </div>
        {data.warnings.length > 0 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50/50">
            <button className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-medium text-amber-900" onClick={() => setShowWarnings(v => !v)} aria-expanded={showWarnings}>
              <AlertTriangle className="h-4 w-4" />{tx('settings:countThingsToFix', { count: data.warnings.length })}
              <ChevronDown className={cn('ml-auto h-4 w-4 transition-transform', showWarnings && 'rotate-180')} />
            </button>
            {showWarnings && <ul className="animate-page-in space-y-1.5 border-t border-amber-200 px-3 py-2.5">
              {data.warnings.map((message: string) => <li key={message} className="flex gap-2 text-xs leading-relaxed text-amber-900"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />{said(message)}</li>)}
            </ul>}
          </div>
        )}
        {data.warnings.length === 0 && <p className="flex items-center gap-2 rounded-lg bg-green-50 p-2.5 text-sm text-green-800"><CheckCircle2 className="h-4 w-4" />{tx('settings:noSecurityWarnings')}</p>}
      </>}
      {integrity && (
        <div className="rounded-lg border p-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <FileCheck2 className="h-4 w-4 text-primary" /><span className="font-medium text-gray-900">{tx('settings:auditTrailIntegrity')}</span>
            <span className={cn('ml-auto rounded-full px-2 py-0.5 text-[11px] font-medium', invalid ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700')}>
              {invalid ? tx('settings:countChangedEntries', { count: invalid }) : tx('settings:noTamperingFound', { count: invalid })}
            </span>
          </div>
          <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-gray-100" aria-hidden>
            <div className="bg-green-500" style={{ width: pct(signed) }} />
            <div className="bg-gray-300" style={{ width: pct(unsigned) }} />
            <div className="bg-red-500" style={{ width: pct(invalid) }} />
          </div>
          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-gray-500">
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-green-500" />{tx('settings:signedSignedAndIntact', { signed: signed.toLocaleString(locale()) })}</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-gray-300" />{tx('settings:unsignedOlderUnsigned', { unsigned: unsigned.toLocaleString(locale()) })}</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-red-500" />{tx('settings:invalidChanged', { invalid: invalid.toLocaleString(locale()) })}</span>
          </div>
          {invalid > 0 && <p role="alert" className="mt-2 text-xs text-red-700">{tx('settings:investigateAuditEntriesInvalidIds', { invalid_ids: integrity.invalid_ids.join(', ') })}</p>}
          <p className="mt-1.5 text-[11px] text-gray-400">{said(integrity.scope)}</p>
        </div>
      )}
      <p className="text-[11px] leading-relaxed text-gray-400">{tx('settings:localEncryptedBackupsNeedTheSeparate')}</p>
    </section>
  )
}
