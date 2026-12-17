import React, { useEffect, useRef, useState } from 'react'
import { ArrowRight, ChevronDown, Copy, Layers, Trash2 } from 'lucide-react'
import type { FloatingImage, HighlightRect } from '@shared/types'
import type { WordWrapMode } from './tiptap/extensions'
import { useNoteStore } from '../store/useNoteStore'
import { ImageLayoutPopover } from './ImageLayoutPopover'

interface FloatingImageCardProps {
  image: FloatingImage
  containerWidth: number
  containerHeight: number
  visualScale?: number
  maxRightRatio?: number
  forceSelected?: boolean
  onDeselect?: () => void
  onJumpToSlide: (page: number, rects?: HighlightRect[]) => void
  onConvertToInline?: (image: FloatingImage, wrapMode: WordWrapMode, cardRect?: DOMRect) => void
  onMoveToNote?: (image: FloatingImage) => void
}

export const FloatingImageCard: React.FC<FloatingImageCardProps> = ({
  image,
  containerWidth,
  containerHeight,
  visualScale = 1,
  maxRightRatio = 1.0,
  forceSelected = false,
  onDeselect,
  onJumpToSlide,
  onConvertToInline,
  onMoveToNote
}) => {
  const { moveFloatingImage, resizeFloatingImage, setFloatingImageLayer, deleteFloatingImage } =
    useNoteStore()
  const cardRef = useRef<HTMLDivElement | null>(null)
  const layoutBtnRef = useRef<HTMLButtonElement | null>(null)
  const [selected, setSelected] = useState(forceSelected)
  const [showLayoutPop, setShowLayoutPop] = useState(false)
  const [dragPos, setDragPos] = useState<{ xRatio: number; yRatio: number } | null>(null)
  const [resizeW, setResizeW] = useState<number | null>(null)
  const [draggingToNote, setDraggingToNote] = useState(false)

  useEffect(() => {
    if (forceSelected) setSelected(true)
  }, [forceSelected])

  const zLayer = image.zLayer ?? 'front'

  // Dismiss selection ONLY when clicking outside or pressing Escape; Delete/Backspace removes selected image
  useEffect(() => {
    if (!selected) return
    const onOutside = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null
      if (target?.closest('.knote-img-layout-popover')) return
      if (cardRef.current && !cardRef.current.contains(target as Node)) {
        setShowLayoutPop(false)
        setSelected(false)
        onDeselect?.()
      }
    }
    const onKey = (e: KeyboardEvent) => {
      const active = document.activeElement as HTMLElement | null
      const typing =
        active &&
        (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)
      if (e.key === 'Escape') {
        setShowLayoutPop(false)
        setSelected(false)
        onDeselect?.()
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && !typing) {
        e.preventDefault()
        setShowLayoutPop(false)
        deleteFloatingImage(image.scope, image.id)
        onDeselect?.()
      }
    }
    window.addEventListener('pointerdown', onOutside, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onOutside, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [selected, deleteFloatingImage, image.scope, image.id, onDeselect])

  const safeW = Math.max(0.14, Math.min(maxRightRatio - 0.02, resizeW !== null ? resizeW : image.widthRatio))
  const maxXForWidth = Math.max(0.01, maxRightRatio - safeW - 0.01)
  const effX = Math.max(0.01, Math.min(maxXForWidth, dragPos ? dragPos.xRatio : image.xRatio))
  const effY = Math.max(0.01, Math.min(0.94, dragPos ? dragPos.yRatio : image.yRatio))
  const effW = Math.max(0.14, Math.min(maxRightRatio - effX - 0.01, safeW))

  const startDrag = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    e.stopPropagation()
    setSelected(true)
    setShowLayoutPop(false)
    const startX = e.clientX
    const startY = e.clientY
    const origX = effX
    const origY = effY
    const curW = effW
    let moved = false
    let latestX = origX
    let latestY = origY
    let overNotePanel = false

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX
      const dy = ev.clientY - startY
      if (!moved && Math.hypot(dx, dy) < 4) return
      moved = true

      // Allow dragging a pinned PDF slide image directly across onto the right-side Notebook panel!
      if (image.scope === 'slide' && onMoveToNote) {
        const noteDesk = document.querySelector('.global-note-panel') as HTMLElement | null
        if (noteDesk) {
          const r = noteDesk.getBoundingClientRect()
          const isOver =
            ev.clientX >= r.left &&
            ev.clientX <= r.right &&
            ev.clientY >= r.top &&
            ev.clientY <= r.bottom
          if (isOver !== overNotePanel) {
            overNotePanel = isOver
            setDraggingToNote(isOver)
          }
          if (isOver) return
        }
      }

      const vScale = Math.max(0.1, visualScale)
      const clampMaxX = Math.max(0.01, maxRightRatio - curW - 0.01)
      latestX = Math.max(0.01, Math.min(clampMaxX, origX + dx / Math.max(1, containerWidth * vScale)))
      latestY = Math.max(0.01, Math.min(0.94, origY + dy / Math.max(1, containerHeight * vScale)))
      setDragPos({ xRatio: latestX, yRatio: latestY })
    }

    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      setDraggingToNote(false)
      if (overNotePanel && image.scope === 'slide' && onMoveToNote) {
        setDragPos(null)
        onMoveToNote(image)
        return
      }
      if (moved) {
        moveFloatingImage(image.scope, image.id, latestX, latestY)
        setDragPos(null)
      }
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const startResize = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    setSelected(true)
    setShowLayoutPop(false)
    const startX = e.clientX
    const origW = effW
    const maxAllowedW = Math.max(0.16, maxRightRatio - effX - 0.01)
    let latestW = origW

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX
      const vScale = Math.max(0.1, visualScale)
      latestW = Math.max(0.14, Math.min(maxAllowedW, origW + dx / Math.max(1, containerWidth * vScale)))
      setResizeW(latestW)
    }

    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      resizeFloatingImage(image.scope, image.id, latestW)
      setResizeW(null)
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const handleCopyImage = async (e: React.MouseEvent) => {
    e.stopPropagation()
    const ok = await window.api?.writeClipboardImage?.(image.dataUrl)
    window.dispatchEvent(
      new CustomEvent('knote:notify', {
        detail: ok ? '已複製高畫質圖片到剪貼簿' : '複製圖片失敗'
      })
    )
  }

  return (
    <div
      ref={cardRef}
      data-floating-img-id={image.id}
      className={`floating-img-card ${selected ? 'selected' : ''} layer-${zLayer} ${draggingToNote ? 'is-transfer-ready' : ''}`}
      style={{
        left: `${effX * containerWidth}px`,
        top: `${effY * containerHeight}px`,
        width: `${effW * containerWidth}px`
      }}
      onPointerDown={startDrag}
      onClick={(e) => {
        e.stopPropagation()
        setSelected(true)
      }}
    >
      <img src={image.dataUrl} alt={`P.${image.sourcePage}`} draggable={false} />

      {draggingToNote && (
        <div className="floating-img-transfer-badge">放開即可放入右側筆記</div>
      )}

      <div className="floating-img-bar" onPointerDown={(e) => e.stopPropagation()}>
        {image.scope === 'global' && (
          <>
            <button
              ref={layoutBtnRef}
              type="button"
              className={`floating-img-tool is-layout-btn ${showLayoutPop ? 'active' : ''}`}
              title="調整圖片版面配置（文字環繞 / 自由圖層）"
              onClick={(e) => {
                e.stopPropagation()
                setSelected(true)
                setShowLayoutPop((v) => !v)
              }}
            >
              <Layers size={11} />
              <span>版面</span>
              <ChevronDown size={10} />
            </button>

            <span className="gn-snip-sep" />

            <button
              type="button"
              className="floating-img-jump"
              title={`已自動連結：跳轉回第 ${image.sourcePage} 頁原位置`}
              onClick={(e) => {
                e.stopPropagation()
                onJumpToSlide(
                  image.sourcePage,
                  image.sourceRect ? [image.sourceRect] : undefined
                )
              }}
            >
              p.{image.sourcePage} ↗
            </button>
          </>
        )}

        {image.scope === 'slide' && onMoveToNote && (
          <>
            <button
              type="button"
              className="floating-img-tool is-move-note"
              title="將這張頁面截圖移入右側筆記（也可直接拖曳至筆記區）"
              onClick={(e) => {
                e.stopPropagation()
                onMoveToNote(image)
              }}
            >
              <ArrowRight size={11} />
              <span>放入筆記</span>
            </button>
            <span className="gn-snip-sep" />
          </>
        )}

        <button
          type="button"
          className="floating-img-icon-btn"
          title="複製高畫質圖片"
          onClick={handleCopyImage}
        >
          <Copy size={11} />
        </button>

        <button
          type="button"
          className="floating-img-del"
          title="刪除圖片 (Delete)"
          onClick={(e) => {
            e.stopPropagation()
            setShowLayoutPop(false)
            deleteFloatingImage(image.scope, image.id)
          }}
        >
          <Trash2 size={11} />
        </button>
      </div>

      {showLayoutPop && image.scope === 'global' && (
        <ImageLayoutPopover
          anchorEl={layoutBtnRef.current}
          activeMode={zLayer === 'back' ? 'float-back' : 'float-front'}
          onSelectWrap={(mode) => {
            if (onConvertToInline) {
              onConvertToInline(image, mode, cardRef.current?.getBoundingClientRect())
            }
          }}
          onSelectFloat={(layer) => {
            setFloatingImageLayer(image.scope, image.id, layer)
            if (layer === 'back') {
              setSelected(false)
              onDeselect?.()
            }
          }}
          onClose={() => setShowLayoutPop(false)}
        />
      )}

      <div
        className="floating-img-resizer"
        title="拖動調整圖片大小"
        onPointerDown={startResize}
      />
    </div>
  )
}
