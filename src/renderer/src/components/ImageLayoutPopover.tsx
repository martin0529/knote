import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlignCenter, AlignLeft, AlignRight } from 'lucide-react'
import type { WordWrapMode } from './tiptap/extensions'

export type ImageLayoutActiveMode =
  | 'top-bottom'
  | 'wrap-left'
  | 'wrap-right'
  | 'float-front'
  | 'float-back'

interface ImageLayoutPopoverProps {
  anchorEl: HTMLElement | null
  activeMode: ImageLayoutActiveMode
  align?: 'left' | 'center' | 'right'
  onSelectWrap: (mode: WordWrapMode) => void
  onSelectAlign?: (align: 'left' | 'center' | 'right') => void
  onSelectFloat: (layer: 'front' | 'back') => void
  onClose: () => void
}

const POP_W = 246
const POP_H = 228

/**
 * Shared Word + GoodNotes Visual Image Layout Popover.
 * Portal-rendered to document.body with strict viewport clamping so it NEVER clips off-screen.
 */
export const ImageLayoutPopover: React.FC<ImageLayoutPopoverProps> = ({
  anchorEl,
  activeMode,
  align = 'left',
  onSelectWrap,
  onSelectAlign,
  onSelectFloat,
  onClose
}) => {
  const popRef = useRef<HTMLDivElement | null>(null)
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 80, left: 80 })

  useLayoutEffect(() => {
    if (!anchorEl) return
    const r = anchorEl.getBoundingClientRect()
    const left = Math.max(12, Math.min(window.innerWidth - POP_W - 12, r.left))
    const fitsBelow = r.bottom + 8 + POP_H <= window.innerHeight - 10
    const top = fitsBelow ? r.bottom + 8 : Math.max(44, r.top - POP_H - 8)
    setPos({ top, left })
  }, [anchorEl])

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null
      if (!target) return
      if (popRef.current?.contains(target)) return
      if (anchorEl?.contains(target)) return
      onClose()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [anchorEl, onClose])

  if (!anchorEl) return null

  return createPortal(
    <div
      ref={popRef}
      className="knote-img-layout-popover"
      style={{ top: `${pos.top}px`, left: `${pos.left}px`, width: `${POP_W}px` }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="knote-layout-sec-title">段落文字環繞（Word 排版）</div>
      <div className="knote-layout-grid is-3">
        <button
          type="button"
          className={`knote-layout-tile ${activeMode === 'top-bottom' ? 'active' : ''}`}
          title="圖片單獨佔行，將文字上下排開"
          onClick={() => {
            onSelectWrap('top-bottom')
            onClose()
          }}
        >
          <svg viewBox="0 0 36 28" width="32" height="24" aria-hidden="true">
            <line x1="4" y1="4" x2="32" y2="4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" opacity="0.45" />
            <rect x="9" y="8.5" width="18" height="11" rx="2" fill="var(--gn-blue)" opacity="0.88" />
            <line x1="4" y1="24" x2="32" y2="24" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" opacity="0.45" />
          </svg>
          <span>上下排開</span>
        </button>

        <button
          type="button"
          className={`knote-layout-tile ${activeMode === 'wrap-left' ? 'active' : ''}`}
          title="圖片靠左，文字自動繞行右側"
          onClick={() => {
            onSelectWrap('wrap-left')
            onClose()
          }}
        >
          <svg viewBox="0 0 36 28" width="32" height="24" aria-hidden="true">
            <rect x="4" y="4" width="14" height="13" rx="2" fill="var(--gn-blue)" opacity="0.88" />
            <line x1="21" y1="6" x2="32" y2="6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" opacity="0.5" />
            <line x1="21" y1="11" x2="32" y2="11" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" opacity="0.5" />
            <line x1="21" y1="16" x2="30" y2="16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" opacity="0.5" />
            <line x1="4" y1="22.5" x2="32" y2="22.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" opacity="0.4" />
          </svg>
          <span>左文繞圖</span>
        </button>

        <button
          type="button"
          className={`knote-layout-tile ${activeMode === 'wrap-right' ? 'active' : ''}`}
          title="圖片靠右，文字自動繞行左側"
          onClick={() => {
            onSelectWrap('wrap-right')
            onClose()
          }}
        >
          <svg viewBox="0 0 36 28" width="32" height="24" aria-hidden="true">
            <rect x="18" y="4" width="14" height="13" rx="2" fill="var(--gn-blue)" opacity="0.88" />
            <line x1="4" y1="6" x2="15" y2="6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" opacity="0.5" />
            <line x1="4" y1="11" x2="15" y2="11" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" opacity="0.5" />
            <line x1="4" y1="16" x2="13" y2="16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" opacity="0.5" />
            <line x1="4" y1="22.5" x2="32" y2="22.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" opacity="0.4" />
          </svg>
          <span>右文繞圖</span>
        </button>
      </div>

      {activeMode === 'top-bottom' && onSelectAlign && (
        <div className="knote-layout-align-row">
          <span>水平對齊</span>
          <div className="knote-layout-align-seg">
            <button
              type="button"
              className={align === 'left' ? 'active' : ''}
              title="靠左"
              onClick={() => onSelectAlign('left')}
            >
              <AlignLeft size={12} />
            </button>
            <button
              type="button"
              className={align === 'center' ? 'active' : ''}
              title="置中"
              onClick={() => onSelectAlign('center')}
            >
              <AlignCenter size={12} />
            </button>
            <button
              type="button"
              className={align === 'right' ? 'active' : ''}
              title="靠右"
              onClick={() => onSelectAlign('right')}
            >
              <AlignRight size={12} />
            </button>
          </div>
        </div>
      )}

      <div className="knote-layout-divider" />
      <div className="knote-layout-sec-title">自由擺放（GoodNotes 圖層）</div>
      <div className="knote-layout-grid is-2">
        <button
          type="button"
          className={`knote-layout-tile ${activeMode === 'float-front' ? 'active' : ''}`}
          title="圖片自由拖曳，浮於文字上方"
          onClick={() => {
            onSelectFloat('front')
            onClose()
          }}
        >
          <svg viewBox="0 0 36 28" width="32" height="24" aria-hidden="true">
            <line x1="4" y1="6" x2="32" y2="6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity="0.3" />
            <line x1="4" y1="12" x2="32" y2="12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity="0.3" />
            <line x1="4" y1="18" x2="32" y2="18" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity="0.3" />
            <line x1="4" y1="24" x2="32" y2="24" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity="0.3" />
            <rect x="9" y="7" width="18" height="14" rx="2.5" fill="var(--gn-blue)" stroke="var(--bg-surface)" strokeWidth="1.5" />
          </svg>
          <span>浮於文字上方</span>
        </button>

        <button
          type="button"
          className={`knote-layout-tile ${activeMode === 'float-back' ? 'active' : ''}`}
          title="圖片自由拖曳，襯於文字下方（不影響打字）"
          onClick={() => {
            onSelectFloat('back')
            onClose()
          }}
        >
          <svg viewBox="0 0 36 28" width="32" height="24" aria-hidden="true">
            <rect x="9" y="7" width="18" height="14" rx="2.5" fill="var(--gn-blue)" opacity="0.28" />
            <line x1="4" y1="7" x2="32" y2="7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" opacity="0.72" />
            <line x1="4" y1="13" x2="32" y2="13" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" opacity="0.72" />
            <line x1="4" y1="19" x2="32" y2="19" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" opacity="0.72" />
            <line x1="4" y1="24" x2="26" y2="24" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" opacity="0.55" />
          </svg>
          <span>襯於文字下方</span>
        </button>
      </div>
    </div>,
    document.body
  )
}
