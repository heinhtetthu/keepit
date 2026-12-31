/** The languages Keepit can be read in. `ready: false` keeps a new one out of a released
 *  build (developers still see it) until every screen is translated. */
export const LANGUAGES = [
  { code: 'en', name: 'English', ready: true },
  { code: 'my', name: 'မြန်မာ', ready: true },
] as const

export type Language = (typeof LANGUAGES)[number]['code']

export const offered = LANGUAGES.filter((l) => (l.ready as boolean) || import.meta.env.DEV)

/** The language to show: a saved one that is not offered here falls back to English. */
export const pick = (code: unknown): Language => offered.find((l) => l.code === code)?.code ?? 'en'
