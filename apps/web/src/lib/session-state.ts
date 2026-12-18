import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuthStore } from '@/store/auth'

/* Remember list and page settings for the browser session (per user), so coming
   back to a page, from a detail page or the sidebar, restores where you were. */

const read = <T,>(k: string): T | undefined => {
  try { const v = sessionStorage.getItem(k); return v === null ? undefined : JSON.parse(v) } catch { return undefined }
}
const write = (k: string, v: unknown) => { try { sessionStorage.setItem(k, JSON.stringify(v)) } catch { /* storage unavailable */ } }

/** useState that is saved for this browser session under `key` (per signed-in user). */
export function useSessionState<T>(key: string, initial: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
  const userId = useAuthStore((s) => s.user?.id)
  const full = `page-session:${key}:${userId}`
  const [value, setValue] = useState<T>(() => {
    const saved = read<T>(full)
    return saved !== undefined ? saved : typeof initial === 'function' ? (initial as () => T)() : initial
  })
  useEffect(() => { if (userId) write(full, value) }, [userId, full, value])
  return [value, setValue]
}

/**
 * For pages whose tab lives in the address (?tab=, ?report=): when the page is opened
 * without those parameters (e.g. from the sidebar), put back the last ones used.
 */
export function useRememberedParams(key: string, params: string[]) {
  const userId = useAuthStore((s) => s.user?.id)
  const full = `page-params:${key}:${userId}`
  const [sp, setSp] = useSearchParams()
  const present = params.some((p) => sp.has(p))
  useEffect(() => {
    if (!userId) return
    if (present) {
      write(full, Object.fromEntries(params.filter((p) => sp.has(p)).map((p) => [p, sp.get(p)])))
      return
    }
    const saved = read<Record<string, string>>(full)
    if (saved && Object.keys(saved).length) {
      const next = new URLSearchParams(sp)
      for (const [p, v] of Object.entries(saved)) if (v !== null && v !== undefined) next.set(p, v)
      setSp(next, { replace: true })
    }
  }, [full, present, sp.toString()]) // eslint-disable-line react-hooks/exhaustive-deps
}
