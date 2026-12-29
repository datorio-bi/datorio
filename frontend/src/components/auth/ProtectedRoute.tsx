import { useEffect } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuthStore } from '@/store/authStore'
import LoadingSpinner from '@/components/common/LoadingSpinner'
import ErrorState from '@/components/common/ErrorState'

const RETRY_MS = 10_000

export default function ProtectedRoute() {
  const { user, isAuthenticated, isLoading, checkAuth } = useAuthStore()
  const location = useLocation()
  const { t } = useTranslation()

  // The session is kept while the server does not answer: ask again until it does
  const waiting = isAuthenticated && !isLoading && !user
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(checkAuth, RETRY_MS)
    return () => clearInterval(timer)
  }, [waiting, checkAuth])

  if (isLoading) return <LoadingSpinner className="min-h-screen" />
  // The login page sends the user back to the page they asked for
  if (!isAuthenticated) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface-50 dark:bg-dark-surface-0">
        <ErrorState message={t('auth.server_unavailable')} onRetry={checkAuth} />
      </div>
    )
  }

  return <Outlet />
}
