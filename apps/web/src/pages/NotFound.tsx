import { useEffect } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, BookOpen, CalendarClock, LayoutDashboard, Laptop, Users } from 'lucide-react'
import { BrandLogo, PRODUCT_NAME } from '@/lib/branding'
import { useAuthStore } from '@/store/auth'

const PLACES = [
  { to: '/dashboard', label: 'Dashboard', text: 'What needs attention today', icon: LayoutDashboard },
  { to: '/assets', label: 'Assets', text: 'Devices and who holds them', icon: Laptop },
  { to: '/renewals', label: 'Renewals', text: 'What is coming up next', icon: CalendarClock },
  { to: '/employees', label: 'Employees', text: 'People and what they have', icon: Users },
]

/** Any address Keepit does not have: inside the app frame when signed in, a page of its own when signed out. */
export default function NotFound() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const signedIn = useAuthStore((s) => s.isAuthenticated)
  useEffect(() => { document.title = `Page not found · ${PRODUCT_NAME}` }, [])
  const canGoBack = typeof window !== 'undefined' && window.history.length > 1

  return (
    <main className={signedIn ? 'relative -m-4 flex min-h-[calc(100dvh-4rem)] items-center justify-center overflow-hidden px-5 py-12 sm:-m-6'
      : 'relative flex min-h-[100dvh] flex-col items-center justify-center overflow-hidden bg-background px-5 py-16'}>
      {/* Soft grid and glow behind the card. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 [background-image:linear-gradient(rgb(var(--c-gray-200))_1px,transparent_1px),linear-gradient(90deg,rgb(var(--c-gray-200))_1px,transparent_1px)] [background-size:48px_48px] [mask-image:radial-gradient(ellipse_at_center,black_20%,transparent_70%)] opacity-60" />
      <div aria-hidden className="pointer-events-none absolute left-1/2 top-1/3 h-80 w-[36rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary/15 blur-3xl" />

      <div className="relative w-full max-w-xl text-center animate-page-in">
        {!signedIn && <Link to="/" className="mb-10 inline-flex items-center gap-2 text-sm font-semibold text-gray-900"><BrandLogo className="h-7 w-7" />{PRODUCT_NAME}</Link>}
        <p aria-hidden className="select-none bg-gradient-to-b from-primary to-primary/30 bg-clip-text text-[7rem] font-semibold leading-none tracking-tighter text-transparent sm:text-[9rem]">404</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-gray-900 sm:text-3xl">This page wandered off</h1>
        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-gray-600">
          Nothing lives at <code className="rounded-md bg-gray-100 px-1.5 py-0.5 font-mono text-[13px] text-gray-800">{pathname}</code>. The link may be old, or the page may have moved.
        </p>

        <div className="mt-7 flex flex-wrap justify-center gap-2">
          {canGoBack && (
            <button type="button" onClick={() => navigate(-1)} className="press inline-flex items-center gap-1.5 rounded-lg border bg-white px-4 py-2.5 text-sm font-medium text-gray-800 shadow-soft hover:bg-gray-50">
              <ArrowLeft className="h-4 w-4" />Go back
            </button>
          )}
          <Link to={signedIn ? '/dashboard' : '/'} className="press inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground shadow-soft hover:opacity-90">
            {signedIn ? 'Open the dashboard' : `Go to ${PRODUCT_NAME}`}
          </Link>
        </div>

        {!signedIn && (
          <p className="mt-6 text-sm text-gray-500">
            Have an account? <Link to="/login" className="font-medium text-primary hover:underline">Sign in</Link>
            <span className="mx-2 text-gray-300">·</span>
            New here? <Link to="/signup" className="font-medium text-primary hover:underline">Create a free workspace</Link>
          </p>
        )}
        {signedIn && (
          <div className="mt-10 grid gap-2 text-left sm:grid-cols-2">
            {PLACES.map((p) => (
              <Link key={p.to} to={p.to} className="card-hover group flex items-center gap-3 rounded-xl border bg-white p-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><p.icon className="h-[18px] w-[18px]" /></span>
                <span className="min-w-0"><span className="block text-sm font-medium text-gray-900">{p.label}</span><span className="block truncate text-xs text-gray-500">{p.text}</span></span>
              </Link>
            ))}
          </div>
        )}
        {signedIn && (
          <p className="mt-6 text-xs text-gray-500">
            Looking for help? <Link to="/system-guide" className="inline-flex items-center gap-1 font-medium text-primary hover:underline"><BookOpen className="h-3.5 w-3.5" />Open the guide</Link>
          </p>
        )}
      </div>
    </main>
  )
}
