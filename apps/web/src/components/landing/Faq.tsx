import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { usePlans } from './hooks'

type Topic = 'Getting started' | 'Data & security' | 'Billing' | 'Sign-in & teams'
const TOPICS: Topic[] = ['Getting started', 'Data & security', 'Billing', 'Sign-in & teams']

function faq(grace: number): { t: Topic; q: string; a: string }[] {
  return [
    { t: 'Getting started', q: 'Do we need to install anything?', a: 'No. Keepit runs in the browser on computers, tablets and phones. On a phone it has its own tab bar.' },
    { t: 'Getting started', q: 'What about licenses for addresses like hr@ or finance@?', a: 'Add them as shared accounts. They hold licenses of their own without counting as employees, and each has one or more people responsible for it.' },
    { t: 'Getting started', q: 'Can we bring what we already track?', a: 'Yes. Import assets from a CSV file, and employees and renewal records from CSV or Excel files. Keepit checks every row before anything is saved.' },
    { t: 'Getting started', q: 'Which languages does Keepit come in?', a: 'English and Burmese. Each person picks their own in Settings › Appearance or on the sign-in page, and pages, emails, the guide and the assistant follow. Technical terms stay in English. Downloaded PDF and CSV files, the release notes and this website are in English.' },
    { t: 'Getting started', q: 'Does it use our local time?', a: 'Yes. Each workspace sets its own timezone, and renewal dates and reminders follow it.' },
    { t: 'Data & security', q: 'Is our data kept apart from other companies?', a: 'Yes. Each company has its own workspace, and the database itself refuses to show one workspace’s rows to another.' },
    { t: 'Data & security', q: 'Can Keepit staff see our data?', a: 'Only during a support visit, opened with a reason, for at most two hours. Every visit appears in your activity log.' },
    { t: 'Data & security', q: 'Can we take our data with us?', a: 'Yes, any time and on any plan. The workspace owner downloads everything (spreadsheets, JSON and every uploaded file) as one ZIP from Settings › Your data, and can close the workspace there. A closed workspace can be reopened for 30 days, then it is deleted for good.' },
    { t: 'Data & security', q: 'Who in our team can see what?', a: 'Each person has an Assets level and a Records level, then Hidden, View or Edit for each record type. Admins see exactly what a level allows before giving it.' },
    { t: 'Billing', q: 'How do we pay for Pro?', a: 'Pro is paid once a year. Settings › Plan & usage shows the price and the payment methods open to you. Pay, upload the receipt, and once Keepit confirms it, Pro turns on and you get a numbered receipt.' },
    { t: 'Billing', q: 'What happens if Pro ends?', a: `Nothing is deleted. Pro keeps working for ${grace} days while you renew. After that, a workspace that holds more than Free allows is paused until it renews, then everything comes back as it was.` },
    { t: 'Billing', q: 'Can we renew early?', a: 'Yes. Renewing early adds a year from your current end date, so you never lose days.' },
    { t: 'Sign-in & teams', q: 'Can one person use several companies?', a: 'Yes. Use the same email and password in every workspace you belong to, and switch between them from the account menu.' },
    { t: 'Sign-in & teams', q: 'Can we sign in with Microsoft 365?', a: 'On Pro, connect your own Microsoft tenant in Settings › Single sign-on. Your people then sign in with their work account. Keepit never creates accounts from Microsoft.' },
    { t: 'Sign-in & teams', q: 'How do teammates join?', a: 'An admin adds them in Settings › Users & roles. They get an email link, valid for 7 days, to choose their own password.' },
  ]
}

export function Faq() {
  const { data } = usePlans()
  const [topic, setTopic] = useState<Topic | 'All'>('All')
  const [open, setOpen] = useState<string | null>(null)
  const items = faq(data?.grace_days ?? 7).filter((f) => topic === 'All' || f.t === topic)
  return (
    <div className="grid gap-10 lg:grid-cols-[18rem_1fr]">
      <div className="lg:sticky lg:top-24 lg:self-start">
        <div className="flex flex-wrap gap-2 lg:flex-col lg:items-stretch">
          {(['All', ...TOPICS] as const).map((t) => (
            <button key={t} type="button" onClick={() => { setTopic(t); setOpen(null) }}
              className={cn('rounded-full border px-4 py-2 text-left text-sm font-medium transition-colors lg:rounded-xl', topic === t ? 'border-primary/40 bg-primary/10 text-primary' : 'bg-white text-gray-600 hover:text-gray-900')}>
              {t}<span className="ml-2 text-xs text-gray-400">{t === 'All' ? faq(0).length : faq(0).filter((f) => f.t === t).length}</span>
            </button>
          ))}
        </div>
        <div className="mt-6 hidden rounded-2xl bg-brand-gradient p-5 text-[#ffffff] lg:block">
          <p className="text-sm font-semibold">See it for yourself</p>
          <p className="mt-1 text-xs text-[#ffffffcc]">The quickest answer is a free workspace. It takes a minute.</p>
          <Link to="/signup" className="press mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#ffffff] px-3 py-2 text-xs font-semibold text-[#1f2937]">Start free<ArrowRight className="h-3.5 w-3.5" /></Link>
        </div>
      </div>
      <div className="space-y-3">
        {items.map((f) => {
          const isOpen = open === f.q
          return (
            <div key={f.q} className={cn('rounded-2xl border bg-white transition-shadow', isOpen && 'shadow-lift')}>
              <button type="button" onClick={() => setOpen(isOpen ? null : f.q)} aria-expanded={isOpen} className="flex w-full items-center gap-4 px-6 py-5 text-left">
                <span className="flex-1 text-base font-medium text-gray-900">{f.q}</span>
                <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition-all', isOpen ? 'rotate-45 border-primary bg-primary text-primary-foreground' : 'text-gray-500')}><Plus className="h-4 w-4" /></span>
              </button>
              <div className={cn('grid transition-[grid-template-rows] duration-300 ease-out', isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
                <div className="overflow-hidden"><p className="px-6 pb-5 text-sm leading-relaxed text-gray-600">{f.a}<span className="mt-3 block text-xs font-medium text-gray-400">{f.t}</span></p></div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
