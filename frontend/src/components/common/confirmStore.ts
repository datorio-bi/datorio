import { create } from 'zustand'

export interface ConfirmOptions {
  title: string
  message?: string
  confirmText?: string
  danger?: boolean
}

interface ConfirmState {
  request: (ConfirmOptions & { resolve: (ok: boolean) => void }) | null
}

export const useConfirmStore = create<ConfirmState>(() => ({ request: null }))

/** Asks in a dialog of the application; resolves to true when the user agreed */
export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  useConfirmStore.getState().request?.resolve(false)
  return new Promise(resolve => {
    useConfirmStore.setState({
      request: { ...options, resolve: ok => { useConfirmStore.setState({ request: null }); resolve(ok) } },
    })
  })
}
