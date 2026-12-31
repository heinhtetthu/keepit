import { tx } from '@/i18n'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { UserRound, KeyRound, LogOut, Settings } from 'lucide-react'
import { ThemeSegmented } from './ThemeToggle'
import Popover from '@/components/ui/popover'
import api from '@/lib/api'
import { useAuthStore } from '../store/auth'
import WorkspaceSwitcher from './WorkspaceSwitcher'

/** Top-bar user profile menu: My Profile · Change password · Sign out. */
export default function UserMenu() {
  const navigate = useNavigate()
  const { user, logout } = useAuthStore()

  const { data: avatarUrl } = useQuery({
    queryKey: ['me-avatar'],
    queryFn: async () => {
      const res = await api.get('/users/me/avatar', { responseType: 'blob' })
      return URL.createObjectURL(res.data)
    },
    enabled: !!user?.has_avatar,
    retry: false,
  })

  const initial = user?.name?.charAt(0).toUpperCase() || '?'
  const staff = !!user?.is_platform_admin
  // Keepit support visiting a workspace: a stand-in account that cannot own or join workspaces.
  const visit = user?.support

  return (
    <Popover
      align="right"
      panelClassName="w-72 p-1.5"
      trigger={
        <button
          className="press ml-1 inline-flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-gradient text-primary-foreground ring-2 ring-transparent transition-shadow hover:ring-primary/30"
          title={tx('nav:nameAccountMenu', { name: user?.name })}
          aria-haspopup="menu"
          aria-label={tx('nav:accountMenu')}
        >
          {avatarUrl ? (
            <img src={avatarUrl} alt="" className="h-full w-full object-cover" />
          ) : initial !== '?' ? (
            <span className="text-sm font-semibold">{initial}</span>
          ) : (
            <UserRound className="h-4 w-4 text-gray-400" />
          )}
        </button>
      }
    >
      {(close) => (
        <>
          <div className="mb-1 border-b px-2.5 pb-2.5 pt-2">
            <p className="truncate text-sm font-medium text-gray-900">{visit ? visit.staff_name : user?.name}</p>
            <p className="truncate text-xs text-gray-500">{visit ? tx('nav:keepitSupportInWorkspaceName', { workspace_name: visit.workspace_name }) : user?.email}</p>
            <ThemeSegmented className="mt-2.5" />
          </div>
          {!staff && !visit && <WorkspaceSwitcher close={close} />}
          {/* Account-level settings - available to every signed-in user (a support visit has no account of its own) */}
          {!visit && <><button
            className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 max-sm:py-3 text-sm hover:bg-gray-100 text-left"
            onClick={() => { close(); navigate(staff ? '/platform/settings/profile' : '/settings/profile') }}
          >
            <UserRound className="h-4 w-4 text-gray-400" />{' '}{tx('nav:myProfile')}
          </button>
          <button
            className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 max-sm:py-3 text-sm hover:bg-gray-100 text-left"
            onClick={() => { close(); navigate(staff ? '/platform/settings/security' : '/settings/security') }}
          >
            <KeyRound className="h-4 w-4 text-gray-400" />{' '}{tx('nav:passwordSecurity')}
          </button></>}
          <button
            className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 max-sm:py-3 text-sm hover:bg-gray-100 text-left"
            onClick={() => { close(); navigate(staff ? '/platform/settings/general' : '/settings') }}
          >
            <Settings className="h-4 w-4 text-gray-400" />{staff ? visit ? ` ${tx('nav:globalSettings')}` : ` ${tx('nav:globalSettings')}` : visit ? ` ${tx('nav:workspaceSettings')}` : ` ${tx('nav:allSettings')}`}
          </button>
          <button
            className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 max-sm:py-3 text-sm text-left text-red-600 hover:bg-red-50"
            onClick={async () => {
              close()
              try { await api.post('/auth/logout') }
              catch { return }
              logout()
              navigate('/login')
            }}
          >
            <LogOut className="h-4 w-4" />{' '}{tx('nav:signOut')}
          </button>
        </>
      )}
    </Popover>
  )
}
