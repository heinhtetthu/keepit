import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Check, Minus, Plus } from 'lucide-react'
import { money } from '@/lib/billing'
import { cn } from '@/lib/utils'
import { usePlans } from './hooks'
import { Checks, Reveal } from './kit'

function Slider({ label, value, max, step, onChange, unit }: { label: string; value: number; max: number; step: number; onChange: (n: number) => void; unit: string }) {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between text-sm"><span className="font-medium text-gray-700">{label}</span><span className="text-lg font-semibold tabular-nums text-gray-900">{value.toLocaleString()} <span className="text-sm font-normal text-gray-500">{unit}</span></span></span>
      <input type="range" min={1} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-2 w-full accent-[hsl(var(--primary))]" aria-label={label} />
    </label>
  )
}

export function Pricing() {
  const { data } = usePlans()
  const [people, setPeople] = useState(15)
  const [assets, setAssets] = useState(120)
  const [compare, setCompare] = useState(false)
  const limits = data?.free_limits
  const labelOf = (k: string, n: number) => { const l = data?.limit_labels[k] ?? k; return `${n.toLocaleString()} ${n === 1 ? l.replace(/s$/, '') : l}` }
  const fitsFree = !!limits && people <= (limits.users ?? 0) && assets <= (limits.assets ?? 0)
  const perPerson = data ? Math.round(data.pro.amount / 12 / Math.max(people, 1)) : 0
  const features = data ? Object.values(data.pro_features) : []

  return (
    <div className="mx-auto max-w-5xl">
      <Reveal className="rounded-3xl border bg-white p-6 shadow-soft sm:p-8">
        <div className="grid items-center gap-8 md:grid-cols-[1fr_auto]">
          <div className="space-y-5">
            <p className="text-sm font-semibold text-gray-900">Which plan fits you?</p>
            <Slider label="People who sign in" value={people} max={200} step={1} onChange={setPeople} unit="people" />
            <Slider label="Assets you track" value={assets} max={3000} step={10} onChange={setAssets} unit="assets" />
          </div>
          <div className={cn('rounded-2xl p-5 text-center md:w-64', fitsFree ? 'bg-gray-50' : 'bg-primary/10')}>
            <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">Best for you</p>
            <p className={cn('mt-1 text-3xl font-semibold', fitsFree ? 'text-gray-900' : 'text-primary')}>{fitsFree ? 'Free' : 'Pro'}</p>
            <p className="mt-2 text-xs leading-relaxed text-gray-600">
              {!data ? '…' : fitsFree ? 'You fit within the Free plan today. Upgrade any time as you grow.'
                : <>About <strong className="text-gray-900">{money(perPerson, data.pro.currency)}</strong> per person a month for {people} people, paid yearly.</>}
            </p>
          </div>
        </div>
      </Reveal>

      <div className="mt-8 grid gap-6 md:grid-cols-2">
        <Reveal><div className={cn('flex h-full flex-col rounded-2xl border bg-white p-7 transition-shadow', fitsFree && 'ring-2 ring-gray-900/10')}>
          <h3 className="text-lg font-semibold text-gray-900">Free</h3>
          <p className="mt-1 text-sm text-gray-500">For trying Keepit with a small inventory.</p>
          <p className="mt-6"><span className="text-4xl font-semibold tracking-tight text-gray-900">No cost</span><span className="text-sm text-gray-500"> forever</span></p>
          <Checks muted className="mt-6 flex-1" items={[...(limits ? Object.entries(limits).map(([k, n]) => `Up to ${labelOf(k, n)}`) : ['A small team trying Keepit']), 'Dashboard, renewals, search, Ask Keepit’s built-in answers']} />
          <Link to="/signup" className="press mt-8 rounded-lg border px-4 py-2.5 text-center text-sm font-medium text-gray-900 hover:bg-gray-50">Create a free workspace</Link>
        </div></Reveal>
        <Reveal delay={80}><div className={cn('relative flex h-full flex-col overflow-hidden rounded-2xl border-2 border-primary bg-white p-7', !fitsFree && 'shadow-lift')}>
          <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-primary/10 blur-2xl" />
          <span className="absolute right-6 top-6 rounded-full bg-primary px-3 py-0.5 text-xs font-semibold text-primary-foreground">Whole company</span>
          <h3 className="text-lg font-semibold text-gray-900">Pro</h3>
          <p className="mt-1 text-sm text-gray-500">Everything, for everyone, with no limits.</p>
          <p className="mt-6"><span className="text-4xl font-semibold tracking-tight text-gray-900">{data ? money(data.pro.amount, data.pro.currency) : '…'}</span><span className="text-sm text-gray-500"> / year</span></p>
          <Checks className="mt-6 flex-1" items={['Unlimited users, assets, records and documents', ...features]} />
          <Link to="/signup" className="press mt-8 inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground shadow-soft hover:opacity-90">Start free, upgrade any time<ArrowRight className="h-4 w-4" /></Link>
        </div></Reveal>
      </div>

      <div className="mt-6 text-center">
        <button type="button" onClick={() => setCompare(!compare)} aria-expanded={compare} className="inline-flex items-center gap-1.5 rounded-full border bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:text-gray-900">
          {compare ? <Minus className="h-4 w-4" /> : <Plus className="h-4 w-4" />}{compare ? 'Hide' : 'Compare'} every feature
        </button>
      </div>
      {compare && data && (
        <div className="mt-5 overflow-hidden rounded-2xl border bg-white animate-pop-in">
          <table className="w-full text-sm">
            <thead><tr className="border-b bg-gray-50 text-left text-xs uppercase tracking-wider text-gray-500"><th className="px-5 py-3 font-semibold">Feature</th><th className="w-28 px-5 py-3 text-center font-semibold">Free</th><th className="w-28 px-5 py-3 text-center font-semibold text-primary">Pro</th></tr></thead>
            <tbody className="divide-y">
              {Object.entries(data.free_limits).map(([k, n]) => (
                <tr key={k}><td className="px-5 py-3 capitalize text-gray-700">{data.limit_labels[k] ?? k}</td><td className="px-5 py-3 text-center tabular-nums text-gray-700">{n.toLocaleString()}</td><td className="px-5 py-3 text-center font-medium text-gray-900">Unlimited</td></tr>
              ))}
              {features.map((f) => (
                <tr key={f}><td className="px-5 py-3 text-gray-700">{f}</td><td className="px-5 py-3 text-center"><Minus className="mx-auto h-4 w-4 text-gray-300" /></td><td className="px-5 py-3 text-center"><Check className="mx-auto h-4 w-4 text-primary" /></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="mx-auto mt-10 max-w-xl text-center text-xs leading-relaxed text-gray-500">
        Pro is paid yearly with the payment methods shown in Settings › Plan & usage. Once Keepit confirms your payment, Pro turns on and you get a numbered receipt.{data ? ` If Pro ends, nothing is deleted and everything keeps working for ${data.grace_days} days.` : ''}
      </p>
    </div>
  )
}
