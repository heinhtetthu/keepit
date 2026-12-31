import Rich from '@/i18n/Rich'
import { tx } from '@/i18n'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Hash, Pencil, Wand2 } from 'lucide-react'
import { errorMessage, formatSerial, keys, useApi, useReference, useSerialSettings, type SerialSetting } from '@workspace/core'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import Modal from '@/components/ui/modal'
import { toast } from '@/components/ui/toaster'
import { Switch } from '@/components/DynamicTable'
import { Empty, Panel, StatusPill } from '@/components/settings/kit'
import { cn } from '@/lib/utils'

/** Parts people can click to insert into a format. */
const PARTS = [
  { token: '{TYPE}', label: tx('common:type'), help: tx('settings:assetTypeEGLAPTOP') },
  { token: '{YY}', label: tx('settings:year'), help: tx('settings:twoDigitYear') },
  { token: '{MM}', label: tx('settings:month'), help: tx('settings:n01To12') },
  { token: '{DD}', label: tx('settings:day'), help: tx('settings:n01To31') },
  { token: '{SEQ:4}', label: tx('settings:number'), help: tx('settings:runningNumber4Digits') },
]
const PRESETS = (type: string) => [
  `${type.slice(0, 3).toUpperCase() || 'AST'}-{YY}-{SEQ:4}`,
  '{TYPE}-{SEQ:5}',
  `${type.slice(0, 2).toUpperCase() || 'IT'}{YY}{MM}{SEQ:3}`,
]

/** Settings > Auto numbers: product numbers for gear without a printed serial. */
export default function AutoNumbers() {
  const { data: ref } = useReference()
  const { data: settings = [] } = useSerialSettings()
  const [editing, setEditing] = useState<string | null>(null)
  const types = (ref?.asset_type ?? []).map((t) => t.name)
  const byType = new Map(settings.map((s) => [s.asset_type, s]))
  const on = settings.filter((s) => s.enabled).length

  if (!types.length) return <Empty icon={Hash} title={tx('settings:noAssetTypesYet')}><Rich k="settings:addAssetTypesInListsFirst" c={{ a: <Link to="/settings/asset-lists" className="text-primary hover:underline" /> }} /></Empty>
  return (
    <>
      <Panel icon={Hash} title={tx('settings:autoNumbers')}
        description={tx('settings:forGearWithoutAPrintedSerial')}
        status={<StatusPill tone={on ? 'ok' : 'off'}>{on ? tx('settings:onForCountTypes', { count: on }) : tx('common:off', { count: on })}</StatusPill>}
        bodyClassName="px-0 pb-0">
        <table className="w-full text-sm">
          <thead className="border-y bg-gray-50 text-left text-xs text-gray-500">
            <tr><th className="px-5 py-2 font-medium">{tx('common:assetType')}</th><th className="px-3 py-2 font-medium">{tx('settings:nextNumber')}</th><th className="hidden px-3 py-2 font-medium sm:table-cell">{tx('settings:format')}</th><th className="px-5 py-2" /></tr>
          </thead>
          <tbody className="divide-y">
            {types.map((t) => {
              const s = byType.get(t)
              return (
                <tr key={t} className="hover:bg-gray-50/60">
                  <td className="px-5 py-2.5"><span className="font-medium text-gray-900">{t}</span></td>
                  <td className="px-3 py-2.5">
                    {s?.enabled ? <span className="font-mono text-gray-900">{s.preview}</span> : <span className="text-gray-400">{tx('common:off')}</span>}
                  </td>
                  <td className="hidden px-3 py-2.5 font-mono text-xs text-gray-500 sm:table-cell">{s?.format || ''}</td>
                  <td className="px-5 py-2.5 text-right">
                    <Button size="sm" variant="outline" onClick={() => setEditing(t)}>{s ? <><Pencil className="h-3.5 w-3.5 sm:mr-1.5" /><span className="max-sm:sr-only">{tx('common:edit')}</span></> : tx('settings:setUp')}</Button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </Panel>
      {editing && <AutoNumberDialog type={editing} current={byType.get(editing)} onClose={() => setEditing(null)} />}
    </>
  )
}

function AutoNumberDialog({ type, current, onClose }: { type: string; current?: SerialSetting; onClose: () => void }) {
  const core = useApi()
  const qc = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [f, setF] = useState({ enabled: current?.enabled ?? true, format: current?.format || PRESETS(type)[0], next_number: current?.next_number ?? 1 })
  const [busy, setBusy] = useState(false)
  const hasSeq = /\{SEQ(?::\d+)?\}/.test(f.format)
  const insert = (token: string) => {
    const el = input.current
    const at = el?.selectionStart ?? f.format.length
    const end = el?.selectionEnd ?? at
    const next = f.format.slice(0, at) + token + f.format.slice(end)
    setF({ ...f, format: next.slice(0, 40) })
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(at + token.length, at + token.length) })
  }
  const save = () => {
    setBusy(true)
    core.assets.saveSerialSetting(type, f)
      .then(() => { toast.success(f.enabled ? tx('settings:autoNumbersForTypeSaved', { type }) : tx('settings:autoNumbersForTypeTurnedOff', { type })); qc.invalidateQueries({ queryKey: keys.serials }); onClose() })
      .catch((e) => toast.error(errorMessage(e))).finally(() => setBusy(false))
  }
  return (
    <Modal title={tx('settings:autoNumbersForType', { type })} onClose={onClose} footer={<>
      <Button variant="outline" onClick={onClose}>{tx('common:cancel')}</Button>
      <Button disabled={busy || (f.enabled && (!f.format.trim() || !hasSeq))} onClick={save}>{busy ? tx('common:saving') : tx('common:save')}</Button>
    </>}>
      <div className="space-y-5">
        <label className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
          <span><span className="block text-sm font-medium text-gray-900">{tx('settings:generateNumbersForType', { type })}</span><span className="block text-xs text-gray-500"><Rich k="settings:addsAButton" c={{ w: <Wand2 className="inline h-3 w-3" /> }} /></span></span>
          <Switch checked={f.enabled} onChange={(v) => setF({ ...f, enabled: v })} label={tx('settings:autoNumbersForType', { type })} />
        </label>
        <div className={cn('space-y-5', !f.enabled && 'pointer-events-none opacity-50')}>
          <div className="space-y-2">
            <p className="text-xs font-medium text-gray-600">{tx('settings:startFromAPattern')}</p>
            <div className="flex flex-wrap gap-1.5">
              {PRESETS(type).map((p) => (
                <button key={p} type="button" onClick={() => setF({ ...f, format: p })}
                  className={cn('press rounded-lg border px-2.5 py-1.5 text-left', f.format === p ? 'border-primary bg-primary-soft' : 'hover:border-gray-300')}>
                  <span className="block font-mono text-sm text-gray-900">{formatSerial(p, 1, new Date(), type)}</span>
                  <span className="block font-mono text-[10px] text-gray-400">{p}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <p className="text-xs font-medium text-gray-600">{tx('settings:orBuildYourOwn')}</p>
            <Input ref={input} value={f.format} maxLength={40} className="font-mono" aria-label={tx('settings:numberFormat')} onChange={(e) => setF({ ...f, format: e.target.value })} />
            <div className="flex flex-wrap gap-1.5">
              {PARTS.map((p) => (
                <button key={p.token} type="button" title={p.help} onClick={() => insert(p.token)}
                  className="press rounded-full border bg-white px-2.5 py-1 text-xs text-gray-700 hover:border-primary hover:text-primary">+ {p.label}</button>
              ))}
            </div>
            <p className="text-[11px] text-gray-400">{tx('settings:typeAnyFixedTextLikeUPS')}</p>
            {!hasSeq && <p className="text-xs text-red-600">{tx('settings:addANumberPartSoEach')}</p>}
          </div>
          <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
            <label className="space-y-1">
              <span className="text-xs font-medium text-gray-600">{tx('settings:nextNumber')}</span>
              <Input type="number" min={1} value={f.next_number} onChange={(e) => setF({ ...f, next_number: Math.max(1, Number(e.target.value) || 1) })} />
            </label>
            <div className="space-y-1">
              <span className="text-xs font-medium text-gray-600">{tx('settings:theNextNumbersWillBe')}</span>
              <div className="flex flex-wrap gap-1.5">
                {[0, 1, 2].map((d) => <span key={d} className="rounded-md bg-gray-100 px-2 py-1.5 font-mono text-sm text-gray-900">{formatSerial(f.format, f.next_number + d, new Date(), type) || '-'}</span>)}
              </div>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  )
}
