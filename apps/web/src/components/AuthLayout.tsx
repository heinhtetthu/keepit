import { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Card } from '@/components/ui/card'
import { BrandLogo, useBrandName } from '@/lib/branding'

const POINTS = [
  'Devices, licenses, subscriptions and domains in one place',
  'Assignments, repairs, borrows and offboarding in a few clicks',
  'Reminders before anything expires, with documents attached',
]

/** Sign-in, sign-up, invitation and password pages: brand panel on the left (large screens), card on the right. */
export default function AuthLayout({ children }: { children: ReactNode }) {
  const brand = useBrandName()
  return (
    <div className="grid min-h-[100dvh] bg-background lg:grid-cols-[1.05fr_1fr]">
      <section className="relative hidden overflow-hidden bg-brand-gradient p-12 text-[#ffffffd9] lg:flex lg:flex-col">
        <div className="pointer-events-none absolute -left-32 -top-32 h-[28rem] w-[28rem] rounded-full bg-[#ffffff26] blur-3xl" />
        <div className="pointer-events-none absolute -bottom-40 right-0 h-[30rem] w-[30rem] rounded-full bg-[#0000001f] blur-3xl" />
        <Link to="/" className="relative flex w-fit items-center gap-3" title="Back to the front page"><span className="rounded-2xl bg-[#ffffff] p-1.5 shadow-lift"><BrandLogo className="h-8 w-8" /></span><span className="text-xl font-semibold tracking-tight text-[#ffffff]">{brand}</span></Link>
        <div className="relative mt-auto max-w-md space-y-6">
          <h2 className="text-4xl font-semibold leading-tight tracking-tight text-[#ffffff]">Everything your company owns.<br /><span className="text-[#ffffffb3]">Who has it. When it renews.</span></h2>
          <ul className="space-y-3 text-sm text-[#ffffffcc]">
            {POINTS.map((t, i) => (
              <li key={t} style={{ animationDelay: `${150 + i * 90}ms` }} className="flex animate-page-in items-start gap-3 [animation-fill-mode:both]"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#ffffff]" />{t}</li>
            ))}
          </ul>
        </div>
        <p className="relative mt-12 text-xs text-[#ffffffa6]">Secure by default: passkeys, MFA and a tamper-evident audit log.</p>
      </section>
      <div className="flex items-center justify-center p-4 sm:p-8">
        <Card className="w-full max-w-md animate-scale-in border-0 shadow-none sm:border sm:shadow-pop">{children}</Card>
      </div>
    </div>
  )
}

/** Card heading shared by the auth pages (logo shows on small screens, where the brand panel is hidden). */
export function AuthHeading({ title, subtitle }: { title: ReactNode; subtitle?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 pt-2 lg:items-start">
      <BrandLogo className="h-12 w-12 lg:hidden" />
      <h1 className="text-2xl font-semibold leading-none tracking-tight">{title}</h1>
      {subtitle && <p className="text-center text-sm text-gray-500 lg:text-left">{subtitle}</p>}
    </div>
  )
}
