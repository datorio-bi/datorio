import { create } from 'zustand'
import { authApi } from '@/api/auth'
import { SESSION_EXPIRED } from '@/api/client'
import i18n from '@/i18n'
import type { LoginRequest, User } from '@/types'

interface AuthState {
  user: User | null
  isAuthenticated: boolean
  isLoading: boolean
  login: (data: LoginRequest) => Promise<void>
  logout: () => void
  checkAuth: () => Promise<void>
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  isAuthenticated: !!localStorage.getItem('accessToken'),
  isLoading: true,

  login: async (data) => {
    const res = await authApi.login(data)
    localStorage.setItem('accessToken', res.accessToken)
    localStorage.setItem('refreshToken', res.refreshToken)
    let user
    try {
      user = await authApi.me()
    } catch (e) {
      // A login that cannot read its user does not stay half signed in
      localStorage.removeItem('accessToken')
      localStorage.removeItem('refreshToken')
      throw e
    }
    if (user.language) {
      i18n.changeLanguage(user.language)
      localStorage.setItem('language', user.language)
    } else if (res.language) {
      i18n.changeLanguage(res.language)
      localStorage.setItem('language', res.language)
    }
    set({ user, isAuthenticated: true })
  },

  logout: () => {
    localStorage.removeItem('accessToken')
    localStorage.removeItem('refreshToken')
    localStorage.removeItem('language')
    set({ user: null, isAuthenticated: false })
  },

  checkAuth: async () => {
    const token = localStorage.getItem('accessToken')
    if (!token) {
      set({ isLoading: false, isAuthenticated: false })
      return
    }
    try {
      const user = await authApi.me()
      if (user.language) {
        i18n.changeLanguage(user.language)
        localStorage.setItem('language', user.language)
      }
      set({ user, isAuthenticated: true, isLoading: false })
    } catch (e) {
      const status = (e as { response?: { status?: number } })?.response?.status
      if (e !== SESSION_EXPIRED && status !== 401) {
        // No answer or a server error says nothing about the session: keep it
        set({ isAuthenticated: true, isLoading: false })
        return
      }
      localStorage.removeItem('accessToken')
      localStorage.removeItem('refreshToken')
      set({ user: null, isAuthenticated: false, isLoading: false })
    }
  },
}))
