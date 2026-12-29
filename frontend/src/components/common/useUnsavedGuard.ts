import { useContext, useEffect } from 'react'
import { UNSAFE_NavigationContext } from 'react-router-dom'
import i18n from '@/i18n'
import { confirmDialog } from './confirmStore'
import { setNavigationGuard } from './navigationGuard'

const askToLeave = () => confirmDialog({
  title: i18n.t('common.discard_title'), message: i18n.t('common.discard_message'),
  confirmText: i18n.t('common.discard'), danger: true,
})

/** While `dirty`, asks before the page is closed or left by a link, a button or the Back button of the browser */
export function useUnsavedGuard(dirty: boolean) {
  const { navigator } = useContext(UNSAFE_NavigationContext)

  useEffect(() => {
    if (!dirty) return
    const onUnload = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', onUnload)
    setNavigationGuard(askToLeave)

    const { push, replace } = navigator
    const guarded = (original: typeof push): typeof push => (...args) => {
      void askToLeave().then(ok => { if (ok) original.apply(navigator, args) })
    }
    navigator.push = guarded(push)
    navigator.replace = guarded(replace)

    return () => {
      window.removeEventListener('beforeunload', onUnload)
      setNavigationGuard(null)
      navigator.push = push
      navigator.replace = replace
    }
  }, [dirty, navigator])
}
