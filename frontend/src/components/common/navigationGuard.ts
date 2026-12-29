type Ask = () => Promise<boolean>

const currentIndex = () => (window.history.state as { idx?: number } | null)?.idx ?? 0

let guard: { ask: Ask; position: number } | null = null
let returning = false

export function setNavigationGuard(ask: Ask | null) {
  guard = ask && { ask, position: currentIndex() }
}

// The listeners of the window run in the order they were added. App.tsx imports this file, so this one comes before
// the listener of the router and can hide the event from it: it goes back to the page, asks, then repeats the move.
window.addEventListener('popstate', e => {
  if (returning) {
    returning = false
    e.stopImmediatePropagation()
    return
  }
  if (!guard) return
  const { ask, position } = guard
  const delta = currentIndex() - position
  if (delta === 0) return
  e.stopImmediatePropagation()
  returning = true
  window.history.go(-delta)
  void ask().then(ok => {
    if (!ok) return
    guard = null
    window.history.go(delta)
  })
})
