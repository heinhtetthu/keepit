import { tx } from '@/i18n'
import { todayISO, type Asset } from '@workspace/core'

/** Lifecycle stage from the replacement date (written-off assets are retired). */
export function lifecycleStage(a: Asset, today = todayISO()): { label: string; tone: string } {
  if (a.condition_status === 'Written-Off') return { label: tx('assets:retired'), tone: 'text-gray-400' }
  if (!a.replacement_due) return { label: tx('common:notSet'), tone: 'text-gray-400' }
  const days = (Date.parse(a.replacement_due) - Date.parse(today)) / 86_400_000
  if (days < 0) return { label: tx('assets:dueForReplacement'), tone: 'text-red-600 font-medium' }
  if (days < 183) return { label: tx('assets:replaceSoon'), tone: 'text-amber-700 font-medium' }
  return { label: tx('assets:inService'), tone: 'text-gray-700' }
}
/** Straight-line book value over the useful life. */
export function bookValue(a: Asset, today = todayISO()): number | null {
  if (a.purchase_cost == null || !a.purchase_date || !a.useful_life_months) return null
  const [y, m] = today.split('-').map(Number); const [py, pm] = a.purchase_date.split('-').map(Number)
  const months = Math.max(0, (y - py) * 12 + m - pm)
  return Math.round(Number(a.purchase_cost) * Math.max(0, 1 - months / a.useful_life_months) * 100) / 100
}
