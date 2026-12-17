import React, { useEffect, useRef, useState } from 'react'
import * as pdfjsLib from 'pdfjs-dist'
import type { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api'
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react'
import { useNoteStore, type SearchMatch } from '../store/useNoteStore'

interface PdfSearchBarProps {
  pdfDoc: PDFDocumentProxy | null
  onJumpToMatch: (match: SearchMatch) => void
}

export const PdfSearchBar: React.FC<PdfSearchBarProps> = ({ pdfDoc, onJumpToMatch }) => {
  const {
    searchOpen,
    searchQuery,
    searchMatches,
    activeSearchIndex,
    setSearchOpen,
    setSearchQuery,
    setSearchMatches,
    setActiveSearchIndex
  } = useNoteStore()

  const barRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [searching, setSearching] = useState(false)
  const [topOffset, setTopOffset] = useState(12)

  // Dynamically position search bar cleanly below a top-docked PdfToolDock (including any open sub-tray!)
  useEffect(() => {
    if (!searchOpen) return
    const barEl = barRef.current
    const centerCol = barEl?.closest('.pdf-center-col') as HTMLElement | null
    if (!centerCol) return

    let rafId: number | null = null
    let observedDock: Element | null = null
    const ro = new ResizeObserver(() => scheduleMeasure())

    const measure = () => {
      rafId = null
      const topDock = centerCol.querySelector('.knote-dock-anchor.edge-top') as HTMLElement | null
      if (topDock !== observedDock) {
        if (observedDock) ro.unobserve(observedDock)
        observedDock = topDock
        if (topDock) ro.observe(topDock)
      }
      let nextTop = 12
      if (topDock) {
        const colRect = centerCol.getBoundingClientRect()
        const dockRect = topDock.getBoundingClientRect()
        if (dockRect.height > 0) {
          nextTop = Math.max(12, Math.round(dockRect.bottom - colRect.top) + 8)
        }
      }
      setTopOffset((prev) => (prev === nextTop ? prev : nextTop))
    }

    const scheduleMeasure = () => {
      if (rafId === null) rafId = requestAnimationFrame(measure)
    }

    ro.observe(centerCol)
    const mo = new MutationObserver(scheduleMeasure)
    mo.observe(centerCol, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class']
    })

    measure()
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId)
      ro.disconnect()
      mo.disconnect()
    }
  }, [searchOpen])

  useEffect(() => {
    if (searchOpen) {
      requestAnimationFrame(() => {
        inputRef.current?.focus()
        inputRef.current?.select()
      })
    }
  }, [searchOpen])

  // Debounced full-PDF text search using PDF.js getTextContent
  useEffect(() => {
    if (!searchOpen || !pdfDoc) return
    const q = searchQuery.trim().toLowerCase()
    if (!q) {
      setSearchMatches([])
      return
    }

    let cancelled = false
    const timer = window.setTimeout(async () => {
      setSearching(true)
      try {
        const results: SearchMatch[] = []
        for (let p = 1; p <= pdfDoc.numPages; p++) {
          if (cancelled) return
          const page = await pdfDoc.getPage(p)
          const vp = page.getViewport({ scale: 1 })
          const tc = await page.getTextContent()
          if (cancelled) return

          for (let i = 0; i < tc.items.length; i++) {
            const item = tc.items[i] as {
              str?: string
              transform?: number[]
              width?: number
              height?: number
            }
            if (!item.str || !item.transform) continue
            const lower = item.str.toLowerCase()
            let pos = lower.indexOf(q)
            while (pos !== -1) {
              const tx = pdfjsLib.Util.transform(vp.transform, item.transform)
              const fontH = Math.max(8, Math.hypot(tx[2], tx[3]) || item.height || 12)
              const totalW = Math.max(fontH * 0.5, item.width || item.str.length * fontH * 0.55)
              const startFrac = pos / Math.max(1, item.str.length)
              const lenFrac = q.length / Math.max(1, item.str.length)

              const x = tx[4] + totalW * startFrac
              const w = Math.max(10, totalW * lenFrac)
              const y = tx[5] - fontH * 0.85

              results.push({
                id: `sm_${p}_${i}_${pos}`,
                page: p,
                text: item.str.slice(pos, pos + q.length),
                rect: {
                  xRatio: Math.max(0, Math.min(0.98, x / vp.width)),
                  yRatio: Math.max(0, Math.min(0.98, y / vp.height)),
                  widthRatio: Math.max(0.015, Math.min(1, w / vp.width)),
                  heightRatio: Math.max(0.016, Math.min(0.15, (fontH * 1.15) / vp.height))
                }
              })
              pos = lower.indexOf(q, pos + q.length)
            }
          }
        }

        if (!cancelled) {
          setSearchMatches(results)
          if (results.length > 0) {
            onJumpToMatch(results[0])
          }
        }
      } catch (err) {
        console.error('PDF search failed:', err)
      } finally {
        if (!cancelled) setSearching(false)
      }
    }, 180)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [searchOpen, searchQuery, pdfDoc, setSearchMatches, onJumpToMatch])

  if (!searchOpen) return null

  const stepMatch = (delta: number) => {
    if (searchMatches.length === 0) return
    const next = (activeSearchIndex + delta + searchMatches.length) % searchMatches.length
    setActiveSearchIndex(next)
    onJumpToMatch(searchMatches[next])
  }

  return (
    <div
      ref={barRef}
      className="pdf-search-bar"
      style={{ top: `${topOffset}px` }}
      onClick={(e) => e.stopPropagation()}
    >
      <Search size={14} className="pdf-search-icon" />
      <input
        ref={inputRef}
        type="text"
        placeholder="搜尋 PDF 內容…"
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            stepMatch(e.shiftKey ? -1 : 1)
          } else if (e.key === 'Escape') {
            e.preventDefault()
            setSearchOpen(false)
          }
        }}
      />
      <span className="pdf-search-count">
        {searching
          ? '搜尋中…'
          : searchQuery.trim()
            ? searchMatches.length > 0
              ? `${activeSearchIndex + 1} / ${searchMatches.length}`
              : '0 筆'
            : ''}
      </span>
      <button
        className="pdf-search-btn"
        title="上一個 (Shift+Enter)"
        disabled={searchMatches.length === 0}
        onClick={() => stepMatch(-1)}
      >
        <ChevronUp size={15} />
      </button>
      <button
        className="pdf-search-btn"
        title="下一個 (Enter)"
        disabled={searchMatches.length === 0}
        onClick={() => stepMatch(1)}
      >
        <ChevronDown size={15} />
      </button>
      <button
        className="pdf-search-btn"
        title="關閉搜尋 (Esc)"
        onClick={() => setSearchOpen(false)}
      >
        <X size={14} />
      </button>
    </div>
  )
}
