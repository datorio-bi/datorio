import { Link, Routes, Route, useParams } from 'react-router-dom'
import '@/components/common/navigationGuard'
import { lazy, Suspense, useEffect, type ReactElement } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuthStore } from '@/store/authStore'

import ProtectedRoute from '@/components/auth/ProtectedRoute'
import PermissionRoute from '@/components/auth/PermissionRoute'
import LoginPage from '@/components/auth/LoginPage'
import AppLayout from '@/components/layout/AppLayout'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import ConfirmHost from '@/components/common/ConfirmHost'

// Pages are separate files loaded on first visit, so the first load does not carry the whole application
const ScheduleListPage = lazy(() => import('@/components/dashboard/ScheduleListPage'))
const ReportListPage = lazy(() => import('@/components/reports/ReportListPage'))
const ReportViewerPage = lazy(() => import('@/components/reports/ReportViewerPage'))
const QueryListPage = lazy(() => import('@/components/queries/QueryListPage'))
const DataSourceListPage = lazy(() => import('@/components/datasources/DataSourceListPage'))
const ScriptEditorPage = lazy(() => import('@/components/scripts/ScriptEditorPage'))
const ReportDesignerPage = lazy(() => import('@/components/designer/ReportDesignerPage'))
const EmbedViewerPage = lazy(() => import('@/components/embed/EmbedViewerPage'))
const AlertsPage = lazy(() => import('@/components/alerts/AlertsPage'))
const MonitoringPage = lazy(() => import('@/components/monitoring/MonitoringPage'))
const AdminPage = lazy(() => import('@/components/admin/AdminPage'))
const ChangePassword = lazy(() => import('@/components/admin/ChangePassword'))
const SharedWithMePage = lazy(() => import('@/components/sharing/SharedWithMePage'))
const WorkspacePage = lazy(() => import('@/components/workspace/WorkspacePage'))
const ModelListPage = lazy(() => import('@/components/modeling/ModelListPage'))
const ModelEditorPage = lazy(() => import('@/components/modeling/ModelEditorPage'))
const ExplorePage = lazy(() => import('@/components/modeling/ExplorePage'))
const TemplateGalleryPage = lazy(() => import('@/components/templates/TemplateGalleryPage'))
const ImportPage = lazy(() => import('@/components/imports/ImportPage'))

function NotFoundPage() {
  const { t } = useTranslation()
  return (
    <div className="min-h-screen flex items-center justify-center bg-surface-50 dark:bg-dark-surface-0 text-slate-500 dark:text-slate-400">
      <div className="text-center">
        <h1 className="text-6xl font-bold mb-4">404</h1>
        <p>{t('common.not_found.message')}</p>
        <Link to="/" className="btn-secondary mt-6">{t('nav.home')}</Link>
      </div>
    </div>
  )
}

// Another report starts from a clean state: parameters and loaded data of the previous one are not kept
function ReportViewerRoute() {
  const { id } = useParams()
  return <ReportViewerPage key={id} />
}

const guarded = (permission: string | string[], page: ReactElement) => (
  <PermissionRoute permission={permission}>{page}</PermissionRoute>
)

export default function App() {
  const checkAuth = useAuthStore(s => s.checkAuth)

  useEffect(() => { checkAuth() }, [checkAuth])

  return (
    <>
      <Suspense fallback={<LoadingSpinner className="min-h-screen" />}>
        <Routes>
          {/* Public */}
          <Route path="/login" element={<LoginPage />} />
          <Route path="/embed/:token" element={<EmbedViewerPage />} />

          {/* Protected */}
          <Route element={<ProtectedRoute />}>
            <Route element={<AppLayout />}>
              <Route path="/" element={<WorkspacePage />} />
              <Route path="/reports" element={guarded('REPORT_VIEW', <ReportListPage />)} />
              <Route path="/reports/new" element={guarded(['REPORT_EDIT', 'REPORT_CREATE'], <ReportDesignerPage />)} />
              <Route path="/reports/:id/edit" element={guarded(['REPORT_EDIT', 'REPORT_CREATE'], <ReportDesignerPage />)} />
              <Route path="/reports/:id" element={<ReportViewerRoute />} />
              <Route path="/queries" element={guarded('QUERY_EXECUTE', <QueryListPage />)} />
              <Route path="/datasources" element={guarded('DATASOURCE_VIEW', <DataSourceListPage />)} />
              <Route path="/schedules" element={guarded('SCHEDULE_MANAGE', <ScheduleListPage />)} />
              <Route path="/alerts" element={guarded('REPORT_VIEW', <AlertsPage />)} />
              <Route path="/monitoring" element={guarded('SYSTEM_ADMIN', <MonitoringPage />)} />
              <Route path="/scripts" element={guarded('SCRIPT_MANAGE', <ScriptEditorPage />)} />
              <Route path="/admin" element={guarded(['USER_MANAGE', 'SYSTEM_ADMIN'], <AdminPage />)} />
              <Route path="/profile/password" element={<ChangePassword />} />
              <Route path="/shared" element={<SharedWithMePage />} />
              <Route path="/models" element={guarded('REPORT_VIEW', <ModelListPage />)} />
              <Route path="/models/:id" element={guarded('REPORT_VIEW', <ModelEditorPage />)} />
              <Route path="/explore/:modelId" element={guarded('QUERY_EXECUTE', <ExplorePage />)} />
              <Route path="/templates" element={guarded('REPORT_VIEW', <TemplateGalleryPage />)} />
              <Route path="/import" element={guarded(['IMPORT_UPLOAD', 'IMPORT_MANAGE'], <ImportPage />)} />
            </Route>
          </Route>

          {/* 404 */}
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
      <ConfirmHost />
    </>
  )
}
