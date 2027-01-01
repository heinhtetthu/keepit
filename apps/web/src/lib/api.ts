import axios from 'axios'
import i18next from 'i18next'
import { said } from '@/i18n'
let refreshPromise: Promise<string> | null = null

// NOTE: no default Content-Type here. axios sets application/json automatically
// for plain-object payloads, and the browser sets multipart/form-data (with
// boundary) when the payload is FormData - a preset header would break both.
const api = axios.create({
  baseURL: '/api/v1',
  headers: { 'X-Renewly-Client': 'browser' },
  // A request that hangs is reported (and retried by React Query) instead of spinning forever.
  timeout: 60_000,
})

api.interceptors.request.use((config) => {
  // Uploads and imports can be large on a slow connection.
  if (config.data instanceof FormData) config.timeout = 10 * 60_000
  const token = localStorage.getItem('access_token')
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  // The guide and the assistant answer in the language on this screen.
  config.headers['X-Language'] = i18next.language
  return config
})

// Tell the UI when the server is unreachable (network error or gateway/unavailable) and when it is back.
let serverDown = false
const markServer = (down: boolean) => {
  if (down === serverDown) return
  serverDown = down
  window.dispatchEvent(new Event(down ? 'keepit:server-down' : 'keepit:server-up'))
}

api.interceptors.response.use(
  (response) => { markServer(false); return response },
  async (error) => {
    const status = error.response?.status
    markServer(!error.response ? error.code !== 'ERR_CANCELED' : status === 502 || status === 503 || status === 504)
    // FastAPI returns {"detail": {"error": {...}}} - normalize for the UI readers.
    // A refused download answers with JSON too, but arrives as a file.
    if (error.response?.data instanceof Blob && error.response.data.type.includes('json')) {
      try { error.response.data = JSON.parse(await error.response.data.text()) } catch { /* shown as a general error */ }
    }
    const body = error.response?.data
    if (body && typeof body === 'object' && body?.detail?.error?.message) {
      error.response.data = { error: { ...body.detail.error, message: said(body.detail.error.message) } }
    }
    // The plan does not include this: open the upgrade dialog (components/UpgradeDialog.tsx).
    if (status === 402 && error.response?.data?.error?.code === 'UPGRADE_REQUIRED') {
      window.dispatchEvent(new CustomEvent('keepit:upgrade', { detail: error.response.data.error }))
    }
    // Archived (Pro ended) or suspended workspace: Layout shows the renew / suspended screen.
    if (status === 423) window.dispatchEvent(new Event('keepit:workspace-locked'))
    if (['MFA_REQUIRED', 'MFA_INVALID'].includes(error.response?.data?.error?.code)) {
      return Promise.reject(error)
    }
    if (error.response?.status === 401) {
      const config = error.config
      if (localStorage.getItem('access_token') && config && !config._retried && config.url !== '/auth/login' && config.url !== '/auth/refresh') {
        config._retried = true
        try {
          if (!refreshPromise) {
            const renew = async () => {
              const current = localStorage.getItem('access_token')
              if (current && config.headers.Authorization !== `Bearer ${current}`) return current
              const { data } = await axios.post('/api/v1/auth/refresh', {}, { headers: { 'X-Renewly-Client': 'browser' } })
              localStorage.setItem('access_token', data.access_token)
              localStorage.removeItem('refresh_token')
              return data.access_token as string
            }
            refreshPromise = (navigator.locks
              ? navigator.locks.request('renewly-session-refresh', renew)
              : renew()).finally(() => { refreshPromise = null })
          }
          config.headers.Authorization = `Bearer ${await refreshPromise}`
          return api(config)
        } catch { /* Clear an expired or revoked session below. */ }
      }
      localStorage.removeItem('access_token')
      localStorage.removeItem('refresh_token')
      if (window.location.pathname !== '/login') {
        window.location.href = '/login'
      }
    }
    return Promise.reject(error)
  },
)

export default api
