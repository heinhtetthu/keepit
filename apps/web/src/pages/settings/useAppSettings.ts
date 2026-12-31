import { useQuery } from '@tanstack/react-query'
import api from '@/lib/api'

export interface AppSettings { app_name: string; timezone: string; language: string; telegram_configured: boolean; frontend_url: string | null; version: string; released: string }

/** Workspace settings from GET /settings (name, timezone, version...). */
export function useAppSettings() {
  return useQuery<AppSettings>({ queryKey: ['app-settings'], queryFn: async () => (await api.get('/settings')).data, retry: 1 })
}
