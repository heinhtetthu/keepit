import { create } from 'zustand'
import { useAuthStore } from './auth'

export type ThemeMode = 'light' | 'dark' | 'system'

const media = () => window.matchMedia('(prefers-color-scheme: dark)')
const valid = (m: unknown): m is ThemeMode => m === 'light' || m === 'dark' || m === 'system'
// Light/dark belongs to the person (saved on their account, the same in every workspace).
// 'theme' in this browser is only the last choice, applied by theme-init.js before sign-in finishes.
const remembered = (): ThemeMode => {
  try { const m = localStorage.getItem('theme'); return valid(m) ? m : 'light' } catch { return 'light' }
}
const apply = (mode: ThemeMode) => {
  const dark = mode === 'dark' || (mode === 'system' && media().matches)
  document.documentElement.classList.toggle('dark', dark)
  try { localStorage.setItem('theme', mode) } catch { /* ignore */ }
}

export const useTheme = create<{ mode: ThemeMode; setMode: (m: ThemeMode) => void }>((set) => ({
  mode: valid(useAuthStore.getState().user?.theme) ? useAuthStore.getState().user!.theme as ThemeMode : remembered(),
  setMode: (mode) => {
    apply(mode)
    set({ mode })
    if (useAuthStore.getState().user) {
      // Lazy import: lib/api imports the auth store, which this module also uses.
      import('@/lib/api').then(({ default: api }) => api.put('/users/me/preferences', { theme: mode }))
        .then((r) => { if (r?.data) useAuthStore.getState().setUser(r.data) })
        .catch(() => { /* kept on this device; saved next time */ })
    }
  },
}))

// The signed-in person's saved choice wins; signed out, this device's last choice (light by default).
useAuthStore.subscribe((s, prev) => {
  if (s.user?.id === prev.user?.id && s.user?.theme === prev.user?.theme) return
  const mode = valid(s.user?.theme) ? (s.user!.theme as ThemeMode) : remembered()
  if (mode === useTheme.getState().mode && document.documentElement.classList.contains('dark') === (mode === 'dark')) return
  apply(mode)
  useTheme.setState({ mode })
})

// Follow OS changes while in "system" mode.
media().addEventListener?.('change', () => apply(useTheme.getState().mode))
