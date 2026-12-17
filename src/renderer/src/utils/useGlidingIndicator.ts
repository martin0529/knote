import { useCallback, useLayoutEffect, useRef, useState } from 'react'

export interface PillRect {
  x: number
  y: number
  w: number
  h: number
  visible: boolean
}

const HIDDEN_RECT: PillRect = { x: 0, y: 0, w: 0, h: 0, visible: false }

/**
 * Measures the active element inside a container and produces hardware-accelerated
 * translate3d + width/height coordinates for an Apple / Linear liquid gliding pill.
 */
export function useGlidingIndicator(
  containerRef: React.RefObject<HTMLElement | null>,
  activeSelector: string,
  deps: readonly unknown[]
) {
  const [activePill, setActivePill] = useState<PillRect>(HIDDEN_RECT)
  const [hoverPill, setHoverPill] = useState<PillRect>(HIDDEN_RECT)
  const hasMeasuredRef = useRef(false)

  const measureActive = useCallback(() => {
    const box = containerRef.current
    if (!box) return
    const target = box.querySelector(activeSelector) as HTMLElement | null
    if (!target) {
      setActivePill((prev) => (prev.visible ? HIDDEN_RECT : prev))
      return
    }
    const next: PillRect = {
      x: target.offsetLeft,
      y: target.offsetTop,
      w: target.offsetWidth,
      h: target.offsetHeight,
      visible: target.offsetWidth > 0 && target.offsetHeight > 0
    }
    setActivePill(next)
    hasMeasuredRef.current = true
  }, [containerRef, activeSelector])

  useLayoutEffect(() => {
    measureActive()
    const raf = requestAnimationFrame(measureActive)
    const box = containerRef.current
    if (!box || typeof ResizeObserver === 'undefined') {
      return () => cancelAnimationFrame(raf)
    }
    const ro = new ResizeObserver(measureActive)
    ro.observe(box)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measureActive, ...deps])

  const onHoverTarget = useCallback((el: HTMLElement | null) => {
    if (!el) {
      setHoverPill((prev) => (prev.visible ? { ...prev, visible: false } : prev))
      return
    }
    setHoverPill({
      x: el.offsetLeft,
      y: el.offsetTop,
      w: el.offsetWidth,
      h: el.offsetHeight,
      visible: true
    })
  }, [])

  const onLeaveContainer = useCallback(() => {
    setHoverPill((prev) => (prev.visible ? { ...prev, visible: false } : prev))
  }, [])

  return {
    activePill,
    hoverPill,
    hasMeasured: hasMeasuredRef.current,
    onHoverTarget,
    onLeaveContainer
  }
}
