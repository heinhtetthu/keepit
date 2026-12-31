import { create } from 'zustand'
import { toast } from '@/components/ui/toaster'
import { showLanguage, tx } from '@/i18n'
import { offered, pick, type Language } from '@/i18n/languages'
import { useAuthStore } from './auth'

// The language belongs to the person (saved on their account, the same in every workspace).
// 'language' in this browser is only the last choice, used before sign-in; theme-init.js puts it on <html>.
const remembered = (): Language => {
  try { return pick(localStorage.getItem('language')) } catch { return 'en' }
}

// A language picked on the sign-in, sign-up or invitation page is saved to the account at sign-in.
// Kept for this tab only, so it never reaches the next person on a shared computer.
const CHOSEN = 'language-chosen'
const chosen = (): Language | null => {
  try { const code = sessionStorage.getItem(CHOSEN); return code ? pick(code) : null } catch { return null }
}
/** Call before signing a new person in: their account takes the language they signed up in. */
export const keepLanguage = (language: Language = useLanguage.getState().language) => {
  try { sessionStorage.setItem(CHOSEN, language) } catch { /* storage blocked: the account's language applies */ }
}
// Lazy import: lib/api imports the auth store, which this module also uses.
const save = async (language: Language) => {
  const { default: api } = await import('@/lib/api')
  const r = await api.put('/users/me/preferences', { language })
  try { sessionStorage.removeItem(CHOSEN) } catch { /* ignore */ }
  useAuthStore.getState().setUser(r.data) // the subscription below applies it
}

let wanted: Language = 'en'
let started: Language | null = null
const apply = async (language: Language) => {
  wanted = language
  try {
    await showLanguage(language)
  } catch {
    return // offline: stay in the language on screen
  }
  if (wanted !== language) { void apply(wanted); return } // chosen again while this one loaded
  document.documentElement.lang = language // index.css sets line heights and spacing per language
  let kept = false
  try { localStorage.setItem('language', language); kept = localStorage.getItem('language') === language } catch { /* ignore */ }
  // Lists, tabs and columns took their words when the app loaded, so a new language starts it again.
  if (started && started !== language && kept) { window.location.reload(); return }
  useLanguage.setState({ language })
}

export const useLanguage = create<{ language: Language; setLanguage: (l: Language) => void }>(() => ({
  language: 'en',
  setLanguage: (language) => {
    if (!useAuthStore.getState().user) { keepLanguage(language); void apply(language); return }
    // Saved first: the page reloads in the new language, which would cut the request off.
    save(language).catch(() => toast.error(tx('common:language.notSaved')))
  },
}))

// Links in Keepit's emails say which language the email was in (?lang=my).
const linked = (): Language | undefined => {
  const code = new URLSearchParams(window.location.search).get('lang')
  return offered.find((l) => l.code === code)?.code
}

/** Before the app's code runs, so every word, constants included, is in the right language. */
export const startLanguage = async () => {
  const saved = useAuthStore.getState().user?.language
  await apply(saved ? pick(saved) : linked() ?? remembered())
  started = useLanguage.getState().language
}

// The signed-in person's saved choice wins; signed out, this device's last choice.
// Keepit staff work in English: the console and what customers send them are in English.
useAuthStore.subscribe((s, prev) => {
  if (s.user?.id === prev.user?.id && s.user?.language === prev.user?.language) return
  const picked = chosen()
  if (s.user && !s.user.is_platform_admin && picked && picked !== s.user.language) { save(picked).catch(() => undefined); return }
  const language = s.user?.is_platform_admin ? 'en' : s.user?.language ? pick(s.user.language) : remembered()
  if (language !== wanted) void apply(language)
})
