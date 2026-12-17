import React, { useEffect, useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Circle,
  Crop,
  Eraser,
  EyeOff,
  GripHorizontal,
  GripVertical,
  Highlighter,
  MousePointer2,
  MoveUpRight,
  Pen,
  Sliders,
  Square,
  Sticker,
  Type
} from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { useNoteStore } from '../store/useNoteStore'
import type { EditorMode, HighlightColor, NoteColor, TapeColor } from '@shared/types'
import { useGlidingIndicator } from '../utils/useGlidingIndicator'
import { formatShortcutBinding } from '../utils/shortcuts'

const NOTE_COLORS: { id: NoteColor; label: string; cls: string }[] = [
  { id: 'transparent', label: '透明無框', cls: 'swatch-transparent' },
  { id: 'white', label: '純白底', cls: 'swatch-white' },
  { id: 'yellow', label: '暖黃底', cls: 'swatch-yellow' },
  { id: 'blue', label: '霧藍底', cls: 'swatch-blue' },
  { id: 'green', label: '薄荷底', cls: 'swatch-green' },
  { id: 'pink', label: '櫻粉底', cls: 'swatch-pink' }
]

const HIGHLIGHT_COLORS: { id: HighlightColor; label: string; cls: string; dot: string }[] = [
  { id: 'yellow', label: '暖黃螢光', cls: 'swatch-yellow', dot: '#facc15' },
  { id: 'green', label: '薄荷螢光', cls: 'swatch-green', dot: '#4ade80' },
  { id: 'blue', label: '晴藍螢光', cls: 'swatch-blue', dot: '#60a5fa' },
  { id: 'pink', label: '柔粉螢光', cls: 'swatch-pink', dot: '#f472b6' }
]

const DRAW_COLORS: { color: string; label: string }[] = [
  { color: '#C84B31', label: '朱紅' },
  { color: '#2563EB', label: '靛青' },
  { color: '#1F7A5C', label: '松綠' },
  { color: '#D97706', label: '琥珀' },
  { color: '#111113', label: '石墨' }
]

const TAPE_COLORS: { id: TapeColor; label: string; color: string }[] = [
  { id: 'blue', label: '霧藍', color: '#4B6B9B' },
  { id: 'yellow', label: '暖沙', color: '#C99B3B' },
  { id: 'pink', label: '豆沙', color: '#C4687F' },
  { id: 'mint', label: '松霧', color: '#3E8A70' }
]

type DrawSubMode = 'pen' | 'arrow' | 'rect' | 'ellipse' | 'eraser'
export type DockEdge = 'bottom' | 'top' | 'left' | 'right'

function isDrawTool(m: EditorMode): m is DrawSubMode {
  return m === 'pen' || m === 'arrow' || m === 'rect' || m === 'ellipse' || m === 'eraser'
}

function loadSavedDockEdge(): DockEdge {
  try {
    const v = window.localStorage.getItem('knote_dock_edge') as DockEdge | null
    if (v === 'bottom' || v === 'top' || v === 'left' || v === 'right') return v
  } catch {
    // ignore
  }
  return 'bottom'
}

export const PdfToolDock: React.FC = () => {
  const {
    mode,
    activeNoteColor,
    activeHighlightColor,
    activeDrawColor,
    activeDrawWidth,
    activeTapeColor,
    studyMode,
    linkingFromNoteId,
    linkingFromMarginPage,
    pendingWordAnchor,
    pendingLinkTarget,
    shortcuts,
    setMode,
    setActiveNoteColor,
    setActiveHighlightColor,
    setActiveDrawColor,
    setActiveDrawWidth,
    setActiveTapeColor,
    toggleStudyMode,
    revealAllTapes,
    hideAllTapes,
    cancelLinking
  } = useNoteStore(
    useShallow((s) => ({
      mode: s.mode,
      activeNoteColor: s.activeNoteColor,
      activeHighlightColor: s.activeHighlightColor,
      activeDrawColor: s.activeDrawColor,
      activeDrawWidth: s.activeDrawWidth,
      activeTapeColor: s.activeTapeColor,
      studyMode: s.studyMode,
      linkingFromNoteId: s.linkingFromNoteId,
      linkingFromMarginPage: s.linkingFromMarginPage,
      pendingWordAnchor: s.pendingWordAnchor,
      pendingLinkTarget: s.pendingLinkTarget,
      shortcuts: s.shortcuts,
      setMode: s.setMode,
      setActiveNoteColor: s.setActiveNoteColor,
      setActiveHighlightColor: s.setActiveHighlightColor,
      setActiveDrawColor: s.setActiveDrawColor,
      setActiveDrawWidth: s.setActiveDrawWidth,
      setActiveTapeColor: s.setActiveTapeColor,
      toggleStudyMode: s.toggleStudyMode,
      revealAllTapes: s.revealAllTapes,
      hideAllTapes: s.hideAllTapes,
      cancelLinking: s.cancelLinking
    }))
  )

  const anchorRef = useRef<HTMLDivElement | null>(null)
  const dockRef = useRef<HTMLDivElement | null>(null)
  const [lastDrawMode, setLastDrawMode] = useState<DrawSubMode>('pen')
  const [collapsed, setCollapsed] = useState(false)
  const [collapsing, setCollapsing] = useState(false)
  const collapseTimerRef = useRef<number | null>(null)
  const [dockEdge, setDockEdge] = useState<DockEdge>(loadSavedDockEdge)

  const handleCollapseDock = () => {
    if (collapsing || collapsed) return
    setCollapsing(true)
    if (collapseTimerRef.current !== null) window.clearTimeout(collapseTimerRef.current)
    collapseTimerRef.current = window.setTimeout(() => {
      collapseTimerRef.current = null
      setCollapsed(true)
      setCollapsing(false)
    }, 175)
  }

  const handleExpandDock = () => {
    if (collapseTimerRef.current !== null) {
      window.clearTimeout(collapseTimerRef.current)
      collapseTimerRef.current = null
    }
    setCollapsing(false)
    setCollapsed(false)
  }

  useEffect(() => {
    return () => {
      if (collapseTimerRef.current !== null) window.clearTimeout(collapseTimerRef.current)
    }
  }, [])
  const [dragState, setDragState] = useState<{
    x: number
    y: number
    previewEdge: DockEdge
  } | null>(null)
  const [parentWidth, setParentWidth] = useState(1200)

  useEffect(() => {
    if (mode === 'pen' || mode === 'arrow' || mode === 'rect' || mode === 'ellipse') {
      setLastDrawMode(mode)
    }
  }, [mode])

  // Track PDF column width so horizontal tool dock auto-compacts to icons on narrow split-screen panes!
  useEffect(() => {
    const parent = anchorRef.current?.parentElement
    if (!parent) return
    const check = () => setParentWidth(parent.clientWidth)
    check()
    const ro = new ResizeObserver(check)
    ro.observe(parent)
    return () => ro.disconnect()
  }, [])

  const isVertical = dockEdge === 'left' || dockEdge === 'right'
  const compactIconsOnly =
    isVertical || (dockEdge === 'top' && parentWidth < 860) || (!isVertical && parentWidth < 590)
  const compactTray = isVertical || parentWidth < 540

  const startDockDrag = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const parent = anchorRef.current?.parentElement
    if (!parent) return

    const parentRect = parent.getBoundingClientRect()
    const startX = e.clientX
    const startY = e.clientY
    let moved = false
    let latestEdge: DockEdge = dockEdge

    const computeEdge = (relX: number, relY: number): DockEdge => {
      const xPct = relX / Math.max(1, parentRect.width)
      const yPct = relY / Math.max(1, parentRect.height)
      if (xPct < 0.22) return 'left'
      if (xPct > 0.78) return 'right'
      if (yPct < 0.42) return 'top'
      return 'bottom'
    }

    const onMove = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 5) return
      moved = true
      const relX = Math.max(24, Math.min(parentRect.width - 24, ev.clientX - parentRect.left))
      const relY = Math.max(24, Math.min(parentRect.height - 24, ev.clientY - parentRect.top))
      latestEdge = computeEdge(relX, relY)
      setDragState({ x: relX, y: relY, previewEdge: latestEdge })
    }

    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      setDragState(null)
      if (moved) {
        setDockEdge(latestEdge)
        try {
          window.localStorage.setItem('knote_dock_edge', latestEdge)
        } catch {
          // ignore
        }
      }
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const isLinkingAnything =
    mode === 'link' ||
    Boolean(linkingFromNoteId) ||
    linkingFromMarginPage !== null ||
    Boolean(pendingWordAnchor)

  const inDrawGroup = isDrawTool(mode)
  const inStudyGroup = mode === 'tape' || studyMode

  const activeHlDot =
    HIGHLIGHT_COLORS.find((c) => c.id === activeHighlightColor)?.dot ?? '#facc15'

  const activeToolKey = isLinkingAnything
    ? 'link'
    : inDrawGroup
      ? 'draw'
      : inStudyGroup
        ? 'study'
        : mode

  const { activePill, hoverPill, onHoverTarget, onLeaveContainer } = useGlidingIndicator(
    dockRef,
    '.knote-dock-btn.active',
    [activeToolKey, dockEdge, compactIconsOnly, collapsed, Boolean(dragState)]
  )

  const renderDrawIcon = () => {
    if (mode === 'arrow') return <MoveUpRight size={14} strokeWidth={1.75} />
    if (mode === 'rect') return <Square size={14} strokeWidth={1.75} />
    if (mode === 'ellipse') return <Circle size={14} strokeWidth={1.75} />
    if (mode === 'eraser') return <Eraser size={14} strokeWidth={1.75} />
    return <Pen size={14} strokeWidth={1.75} />
  }

  const renderCollapseIcon = () => {
    if (dockEdge === 'top') return <ChevronUp size={13} />
    if (dockEdge === 'left') return <ChevronLeft size={13} />
    if (dockEdge === 'right') return <ChevronRight size={13} />
    return <ChevronDown size={13} />
  }

  let trayKind: 'none' | 'highlight' | 'type' | 'draw' | 'crop' | 'link' | 'study' = 'none'
  if (isLinkingAnything) trayKind = 'link'
  else if (mode === 'highlight') trayKind = 'highlight'
  else if (mode === 'type') trayKind = 'type'
  else if (inDrawGroup) trayKind = 'draw'
  else if (mode === 'crop') trayKind = 'crop'
  else if (inStudyGroup) trayKind = 'study'

  let linkPrompt = '拖框或選取投影片位置，即可精準完成雙向連結'
  if (pendingWordAnchor) {
    linkPrompt = `已選取「${pendingWordAnchor.text.slice(0, 16)}」→ 請選頁面文字或拖框`
  } else if (pendingLinkTarget) {
    linkPrompt = `已選取頁面區域 → 請在筆記中選字完成連結`
  }

  const trayNode =
    !collapsed && !dragState && trayKind !== 'none' ? (
      <div
        className={`knote-dock-tray ${isVertical ? 'is-vertical-tray' : ''} ${trayKind === 'link' ? 'is-link' : ''} ${collapsing ? 'is-dock-collapsing' : ''}`}
      >
        {trayKind === 'highlight' && (
          <>
            <div className={`gn-color-slots ${isVertical ? 'col' : ''}`}>
              {HIGHLIGHT_COLORS.map((c) => (
                <button
                  key={c.id}
                  className={`gn-swatch ${c.cls} ${activeHighlightColor === c.id ? 'active' : ''}`}
                  title={c.label}
                  onClick={() => setActiveHighlightColor(c.id)}
                />
              ))}
            </div>
            {!compactTray && <span className="knote-tray-hint">拖選文字即上色</span>}
          </>
        )}

        {trayKind === 'type' && (
          <>
            <div className={`gn-color-slots ${isVertical ? 'col' : ''}`}>
              {NOTE_COLORS.map((c) => (
                <button
                  key={c.id}
                  className={`gn-swatch ${c.cls} ${activeNoteColor === c.id ? 'active' : ''}`}
                  title={c.label}
                  onClick={() => setActiveNoteColor(c.id)}
                />
              ))}
            </div>
            {!compactTray && <span className="knote-tray-hint">點擊頁面任意處輸入</span>}
          </>
        )}

        {trayKind === 'draw' && (
          <>
            <div className={`gn-seg-group ${isVertical ? 'col' : ''}`}>
              <button
                className={`gn-seg-btn ${mode === 'pen' ? 'active' : ''}`}
                title="畫筆 (P)"
                onClick={() => setMode('pen')}
              >
                <Pen size={12} />
                {!compactTray && <span>畫筆</span>}
              </button>
              <button
                className={`gn-seg-btn ${mode === 'arrow' ? 'active' : ''}`}
                title="箭頭 (A)"
                onClick={() => setMode('arrow')}
              >
                <MoveUpRight size={12} />
                {!compactTray && <span>箭頭</span>}
              </button>
              <button
                className={`gn-seg-btn ${mode === 'rect' ? 'active' : ''}`}
                title="方框 (R)"
                onClick={() => setMode('rect')}
              >
                <Square size={12} />
              </button>
              <button
                className={`gn-seg-btn ${mode === 'ellipse' ? 'active' : ''}`}
                title="圓圈"
                onClick={() => setMode('ellipse')}
              >
                <Circle size={12} />
              </button>
              <button
                className={`gn-seg-btn ${mode === 'eraser' ? 'active' : ''}`}
                title="橡皮擦 (E)"
                onClick={() => setMode('eraser')}
              >
                <Eraser size={12} />
              </button>
            </div>
            {mode !== 'eraser' && (
              <>
                <span className={isVertical ? 'knote-h-sep' : 'gn-word-sep'} />
                <div className={`gn-color-slots ${isVertical ? 'col' : ''}`}>
                  {DRAW_COLORS.map((c) => (
                    <button
                      key={c.color}
                      className={`gn-swatch ${activeDrawColor === c.color ? 'active' : ''}`}
                      style={{ background: c.color }}
                      title={c.label}
                      onClick={() => setActiveDrawColor(c.color)}
                    />
                  ))}
                </div>
                <span className={isVertical ? 'knote-h-sep' : 'gn-word-sep'} />
                <div className={`gn-seg-group ${isVertical ? 'col' : ''}`}>
                  {[1.8, 2.8, 4.5].map((w, idx) => (
                    <button
                      key={w}
                      className={`gn-seg-btn ${Math.abs(activeDrawWidth - w) < 0.4 ? 'active' : ''}`}
                      title={['細', '中', '粗'][idx]}
                      onClick={() => setActiveDrawWidth(w)}
                    >
                      <span
                        className="knote-stroke-dot"
                        style={{ width: 4 + idx * 2.5, height: 4 + idx * 2.5 }}
                      />
                    </button>
                  ))}
                </div>
              </>
            )}
          </>
        )}

        {trayKind === 'crop' && (
          <span className="knote-tray-hint">拖曳框選圖表或段落，即可自由貼進筆記</span>
        )}

        {trayKind === 'link' && (
          <>
            <span className="knote-tray-hint">{linkPrompt}</span>
            <button
              className="gn-seg-btn"
              onClick={() => {
                cancelLinking()
                setMode('select')
              }}
            >
              結束
            </button>
          </>
        )}

        {trayKind === 'study' && (
          <>
            <div className={`gn-seg-group ${isVertical ? 'col' : ''}`}>
              <button
                className={`gn-seg-btn ${mode === 'tape' ? 'active' : ''}`}
                title="貼遮罩"
                onClick={() => setMode(mode === 'tape' ? 'select' : 'tape')}
              >
                <Sticker size={12} />
                {!compactTray && <span>貼遮罩</span>}
              </button>
              <button
                className={`gn-seg-btn ${studyMode ? 'active' : ''}`}
                title="遮蔽複習"
                onClick={toggleStudyMode}
              >
                <EyeOff size={12} />
                {!compactTray && <span>{studyMode ? '遮蔽中' : '遮蔽複習'}</span>}
              </button>
            </div>
            <div className={`gn-color-slots ${isVertical ? 'col' : ''}`}>
              {TAPE_COLORS.map((c) => (
                <button
                  key={c.id}
                  className={`gn-swatch ${activeTapeColor === c.id ? 'active' : ''}`}
                  style={{ background: c.color }}
                  title={c.label}
                  onClick={() => setActiveTapeColor(c.id)}
                />
              ))}
            </div>
            <button className="gn-seg-btn" onClick={hideAllTapes}>
              全遮
            </button>
            <button className="gn-seg-btn" onClick={revealAllTapes}>
              全顯
            </button>
          </>
        )}
      </div>
    ) : null

  // While dragging freely, follow cursor cleanly and show magnetic snap-zone ghost at the target edge!
  const anchorStyle: React.CSSProperties | undefined = dragState
    ? {
        left: `${dragState.x}px`,
        top: `${dragState.y}px`,
        right: 'auto',
        bottom: 'auto',
        transform: 'translate(-50%, -50%)'
      }
    : undefined

  const trayBeforeDock = dockEdge === 'bottom' || dockEdge === 'right'

  return (
    <div
      ref={anchorRef}
      className={`knote-dock-anchor edge-${dockEdge} ${dragState ? 'is-dragging' : ''}`}
      style={anchorStyle}
      onClick={(e) => e.stopPropagation()}
    >
      {trayBeforeDock && trayNode}

      {dragState ? (
        <div className="knote-dock is-dragging-compact" aria-label="拖曳調整工具列位置">
          <span className="knote-dock-grip is-active">
            <GripVertical size={12} />
          </span>
          <span className="knote-drag-pill-label">
            <Sliders size={12.5} strokeWidth={1.8} />
            <span>工具</span>
          </span>
        </div>
      ) : collapsed ? (
        <div className={`knote-dock is-collapsed is-dock-mini-enter ${isVertical ? 'is-vertical' : ''}`}>
          <span
            className="knote-dock-grip"
            title="拖曳至上／下／左／右四邊自動吸附"
            onPointerDown={startDockDrag}
          >
            {isVertical ? <GripHorizontal size={12} /> : <GripVertical size={12} />}
          </span>
          <button
            className={`knote-dock-btn ${isVertical ? 'icon-only' : ''}`}
            title="展開工具列"
            onClick={handleExpandDock}
          >
            <Sliders size={13} strokeWidth={1.75} />
            {!isVertical && <span>工具</span>}
          </button>
        </div>
      ) : (
        <div
          ref={dockRef}
          className={`knote-dock has-liquid-pill is-dock-expanded ${collapsing ? 'is-dock-collapsing' : ''} ${isVertical ? 'is-vertical' : ''}`}
          onPointerLeave={onLeaveContainer}
        >
            {/* Magnetic hover follower halo */}
            <span
              className={`knote-dock-hover-pill ${hoverPill.visible ? 'visible' : ''}`}
              aria-hidden="true"
              style={{
                width: `${hoverPill.w}px`,
                height: `${hoverPill.h}px`,
                transform: `translate3d(${hoverPill.x}px, ${hoverPill.y}px, 0)`
              }}
            />

            {/* Liquid spring active tool capsule */}
            <span
              className={`knote-dock-active-pill ${activePill.visible ? 'visible' : ''}`}
              aria-hidden="true"
              style={{
                width: `${activePill.w}px`,
                height: `${activePill.h}px`,
                transform: `translate3d(${activePill.x}px, ${activePill.y}px, 0)`
              }}
            />

            <span
              className="knote-dock-grip"
              title="拖曳至上／下／左／右四邊自動吸附（側邊自動轉直排）"
              onPointerDown={startDockDrag}
              onPointerEnter={() => onHoverTarget(null)}
            >
              {isVertical ? <GripHorizontal size={12} /> : <GripVertical size={12} />}
            </span>

            <button
              className={`knote-dock-btn tool-select ${compactIconsOnly ? 'icon-only' : ''} ${mode === 'select' && !isLinkingAnything ? 'active' : ''}`}
              title={`選取與瀏覽，雙擊空白處直接打字 (${formatShortcutBinding(shortcuts.toolSelect)})`}
              onPointerEnter={(e) => onHoverTarget(e.currentTarget)}
              onClick={() => {
                cancelLinking()
                setMode('select')
              }}
            >
              <MousePointer2 size={14} strokeWidth={1.75} />
              {!compactIconsOnly && <span>選取</span>}
            </button>

            <button
              className={`knote-dock-btn tool-hl ${compactIconsOnly ? 'icon-only' : ''} ${mode === 'highlight' ? 'active' : ''}`}
              title={`螢光筆 (${formatShortcutBinding(shortcuts.toolHighlight)})`}
              onPointerEnter={(e) => onHoverTarget(e.currentTarget)}
              onClick={() => setMode(mode === 'highlight' ? 'select' : 'highlight')}
            >
              <Highlighter size={14} strokeWidth={1.75} />
              {!compactIconsOnly && <span>螢光</span>}
              <span className="knote-dock-dot" style={{ background: activeHlDot }} />
            </button>

            <button
              className={`knote-dock-btn tool-type ${compactIconsOnly ? 'icon-only' : ''} ${mode === 'type' ? 'active' : ''}`}
              title={`文字標記 (${formatShortcutBinding(shortcuts.toolType)})`}
              onPointerEnter={(e) => onHoverTarget(e.currentTarget)}
              onClick={() => setMode(mode === 'type' ? 'select' : 'type')}
            >
              <Type size={14} strokeWidth={1.75} />
              {!compactIconsOnly && <span>文字</span>}
            </button>

            <button
              className={`knote-dock-btn tool-draw ${compactIconsOnly ? 'icon-only' : ''} ${inDrawGroup ? 'active' : ''}`}
              title={`畫筆、箭頭與圖形 (${formatShortcutBinding(shortcuts.toolPen)} / ${formatShortcutBinding(shortcuts.toolArrow)} / ${formatShortcutBinding(shortcuts.toolRect)} / ${formatShortcutBinding(shortcuts.toolEraser)})`}
              onPointerEnter={(e) => onHoverTarget(e.currentTarget)}
              onClick={() => setMode(inDrawGroup ? 'select' : lastDrawMode)}
            >
              {renderDrawIcon()}
              {!compactIconsOnly && <span>繪圖</span>}
              <span className="knote-dock-dot" style={{ background: activeDrawColor }} />
            </button>

            <button
              className={`knote-dock-btn tool-crop ${compactIconsOnly ? 'icon-only' : ''} ${mode === 'crop' ? 'active' : ''}`}
              title={`框選摘錄 (${formatShortcutBinding(shortcuts.toolCrop)})`}
              onPointerEnter={(e) => onHoverTarget(e.currentTarget)}
              onClick={() => setMode(mode === 'crop' ? 'select' : 'crop')}
            >
              <Crop size={14} strokeWidth={1.75} />
              {!compactIconsOnly && <span>摘錄</span>}
            </button>

            <span className={isVertical ? 'knote-h-sep' : 'knote-dock-sep'} />

            <button
              className={`knote-dock-btn tool-study ${compactIconsOnly ? 'icon-only' : ''} ${inStudyGroup ? 'active' : ''}`}
              title={`遮罩複習 (${formatShortcutBinding(shortcuts.toolTape)})`}
              onPointerEnter={(e) => onHoverTarget(e.currentTarget)}
              onClick={() => {
                if (inStudyGroup) {
                  if (mode === 'tape') setMode('select')
                  if (studyMode) toggleStudyMode()
                } else {
                  setMode('tape')
                }
              }}
            >
              <Sticker size={14} strokeWidth={1.75} />
              {!compactIconsOnly && <span>遮罩</span>}
            </button>

            <span className={isVertical ? 'knote-h-sep' : 'knote-dock-sep'} />

            <button
              className="knote-dock-collapse"
              title="收合工具列"
              onPointerEnter={() => onHoverTarget(null)}
              onClick={handleCollapseDock}
            >
              {renderCollapseIcon()}
            </button>
          </div>
        )}

      {!trayBeforeDock && trayNode}
    </div>
  )
}
