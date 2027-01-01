import { create } from 'zustand'
import { showLanguage } from '@/i18n'
import { pick, type Language } from '@/i18n/languages'
import { useAuthStore } from './auth'

/* The screen language belongs to one person on one device. It is never sent to the account, so it
   does not follow them to another device and never reaches anyone else. Everyone starts in English.

   language:<person>   that person's choice in this browser
   language-visitor    the choice made while signed out; signing in or out clears it
   language            what is on screen now: theme-init.js and startLanguage() read it while a session
                       exists, before the app knows whose it is */
const ON_SCREEN = 'language', VISITOR = 'language-visitor'
const CHOSEN = 'language-chosen' // in this tab only: picked while signed out, so it is taken along at sign-in

const read = (key: string): string | null => { try { return localStorage.getItem(key) } catch { return null } }
const write = (key: string, value: string | null) => {
  try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key) } catch { /* storage blocked: English next time */ }
}

/** The same person in every workspace has one email; a short hash keeps the address itself out of the key. */
const personKey = (user: { email: string }) => {
  let a = 0xdeadbeef, b = 0x41c6ce57
  for (const c of user.email.trim().toLowerCase()) {
    a = Math.imul(a ^ c.codePointAt(0)!, 2654435761)
    b = Math.imul(b ^ c.codePointAt(0)!, 1597334677)
  }
  return `language:${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`
}

/** Call when someone finishes signing up: they keep the language they signed up in, on this device. */
export const keepLanguage = (language: Language = useLanguage.getState().language) => {
  try { sessionStorage.setItem(CHOSEN, language) } catch { /* storage blocked: English */ }
}
const takeChosen = (): string | null => {
  try { const code = sessionStorage.getItem(CHOSEN); sessionStorage.removeItem(CHOSEN); return code } catch { return null }
}

/** Call before loading another page: that load brings the right language, and a reload here would cancel it. */
export const leavingPage = () => { leaving = true }
let leaving = false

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
  write(ON_SCREEN, language)
  // Lists, tabs and columns took their words when the app loaded, so a new language starts it again.
  if (leaving) return
  if (started && started !== language && read(ON_SCREEN) === language) { window.location.reload(); return }
  useLanguage.setState({ language })
}

export const useLanguage = create<{ language: Language; setLanguage: (l: Language) => void }>(() => ({
  language: 'en',
  setLanguage: (language) => {
    const { user } = useAuthStore.getState()
    if (user) write(personKey(user), language)
    else { write(VISITOR, language); keepLanguage(language) }
    void apply(language)
  },
}))

/** Before the app's code runs, so every word, constants included, is in the right language. */
export const startLanguage = async () => {
  await apply(pick(read('access_token') ? read(ON_SCREEN) : read(VISITOR)))
  started = useLanguage.getState().language
}

// Signing in shows that person's own choice on this device; signing out goes back to English.
// Keepit staff work in English: the console and what customers send them are in English.
useAuthStore.subscribe((s, prev) => {
  if (s.user?.email === prev.user?.email && s.user?.is_platform_admin === prev.user?.is_platform_admin) return
  let language: Language = 'en'
  if (s.user) {
    const chosen = takeChosen()
    if (!s.user.is_platform_admin) {
      if (chosen) write(personKey(s.user), pick(chosen))
      language = pick(read(personKey(s.user)))
    }
  }
  write(VISITOR, null)
  if (language !== wanted) void apply(language)
})
