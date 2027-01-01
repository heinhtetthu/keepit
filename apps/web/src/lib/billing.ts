import { tx } from '@/i18n'
import { writeDate } from '@workspace/core'
import { useQuery } from '@tanstack/react-query'
import api from '@/lib/api'
import { useAuthStore } from '@/store/auth'

export type PaymentStatus = 'pending' | 'approved' | 'rejected' | 'cancelled'
export interface PaymentMethod {
  id: number; kind: 'kbzpay' | 'wavepay' | 'ayapay' | 'bank'; kind_label: string; label: string
  account_name: string | null; account_number: string | null; bank_name: string | null; instructions: string | null
  has_qr: boolean; active: boolean; sort_order: number
}
export interface Payment {
  id: number; workspace_id: number; workspace_name?: string; amount: number; currency: string; years: number
  method_label: string; reference: string | null; slip_name: string; status: PaymentStatus
  submitted_by_name: string | null; reviewed_by_name: string | null; reviewed_at: string | null; review_note: string | null
  period_start: string | null; period_end: string | null; receipt_number: string | null; created_at: string
}
export interface BillingOverview {
  price: { amount: number; currency: string; effective_from: string }
  methods: PaymentMethod[]
  payments: Payment[]
  can_pay: boolean
}

export const money = (amount: number, currency = 'MMK') => `${currency} ${amount.toLocaleString('en-US')}`
export const day = (iso: string | null | undefined) => (iso ? writeDate(new Date(iso), { day: 'numeric', month: 'short', year: 'numeric' }) : '')

export const STATUS_BADGE: Record<PaymentStatus, { label: string; variant: 'warning' | 'success' | 'destructive' | 'secondary' }> = {
  pending: { label: tx('billing:waitingForReview'), variant: 'warning' },
  approved: { label: tx('billing:approved'), variant: 'success' },
  rejected: { label: tx('billing:notAccepted'), variant: 'destructive' },
  cancelled: { label: tx('billing:cancelled'), variant: 'secondary' },
}

/** Price, payment methods and this workspace's payments (GET /billing). */
export function useBilling() {
  const userId = useAuthStore((s) => s.user?.id)
  return useQuery<BillingOverview>({
    queryKey: ['billing', userId],
    queryFn: async () => (await api.get('/billing')).data,
    enabled: !!userId,
  })
}

/** An authenticated file as an object URL (QR codes, slips), cached by React Query. */
export function useFileUrl(path: string | null) {
  return useQuery({
    queryKey: ['file-url', path],
    queryFn: async () => URL.createObjectURL((await api.get(path!, { responseType: 'blob' })).data),
    enabled: !!path,
    staleTime: Infinity,
  })
}

export async function saveFile(path: string, filename: string) {
  saveBlob((await api.get(path, { responseType: 'blob' })).data, filename)
}

export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = filename; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
