import { useQuery } from '@tanstack/react-query'
import api from '@/lib/api'
import { useAuthStore } from '@/store/auth'

export type PlanFeature = 'ai' | 'api_tokens' | 'sso' | 'branding' | 'exports' | 'reminders' | 'custom_email'
export type PlanLimit = 'users' | 'assets' | 'records' | 'record_types' | 'documents'

export interface PlanSummary {
  workspace: { id: number; name: string; slug: string }
  plan: 'free' | 'pro'
  stored_plan: string
  expires_at: string | null
  is_demo: boolean
  limits: Record<PlanLimit, number> | null
  usage: Record<PlanLimit, number>
  features: Record<PlanFeature, boolean>
  feature_labels: Record<PlanFeature, string>
}

/** This workspace's plan, Free limits and usage (GET /workspace/plan). */
export function usePlan() {
  const userId = useAuthStore((s) => s.user?.id)
  return useQuery<PlanSummary>({
    queryKey: ['workspace-plan', userId],
    queryFn: async () => (await api.get('/workspace/plan')).data,
    enabled: !!userId,
    staleTime: 60_000,
  })
}

/** True while the plan is loading or includes the feature, so nothing flickers locked. */
export function useHasFeature(feature: PlanFeature): boolean {
  const { data } = usePlan()
  return data ? data.features[feature] : true
}

export const openUpgrade = (message?: string) =>
  window.dispatchEvent(new CustomEvent('keepit:upgrade', { detail: { message } }))
