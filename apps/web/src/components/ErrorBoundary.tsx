import { tx } from '@/i18n'
import { Component, type ErrorInfo, type ReactNode } from 'react'
import { AlertTriangle, RotateCcw } from 'lucide-react'

/**
 * Catches a crash while a page renders and shows a calm message instead of a
 * blank screen. `resetKey` (e.g. the current path) clears it when you navigate.
 */
export default class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[app] page crashed', error, info.componentStack)
  }

  componentDidUpdate(prev: { resetKey?: string }) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null })
  }

  render() {
    if (!this.state.error) return this.props.children
    // A deploy replaced the page's code while it was open: a reload fetches the new files.
    const stale = /Loading chunk|dynamically imported module|Importing a module script failed/i.test(this.state.error.message)
    return (
      <div className="mx-auto mt-16 max-w-md animate-pop-in rounded-2xl border bg-white p-6 text-center shadow-soft">
        <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-amber-600"><AlertTriangle className="h-5 w-5" /></span>
        <h1 className="mt-3 text-lg font-semibold text-gray-900">{stale ? tx('nav:keepitWasUpdated') : tx('nav:somethingWentWrongOnThisPage')}</h1>
        <p className="mt-1.5 text-sm text-gray-500">
          {stale ? tx('nav:reloadToGetTheLatestVersion') : tx('nav:yourDataIsSafeReloadThe')}
        </p>
        <div className="mt-4 flex justify-center gap-2">
          <button className="press inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground" onClick={() => window.location.reload()}>
            <RotateCcw className="h-4 w-4" />{tx('nav:reload')}
          </button>
          {!stale && <a className="press rounded-lg border px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50" href="/dashboard">{tx('nav:dashboard')}</a>}
        </div>
      </div>
    )
  }
}
