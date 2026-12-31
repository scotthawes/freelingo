'use client'

import { useEffect } from 'react'

export function ServiceWorkerRegister() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Registration failure (unsupported browser / insecure context) is
      // non-fatal: the app simply runs online-only as before.
    })
  }, [])

  return null
}
