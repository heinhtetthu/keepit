import { create } from 'zustand'

interface User {
  id: number
  email: string
  username?: string | null
  name: string
  has_avatar?: boolean
  is_superuser: boolean
  /** Created the workspace; a system administrator other admins cannot remove. */
  is_owner?: boolean
  /** The person's light/dark choice (same in every workspace). */
  theme?: 'light' | 'dark' | 'system'
  /** The language of the emails they get. Screens: store/language.ts, per device. */
  language?: string
  permissions: string[]
  must_change_password?: boolean
  /** {record_type_id: 'view' | 'edit'}; null = edit everywhere (system administrator). */
  record_type_access?: Record<string, 'view' | 'edit'> | null
  roles: string[]
  /** Keepit staff: may open the platform console. */
  is_platform_admin?: boolean
  /** Keepit's owner: adds and removes platform admins. */
  is_platform_owner?: boolean
  /** Set while Keepit staff work inside this workspace as support. */
  support?: { staff_name: string; reason: string; expires_at: string; workspace_name: string } | null
}

interface AuthState {
  user: User | null
  isAuthenticated: boolean
  login: (user: User, accessToken: string, refreshToken: string) => void
  setUser: (user: User) => void
  logout: () => void
  hasPermission: (permission: string) => boolean
  /** Role permission AND an Edit grant on this record type. */
  canInType: (permission: string, recordTypeId: number | undefined) => boolean
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  isAuthenticated: !!localStorage.getItem('access_token'),
  login: (user, accessToken, _refreshToken) => {
    localStorage.setItem('access_token', accessToken)
    localStorage.removeItem('refresh_token')
    set({ user, isAuthenticated: true })
  },
  setUser: (user) => set({ user }),
  logout: () => {
    localStorage.removeItem('access_token')
    localStorage.removeItem('refresh_token')
    set({ user: null, isAuthenticated: false })
  },
  canInType: (permission, recordTypeId) => {
    const { user } = get()
    if (!user) return false
    if (user.is_superuser) return true
    if (!user.permissions.includes(permission)) return false
    if (permission === 'record.view') return true
    const map = user.record_type_access
    return map == null || (recordTypeId !== undefined && map[String(recordTypeId)] === 'edit')
  },
  hasPermission: (permission) => {
    const { user } = get()
    if (!user) return false
    if (user.is_superuser) return true
    return user.permissions.includes(permission)
  },
}))

/** A browser-storage key that belongs to the signed-in workspace account, so list
    views and other choices never carry over to another workspace. */
export const userKey = (name: string) => {
  const id = useAuthStore.getState().user?.id
  return id ? `${name}:${id}` : name
}
