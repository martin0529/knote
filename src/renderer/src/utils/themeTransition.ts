import { flushSync } from 'react-dom'

type ViewTransitionDoc = Document & {
  startViewTransition?: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> }
}

/**
 * Smooth radial-reveal theme transition using Chromium's View Transitions API (Electron 35),
 * falling back cleanly to a subtle CSS color transition when reduced motion is enabled.
 */
export function runThemeTransition(
  applyThemeChange: () => void,
  origin?: { clientX: number; clientY: number } | null
): void {
  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches

  const doc = document as ViewTransitionDoc
  if (prefersReduced || typeof doc.startViewTransition !== 'function') {
    document.documentElement.classList.add('knote-theme-fading')
    applyThemeChange()
    window.setTimeout(() => {
      document.documentElement.classList.remove('knote-theme-fading')
    }, 320)
    return
  }

  const x = origin?.clientX ?? window.innerWidth / 2
  const y = origin?.clientY ?? window.innerHeight / 2
  const endRadius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y)
  )

  document.documentElement.classList.add('knote-theme-vt')
  const transition = doc.startViewTransition(() => {
    flushSync(() => {
      applyThemeChange()
    })
  })

  transition.ready
    .then(() => {
      document.documentElement.animate(
        {
          clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${endRadius}px at ${x}px ${y}px)`]
        },
        {
          duration: 380,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          pseudoElement: '::view-transition-new(root)'
        }
      )
    })
    .catch(() => undefined)

  transition.finished
    .finally(() => {
      document.documentElement.classList.remove('knote-theme-vt')
    })
    .catch(() => undefined)
}
