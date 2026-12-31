import { ReactNode, useEffect, useState } from 'react'
import { BellRing, Boxes, Building2, Check, FileText, Fingerprint, KeyRound, ListPlus, LockKeyhole, MessagesSquare, PieChart, Plus, ScrollText, ShieldCheck, Sparkles, UserMinus, Users } from 'lucide-react'
import { cn } from '@/lib/utils'
import { reducedMotion, useInView } from './hooks'
import { Reveal, TelegramMessage } from './kit'

const ASK = [
  { q: 'How many assets do we have?', a: '427 assets: 260 assigned, 162 free and 3 in repair.' },
  { q: 'Which borrowed items are overdue?', a: '11 borrows are overdue. The first on the list is a headset.' },
  { q: 'Which warranties expire soon?', a: '12 warranties end in the next 60 days. The first is a MacBook Pro 14 on Jan 3.' },
  { q: 'How do I offboard someone?', a: 'Open Quick actions › Offboarding and pick the person. Keepit returns their assets, closes borrows and releases license seats.' },
]

const REMINDERS = [
  { t: 'Microsoft 365 Business renews in 7 days (Jan 7).', d: '7 days before' },
  { t: 'northwind.example renews tomorrow.', d: '1 day before' },
  { t: 'Adobe Acrobat for Lucas Reid ends today.', d: 'On the day' },
]

function AskDemo() {
  const [ref, visible] = useInView<HTMLDivElement>()
  const [i, setI] = useState(0)
  const [typing, setTyping] = useState(true)
  useEffect(() => {
    if (!visible || reducedMotion()) { setTyping(false); return }
    setTyping(true)
    const a = window.setTimeout(() => setTyping(false), 1100)
    const b = window.setTimeout(() => setI((n) => (n + 1) % ASK.length), 4600)
    return () => { window.clearTimeout(a); window.clearTimeout(b) }
  }, [i, visible])
  const m = ASK[i]
  return (
    <div ref={ref} className="mt-5 space-y-3 rounded-xl border bg-gray-50 p-4">
      <div key={`q${i}`} className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-primary px-3.5 py-2 text-sm text-primary-foreground animate-pop-in">{m.q}</div>
      <div className="flex gap-2">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><Sparkles className="h-3.5 w-3.5" /></span>
        {typing
          ? <div className="flex items-center gap-1 rounded-2xl rounded-bl-md bg-white px-3.5 py-3 shadow-soft">{[0, 150, 300].map((d) => <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-gray-400" style={{ animationDelay: `${d}ms` }} />)}</div>
          : <div key={`a${i}`} className="max-w-[85%] rounded-2xl rounded-bl-md bg-white px-3.5 py-2 text-sm text-gray-700 shadow-soft animate-pop-in">{m.a}</div>}
      </div>
      <div className="flex flex-wrap gap-1.5 pt-1">
        {ASK.map((x, n) => (
          <button key={x.q} type="button" onClick={() => setI(n)} className={cn('rounded-full border px-2.5 py-1 text-xs transition-colors', n === i ? 'border-primary/40 bg-primary/10 text-primary' : 'bg-white text-gray-600 hover:text-gray-900')}>{x.q}</button>
        ))}
      </div>
    </div>
  )
}

function OffboardDemo() {
  const [ref, seen] = useInView<HTMLDivElement>()
  const steps = ['Return 3 assets', 'Close 1 open borrow', 'Release 2 license seats', 'Deactivate Chloe Turner']
  const [done, setDone] = useState(0)
  useEffect(() => {
    if (!seen) { setDone(0); return }
    if (reducedMotion()) { setDone(steps.length); return }
    if (done >= steps.length) { const t = window.setTimeout(() => setDone(0), 2600); return () => window.clearTimeout(t) }
    const t = window.setTimeout(() => setDone((d) => d + 1), 700)
    return () => window.clearTimeout(t)
  }, [seen, done, steps.length])
  return (
    <div ref={ref} className="mt-5 space-y-2">
      {steps.map((s, i) => (
        <div key={s} className={cn('flex items-center gap-2.5 rounded-lg border px-3 py-2 text-sm transition-colors duration-300', i < done ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'bg-white text-gray-600')}>
          <span className={cn('flex h-5 w-5 items-center justify-center rounded-full transition-colors', i < done ? 'bg-emerald-500 text-[#ffffff]' : 'border bg-white')}>{i < done && <Check className="h-3 w-3" />}</span>{s}
        </div>
      ))}
    </div>
  )
}

function BarsDemo() {
  const [ref, seen] = useInView<HTMLDivElement>(true)
  const bars = [38, 62, 45, 80, 55, 92, 70]
  return (
    <div ref={ref} className="mt-5 flex h-28 items-end gap-2 rounded-xl border bg-gray-50 px-4 pb-3 pt-4">
      {bars.map((h, i) => (
        <span key={i} className="flex-1 rounded-t-md bg-primary/70 transition-all duration-1000 ease-out motion-reduce:transition-none" style={{ height: seen ? `${h}%` : '6%', transitionDelay: `${i * 80}ms` }} />
      ))}
    </div>
  )
}

function Card({ className, icon: Icon, title, text, children, tag }: { className?: string; icon: typeof Boxes; title: string; text: string; children?: ReactNode; tag?: string }) {
  return (
    <div className={cn('card-hover flex flex-col rounded-2xl border bg-white p-6', className)}>
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><Icon className="h-5 w-5" /></span>
        <h3 className="text-base font-semibold text-gray-900">{title}</h3>
        {tag && <span className="ml-auto rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">{tag}</span>}
      </div>
      <p className="mt-3 text-sm leading-relaxed text-gray-600">{text}</p>
      {children}
    </div>
  )
}

export function Features() {
  return (
    <div className="grid gap-5 lg:grid-cols-6">
      <Reveal className="lg:col-span-4"><Card className="h-full" icon={Sparkles} title="Ask Keepit" text="Ask in plain words and get the answer from your own data. Everyday questions are answered without AI; connect an AI provider on Pro for anything else.">
        <AskDemo />
      </Card></Reveal>
      <Reveal className="lg:col-span-2" delay={80}><Card className="h-full" icon={BellRing} title="Telegram reminders" tag="Pro" text="The right people hear before anything expires, as many days ahead as you choose.">
        <div className="mt-5 space-y-2">
          {REMINDERS.map((m, i) => <TelegramMessage key={m.t} meta={m.d} className="bg-gray-50 animate-pop-in" style={{ animationDelay: `${i * 120}ms` }}>{m.t}</TelegramMessage>)}
        </div>
      </Card></Reveal>
      <Reveal className="lg:col-span-2"><Card className="h-full" icon={UserMinus} title="Offboarding in one step" text="When someone leaves, Keepit shows what to collect back and does the paperwork.">
        <OffboardDemo />
      </Card></Reveal>
      <Reveal className="lg:col-span-2" delay={80}><Card className="h-full" icon={PieChart} title="Reports in a click" text="Inventory, who holds what, renewal forecasts, warranties, repairs and license costs.">
        <BarsDemo />
        <p className="mt-3 text-xs text-gray-500">On screen for everyone; CSV, Excel and PDF exports on Pro.</p>
      </Card></Reveal>
      <Reveal className="lg:col-span-2" delay={160}><Card className="h-full" icon={FileText} title="Documents where they belong" text="Upload invoices, warranties and contracts from the asset, person or renewal they belong to. Drop several at once, and link one invoice to every item it covers.">
        <div className="mt-5 space-y-2">
          {[{ f: 'Dell invoice.pdf', to: 'Dell Vostro 3520' }, { f: 'M365 agreement.pdf', to: 'Expires Jan 14' }, { f: 'Warranty card.jpg', to: 'HP LaserJet M404' }].map((d) => (
            <div key={d.f} className="flex items-center gap-2.5 rounded-lg border bg-white px-3 py-2 text-sm">
              <FileText className="h-4 w-4 text-gray-400" /><span className="truncate font-medium text-gray-800">{d.f}</span><span className="ml-auto shrink-0 text-xs text-gray-500">{d.to}</span>
            </div>
          ))}
        </div>
      </Card></Reveal>
      <Reveal className="lg:col-span-3"><Card className="h-full" icon={MessagesSquare} title="Work it out together" text="Comment on any asset, person, renewal or document, mention a colleague or a whole team, and hand out tasks. It all lands in their Inbox.">
        <div className="mt-5 space-y-2 text-sm">
          <div className="rounded-lg border bg-white px-3 py-2 text-gray-700"><b className="font-medium text-gray-900">Lucas Reid</b> The battery drains in two hours. <span className="rounded bg-primary/10 px-1 font-medium text-primary">@IT support</span> can someone check it?</div>
          <div className="ml-6 rounded-lg border bg-white px-3 py-2 text-gray-700"><b className="font-medium text-gray-900">Priya Nair</b> Battery health is at 61%. I am asking for a replacement.</div>
          <div className="flex items-center gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-800"><Check className="h-4 w-4 shrink-0" /><span className="min-w-0">Add the purchase invoice: done by Sofia Marsh</span></div>
        </div>
      </Card></Reveal>
      <Reveal className="lg:col-span-3" delay={80}><Card className="h-full" icon={ListPlus} title="A whole batch in one go" text="Bought ten licenses? Fill in what they share once, then pair each one with its holder: pick people or shared accounts such as hr@, or paste a list of names or emails.">
        <div className="mt-5 space-y-2 text-sm">
          <div className="rounded-lg bg-gray-50 px-3 py-2 text-gray-700">Microsoft 365 Business Standard · Yearly · Expires Jan 14</div>
          {[['Chloe Turner', 'Summit'], ['Rafael Tan', 'Harbor'], ['Julia Sato', 'Northwind']].map(([n, u]) => (
            <div key={n} className="flex items-center gap-2.5 rounded-lg border bg-white px-3 py-2">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[10px] font-semibold text-primary">{n[0]}</span><span className="truncate font-medium text-gray-800">{n}</span><span className="ml-auto shrink-0 text-xs text-gray-500">{u}</span>
            </div>
          ))}
        </div>
      </Card></Reveal>
      <Reveal className="lg:col-span-3"><Card className="h-full" icon={ShieldCheck} title="Secure by default" text="Built so a company’s data stays its own, and every change can be traced.">
        <ul className="mt-5 grid gap-2 sm:grid-cols-2">
          {[
            { i: LockKeyhole, t: 'Each company’s data kept apart by the database itself' },
            { i: Fingerprint, t: 'Passkeys and authenticator apps' },
            { i: KeyRound, t: 'Sign in with Microsoft 365 (Pro)' },
            { i: Users, t: 'Access per person, down to each record type' },
            { i: ScrollText, t: 'A tamper-evident activity log' },
            { i: ShieldCheck, t: 'Support opens your workspace only with a reason, for 2 hours' },
          ].map((x) => <li key={x.t} className="flex gap-2.5 rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-700"><x.i className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{x.t}</li>)}
        </ul>
      </Card></Reveal>
      <Reveal className="lg:col-span-3" delay={80}><Card className="h-full" icon={Building2} title="One login, several companies" text="Run IT for a group of companies? Use one email in every workspace and switch in a click. Each person’s language and light or dark theme follow them.">
        <div className="mt-5 rounded-xl border bg-white p-2 shadow-soft">
          {[{ n: 'Northwind Trading', p: 'Pro', on: true }, { n: 'Harbor Logistics', p: 'Free' }].map((w) => (
            <div key={w.n} className={cn('flex items-center gap-3 rounded-lg px-3 py-2', w.on && 'bg-primary/10')}>
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gray-100 text-xs font-semibold text-gray-700">{w.n[0]}</span>
              <span className="text-sm font-medium text-gray-900">{w.n}</span>
              <span className="ml-auto text-xs text-gray-500">{w.p}</span>{w.on && <Check className="h-4 w-4 text-primary" />}
            </div>
          ))}
          <div className="mt-1 flex items-center gap-3 border-t px-3 pb-1 pt-2.5 text-sm text-gray-600"><Plus className="h-4 w-4" />Create a workspace</div>
        </div>
      </Card></Reveal>
    </div>
  )
}
