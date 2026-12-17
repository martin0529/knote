import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Maximize2, Minus, Plus } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { useNoteStore } from '../store/useNoteStore'

interface StatusBarProps {
  scrollContainerRef?: React.RefObject<HTMLElement | null>
}

export const StatusBar: React.FC<StatusBarProps> = ({ scrollContainerRef }) => {
  const {
    numPages,
    currentPage,
    scale,
    saveStatus,
    searchOpen,
    showStatusHud,
    showZoomHud,
    setScale
  } = useNoteStore(
    useShallow((s) => ({
      numPages: s.numPages,
      currentPage: s.currentPage,
      scale: s.scale,
      saveStatus: s.saveStatus,
      searchOpen: s.searchOpen,
      showStatusHud: s.showStatusHud,
      showZoomHud: s.showZoomHud,
      setScale: s.setScale
    }))
  )

  const [editingPage, setEditingPage] = useState(false)
  const [pageInput, setPageInput] = useState('')
  const [hudVisible, setHudVisible] = useState(false)
  const [liveScalePreview, setLiveScalePreview] = useState<number | null>(null)

  const hideTimerRef = useRef<number | null>(null)
  const hoveringHudRef = useRef(false)
  const editingPageRef = useRef(false)
  const didMountRef = useRef(false)
  const prevScaleRef = useRef(scale)
  const prevPageRef = useRef(currentPage)

  editingPageRef.current = editingPage

  const scheduleHide = useCallback((delayMs = 1600) => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current)
      hideTimerRef.current = null
    }
    hideTimerRef.current = window.setTimeout(() => {
      hideTimerRef.current = null
      if (!hoveringHudRef.current && !editingPageRef.current) {
        setHudVisible(false)
      }
    }, delayMs)
  }, [])

  const revealHud = useCallback(
    (delayMs = 1600) => {
      setHudVisible(true)
      scheduleHide(delayMs)
    },
    [scheduleHide]
  )

  // Reveal HUD whenever scale or currentPage changes (after initial mount)
  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true
      prevScaleRef.current = scale
      prevPageRef.current = currentPage
      return
    }
    if (scale !== prevScaleRef.current || currentPage !== prevPageRef.current) {
      prevScaleRef.current = scale
      prevPageRef.current = currentPage
      setLiveScalePreview(null)
      revealHud(1700)
    }
  }, [scale, currentPage, revealHud])

  // Reveal HUD on scroll, live trackpad pinch zoom, or deliberate corner hover (non-blocking!)
  useEffect(() => {
    const scrollEl = scrollContainerRef?.current ?? null
    const centerCol = scrollEl?.closest('.pdf-center-col') as HTMLElement | null

    const onScroll = () => revealHud(1600)

    const onZoomPreview = (e: Event) => {
      const detail = (e as CustomEvent<{ scale: number | null }>).detail
      setLiveScalePreview(detail?.scale ?? null)
      revealHud(1800)
    }

    const onPointerMove = (e: PointerEvent) => {
      if (e.buttons !== 0 || !centerCol) return
      const r = centerCol.getBoundingClientRect()
      const relX = e.clientX - r.left
      const relY = e.clientY - r.top
      const inTopStrip = relY >= 0 && relY <= 54
      const inLeftCorner = relX >= 0 && relX <= 178
      const inRightCorner = relX >= r.width - 178 && relX <= r.width
      if (inTopStrip && (inLeftCorner || inRightCorner)) {
        revealHud(1800)
      }
    }

    scrollEl?.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('knote:zoom-preview', onZoomPreview as EventListener)
    centerCol?.addEventListener('pointermove', onPointerMove, { passive: true })

    return () => {
      scrollEl?.removeEventListener('scroll', onScroll)
      window.removeEventListener('knote:zoom-preview', onZoomPreview as EventListener)
      centerCol?.removeEventListener('pointermove', onPointerMove)
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current)
        hideTimerRef.current = null
      }
    }
  }, [scrollContainerRef, revealHud])

  const handleHudEnter = () => {
    hoveringHudRef.current = true
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current)
      hideTimerRef.current = null
    }
  }

  const handleHudLeave = () => {
    hoveringHudRef.current = false
    if (!editingPageRef.current) {
      scheduleHide(1100)
    }
  }

  const saveLabel =
    saveStatus === 'saving' ? '儲存中…' : saveStatus === 'error' ? '儲存失敗' : '已自動儲存'

  const commitPageJump = () => {
    const target = parseInt(pageInput, 10)
    setEditingPage(false)
    scheduleHide(1400)
    if (!Number.isNaN(target) && numPages > 0) {
      const clamped = Math.max(1, Math.min(numPages, target))
      window.dispatchEvent(new CustomEvent('lecturenote:jump-page', { detail: { page: clamped } }))
    }
  }

  const displayScale = liveScalePreview ?? scale
  const isShown = hudVisible || editingPage

  if (!showStatusHud && !showZoomHud) {
    return null
  }

  return (
    <>
      {showStatusHud && (
        <div
          className={`gn-float-left ${isShown ? 'is-hud-visible' : ''}`}
          onPointerEnter={handleHudEnter}
          onPointerLeave={handleHudLeave}
        >
          {editingPage ? (
            <span className="gn-page-jump-wrap">
              <input
                type="number"
                min={1}
                max={numPages || 1}
                autoFocus
                className="gn-page-jump-input"
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value)}
                onBlur={commitPageJump}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitPageJump()
                  if (e.key === 'Escape') {
                    setEditingPage(false)
                    scheduleHide(1200)
                  }
                }}
              />
              <span>/ {numPages || '-'}</span>
            </span>
          ) : (
            <button
              className="gn-page-pill-btn"
              title="點擊輸入頁碼快速跳轉"
              onClick={() => {
                setPageInput(String(currentPage))
                setEditingPage(true)
              }}
            >
              {currentPage} / {numPages || '-'}
            </button>
          )}
          <span className="gn-float-sep" />
          <span className={`status-dot ${saveStatus}`} />
          <span>{saveLabel}</span>
        </div>
      )}

      {showZoomHud && (
        <div
          className={`gn-float-right ${isShown && !searchOpen ? 'is-hud-visible' : ''}`}
          onPointerEnter={handleHudEnter}
          onPointerLeave={handleHudLeave}
        >
          <button
            className="gn-zoom-btn"
            title="適合視窗寬度"
            onClick={() => {
              revealHud(1700)
              window.dispatchEvent(new CustomEvent('lecturenote:fit-width'))
            }}
          >
            <Maximize2 size={12} />
          </button>
          <button
            className="gn-zoom-btn"
            title="縮小 (Ctrl+-)"
            onClick={() => {
              revealHud(1700)
              setScale(scale - (scale <= 0.6 ? 0.08 : 0.15))
            }}
          >
            <Minus size={13} />
          </button>
          <button
            className="gn-zoom-btn"
            title="重設縮放 100% (Ctrl+0)"
            style={{ minWidth: 44 }}
            onClick={() => {
              revealHud(1700)
              setScale(1.0)
            }}
          >
            {Math.round(displayScale * 100)}%
          </button>
          <button
            className="gn-zoom-btn"
            title="放大 (Ctrl+=)"
            onClick={() => {
              revealHud(1700)
              setScale(scale + (scale < 0.6 ? 0.08 : 0.15))
            }}
          >
            <Plus size={13} />
          </button>
        </div>
      )}
    </>
  )
}
