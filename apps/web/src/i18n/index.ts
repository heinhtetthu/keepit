/** Translations (i18next). English is part of the app; other languages load when chosen,
 *  and any text they lack shows in English. How to add text: docs/translation.md. */
import i18next from 'i18next'
import { initReactI18next } from 'react-i18next'
import { setLocale } from '@workspace/core'
import nav from './locales/en/nav.json'
import common from './locales/en/common.json'
import table from './locales/en/table.json'
import assets from './locales/en/assets.json'
import logs from './locales/en/logs.json'
import documents from './locales/en/documents.json'
import people from './locales/en/people.json'
import records from './locales/en/records.json'
import renewals from './locales/en/renewals.json'
import collab from './locales/en/collab.json'
import account from './locales/en/account.json'
import users from './locales/en/users.json'
import types from './locales/en/types.json'
import imports from './locales/en/import.json'
import reports from './locales/en/reports.json'
import activity from './locales/en/activity.json'
import billing from './locales/en/billing.json'
import settings from './locales/en/settings.json'
import landing from './locales/en/landing.json'
import values from './locales/en/values.json'
import type { Language } from './languages'

export const resources = { nav, common, table, assets, logs, documents, people, records, renewals, collab, account, users, types, import: imports, reports, activity, billing, settings, landing, values } as const

const files = import.meta.glob<{ default: Record<string, unknown> }>(['./locales/*/*.json', '!./locales/en/*.json'])

void i18next.use(initReactI18next).init({
  lng: 'en',
  fallbackLng: 'en',
  defaultNS: 'common',
  resources: { en: resources },
  initAsync: false,
  interpolation: { escapeValue: false }, // React escapes
  react: { useSuspense: false },
})

// Dates and numbers: English follows the browser; Burmese is written with 1, 2, 3.
const LOCALES: Partial<Record<Language, string>> = { my: 'my-u-nu-latn' }

/** The locale for `toLocaleString` and `Intl`: always pass it, or Burmese pages show English dates. */
export const locale = () => LOCALES[i18next.language as Language]

/** Load a language's files (once) and switch to it. Rejects, changing nothing, when they cannot be fetched. */
export async function showLanguage(code: Language) {
  if (code !== 'en') {
    await Promise.all([...Object.keys(resources), 'server'].filter((ns) => !i18next.hasResourceBundle(code, ns)).map(async (ns) => {
      const load = files[`./locales/${code}/${ns}.json`]
      if (load) i18next.addResourceBundle(code, ns, (await load()).default)
    }))
  }
  await i18next.changeLanguage(code)
  setLocale(locale())
}

type Paths<T> = { [K in keyof T & string]: T[K] extends string ? (K extends `${infer P}_one` | `${infer P}_other` ? P : K) : `${K}.${Paths<T[K]>}` }[keyof T & string]
/** Every text, as `file:key`. */
export type TextKey = { [N in keyof typeof resources]: `${N}:${Paths<(typeof resources)[N]>}` }[keyof typeof resources]

/** The text for a key, with its {{placeholders}} filled in. Works anywhere, module constants included: the app's code
 *  loads after the language does, and changing language reloads the page (store/language.ts). */
export const tx = (key: TextKey, values?: Record<string, unknown>): string => String(i18next.t(key as never, values as never))

/** A stored English value (a status, condition, category) as it reads in this language. What people typed is returned as it is. */
export const shown = (value: string | null | undefined): string =>
  value ? (value in resources.values ? String(i18next.t(value as never, { ns: 'values', nsSeparator: false, keySeparator: false } as never)) : value) : ''

/** The same inside a sentence: English puts it in lower case. */
export const shownInline = (value: string) => shown(value).toLowerCase()

/** Stored values as options for a select or filter: saved in English, read in this language. */
export const shownOptions = (values: readonly string[]) => values.map((value) => ({ value, label: shown(value) }))

/* What the server says (error messages, activity labels, access levels, health checks) arrives in English.
   `server.json` lists every one by its English text; {{x}} stands for a name or number, {{said_x}} for a part
   that is itself one of these texts. The server's tests fail when a message is missing from the list. */
type Pattern = { match: RegExp; names: string[]; text: string }
let patterns: { language: string; list: Pattern[] } = { language: 'en', list: [] }
const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const patternsOf = (language: string, texts: Record<string, string>) => {
  if (patterns.language !== language) {
    const length = (s: string) => s.replace(/{{\w+}}/g, '').length
    patterns = {
      language,
      list: Object.keys(texts).filter((k) => k.includes('{{')).sort((a, b) => length(b) - length(a)).map((k) => ({
        match: new RegExp(`^${k.split(/{{\w+}}/).map(literal).join('(.+?)')}$`, 's'),
        names: [...k.matchAll(/{{(\w+)}}/g)].map((m) => m[1]),
        text: texts[k],
      })),
    }
  }
  return patterns.list
}

/** A text from the server in this language. Anything not on the list (what people typed) is returned as it is. */
export const said = (text: string | null | undefined): string => {
  const known = saidExactly(text)
  if (!text || i18next.language === 'en' || known !== text) return known
  for (const p of patternsOf(i18next.language, i18next.getResourceBundle(i18next.language, 'server') ?? {})) {
    const found = p.match.exec(text)
    if (!found) continue
    const parts = Object.fromEntries(p.names.map((name, i) => [name, name.startsWith('said_') ? said(found[i + 1]) : found[i + 1]]))
    return p.text.replace(/{{(\w+)}}/g, (_, name) => parts[name] ?? '')
  }
  return text
}

/** The same for whole texts only, where the text may also be something a person typed. */
export const saidExactly = (text: string | null | undefined): string => {
  if (!text || i18next.language === 'en') return text ?? ''
  const texts: Record<string, string> = i18next.getResourceBundle(i18next.language, 'server') ?? {}
  return Object.prototype.hasOwnProperty.call(texts, text) ? texts[text] : shown(text)
}
