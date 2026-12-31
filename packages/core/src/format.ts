/** Formatting helpers with no DOM dependency. */

let locale: string | undefined
/** The locale dates and amounts are written in; unset follows the device. */
export const setLocale = (code: string | undefined) => { locale = code }

// Chrome and Edge ship without Burmese dates and would write them in English, so Keepit writes them itself.
const MY_MONTHS = ['ဇန်နဝါရီ', 'ဖေဖော်ဝါရီ', 'မတ်', 'ဧပြီ', 'မေ', 'ဇွန်', 'ဇူလိုင်', 'ဩဂုတ်', 'စက်တင်ဘာ', 'အောက်တိုဘာ', 'နိုဝင်ဘာ', 'ဒီဇင်ဘာ']
const MY_DAYS: Record<string, string> = { Sunday: 'တနင်္ဂနွေနေ့', Monday: 'တနင်္လာနေ့', Tuesday: 'အင်္ဂါနေ့', Wednesday: 'ဗုဒ္ဓဟူးနေ့', Thursday: 'ကြာသပတေးနေ့', Friday: 'သောကြာနေ့', Saturday: 'စနေနေ့' }
const burmese = () => !!locale?.startsWith('my')

function burmeseDate(d: Date, o: Intl.DateTimeFormatOptions): string {
  const date = o.dateStyle || o.day || o.month || o.year || o.weekday
  const time = o.timeStyle || o.hour || o.minute
  const want: Intl.DateTimeFormatOptions = {
    timeZone: o.timeZone,
    ...(o.dateStyle || o.day ? { day: 'numeric' } : {}),
    ...(o.dateStyle || o.month ? { month: 'numeric' } : {}),
    ...(o.dateStyle || o.year ? { year: 'numeric' } : {}),
    ...(o.dateStyle === 'full' || o.weekday ? { weekday: 'long' } : {}),
    ...(time ? { hour: 'numeric', minute: '2-digit' } : {}),
    ...(o.second || (o.timeStyle && o.timeStyle !== 'short') ? { second: '2-digit' } : {}),
  }
  const part = Object.fromEntries(new Intl.DateTimeFormat('en-US', want).formatToParts(d).map((x) => [x.type, x.value]))
  const day = [part.day, part.month && MY_MONTHS[Number(part.month) - 1], part.year].filter(Boolean).join(' ')
  return [
    part.weekday && MY_DAYS[part.weekday],
    date && day,
    time && `${part.hour}:${part.minute}${part.second ? `:${part.second}` : ''} ${part.dayPeriod}`,
  ].filter(Boolean).join('၊ ')
}

/** Dates and times as people read them in the chosen language. Use these, not `toLocaleString`, for a date. */
export const writeDate = (d: Date, o?: Intl.DateTimeFormatOptions): string =>
  burmese() ? burmeseDate(d, o ?? { dateStyle: 'medium' }) : d.toLocaleDateString(locale, o)
export const writeTime = (d: Date, o?: Intl.DateTimeFormatOptions): string =>
  burmese() ? burmeseDate(d, { timeStyle: 'short' }) : d.toLocaleTimeString(locale, o)
export const writeDateTime = (d: Date, o?: Intl.DateTimeFormatOptions): string =>
  burmese() ? burmeseDate(d, o ?? { dateStyle: 'medium', timeStyle: 'short' }) : d.toLocaleString(locale, o)

const MY_UNITS: Partial<Record<Intl.RelativeTimeFormatUnit, string>> = { second: 'စက္ကန့်', minute: 'မိနစ်', hour: 'နာရီ', day: 'ရက်', week: 'ပတ်', month: 'လ', year: 'နှစ်' }
/** "3 days ago", "yesterday", "in 2 hours". */
export function writeRelative(n: number, unit: Intl.RelativeTimeFormatUnit): string {
  if (!burmese()) return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(n, unit)
  if (unit === 'second' && Math.abs(n) < 10) return 'ယခုလေးတင်'
  if (unit === 'day' && Math.abs(n) <= 1) return n < 0 ? 'မနေ့က' : n > 0 ? 'မနက်ဖြန်' : 'ယနေ့'
  return n < 0 ? `လွန်ခဲ့သော ${-n} ${MY_UNITS[unit]}က` : `နောက် ${n} ${MY_UNITS[unit]}`
}

export function formatDate(value?: string | null): string {
  if (!value) return '-'
  const d = new Date(value.length === 10 ? `${value}T00:00:00` : value)
  return Number.isNaN(d.getTime()) ? value : writeDate(d, { year: 'numeric', month: 'short', day: 'numeric' })
}

export function formatMoney(amount?: string | number | null, currency?: string | null): string {
  if (amount === null || amount === undefined || amount === '') return '-'
  const n = typeof amount === 'number' ? amount : Number(amount)
  if (Number.isNaN(n)) return String(amount)
  const s = n.toLocaleString(locale, { maximumFractionDigits: 2 })
  return currency ? `${s} ${currency}` : s
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

export function todayISO(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function daysUntil(iso?: string | null): number | null {
  if (!iso) return null
  const ms = new Date(`${iso}T00:00:00`).getTime() - new Date(`${todayISO()}T00:00:00`).getTime()
  return Math.round(ms / 86_400_000)
}

/** Client-side preview of the server's auto product-number format. */
export function formatSerial(format: string, seq: number, date = new Date(), assetType = ''): string {
  const safe = Math.max(1, Math.floor(seq))
  return (format || '').replace(/\{([A-Za-z0-9:_-]*)\}/g, (_m, inner: string) => {
    if (/^SEQ(?::\d+)?$/.test(inner)) {
      const digits = inner.includes(':') ? Number(inner.split(':')[1]) || 4 : 4
      return String(safe).padStart(Math.min(Math.max(digits, 1), 10), '0')
    }
    if (inner === 'YY') return String(date.getFullYear()).slice(-2)
    if (inner === 'MM') return String(date.getMonth() + 1).padStart(2, '0')
    if (inner === 'DD') return String(date.getDate()).padStart(2, '0')
    if (inner === 'TYPE') return assetType.toUpperCase().replace(/[\s-]+/g, '_')
    return inner
  }).trim()
}

/** Minimal RFC-4180 CSV parser for bulk imports (no dependency). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = [], field = '', quoted = false
  const src = text.replace(/^﻿/, '')
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { field += '"'; i++ }
      else if (c === '"') quoted = false
      else field += c
    } else if (c === '"') quoted = true
    else if (c === ',') { row.push(field); field = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++
      row.push(field); field = ''
      if (row.some((v) => v.trim())) rows.push(row)
      row = []
    } else field += c
  }
  row.push(field)
  if (row.some((v) => v.trim())) rows.push(row)
  return rows
}

/** CSV rows -> objects keyed by normalized header (lowercase, spaces→_). */
export function csvToObjects(text: string): Record<string, string>[] {
  const [header, ...rest] = parseCsv(text)
  if (!header) return []
  const keys = header.map((h) => h.trim().toLowerCase().replace(/[\s/-]+/g, '_'))
  return rest.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])))
}
