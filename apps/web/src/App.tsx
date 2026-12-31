import { Suspense, useEffect, useState } from 'react'
import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAuthStore } from './store/auth'
import api from './lib/api'
import Layout from './components/Layout'
import ActivityLayout from './components/ActivityLayout'
import Login from './pages/Login'
import { BrandingEffect } from './lib/branding'
import { AppLoader, TopProgress, lazyPage } from './components/Progress'
const Home = lazyPage(() => import('./pages/Home'))
const Platform = lazyPage(() => import('./pages/platform/Platform'))
const PlatformLayout = lazyPage(() => import('./components/PlatformLayout'))
const Assets = lazyPage(() => import('./pages/assets/Assets'))
const AssetDetail = lazyPage(() => import('./pages/assets/AssetDetail'))
const ITLogs = lazyPage(() => import('./pages/assets/ITLogs'))
const QuickActions = lazyPage(() => import('./pages/assets/QuickActions'))
const Documents = lazyPage(() => import('./pages/assets/Documents'))
const EmployeeDetail = lazyPage(() => import('./pages/assets/EmployeeDetail'))
const SharedAccountDetail = lazyPage(() => import('./pages/assets/SharedAccountDetail'))
const EmployeesPage = lazyPage(() => import('./pages/assets/EmployeesPage'))
const ResetPassword = lazyPage(() => import('./pages/ResetPassword'))
const Signup = lazyPage(() => import('./pages/Signup'))
const Landing = lazyPage(() => import('./pages/Landing'))
const AcceptInvite = lazyPage(() => import('./pages/AcceptInvite'))
const VerifyEmail = lazyPage(() => import('./pages/Signup').then((m) => ({ default: m.VerifyEmail })))
const Records = lazyPage(() => import('./pages/Records'))
const RecordDetail = lazyPage(() => import('./pages/RecordDetail'))
const Renewals = lazyPage(() => import('./pages/Renewals'))
const AutoRenewalLog = lazyPage(() => import('./pages/AutoRenewalLog'))
const Reports = lazyPage(() => import('./pages/reports/Reports'))
const Notifications = lazyPage(() => import('./pages/Notifications'))
const RecordTypes = lazyPage(() => import('./pages/RecordTypes'))
const AuditLogs = lazyPage(() => import('./pages/AuditLogs'))
const Settings = lazyPage(() => import('./pages/Settings'))
const Inbox = lazyPage(() => import('./pages/Inbox'))
const TasksRedirect = lazyPage(() => import('./pages/Inbox').then((m) => ({ default: m.TasksRedirect })))
const NotFound = lazyPage(() => import('./pages/NotFound'))
const LegalPage = lazyPage(() => import('./pages/legal/LegalPage'))
const SystemGuide = lazyPage(() => import('./pages/SystemGuide'))
const Trash = lazyPage(() => import('./pages/Trash'))

function AuthBootstrap({ children }: { children: React.ReactNode }) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  const user = useAuthStore((s) => s.user)
  const setUser = useAuthStore((s) => s.setUser)
  const [booting, setBooting] = useState(false)

  useEffect(() => {
    if (isAuthenticated && !user) {
      setBooting(true)
      api.get('/auth/me')
        .then((res) => setUser(res.data))
        .catch(() => useAuthStore.getState().logout())
        .finally(() => setBooting(false))
    }
  }, [isAuthenticated, user, setUser])

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-gray-300 border-t-gray-800" />
      </div>
    )
  }
  return <>{children}</>
}

/** Keepit staff get the platform console's own shell; everyone else (and staff visiting
    a workspace as support) gets the workspace app. */
function AppShell() {
  const user = useAuthStore((s) => s.user)
  if (!user) return null
  return user.is_platform_admin ? <PlatformLayout /> : <Layout />
}

/** First part of every address the app answers (the routes below). Keep in step when adding a page. */
const APP_SECTIONS = new Set(['dashboard', 'inbox', 'assets', 'it-logs', 'quick-actions', 'documents', 'employees', 'asset-settings', 'records',
  'renewals', 'auto-renewals', 'reports', 'notifications', 'record-types', 'users', 'audit-logs', 'settings', 'system-guide', 'platform', 'trash', 'tasks'])

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  const { pathname, search } = useLocation()
  if (!isAuthenticated) {
    // Signed out: the front page is the landing page, an app page asks you to sign in (and returns you there),
    // and an address the app doesn't have is a 404, not a sign-in prompt.
    if (pathname === '/') return <Landing />
    if (!APP_SECTIONS.has(pathname.split('/')[1])) return <NotFound />
    return <Navigate to={`/login?next=${encodeURIComponent(pathname + search)}`} replace />
  }
  return <>{children}</>
}

/** Permission required to open each route. `null` = open to every signed-in user. */
const ROUTE_PERMISSIONS: { path: string; permission: string | null }[] = [
  { path: '/dashboard', permission: 'record.view' },
  { path: '/dashboard', permission: 'asset.view' },
  { path: '/records', permission: 'record.view' },
  { path: '/assets', permission: 'asset.view' },
  { path: '/it-logs', permission: 'itlog.view' },
  { path: '/documents', permission: 'document.view' },
  { path: '/employees', permission: 'employee.view' },
  { path: '/renewals', permission: 'reminder.view' },
  { path: '/reports', permission: 'report.view' },
  { path: '/reports', permission: 'asset.view' },
  { path: '/notifications', permission: 'notification.view' },
  { path: '/record-types', permission: 'record_type.view' },
  { path: '/users', permission: 'user.view' },
  { path: '/settings', permission: null },
]

function useFirstAllowedPath() {
  // Subscribe to the user so the answer updates once their permissions have loaded.
  const user = useAuthStore((s) => s.user)
  const hasPermission = useAuthStore((s) => s.hasPermission)
  if (!user) return null
  const first = ROUTE_PERMISSIONS.find((r) => !r.permission || hasPermission(r.permission))
  return first?.path || '/settings'
}

/** Sends the user to the first page they are allowed to open (once they have loaded). */
function HomeRedirect() {
  const firstAllowed = useFirstAllowedPath()
  const staff = useAuthStore((s) => !!s.user?.is_platform_admin)
  if (staff) return <Navigate to="/platform" replace />
  return firstAllowed ? <Navigate to={firstAllowed} replace /> : null
}

/** Hides a route entirely when the signed-in user lacks its permission. */
function RequirePermission({ permission, children }: { permission: string | string[] | null; children: React.ReactNode }) {
  const allowed = useAuthStore(({ hasPermission }) => !permission || (Array.isArray(permission) ? permission.some(hasPermission) : hasPermission(permission)))
  const navigate = useNavigate()
  const firstAllowed = useFirstAllowedPath()
  const loaded = useAuthStore((s) => !!s.user)

  if (allowed) return <>{children}</>
  if (!loaded) return null  // permissions not loaded yet: don't flash "Access denied"

  return (
    <div className="mx-auto mt-12 max-w-md rounded-lg border bg-white p-6 text-center shadow-sm">
      <h1 className="text-lg font-semibold text-gray-900">Access denied</h1>
      <p className="mt-1.5 text-sm text-gray-500">You don&apos;t have permission to view this page.</p>
      <button
        className="mt-4 rounded-md border border-input bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors"
        onClick={() => navigate(firstAllowed ?? '/settings')}
      >
        Go back
      </button>
    </div>
  )
}

function ActivityIndex() {
  const isSystemAdmin = useAuthStore(s => s.user?.is_superuser)
  const records = useAuthStore(s => s.hasPermission('record.view'))
  return isSystemAdmin ? <AuditLogs /> : <Navigate to={records ? '/audit-logs/auto-renewals' : '/audit-logs/trash'} replace />
}

export default function App() {
  return (
    <AuthBootstrap>
      <BrandingEffect />
      <TopProgress />
      <Suspense fallback={<AppLoader />}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/accept-invite" element={<AcceptInvite />} />
        <Route path="/signup" element={<Signup />} />
        <Route path="/welcome" element={<Landing />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/terms" element={<LegalPage doc="terms" />} />
        <Route path="/privacy" element={<LegalPage doc="privacy" />} />
        <Route path="/" element={<ProtectedRoute><AppShell /></ProtectedRoute>}>
          <Route index element={<HomeRedirect />} />
          <Route path="dashboard" element={<RequirePermission permission={['record.view', 'asset.view']}><Home /></RequirePermission>} />
          <Route path="assets" element={<RequirePermission permission="asset.view"><Assets /></RequirePermission>} />
          <Route path="assets/:id" element={<RequirePermission permission="asset.view"><AssetDetail /></RequirePermission>} />
          <Route path="it-logs" element={<RequirePermission permission="itlog.view"><ITLogs /></RequirePermission>} />
          <Route path="quick-actions" element={<RequirePermission permission={['asset.edit', 'record.edit', 'employee.manage']}><QuickActions /></RequirePermission>} />
          <Route path="documents" element={<RequirePermission permission="document.view"><Documents /></RequirePermission>} />
          <Route path="inbox" element={<Inbox />} />
          <Route path="tasks" element={<TasksRedirect />} />
          <Route path="employees" element={<RequirePermission permission={['employee.view', 'record.view']}><EmployeesPage /></RequirePermission>} />
          <Route path="employees/shared/:id" element={<RequirePermission permission={['employee.view', 'record.view']}><SharedAccountDetail /></RequirePermission>} />
          <Route path="employees/:id" element={<RequirePermission permission={['employee.view', 'record.view']}><EmployeeDetail /></RequirePermission>} />
          <Route path="asset-settings" element={<Navigate to="/settings/asset-lists" replace />} />
          <Route path="records" element={<RequirePermission permission="record.view"><Records /></RequirePermission>} />
          <Route path="records/:typeSlug" element={<RequirePermission permission="record.view"><Records /></RequirePermission>} />
          <Route path="records/:typeSlug/:id" element={<RequirePermission permission="record.view"><RecordDetail /></RequirePermission>} />
          <Route path="renewals" element={<RequirePermission permission="reminder.view"><Renewals /></RequirePermission>} />
          <Route path="auto-renewals" element={<Navigate to="/audit-logs/auto-renewals" replace />} />
          <Route path="reports" element={<RequirePermission permission={['report.view', 'asset.view', 'itlog.view']}><Reports /></RequirePermission>} />
          <Route path="notifications" element={<RequirePermission permission="notification.view"><Notifications /></RequirePermission>} />
          <Route path="record-types" element={<RequirePermission permission="record_type.view"><RecordTypes /></RequirePermission>} />
          <Route path="users" element={<Navigate to="/settings/users" replace />} />
          <Route path="audit-logs" element={<RequirePermission permission={['record.view', 'asset.view', 'document.view', 'itlog.view']}><ActivityLayout /></RequirePermission>}>
            <Route index element={<ActivityIndex />} />
            <Route path="auto-renewals" element={<RequirePermission permission="record.view"><AutoRenewalLog /></RequirePermission>} />
            <Route path="trash" element={<RequirePermission permission={['record.view', 'asset.view', 'document.view', 'itlog.view']}><Trash /></RequirePermission>} />
          </Route>
          <Route path="settings" element={<Settings />} />
          <Route path="settings/:section" element={<Settings />} />
          <Route path="system-guide" element={<SystemGuide />} />
          <Route path="platform" element={<Platform />} />
          <Route path="platform/workspaces/:id" element={<Platform />} />
          <Route path="platform/settings/:section" element={<Platform />} />
          <Route path="platform/:tab" element={<Platform />} />
          <Route path="trash" element={<Navigate to="/audit-logs/trash" replace />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
      </Suspense>
    </AuthBootstrap>
  )
}
