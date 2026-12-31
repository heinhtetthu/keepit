import React from 'react'
import ReactDOM from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router-dom'
import { CoreProvider } from '@workspace/core'
import { coreApi } from './lib/core'
import '@fontsource-variable/inter'
import './index.css'
import './store/theme'
import { startLanguage } from './store/language'

// Retry only what a retry can fix: no connection, a timeout, or the server briefly unavailable.
// A 4xx (not allowed, not found, invalid) is an answer, so it is shown at once.
const retryable = (error: unknown) => {
  const status = (error as { response?: { status?: number } })?.response?.status
  return status === undefined || status === 408 || status === 429 || status >= 500
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30000,
      retry: (count, error) => count < 3 && retryable(error),
      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
    },
  },
})

// Lists that rarely change are kept for a while instead of being asked for on every page.
// Changing one in this tab still reloads it at once (invalidateQueries).
const RARELY_CHANGES = ['record-types', 'business-units', 'departments', 'teams', 'roles', 'telegram-bots', 'exchange-rates', 'app-settings', 'access-catalog', 'system-guide']
for (const key of RARELY_CHANGES) queryClient.setQueryDefaults([key], { staleTime: 5 * 60_000 })
queryClient.setQueryDefaults(['timezones'], { staleTime: Infinity })

// After a deploy, an open tab may ask for page code that no longer exists. Reload once to get the
// new build instead of failing; the session flag stops a reload loop if the files are truly missing.
window.addEventListener('vite:preloadError', (event) => {
  if (sessionStorage.getItem('keepit:reloaded-for-update')) return
  sessionStorage.setItem('keepit:reloaded-for-update', '1')
  event.preventDefault()
  window.location.reload()
})
window.addEventListener('load', () => window.setTimeout(() => sessionStorage.removeItem('keepit:reloaded-for-update'), 10000))

// Makes it obvious in DevTools which build the browser is running.
console.info('[app] bundle:', import.meta.url.split('/').pop())

// The app is imported after the language is ready: its lists and columns take their words as they load.
void startLanguage().then(() => Promise.all([import('./App'), import('./components/ErrorBoundary')])).then(([{ default: App }, { default: ErrorBoundary }]) => ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <CoreProvider api={coreApi}>
        <BrowserRouter>
          <ErrorBoundary><App /></ErrorBoundary>
        </BrowserRouter>
      </CoreProvider>
    </QueryClientProvider>
  </React.StrictMode>,
))
