import { create } from 'zustand'
import { useAuthStore } from './auth'

export type ThemeMode = 'light' | 'dark' | 'system'

const media = () => window.matchMedia('(prefers-color-scheme: dark)')
// Light/dark is remembered per workspace account (a user row belongs to one workspace),
// so switching workspace never carries another company's choice; signed out uses the device's.
const keyFor = (userId?: number | null) => (userId ? `theme:${userId}` : 'theme')
const read = (userId?: number | null): ThemeMode => {
  try { return (localStorage.getItem(keyFor(userId)) as ThemeMode) || (localStorage.getItem('theme') as ThemeMode) || 'system' } catch { return 'system' }
}
const apply = (mode: ThemeMode) => {
  const dark = mode === 'dark' || (mode === 'system' && media().matches)
  document.documentElement.classList.toggle('dark', dark)
}

export const useTheme = create<{ mode: ThemeMode; setMode: (m: ThemeMode) => void }>((set) => ({
  mode: read(useAuthStore.getState().user?.id),
  setMode: (mode) => {
    // 'theme' is also the last choice on this device, which theme-init.js applies before sign-in finishes.
    try { localStorage.setItem(keyFor(useAuthStore.getState().user?.id), mode); localStorage.setItem('theme', mode) } catch { /* ignore */ }
    apply(mode)
    set({ mode })
  },
}))

// Load the signed-in account's own choice whenever the account (workspace) changes.
useAuthStore.subscribe((s, prev) => {
  if (s.user?.id === prev.user?.id) return
  const mode = read(s.user?.id)
  try { localStorage.setItem('theme', mode) } catch { /* ignore */ }
  apply(mode)
  useTheme.setState({ mode })
})

// Follow OS changes while in "system" mode.
media().addEventListener?.('change', () => apply(useTheme.getState().mode))
