import { useQuery } from '@tanstack/react-query'
import api from '@/lib/api'
import { useAuthStore } from '@/store/auth'
import { leavingPage } from '@/store/language'

export interface Membership { workspace_id: number; name: string; slug: string; plan: 'free' | 'pro'; is_admin: boolean; current: boolean; status?: 'active' | 'archived' | 'suspended' | 'closed' }

/** The workspaces the signed-in person belongs to (one email, several companies). */
export function useWorkspaces() {
  const userId = useAuthStore((s) => s.user?.id)
  return useQuery<Membership[]>({
    queryKey: ['my-workspaces', userId],
    queryFn: async () => (await api.get('/auth/workspaces')).data,
    enabled: !!userId,
    staleTime: 60_000,
  })
}

/** Store a new session and reload the app inside it, so no data from the previous workspace stays on screen. */
export async function enterSession(accessToken: string, to = '/dashboard') {
  localStorage.setItem('access_token', accessToken)
  const me = await api.get('/auth/me')
  leavingPage()
  useAuthStore.getState().login(me.data, accessToken, '')
  window.location.assign(to)
}

export async function switchWorkspace(workspaceId: number) {
  const r = await api.post('/auth/switch-workspace', { workspace_id: workspaceId })
  await enterSession(r.data.access_token)
}

export async function createWorkspace(companyName: string) {
  const r = await api.post('/auth/workspaces', { company_name: companyName })
  await enterSession(r.data.access_token, '/settings/plan')
}
