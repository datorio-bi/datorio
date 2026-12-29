import toast from 'react-hot-toast'
import { SESSION_EXPIRED } from '@/api/client'

interface ApiError {
  response?: { status?: number; data?: { message?: string } }
}

/** The message of the server, or the fallback when it sent none (no connection, proxy page) */
export function apiErrorMessage(err: unknown, fallback: string): string {
  return (err as ApiError)?.response?.data?.message || fallback
}

export function apiErrorStatus(err: unknown): number | undefined {
  return (err as ApiError)?.response?.status
}

/** Error toast of a failed request; an expired session already has its own */
export function toastApiError(err: unknown, fallback: string) {
  if (err === SESSION_EXPIRED) return
  toast.error(apiErrorMessage(err, fallback), { duration: 6000 })
}
