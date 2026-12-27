import React, { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import * as pdfjsLib from 'pdfjs-dist'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist/types/src/display/api'
import { ArrowUpRight, Check, Copy, Highlighter, Unlink } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import type {
  ArrowLink,
  DrawingItem,
  DrawingPoint,
  FloatingImage,
  HighlightRect,
  TextNote
} from '@shared/types'
import { useNoteStore } from '../store/useNoteStore'
import { NoteCard } from './NoteCard'
import { FloatingImageCard } from './FloatingImageCard'
import {
  CROP_MIME_TYPE,
  type CropDragPayload,
  type DocFormatEventDetail
} from './MarginDocEditor'

interface PdfPageViewProps {
  pdfDoc: PDFDocumentProxy
  pageNumber: number
  baseWidth: number
  baseHeight: number
  scale: number
  onBecomeVisible: (pageNumber: number) => void
  registerElement: (pageNumber: number, el: HTMLDivElement | null) => void
  onJumpToSlide: (page: number, rects?: HighlightRect[], pulseId?: string) => void
  onOpenBacklinkNotebook?: (notebookId: string, linkId: string) => void
}

const MARGIN_EXTRA_RATIO = 0.45

function htmlToPlainMarginText(raw: string): string {
  if (!raw) return ''
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(div|p|li|h1|h2|h3|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim()
}

function isDrawingInMargin(d: DrawingItem): boolean {
  if (d.rect) return d.rect.xRatio >= 0.99 || d.rect.xRatio + d.rect.widthRatio > 1.01
  if (d.points && d.points.length > 0) return d.points.some((pt) => pt.xRatio >= 1.01)
  return false
}

function unwrapGlobalLinkInHtml(html: string, linkId: string): string {
  if (!html || !linkId) return html
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const selector = `[data-global-link-id="${CSS.escape(linkId)}"]`
  doc.body.querySelectorAll(selector).forEach((el) => {
    if (el.getAttribute('data-compact') === '1') {
      el.remove()
      return
    }
    el.querySelectorAll('sup').forEach((s) => s.remove())
    const plain = el.textContent || ''
    el.replaceWith(doc.createTextNode(plain))
  })
  return doc.body.innerHTML
}

// Deduplicates nested/overlapping PDF.js TextLayer rects so highlights NEVER double-layer!
function mergeLineRects(rects: HighlightRect[]): HighlightRect[] {
  if (rects.length <= 1) return rects

  // Filter out rects that are nearly identical duplicates or wholly contained inside another rect
  const deduped: HighlightRect[] = []
  for (const r of rects) {
    const isDuplicate = deduped.some((existing) => {
      const xOverlap =
        Math.min(existing.xRatio + existing.widthRatio, r.xRatio + r.widthRatio) -
        Math.max(existing.xRatio, r.xRatio)
      const yOverlap =
        Math.min(existing.yRatio + existing.heightRatio, r.yRatio + r.heightRatio) -
        Math.max(existing.yRatio, r.yRatio)
      if (xOverlap <= 0 || yOverlap <= 0) return false
      const rArea = r.widthRatio * r.heightRatio
      const overlapArea = xOverlap * yOverlap
      return rArea > 0 && overlapArea / rArea > 0.85
    })
    if (!isDuplicate) deduped.push({ ...r })
  }

  const sorted = deduped.sort((a, b) => a.yRatio - b.yRatio || a.xRatio - b.xRatio)
  const merged: HighlightRect[] = [sorted[0]]

  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i]
    const prev = merged[merged.length - 1]
    const yOverlap =
      Math.min(prev.yRatio + prev.heightRatio, cur.yRatio + cur.heightRatio) -
      Math.max(prev.yRatio, cur.yRatio)
    const minH = Math.min(prev.heightRatio, cur.heightRatio)
    const sameLine = minH > 0 && yOverlap / minH > 0.45
    const closeHorizontally = cur.xRatio <= prev.xRatio + prev.widthRatio + 0.012

    if (sameLine && closeHorizontally) {
      const right = Math.max(prev.xRatio + prev.widthRatio, cur.xRatio + cur.widthRatio)
      const bottom = Math.max(prev.yRatio + prev.heightRatio, cur.yRatio + cur.heightRatio)
      prev.xRatio = Math.min(prev.xRatio, cur.xRatio)
      prev.yRatio = Math.min(prev.yRatio, cur.yRatio)
      prev.widthRatio = right - prev.xRatio
      prev.heightRatio = bottom - prev.yRatio
    } else {
      merged.push({ ...cur })
    }
  }
  return merged
}

function measureNoteTextBox(
  pageShellEl: HTMLDivElement | null,
  noteId: string
): { left: number; right: number; centerY: number } | null {
  if (!pageShellEl) return null
  const noteEl = pageShellEl.querySelector(`[data-note-id="${noteId}"]`) as HTMLElement | null
  if (!noteEl) return null
  const shellRect = pageShellEl.getBoundingClientRect()
  const mdEl = noteEl.querySelector('.note-markdown') as HTMLElement | null

  if (mdEl && mdEl.childNodes.length > 0) {
    try {
      const range = document.createRange()
      range.selectNodeContents(mdEl)
      const textRect = range.getBoundingClientRect()
      if (textRect.width > 2 && textRect.height > 2) {
        return {
          left: textRect.left - shellRect.left - 12,
          right: textRect.right - shellRect.left + 12,
          centerY: textRect.top - shellRect.top + textRect.height / 2
        }
      }
    } catch {
      // fallback to note box
    }
  }

  const r = noteEl.getBoundingClientRect()
  if (r.width <= 0) return null
  return {
    left: r.left - shellRect.left,
    right: r.right - shellRect.left,
    centerY: r.top - shellRect.top + r.height / 2
  }
}

interface DraggingArrowState {
  linkId: string
  end: 'source' | 'target'
  xRatio: number
  yRatio: number
}

function computeArrowGeometry(
  link: ArrowLink,
  pageNotes: TextNote[],
  pageWidth: number,
  pageHeight: number,
  pageShellEl: HTMLDivElement | null,
  dragOverride: DraggingArrowState | null
): { sx: number; sy: number; tx: number; ty: number; path: string; midX: number; midY: number } {
  const isDragTarget = dragOverride && dragOverride.linkId === link.id && dragOverride.end === 'target'
  const isDragSource = dragOverride && dragOverride.linkId === link.id && dragOverride.end === 'source'

  const tx = (isDragTarget ? dragOverride.xRatio : link.targetXRatio) * pageWidth
  const ty = (isDragTarget ? dragOverride.yRatio : link.targetYRatio) * pageHeight

  let sx = (isDragSource ? dragOverride.xRatio : link.sourceXRatio) * pageWidth
  let sy = (isDragSource ? dragOverride.yRatio : link.sourceYRatio) * pageHeight

  if (!isDragSource && !link.manualSource) {
    if (link.sourceAnchorId && pageShellEl) {
      const anchorEl = pageShellEl.querySelector(
        `[data-anchor-id="${link.sourceAnchorId}"]`
      ) as HTMLElement | null
      if (anchorEl) {
        const shellRect = pageShellEl.getBoundingClientRect()
        const anchorRect = anchorEl.getBoundingClientRect()
        if (anchorRect.width > 0 && anchorRect.height > 0) {
          sx = anchorRect.left - shellRect.left
          sy = anchorRect.top - shellRect.top + anchorRect.height / 2
        }
      }
    } else if (link.sourceNoteId) {
      // Measure actual rendered text bounds inside the NoteCard so arrows hug short text like "AFDSAF"!
      const measured = measureNoteTextBox(pageShellEl, link.sourceNoteId)
      if (measured) {
        if (tx < measured.left - 8) {
          sx = measured.left
        } else if (tx > measured.right + 8) {
          sx = measured.right
        } else {
          sx = (measured.left + measured.right) / 2
        }
        sy = measured.centerY
      } else {
        const note = pageNotes.find((n) => n.id === link.sourceNoteId)
        if (note) {
          const noteLeft = note.xRatio * pageWidth
          const noteRight = (note.xRatio + note.widthRatio) * pageWidth
          sx = tx < noteLeft - 8 ? noteLeft : tx > noteRight + 8 ? noteRight : (noteLeft + noteRight) / 2
          sy = (note.yRatio + 0.035) * pageHeight
        }
      }
    }
  }

  const dx = tx - sx
  const ctrlOffset = Math.max(32, Math.min(130, Math.abs(dx) * 0.4))
  const c1x = sx + (dx >= 0 ? ctrlOffset : -ctrlOffset)
  const c1y = sy
  const c2x = tx + (dx >= 0 ? -ctrlOffset : ctrlOffset)
  const c2y = ty

  const path = `M ${sx} ${sy} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${tx} ${ty}`
  const midX = 0.125 * sx + 0.375 * c1x + 0.375 * c2x + 0.125 * tx
  const midY = 0.125 * sy + 0.375 * c1y + 0.375 * c2y + 0.125 * ty

  return { sx, sy, tx, ty, path, midX, midY }
}

export const PdfPageView: React.FC<PdfPageViewProps> = React.memo(({
  pdfDoc,
  pageNumber,
  baseWidth,
  baseHeight,
  scale,
  registerElement,
  onJumpToSlide,
  onOpenBacklinkNotebook
}) => {
  const {
    docHash,
    filePath,
    fileName,
    activeNotebookId,
    currentPdfBacklinks,
    mode,
    numPages,
    marginEnabled,
    globalNoteOpen,
    showLinkHighlights,
    showSelectionQuickbar,
    activeHighlightColor,
    notes,
    highlights,
    pageDocs,
    links,
    globalLinks,
    slideImages,
    drawings,
    tapes,
    activeDrawColor,
    activeDrawWidth,
    activeTapeColor,
    studyMode,
    revealedTapeIds,
    searchMatches,
    activeSearchIndex,
    highlightedPulseId,
    pulsedRegion,
    linkingFromNoteId,
    linkingFromMarginPage,
    pendingWordAnchor,
    pendingLinkTarget,
    addNote,
    addHighlight,
    deleteHighlight,
    setPageDoc,
    setActiveMarginPage,
    setGlobalNoteOpen,
    toggleMargin,
    addLink,
    updateLink,
    deleteLink,
    addGlobalLink,
    deleteGlobalLink,
    addCrossPdfLink,
    unlinkCrossPdfLink,
    setGlobalDoc,
    addFloatingImage,
    deleteFloatingImage,
    addDrawing,
    deleteDrawing,
    addTape,
    deleteTape,
    toggleTapeReveal,
    setPendingLinkTarget,
    setMode,
    selectNote
  } = useNoteStore(
    useShallow((s) => ({
      docHash: s.docHash,
      filePath: s.filePath,
      fileName: s.fileName,
      activeNotebookId: s.activeNotebookId,
      currentPdfBacklinks: s.currentPdfBacklinks,
      mode: s.mode,
      numPages: s.numPages,
      marginEnabled: s.marginEnabled,
      globalNoteOpen: s.globalNoteOpen,
      showLinkHighlights: s.showLinkHighlights,
      showSelectionQuickbar: s.showSelectionQuickbar,
      activeHighlightColor: s.activeHighlightColor,
      notes: s.notes,
      highlights: s.highlights,
      pageDocs: s.pageDocs,
      links: s.links,
      globalLinks: s.globalLinks,
      slideImages: s.slideImages,
      drawings: s.drawings,
      tapes: s.tapes,
      activeDrawColor: s.activeDrawColor,
      activeDrawWidth: s.activeDrawWidth,
      activeTapeColor: s.activeTapeColor,
      studyMode: s.studyMode,
      revealedTapeIds: s.revealedTapeIds,
      searchMatches: s.searchMatches,
      activeSearchIndex: s.activeSearchIndex,
      highlightedPulseId: s.highlightedPulseId,
      pulsedRegion: s.pulsedRegion,
      linkingFromNoteId: s.linkingFromNoteId,
      linkingFromMarginPage: s.linkingFromMarginPage,
      pendingWordAnchor: s.pendingWordAnchor,
      pendingLinkTarget: s.pendingLinkTarget,
      addNote: s.addNote,
      addHighlight: s.addHighlight,
      deleteHighlight: s.deleteHighlight,
      setPageDoc: s.setPageDoc,
      setActiveMarginPage: s.setActiveMarginPage,
      setGlobalNoteOpen: s.setGlobalNoteOpen,
      toggleMargin: s.toggleMargin,
      addLink: s.addLink,
      updateLink: s.updateLink,
      deleteLink: s.deleteLink,
      addGlobalLink: s.addGlobalLink,
      addCrossPdfLink: s.addCrossPdfLink,
      deleteGlobalLink: s.deleteGlobalLink,
      unlinkCrossPdfLink: s.unlinkCrossPdfLink,
      setGlobalDoc: s.setGlobalDoc,
      addFloatingImage: s.addFloatingImage,
      deleteFloatingImage: s.deleteFloatingImage,
      addDrawing: s.addDrawing,
      deleteDrawing: s.deleteDrawing,
      addTape: s.addTape,
      deleteTape: s.deleteTape,
      toggleTapeReveal: s.toggleTapeReveal,
      setPendingLinkTarget: s.setPendingLinkTarget,
      setMode: s.setMode,
      selectNote: s.selectNote
    }))
  )
  const activeNotebook = Boolean(activeNotebookId)

  const blockRef = useRef<HTMLDivElement | null>(null)
  const pageShellRef = useRef<HTMLDivElement | null>(null)
  const canvasAreaRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const textLayerRef = useRef<HTMLDivElement | null>(null)
  const lastRenderedKeyRef = useRef<string | null>(null)
  const releaseTimerRef = useRef<number | null>(null)

  const [inRenderWindow, setInRenderWindow] = useState(pageNumber <= 2)
  const [hoveredHighlightId, setHoveredHighlightId] = useState<string | null>(null)
  const [hoveredSlideLinkKey, setHoveredSlideLinkKey] = useState<string | null>(null)
  const [slideLinkMenu, setSlideLinkMenu] = useState<{
    x: number
    y: number
    title: string
    onJump: () => void
    onUnlink: () => void
  } | null>(null)
  const [hoveredLinkId, setHoveredLinkId] = useState<string | null>(null)
  const [selectedLinkId, setSelectedLinkId] = useState<string | null>(null)
  const [anchorTick, setAnchorTick] = useState(0)
  const [draggingArrow, setDraggingArrow] = useState<DraggingArrowState | null>(null)

  // Crop / Snippet Box state, Link-Region Box draft, Drawing & Tape drafts
  const [cropDraft, setCropDraft] = useState<HighlightRect | null>(null)
  const [cropReady, setCropReady] = useState<CropDragPayload | null>(null)
  const [linkBoxDraft, setLinkBoxDraft] = useState<HighlightRect | null>(null)
  const [penDraft, setPenDraft] = useState<DrawingPoint[] | null>(null)
  const [arrowDraft, setArrowDraft] = useState<[DrawingPoint, DrawingPoint] | null>(null)
  const [shapeDraft, setShapeDraft] = useState<HighlightRect | null>(null)
  const [tapeDraft, setTapeDraft] = useState<HighlightRect | null>(null)
  const [selQuickBar, setSelQuickBar] = useState<{
    text: string
    rects: HighlightRect[]
    xPx: number
    yPx: number
    copied?: boolean
  } | null>(null)
  const linkBoxDraggedRef = useRef(false)

  const [renderScale, setRenderScale] = useState(scale)
  useEffect(() => {
    const t = window.setTimeout(() => setRenderScale(scale), 100)
    return () => window.clearTimeout(t)
  }, [scale])

  const pageWidth = Math.round(baseWidth * scale)
  const pageHeight = Math.round(baseHeight * scale)
  const marginWidth = marginEnabled ? Math.round(pageWidth * MARGIN_EXTRA_RATIO) : 0

  const pageNotes = notes.filter((n) => n.page === pageNumber)
  const pageHighlights = highlights.filter((h) => h.page === pageNumber)
  const pageLinks = links.filter((l) => l.page === pageNumber)
  const pageGlobalLinks = globalLinks.filter((g) => g.page === pageNumber)
  const pageCrossBacklinks = currentPdfBacklinks.filter((b) => b.link.page === pageNumber)
  const pageSlideImages = slideImages.filter((img) => img.page === pageNumber)
  const pageDrawings = drawings.filter((d) => d.page === pageNumber)
  const pageTapes = tapes.filter((t) => t.page === pageNumber)
  const pageSearchMatches = searchMatches.filter((m) => m.page === pageNumber)
  const activeSearchMatchId = searchMatches[activeSearchIndex]?.id ?? null
  const marginDocContent = pageDocs[pageNumber] ?? ''
  const legacyMarginText = htmlToPlainMarginText(marginDocContent)
  const visibleDrawings = pageDrawings.filter((d) => marginEnabled || !isDrawingInMargin(d))
  const [marginCropDrop, setMarginCropDrop] = useState(false)

  const isLinkingActive =
    Boolean(linkingFromNoteId) ||
    linkingFromMarginPage !== null ||
    Boolean(pendingWordAnchor) ||
    mode === 'link'

  useEffect(() => {
    if (mode !== 'crop' || isLinkingActive) {
      setCropDraft(null)
      setCropReady(null)
    }
  }, [mode, isLinkingActive])

  useEffect(() => {
    if (mode !== 'select' || isLinkingActive) {
      setSelQuickBar(null)
    }
  }, [mode, isLinkingActive])

  useEffect(() => {
    if (!selQuickBar) return
    const onSelChange = () => {
      const sel = window.getSelection()
      if (!sel || sel.isCollapsed || !sel.toString().trim()) {
        setSelQuickBar(null)
      }
    }
    document.addEventListener('selectionchange', onSelChange)
    return () => document.removeEventListener('selectionchange', onSelChange)
  }, [selQuickBar])

  const bumpAnchorLayout = useCallback(() => {
    setAnchorTick((t) => t + 1)
  }, [])

  // Re-measure note text bounds after notes change so arrows hug text closely
  useEffect(() => {
    const id = requestAnimationFrame(bumpAnchorLayout)
    return () => cancelAnimationFrame(id)
  }, [notes, links, bumpAnchorLayout])

  useEffect(() => {
    registerElement(pageNumber, blockRef.current)
    return () => registerElement(pageNumber, null)
  }, [pageNumber, registerElement])

  useEffect(() => {
    const el = blockRef.current
    if (!el) return
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          setInRenderWindow(entry.isIntersecting)
        }
      },
      { rootMargin: '1400px 0px' }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Double-buffered offscreen PDF page render + TextLayer:
  // Never wipes the visible <canvas> while zooming — renders to an offscreen buffer first,
  // then atomically swaps into the visible canvas in a single synchronous frame (ZERO white flash!).
  useEffect(() => {
    if (releaseTimerRef.current !== null) {
      window.clearTimeout(releaseTimerRef.current)
      releaseTimerRef.current = null
    }

    if (!inRenderWindow) {
      // Grace period prevents transient pinch-zoom transforms from flashing visible pages blank
      releaseTimerRef.current = window.setTimeout(() => {
        releaseTimerRef.current = null
        const canvas = canvasRef.current
        if (canvas && (canvas.width > 0 || canvas.height > 0)) {
          canvas.width = 0
          canvas.height = 0
        }
        const textLayerDiv = textLayerRef.current
        if (textLayerDiv && textLayerDiv.childNodes.length > 0) {
          textLayerDiv.innerHTML = ''
        }
        lastRenderedKeyRef.current = null
      }, 450)
      return () => {
        if (releaseTimerRef.current !== null) {
          window.clearTimeout(releaseTimerRef.current)
          releaseTimerRef.current = null
        }
      }
    }

    const dpr = window.devicePixelRatio || 1
    const renderKey = `${docHash || 'doc'}:${pageNumber}:${renderScale.toFixed(3)}:${dpr}`
    const existingCanvas = canvasRef.current
    if (
      lastRenderedKeyRef.current === renderKey &&
      existingCanvas &&
      existingCanvas.width > 0 &&
      existingCanvas.height > 0
    ) {
      return
    }

    let cancelled = false
    let renderTask: RenderTask | null = null
    let textLayerInstance: pdfjsLib.TextLayer | null = null
    let offscreen: HTMLCanvasElement | null = null

    async function render() {
      try {
        const page = await pdfDoc.getPage(pageNumber)
        if (cancelled) return

        const viewport = page.getViewport({ scale: renderScale })
        const targetW = Math.max(1, Math.floor(viewport.width * dpr))
        const targetH = Math.max(1, Math.floor(viewport.height * dpr))

        // Render offscreen so the currently visible slide stays 100% intact with zero flicker!
        offscreen = document.createElement('canvas')
        offscreen.width = targetW
        offscreen.height = targetH
        const offCtx = offscreen.getContext('2d')
        if (!offCtx) return
        offCtx.setTransform(dpr, 0, 0, dpr, 0, 0)

        renderTask = page.render({
          canvasContext: offCtx,
          viewport
        })
        await renderTask.promise
        if (cancelled) return

        // Atomic single-frame swap onto visible canvas
        const canvas = canvasRef.current
        if (canvas) {
          if (canvas.width !== targetW || canvas.height !== targetH) {
            canvas.width = targetW
            canvas.height = targetH
          }
          const visCtx = canvas.getContext('2d')
          if (visCtx) {
            visCtx.setTransform(1, 0, 0, 1, 0, 0)
            visCtx.drawImage(offscreen, 0, 0)
          }
          lastRenderedKeyRef.current = renderKey
        }
        // Release temporary offscreen GPU buffer immediately
        offscreen.width = 0
        offscreen.height = 0
        offscreen = null

        const textContent = await page.getTextContent()
        if (cancelled) return

        const textLayerDiv = textLayerRef.current
        if (!textLayerDiv) return

        textLayerDiv.innerHTML = ''
        textLayerDiv.style.setProperty('--scale-factor', String(viewport.scale))
        textLayerDiv.style.setProperty('--total-scale-factor', String(viewport.scale))

        textLayerInstance = new pdfjsLib.TextLayer({
          textContentSource: textContent,
          container: textLayerDiv,
          viewport
        })
        await textLayerInstance.render()
      } catch (err) {
        if (
          err &&
          typeof err === 'object' &&
          'name' in err &&
          (err as { name: string }).name === 'RenderingCancelledException'
        ) {
          return
        }
        if (!cancelled) {
          console.error(`Error rendering PDF page ${pageNumber}:`, err)
        }
      } finally {
        if (offscreen) {
          offscreen.width = 0
          offscreen.height = 0
          offscreen = null
        }
      }
    }

    render()

    return () => {
      cancelled = true
      if (renderTask) {
        try {
          renderTask.cancel()
        } catch {
          // ignore
        }
      }
      if (textLayerInstance) {
        try {
          textLayerInstance.cancel()
        } catch {
          // ignore
        }
      }
    }
  }, [pdfDoc, docHash, pageNumber, renderScale, inRenderWindow])

  useEffect(() => {
    if (textLayerRef.current) {
      textLayerRef.current.style.setProperty('--scale-factor', String(scale))
      textLayerRef.current.style.setProperty('--total-scale-factor', String(scale))
    }
    bumpAnchorLayout()
  }, [scale, bumpAnchorLayout])

  const captureSelectionInPage = useCallback((): {
    text: string
    rects: HighlightRect[]
  } | null => {
    const sel = window.getSelection()
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null
    const text = sel.toString().trim()
    if (!text) return null

    const range = sel.getRangeAt(0)
    const textLayerDiv = textLayerRef.current
    const canvasArea = canvasAreaRef.current
    if (!textLayerDiv || !canvasArea) return null
    if (!textLayerDiv.contains(range.commonAncestorContainer)) return null

    const containerRect = canvasArea.getBoundingClientRect()
    if (containerRect.width <= 0 || containerRect.height <= 0) return null

    const rawRects = Array.from(range.getClientRects())
      .filter((r) => r.width >= 2 && r.height >= 2)
      .map((r) => ({
        xRatio: (r.left - containerRect.left) / containerRect.width,
        yRatio: (r.top - containerRect.top) / containerRect.height,
        widthRatio: r.width / containerRect.width,
        heightRatio: r.height / containerRect.height
      }))
      .filter((r) => r.xRatio >= -0.02 && r.yRatio >= -0.02 && r.xRatio < 1.02 && r.yRatio < 1.02)

    if (rawRects.length === 0) return null
    return {
      text,
      rects: mergeLineRects(rawRects)
    }
  }, [])

  const ensureRightNotebookReady = useCallback(async (): Promise<boolean> => {
    setGlobalNoteOpen(true)
    for (let i = 0; i < 30; i++) {
      const st = useNoteStore.getState()
      const hasEditor = Boolean(document.querySelector('.global-note-panel .ProseMirror'))
      if (st.activeNotebookId && hasEditor) return true

      if (i === 9 && !st.activeNotebookId) {
        try {
          const list = await window.api.listNotebooks()
          const latestSt = useNoteStore.getState()
          if (!latestSt.activeNotebookId) {
            if (list.length > 0) {
              const loaded = await window.api.loadNotebook(list[0].id)
              if (loaded) {
                useNoteStore.getState().setActiveNotebook(loaded, false)
              }
            } else {
              const fallbackTitle = fileName
                ? `${fileName.replace(/\.pdf$/i, '')} 筆記`
                : '我的第一份筆記'
              const created = await window.api.createNotebook(fallbackTitle, null, '')
              useNoteStore.getState().setActiveNotebook(created, false)
              window.dispatchEvent(new CustomEvent('knote:refresh-library'))
            }
          }
        } catch {
          // continue polling
        }
      }

      await new Promise((r) => window.setTimeout(r, 50))
    }
    return false
  }, [setGlobalNoteOpen, fileName])

  const linkSlideSelectionToNote = useCallback(
    (captured: { text: string; rects: HighlightRect[] }) => {
      const cleanText = captured.text.trim()
      if (!cleanText) return
      setGlobalNoteOpen(true)

      const runAsync = async () => {
        const ready = await ensureRightNotebookReady()
        if (!ready) return
        const st = useNoteStore.getState()
        const linkId = st.addCrossPdfLink({
          targetType: 'pdf',
          pdfPath: filePath ?? undefined,
          pdfName: fileName ?? undefined,
          docHash: docHash ?? undefined,
          page: pageNumber,
          sourceText: '',
          targetText: cleanText,
          targetRects: captured.rects
        })
        window.dispatchEvent(
          new CustomEvent<DocFormatEventDetail>('lecturenote:doc-format', {
            detail: {
              scope: 'global',
              command: 'insertPageBookmark',
              value: JSON.stringify({
                linkId,
                page: pageNumber,
                pdfPath: filePath ?? undefined,
                pdfName: fileName ?? undefined,
                docHash: docHash ?? undefined,
                compact: true,
                wrapSelection: true
              })
            }
          })
        )
        window.dispatchEvent(
          new CustomEvent('knote:notify', {
            detail: `已插入第 ${pageNumber} 頁註解角標，請直接輸入你的註解`
          })
        )
      }

      void runAsync()
    },
    [setGlobalNoteOpen, ensureRightNotebookReady, filePath, fileName, docHash, pageNumber]
  )

  const lockSlideSelectionForNoteLink = useCallback(
    (captured: { text: string; rects: HighlightRect[] }) => {
      const cleanText = captured.text.trim()
      if (!cleanText) return
      setGlobalNoteOpen(true)
      void ensureRightNotebookReady()
      const firstRect = captured.rects[0]
      const xRatio = firstRect ? firstRect.xRatio + firstRect.widthRatio / 2 : 0.5
      const yRatio = firstRect ? firstRect.yRatio + firstRect.heightRatio / 2 : 0.5
      setPendingLinkTarget({
        page: pageNumber,
        xRatio,
        yRatio,
        text: cleanText,
        rects: captured.rects
      })
      window.dispatchEvent(
        new CustomEvent('knote:notify', {
          detail: `已鎖定第 ${pageNumber} 頁選取文字 → 請在右側筆記反白文字完成連結`
        })
      )
    },
    [setGlobalNoteOpen, ensureRightNotebookReady, setPendingLinkTarget, pageNumber]
  )

  useEffect(() => {
    const onShortcutHighlight = () => {
      const captured = captureSelectionInPage()
      if (!captured) return
      addHighlight({
        page: pageNumber,
        rects: captured.rects,
        text: captured.text,
        color: activeHighlightColor
      })
      window.getSelection()?.removeAllRanges()
    }
    const onLinkSelectionToNote = () => {
      const captured = captureSelectionInPage()
      if (!captured) return
      linkSlideSelectionToNote(captured)
      window.getSelection()?.removeAllRanges()
    }
    const onLockSelectionForNoteLink = () => {
      const captured = captureSelectionInPage()
      if (!captured) return
      lockSlideSelectionForNoteLink(captured)
      window.getSelection()?.removeAllRanges()
    }
    window.addEventListener('lecturenote:highlight-selection', onShortcutHighlight)
    window.addEventListener('lecturenote:link-selection-to-note', onLinkSelectionToNote)
    window.addEventListener('lecturenote:lock-selection-for-note-link', onLockSelectionForNoteLink)
    return () => {
      window.removeEventListener('lecturenote:highlight-selection', onShortcutHighlight)
      window.removeEventListener('lecturenote:link-selection-to-note', onLinkSelectionToNote)
      window.removeEventListener(
        'lecturenote:lock-selection-for-note-link',
        onLockSelectionForNoteLink
      )
    }
  }, [
    captureSelectionInPage,
    addHighlight,
    linkSlideSelectionToNote,
    lockSlideSelectionForNoteLink,
    pageNumber,
    activeHighlightColor
  ])

  const appendQuoteToMarginDoc = useCallback((page: number, text?: string) => {
    if (!text) return
    const snippet = text.slice(0, 80) + (text.length > 80 ? '…' : '')
    window.dispatchEvent(
      new CustomEvent<DocFormatEventDetail>('lecturenote:doc-format', {
        detail: { scope: 'margin', page, command: 'appendLinkQuote', value: snippet }
      })
    )
  }, [])

  const completeArrowTarget = useCallback(
    (
      targetXRatio: number,
      targetYRatio: number,
      targetText?: string,
      targetRects?: HighlightRect[]
    ) => {
      if (pendingWordAnchor) {
        if (pendingWordAnchor.scope === 'global') {
          const linkId = activeNotebook
            ? addCrossPdfLink({
                targetType: 'pdf',
                pdfPath: filePath ?? undefined,
                pdfName: fileName ?? undefined,
                docHash: docHash ?? undefined,
                page: pageNumber,
                sourceText: pendingWordAnchor.text,
                targetText,
                targetRects
              })
            : addGlobalLink({
                page: pageNumber,
                sourceText: pendingWordAnchor.text,
                targetText,
                targetRects
              })
          window.dispatchEvent(
            new CustomEvent('lecturenote:finalize-anchor', {
              detail: {
                anchorId: pendingWordAnchor.anchorId,
                linkId,
                page: pageNumber,
                pdfPath: filePath ?? undefined,
                pdfName: fileName ?? undefined,
                docHash: docHash ?? undefined,
                isGlobal: true
              }
            })
          )
          window.dispatchEvent(
            new CustomEvent('knote:notify', {
              detail: `已將「${pendingWordAnchor.text.slice(0, 14)}${pendingWordAnchor.text.length > 14 ? '…' : ''}」雙向連結至第 ${pageNumber} 頁`
            })
          )
          if (mode === 'link') setMode('select')
          return
        }

        if (pendingWordAnchor.scope === 'margin' && pendingWordAnchor.page === pageNumber) {
          const linkId = addLink({
            page: pageNumber,
            sourceAnchorId: pendingWordAnchor.anchorId,
            sourceText: pendingWordAnchor.text,
            sourceXRatio: 1.01,
            sourceYRatio: targetYRatio,
            targetXRatio,
            targetYRatio,
            targetText,
            targetRects
          })
          window.dispatchEvent(
            new CustomEvent('lecturenote:finalize-anchor', {
              detail: {
                anchorId: pendingWordAnchor.anchorId,
                linkId,
                page: pageNumber,
                isGlobal: false
              }
            })
          )
          requestAnimationFrame(bumpAnchorLayout)
          if (mode === 'link') setMode('select')
          return
        }
      }

      if (linkingFromNoteId) {
        const srcNote = notes.find((n) => n.id === linkingFromNoteId)
        if (srcNote && srcNote.page === pageNumber) {
          addLink({
            page: pageNumber,
            sourceNoteId: srcNote.id,
            sourceXRatio: srcNote.xRatio,
            sourceYRatio: srcNote.yRatio + 0.03,
            targetXRatio,
            targetYRatio,
            targetText,
            targetRects
          })
          return
        }
      }

      if (linkingFromMarginPage !== null) {
        addLink({
          page: pageNumber,
          sourceXRatio: 1.01,
          sourceYRatio: targetYRatio,
          targetXRatio,
          targetYRatio,
          targetText,
          targetRects
        })
        setActiveMarginPage(pageNumber)
        appendQuoteToMarginDoc(pageNumber, targetText)
        return
      }

      setPendingLinkTarget({
        page: pageNumber,
        xRatio: targetXRatio,
        yRatio: targetYRatio,
        text: targetText,
        rects: targetRects
      })
    },
    [
      pendingWordAnchor,
      linkingFromNoteId,
      linkingFromMarginPage,
      notes,
      pageNumber,
      mode,
      addGlobalLink,
      addCrossPdfLink,
      activeNotebook,
      filePath,
      fileName,
      docHash,
      addLink,
      setActiveMarginPage,
      appendQuoteToMarginDoc,
      setPendingLinkTarget,
      setMode,
      bumpAnchorLayout
    ]
  )

  // Dragging arrow source or target endpoint directly on the canvas!
  const startArrowEndpointDrag = (
    e: React.PointerEvent,
    link: ArrowLink,
    end: 'source' | 'target'
  ) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()

    const canvasArea = canvasAreaRef.current
    if (!canvasArea) return
    const rect = canvasArea.getBoundingClientRect()
    const maxRight = marginEnabled ? 1 + MARGIN_EXTRA_RATIO : 1.0

    let latestX = end === 'source' ? link.sourceXRatio : link.targetXRatio
    let latestY = end === 'source' ? link.sourceYRatio : link.targetYRatio

    const onMove = (ev: PointerEvent) => {
      latestX = Math.max(0.005, Math.min(maxRight - 0.01, (ev.clientX - rect.left) / rect.width))
      latestY = Math.max(0.005, Math.min(0.995, (ev.clientY - rect.top) / rect.height))
      setDraggingArrow({ linkId: link.id, end, xRatio: latestX, yRatio: latestY })
    }

    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      setDraggingArrow(null)
      if (end === 'source') {
        updateLink(link.id, {
          manualSource: true,
          sourceXRatio: latestX,
          sourceYRatio: latestY
        })
      } else {
        updateLink(link.id, {
          targetXRatio: latestX,
          targetYRatio: latestY
        })
      }
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  // PointerDown handler: linking ALWAYS takes priority over Crop/drawing tools so they never collide!
  const handleCanvasPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    const canvasArea = canvasAreaRef.current
    if (!canvasArea) return

    // Mode Link: Linking a Box / Diagram / Non-Text Region on Slide!
    // Always capture the exact user-drawn geometric box or clicked span cleanly — never leak cross-column native DOM selection!
    if (isLinkingActive) {
      e.preventDefault()
      window.getSelection()?.removeAllRanges()
      const rect = canvasArea.getBoundingClientRect()
      const startX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
      const startY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
      let latest: HighlightRect = { xRatio: startX, yRatio: startY, widthRatio: 0, heightRatio: 0 }
      let dragged = false

      const extractTextInsideBox = (box: HighlightRect): string => {
        const textLayerEl = textLayerRef.current
        if (!textLayerEl || rect.width <= 0 || rect.height <= 0) return ''
        const boxLeft = box.xRatio
        const boxTop = box.yRatio
        const boxRight = box.xRatio + box.widthRatio
        const boxBottom = box.yRatio + box.heightRatio

        const matched: { x: number; y: number; text: string }[] = []
        textLayerEl.querySelectorAll('span').forEach((span) => {
          const raw = (span.textContent || '').trim()
          if (!raw) return
          const sr = span.getBoundingClientRect()
          if (sr.width < 1 || sr.height < 1) return
          const sx1 = (sr.left - rect.left) / rect.width
          const sy1 = (sr.top - rect.top) / rect.height
          const sx2 = (sr.right - rect.left) / rect.width
          const sy2 = (sr.bottom - rect.top) / rect.height
          const cx = (sx1 + sx2) / 2
          const cy = (sy1 + sy2) / 2
          const centerInside = cx >= boxLeft && cx <= boxRight && cy >= boxTop && cy <= boxBottom

          const ix = Math.max(0, Math.min(boxRight, sx2) - Math.max(boxLeft, sx1))
          const iy = Math.max(0, Math.min(boxBottom, sy2) - Math.max(boxTop, sy1))
          const overlapRatio = (ix * iy) / Math.max(1e-6, (sx2 - sx1) * (sy2 - sy1))
          if (centerInside || overlapRatio >= 0.35) {
            matched.push({ x: sx1, y: sy1, text: raw })
          }
        })

        matched.sort((a, b) => (Math.abs(a.y - b.y) > 0.012 ? a.y - b.y : a.x - b.x))
        return matched.map((m) => m.text).join(' ').replace(/\s+/g, ' ').trim()
      }

      const onMove = (ev: PointerEvent) => {
        const curX = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width))
        const curY = Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height))
        const w = Math.abs(curX - startX)
        const h = Math.abs(curY - startY)
        if (!dragged && w * rect.width < 10 && h * rect.height < 10) return
        dragged = true
        latest = {
          xRatio: Math.min(startX, curX),
          yRatio: Math.min(startY, curY),
          widthRatio: w,
          heightRatio: h
        }
        setLinkBoxDraft(latest)
      }

      const onUp = (ev: PointerEvent) => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        setLinkBoxDraft(null)
        if (dragged && (latest.widthRatio * rect.width >= 10 || latest.heightRatio * rect.height >= 10)) {
          linkBoxDraggedRef.current = true
          window.setTimeout(() => {
            linkBoxDraggedRef.current = false
          }, 120)
          const boxText = extractTextInsideBox(latest)
          completeArrowTarget(
            Math.min(0.99, latest.xRatio + latest.widthRatio),
            latest.yRatio + latest.heightRatio / 2,
            boxText || `第 ${pageNumber} 頁框選區域`,
            [latest]
          )
          return
        }

        // Single click in link mode on a text span -> link strictly that single span!
        const hitSpan = (document.elementsFromPoint(ev.clientX, ev.clientY) as HTMLElement[]).find(
          (el) => el.tagName === 'SPAN' && textLayerRef.current?.contains(el) && (el.textContent || '').trim()
        )
        if (hitSpan) {
          const sr = hitSpan.getBoundingClientRect()
          const singleRect: HighlightRect = {
            xRatio: Math.max(0, (sr.left - rect.left) / rect.width),
            yRatio: Math.max(0, (sr.top - rect.top) / rect.height),
            widthRatio: Math.min(1, sr.width / rect.width),
            heightRatio: Math.min(1, sr.height / rect.height)
          }
          linkBoxDraggedRef.current = true
          window.setTimeout(() => {
            linkBoxDraggedRef.current = false
          }, 120)
          completeArrowTarget(
            Math.min(0.99, singleRect.xRatio + singleRect.widthRatio),
            singleRect.yRatio + singleRect.heightRatio / 2,
            (hitSpan.textContent || '').trim(),
            [singleRect]
          )
        }
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      return
    }

    // Mode 0: Lightweight Pen Freehand Drawing (works across slide + right extended canvas!)
    if (mode === 'pen') {
      e.preventDefault()
      const rect = canvasArea.getBoundingClientRect()
      const maxDrawX = marginEnabled ? 1 + MARGIN_EXTRA_RATIO : 1
      const startPt: DrawingPoint = {
        xRatio: Math.max(0, Math.min(maxDrawX, (e.clientX - rect.left) / rect.width)),
        yRatio: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
      }
      const pts: DrawingPoint[] = [startPt]
      setPenDraft([...pts])

      const onMove = (ev: PointerEvent) => {
        const nextPt: DrawingPoint = {
          xRatio: Math.max(0, Math.min(maxDrawX, (ev.clientX - rect.left) / rect.width)),
          yRatio: Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height))
        }
        const last = pts[pts.length - 1]
        const distPx = Math.hypot(
          (nextPt.xRatio - last.xRatio) * rect.width,
          (nextPt.yRatio - last.yRatio) * rect.height
        )
        if (distPx >= 2.5) {
          pts.push(nextPt)
          setPenDraft([...pts])
        }
      }

      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        setPenDraft(null)
        if (pts.length >= 2) {
          addDrawing({
            page: pageNumber,
            kind: 'pen',
            color: activeDrawColor,
            strokeWidth: activeDrawWidth,
            points: pts
          })
        }
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      return
    }

    // Mode 0a: Straight Vector Arrow Drawing (drag start -> end across slide + extended canvas)
    if (mode === 'arrow') {
      e.preventDefault()
      const rect = canvasArea.getBoundingClientRect()
      const maxDrawX = marginEnabled ? 1 + MARGIN_EXTRA_RATIO : 1
      const startPt: DrawingPoint = {
        xRatio: Math.max(0, Math.min(maxDrawX, (e.clientX - rect.left) / rect.width)),
        yRatio: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
      }
      let endPt: DrawingPoint = { ...startPt }
      setArrowDraft([startPt, endPt])

      const onMove = (ev: PointerEvent) => {
        endPt = {
          xRatio: Math.max(0, Math.min(maxDrawX, (ev.clientX - rect.left) / rect.width)),
          yRatio: Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height))
        }
        setArrowDraft([startPt, endPt])
      }

      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        setArrowDraft(null)
        const distPx = Math.hypot(
          (endPt.xRatio - startPt.xRatio) * rect.width,
          (endPt.yRatio - startPt.yRatio) * rect.height
        )
        if (distPx >= 12) {
          addDrawing({
            page: pageNumber,
            kind: 'arrow',
            color: activeDrawColor,
            strokeWidth: activeDrawWidth,
            points: [startPt, endPt]
          })
        }
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      return
    }

    // Mode 0b: Rectangle or Ellipse Shape Drawing (across slide + extended canvas)
    if (mode === 'rect' || mode === 'ellipse') {
      e.preventDefault()
      const kind = mode
      const rect = canvasArea.getBoundingClientRect()
      const maxDrawX = marginEnabled ? 1 + MARGIN_EXTRA_RATIO : 1
      const startX = Math.max(0, Math.min(maxDrawX, (e.clientX - rect.left) / rect.width))
      const startY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
      let latest: HighlightRect = { xRatio: startX, yRatio: startY, widthRatio: 0, heightRatio: 0 }
      setShapeDraft(latest)

      const onMove = (ev: PointerEvent) => {
        const curX = Math.max(0, Math.min(maxDrawX, (ev.clientX - rect.left) / rect.width))
        const curY = Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height))
        latest = {
          xRatio: Math.min(startX, curX),
          yRatio: Math.min(startY, curY),
          widthRatio: Math.abs(curX - startX),
          heightRatio: Math.abs(curY - startY)
        }
        setShapeDraft(latest)
      }

      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        setShapeDraft(null)
        if (latest.widthRatio * rect.width >= 10 && latest.heightRatio * rect.height >= 10) {
          addDrawing({
            page: pageNumber,
            kind,
            color: activeDrawColor,
            strokeWidth: activeDrawWidth,
            rect: latest
          })
        }
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      return
    }

    // Mode 0c: GoodNotes Study Masking Tape
    if (mode === 'tape') {
      e.preventDefault()
      const rect = canvasArea.getBoundingClientRect()
      const startX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
      const startY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
      const minBandH = 22 / Math.max(1, rect.height)
      let latest: HighlightRect = {
        xRatio: startX,
        yRatio: Math.max(0, startY - minBandH / 2),
        widthRatio: 0,
        heightRatio: minBandH
      }
      setTapeDraft(latest)

      const onMove = (ev: PointerEvent) => {
        const curX = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width))
        const curY = Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height))
        const rawH = Math.abs(curY - startY)
        const h = Math.max(minBandH, rawH)
        const y = rawH < minBandH ? Math.max(0, startY - minBandH / 2) : Math.min(startY, curY)
        latest = {
          xRatio: Math.min(startX, curX),
          yRatio: y,
          widthRatio: Math.abs(curX - startX),
          heightRatio: h
        }
        setTapeDraft(latest)
      }

      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        setTapeDraft(null)
        if (latest.widthRatio * rect.width >= 16) {
          addTape({
            page: pageNumber,
            rect: latest,
            color: activeTapeColor
          })
        }
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      return
    }

    // Mode 1: Crop / Snippet Box
    if (mode === 'crop') {
      e.preventDefault()
      setCropReady(null)

      const rect = canvasArea.getBoundingClientRect()
      const startX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
      const startY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
      let latest: HighlightRect = { xRatio: startX, yRatio: startY, widthRatio: 0, heightRatio: 0 }
      setCropDraft(latest)

      const onMove = (ev: PointerEvent) => {
        const curX = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width))
        const curY = Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height))
        latest = {
          xRatio: Math.min(startX, curX),
          yRatio: Math.min(startY, curY),
          widthRatio: Math.abs(curX - startX),
          heightRatio: Math.abs(curY - startY)
        }
        setCropDraft(latest)
      }

      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        setCropDraft(null)

        const srcCanvas = canvasRef.current
        if (
          !srcCanvas ||
          latest.widthRatio * rect.width < 18 ||
          latest.heightRatio * rect.height < 18
        ) {
          return
        }

        const finishWithDataUrl = (dataUrl: string) => {
          setCropReady({
            page: pageNumber,
            pdfPath: filePath ?? undefined,
            pdfName: fileName ?? undefined,
            docHash: docHash ?? undefined,
            rect: latest,
            dataUrl
          })
        }

        // Vector-rerender the exact cropped box at crisp 3x–4.2x Retina DPI directly from pdfDoc
        // so screenshots stay razor-sharp even when user is zoomed out to 35%!
        ;(async () => {
          try {
            const page = await pdfDoc.getPage(pageNumber)
            const baseVp = page.getViewport({ scale: 1 })
            const cropWpt = Math.max(1, latest.widthRatio * baseVp.width)
            const cropHpt = Math.max(1, latest.heightRatio * baseVp.height)
            const desiredScale = Math.max(
              3.0,
              Math.min(4.2, 1800 / cropWpt, 2200 / Math.max(cropWpt, cropHpt))
            )
            const hdVp = page.getViewport({ scale: desiredScale })
            const outW = Math.max(1, Math.round(latest.widthRatio * hdVp.width))
            const outH = Math.max(1, Math.round(latest.heightRatio * hdVp.height))
            const offsetX = Math.round(latest.xRatio * hdVp.width)
            const offsetY = Math.round(latest.yRatio * hdVp.height)
            const outCanvas = document.createElement('canvas')
            outCanvas.width = outW
            outCanvas.height = outH
            const outCtx = outCanvas.getContext('2d')
            if (!outCtx) throw new Error('no 2d context')
            outCtx.fillStyle = '#ffffff'
            outCtx.fillRect(0, 0, outW, outH)
            await page.render({
              canvasContext: outCtx,
              viewport: hdVp,
              transform: [1, 0, 0, 1, -offsetX, -offsetY]
            }).promise
            finishWithDataUrl(outCanvas.toDataURL('image/png'))
          } catch {
            // Fallback to display canvas if vector re-render fails
            const sx = Math.floor(latest.xRatio * srcCanvas.width)
            const sy = Math.floor(latest.yRatio * srcCanvas.height)
            const sw = Math.max(1, Math.floor(latest.widthRatio * srcCanvas.width))
            const sh = Math.max(1, Math.floor(latest.heightRatio * srcCanvas.height))
            const outCanvas = document.createElement('canvas')
            outCanvas.width = sw
            outCanvas.height = sh
            const outCtx = outCanvas.getContext('2d')
            if (!outCtx) return
            outCtx.drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, sw, sh)
            finishWithDataUrl(outCanvas.toDataURL('image/png'))
          }
        })()
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      return
    }
  }

  // Default crop action: ALWAYS insert as a freely draggable & resizable floating image!
  const sendCropToNoteFree = () => {
    if (!cropReady) return
    const payload = cropReady
    setCropReady(null)
    if (!globalNoteOpen) {
      setGlobalNoteOpen(true)
    }
    window.setTimeout(() => {
      window.dispatchEvent(
        new CustomEvent('lecturenote:drop-free-crop', {
          detail: { payload }
        })
      )
    }, globalNoteOpen ? 10 : 120)
  }

  const sendCropToSlideFree = () => {
    if (!cropReady) return
    const payload = cropReady
    setCropReady(null)
    addFloatingImage({
      scope: 'slide',
      page: pageNumber,
      sourcePage: payload.page,
      sourcePdfPath: payload.pdfPath,
      sourcePdfName: payload.pdfName,
      sourceDocHash: payload.docHash,
      sourceRect: payload.rect,
      dataUrl: payload.dataUrl,
      xRatio: Math.min(0.62, payload.rect.xRatio + 0.04),
      yRatio: Math.min(0.75, payload.rect.yRatio + 0.04),
      widthRatio: Math.max(0.24, Math.min(0.55, payload.rect.widthRatio))
    })
  }

  const copyCropImageToClipboard = async () => {
    if (!cropReady) return
    const ok = await window.api.writeClipboardImage(cropReady.dataUrl).catch(() => false)
    setCropReady(null)
    if (ok) {
      window.dispatchEvent(new CustomEvent('knote:notify', { detail: '已複製高畫質截圖至剪貼簿' }))
    }
  }

  const movePinnedSlideImageToNote = (img: FloatingImage) => {
    const payload: CropDragPayload = {
      page: img.sourcePage || pageNumber,
      pdfPath: img.sourcePdfPath || filePath || undefined,
      pdfName: img.sourcePdfName || fileName || undefined,
      docHash: img.sourceDocHash || docHash || undefined,
      rect: img.sourceRect ?? { xRatio: 0, yRatio: 0, widthRatio: 1, heightRatio: 1 },
      dataUrl: img.dataUrl
    }
    deleteFloatingImage('slide', img.id)
    const wasOpen = useNoteStore.getState().globalNoteOpen
    if (!wasOpen) {
      setGlobalNoteOpen(true)
    }
    window.setTimeout(() => {
      window.dispatchEvent(
        new CustomEvent('lecturenote:drop-free-crop', {
          detail: { payload }
        })
      )
    }, wasOpen ? 10 : 120)
  }

  const jumpToGlobalNoteAnchor = (globalLinkId: string) => {
    const wasOpen = useNoteStore.getState().globalNoteOpen
    if (!wasOpen) setGlobalNoteOpen(true)
    window.setTimeout(
      () => {
        window.dispatchEvent(
          new CustomEvent('lecturenote:jump-to-note-anchor', {
            detail: { scope: 'global', globalLinkId }
          })
        )
      },
      wasOpen ? 10 : 80
    )
  }

  const jumpToMarginAnchor = (anchorId: string) => {
    const wasOpen = useNoteStore.getState().marginEnabled
    if (!wasOpen) toggleMargin()
    window.setTimeout(
      () => {
        window.dispatchEvent(
          new CustomEvent('lecturenote:jump-to-note-anchor', {
            detail: { scope: 'margin', page: pageNumber, anchorId }
          })
        )
      },
      wasOpen ? 10 : 80
    )
  }

  useEffect(() => {
    if (!slideLinkMenu) return
    const onPointer = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null
      if (t && t.closest('.slide-link-ctx-menu')) return
      setSlideLinkMenu(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSlideLinkMenu(null)
    }
    window.addEventListener('pointerdown', onPointer, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onPointer, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [slideLinkMenu])

  const handleUnlinkCrossBacklink = async (notebookId: string, linkId: string) => {
    setSlideLinkMenu(null)
    setHoveredSlideLinkKey(null)
    const st = useNoteStore.getState()
    if (st.activeNotebookId === notebookId) {
      unlinkCrossPdfLink(notebookId, linkId)
      window.dispatchEvent(
        new CustomEvent('lecturenote:unlink-global-link', {
          detail: { notebookId, linkId }
        })
      )
    } else {
      const openNb = st.openNotebooks.find((n) => n.id === notebookId)
      const cleanedOpenHtml = openNb ? unwrapGlobalLinkInHtml(openNb.content, linkId) : undefined
      unlinkCrossPdfLink(notebookId, linkId, cleanedOpenHtml)
      try {
        const diskNb = await window.api.loadNotebook(notebookId)
        if (diskNb) {
          await window.api.saveNotebook({
            ...diskNb,
            content: unwrapGlobalLinkInHtml(diskNb.content, linkId),
            links: diskNb.links.filter((l) => l.id !== linkId),
            updatedAt: Date.now()
          })
        }
      } catch {
        // ignore disk cleanup failure
      }
    }
    window.dispatchEvent(
      new CustomEvent('knote:notify', { detail: '已取消此連結（已保留筆記文字）' })
    )
  }

  const handleUnlinkLegacyGlobalLink = (glinkId: string) => {
    setSlideLinkMenu(null)
    setHoveredSlideLinkKey(null)
    deleteGlobalLink(glinkId)
    const curGlobalDoc = useNoteStore.getState().globalDoc
    if (curGlobalDoc && curGlobalDoc.includes(glinkId)) {
      setGlobalDoc(unwrapGlobalLinkInHtml(curGlobalDoc, glinkId), true)
    }
    window.dispatchEvent(
      new CustomEvent('lecturenote:unlink-global-link', {
        detail: { linkId: glinkId }
      })
    )
    window.dispatchEvent(
      new CustomEvent('knote:notify', { detail: '已取消此連結（已保留筆記文字）' })
    )
  }

  const handleUnlinkMarginLink = (linkId: string) => {
    setSlideLinkMenu(null)
    setHoveredSlideLinkKey(null)
    deleteLink(linkId)
    window.dispatchEvent(
      new CustomEvent('knote:notify', { detail: '已取消此連結（已保留筆記文字）' })
    )
  }

  const handleSlideMouseUp = () => {
    if (
      mode === 'crop' ||
      mode === 'pen' ||
      mode === 'arrow' ||
      mode === 'rect' ||
      mode === 'ellipse' ||
      mode === 'tape' ||
      mode === 'eraser' ||
      linkBoxDraggedRef.current
    ) {
      return
    }
    const captured = captureSelectionInPage()

    if (mode === 'highlight' && !isLinkingActive) {
      if (captured) {
        addHighlight({
          page: pageNumber,
          rects: captured.rects,
          text: captured.text,
          color: activeHighlightColor
        })
        window.getSelection()?.removeAllRanges()
      }
      return
    }

    if (isLinkingActive && captured) {
      const lastRect = captured.rects[captured.rects.length - 1]
      const targetXRatio = Math.min(0.99, lastRect.xRatio + lastRect.widthRatio)
      const targetYRatio = lastRect.yRatio + lastRect.heightRatio / 2
      completeArrowTarget(targetXRatio, targetYRatio, captured.text, captured.rects)
      window.getSelection()?.removeAllRanges()
      setSelQuickBar(null)
      return
    }

    if (mode === 'select' && !isLinkingActive) {
      if (showSelectionQuickbar && captured && captured.rects.length > 0) {
        const first = captured.rects[0]
        const midX = (first.xRatio + first.widthRatio / 2) * pageWidth
        const topY = first.yRatio * pageHeight
        setSelQuickBar({
          text: captured.text,
          rects: captured.rects,
          xPx: Math.max(76, Math.min(pageWidth - 76, midX)),
          yPx: topY > 46 ? topY - 38 : (first.yRatio + first.heightRatio) * pageHeight + 8,
          copied: false
        })
      } else {
        setSelQuickBar(null)
      }
    }
  }

  const spawnNoteAtEvent = (e: React.MouseEvent, inMargin: boolean) => {
    const canvasArea = canvasAreaRef.current
    if (!canvasArea) return
    const rect = canvasArea.getBoundingClientRect()
    const xRatio = (e.clientX - rect.left) / rect.width
    const yRatio = (e.clientY - rect.top) / rect.height
    return addNote({
      page: pageNumber,
      xRatio: inMargin
        ? Math.max(1.02, Math.min(1.12, xRatio))
        : Math.max(0.01, Math.min(0.75, xRatio)),
      yRatio: Math.max(0.01, Math.min(0.92, yRatio)),
      widthRatio: inMargin ? 0.38 : 0.28,
      startEditing: true
    })
  }

  const handleSlideClick = (e: React.MouseEvent) => {
    if (
      mode === 'crop' ||
      mode === 'pen' ||
      mode === 'arrow' ||
      mode === 'rect' ||
      mode === 'ellipse' ||
      mode === 'tape' ||
      mode === 'eraser' ||
      linkBoxDraggedRef.current
    ) {
      return
    }
    selectNote(null)
    setSelectedLinkId(null)

    if (isLinkingActive) {
      const sel = window.getSelection()
      if (sel && sel.toString().trim().length > 0) return

      const canvasArea = canvasAreaRef.current
      if (!canvasArea) return
      const rect = canvasArea.getBoundingClientRect()
      const clickX = (e.clientX - rect.left) / rect.width
      const clickY = (e.clientY - rect.top) / rect.height

      if (
        mode === 'link' &&
        !linkingFromNoteId &&
        linkingFromMarginPage === null &&
        !pendingWordAnchor &&
        pendingLinkTarget &&
        pendingLinkTarget.page === pageNumber
      ) {
        const noteId = spawnNoteAtEvent(e, false)
        if (noteId) {
          addLink({
            page: pageNumber,
            sourceNoteId: noteId,
            sourceXRatio: clickX,
            sourceYRatio: clickY + 0.03,
            targetXRatio: pendingLinkTarget.xRatio,
            targetYRatio: pendingLinkTarget.yRatio,
            targetText: pendingLinkTarget.text,
            targetRects: pendingLinkTarget.rects
          })
          setMode('select')
        }
        return
      }

      completeArrowTarget(
        Math.max(0.01, Math.min(0.99, clickX)),
        Math.max(0.01, Math.min(0.99, clickY))
      )
      return
    }

    if (mode === 'type') {
      spawnNoteAtEvent(e, false)
    }
  }

  const handleSlideDoubleClick = (e: React.MouseEvent) => {
    if (mode === 'select' && !isLinkingActive) {
      const sel = window.getSelection()
      if (sel && sel.toString().trim().length > 0) return
      spawnNoteAtEvent(e, false)
    }
  }

  const handleMarginPointerDown = (e: React.PointerEvent) => {
    if (mode === 'pen' || mode === 'arrow' || mode === 'rect' || mode === 'ellipse') {
      e.stopPropagation()
      handleCanvasPointerDown(e)
    }
  }

  const handleMarginDoubleClick = (e: React.MouseEvent) => {
    if (mode === 'select' && !isLinkingActive) {
      e.stopPropagation()
      spawnNoteAtEvent(e, true)
    }
  }

  const handleMarginDrop = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes(CROP_MIME_TYPE)) return
    e.preventDefault()
    e.stopPropagation()
    setMarginCropDrop(false)
    const raw = e.dataTransfer.getData(CROP_MIME_TYPE)
    const canvasArea = canvasAreaRef.current
    if (!raw || !canvasArea) return
    try {
      const payload = JSON.parse(raw) as CropDragPayload
      const r = canvasArea.getBoundingClientRect()
      const dropX = Math.max(1.01, Math.min(1 + MARGIN_EXTRA_RATIO - 0.14, (e.clientX - r.left) / Math.max(1, r.width)))
      const dropY = Math.max(0.02, Math.min(0.82, (e.clientY - r.top) / Math.max(1, r.height)))
      addFloatingImage({
        scope: 'slide',
        page: pageNumber,
        sourcePage: payload.page,
        sourcePdfPath: payload.pdfPath,
        sourcePdfName: payload.pdfName,
        sourceDocHash: payload.docHash,
        sourceRect: payload.rect,
        dataUrl: payload.dataUrl,
        xRatio: dropX,
        yRatio: dropY,
        widthRatio: 0.34
      })
    } catch {
      // ignore
    }
  }

  const handleMarginClick = (e: React.MouseEvent) => {
    e.stopPropagation()
    setActiveMarginPage(pageNumber)

    if (mode === 'type') {
      spawnNoteAtEvent(e, true)
      return
    }

    if (mode === 'link' && pendingLinkTarget && pendingLinkTarget.page === pageNumber) {
      const sel = window.getSelection()
      if (sel && sel.toString().trim().length > 0) return
      const canvasArea = canvasAreaRef.current
      if (!canvasArea) return
      const rect = canvasArea.getBoundingClientRect()
      const xRatio = Math.max(1.02, Math.min(1 + MARGIN_EXTRA_RATIO - 0.25, (e.clientX - rect.left) / rect.width))
      const yRatio = Math.max(0.02, Math.min(0.92, (e.clientY - rect.top) / rect.height))
      const noteId = addNote({
        page: pageNumber,
        xRatio,
        yRatio,
        widthRatio: 0.36,
        startEditing: true
      })
      addLink({
        page: pageNumber,
        sourceNoteId: noteId,
        sourceXRatio: xRatio,
        sourceYRatio: yRatio + 0.03,
        targetXRatio: pendingLinkTarget.xRatio,
        targetYRatio: pendingLinkTarget.yRatio,
        targetText: pendingLinkTarget.text,
        targetRects: pendingLinkTarget.rects
      })
      setMode('select')
    }
  }

  const handleConvertLegacyMarginDoc = () => {
    if (!legacyMarginText) return
    addNote({
      page: pageNumber,
      xRatio: 1.03,
      yRatio: 0.06,
      widthRatio: 0.38,
      content: legacyMarginText,
      color: 'white',
      startEditing: false
    })
    setPageDoc(pageNumber, '', true)
    window.dispatchEvent(
      new CustomEvent('knote:notify', { detail: '已將舊版留白文字轉為自由文字貼' })
    )
  }

  // Silence unused warning for helper no longer needed in canvas mode
  void appendQuoteToMarginDoc
  void jumpToMarginAnchor

  const maxRightRatio = marginEnabled ? 1 + MARGIN_EXTRA_RATIO : 1.0
  const visibleNotes = pageNotes.filter((n) => marginEnabled || n.xRatio < 0.98)

  const visibleLinks = pageLinks.filter((l) => {
    if (!marginEnabled && (l.sourceXRatio >= 0.98 || Boolean(l.sourceAnchorId))) return false
    if (l.sourceNoteId) {
      return visibleNotes.some((n) => n.id === l.sourceNoteId)
    }
    return marginEnabled
  })

  const markerId = `gn-arrowhead-${pageNumber}`
  void anchorTick

  return (
    <div ref={blockRef} className="pdf-page-block">
      <div
        ref={pageShellRef}
        className={`pdf-page-shell mode-${mode} ${isLinkingActive ? 'linking-active' : ''}`}
        style={{
          width: `${pageWidth + marginWidth}px`,
          height: `${pageHeight}px`
        }}
      >
        <div
          ref={canvasAreaRef}
          className="pdf-canvas-area"
          style={{ width: `${pageWidth}px`, height: `${pageHeight}px` }}
          onPointerDown={handleCanvasPointerDown}
          onMouseUp={handleSlideMouseUp}
          onClick={handleSlideClick}
          onDoubleClick={handleSlideDoubleClick}
        >
          <canvas ref={canvasRef} />
          <div ref={textLayerRef} className="textLayer" />

          {/* Dedicated Multiply-Blended Highlighter Layer (keeps PDF black text 100% razor-sharp!) */}
          <div className="highlights-blend-layer">
            {pageHighlights.map((hl) => {
              const isPulsed = highlightedPulseId === hl.id
              return (
                <div key={hl.id} className="highlight-group">
                  {hl.rects.map((r, idx) => (
                    <div
                      key={idx}
                      className={`highlight-rect color-${hl.color} ${isPulsed ? 'pulsed' : ''}`}
                      style={{
                        left: `${r.xRatio * pageWidth}px`,
                        top: `${r.yRatio * pageHeight}px`,
                        width: `${r.widthRatio * pageWidth}px`,
                        height: `${r.heightRatio * pageHeight}px`
                      }}
                    />
                  ))}
                </div>
              )
            })}
          </div>

          {/* Interactive Non-Blended Overlay (Delete buttons, Bi-directional Slide Links, Crop & Region boxes) */}
          <div className="highlights-controls-layer">
            {pageHighlights.map((hl) => {
              const isHovered = hoveredHighlightId === hl.id
              return hl.rects.map((r, idx) => (
                <div
                  key={`hit-${hl.id}-${idx}`}
                  className="highlight-hit-box"
                  style={{
                    left: `${r.xRatio * pageWidth}px`,
                    top: `${r.yRatio * pageHeight}px`,
                    width: `${r.widthRatio * pageWidth}px`,
                    height: `${r.heightRatio * pageHeight}px`
                  }}
                  onMouseEnter={() => setHoveredHighlightId(hl.id)}
                  onMouseLeave={() => setHoveredHighlightId((cur) => (cur === hl.id ? null : cur))}
                  onClick={(e) => e.stopPropagation()}
                >
                  {idx === 0 && isHovered && (
                    <button
                      className="highlight-delete-btn"
                      title="移除高亮"
                      onClick={(e) => {
                        e.stopPropagation()
                        deleteHighlight(hl.id)
                      }}
                    >
                      ×
                    </button>
                  )}
                </div>
              ))
            })}

            {pendingLinkTarget &&
              pendingLinkTarget.page === pageNumber &&
              pendingLinkTarget.rects?.map((r, idx) => (
                <div
                  key={`pending-${idx}`}
                  style={{
                    position: 'absolute',
                    left: `${r.xRatio * pageWidth}px`,
                    top: `${r.yRatio * pageHeight}px`,
                    width: `${r.widthRatio * pageWidth}px`,
                    height: `${r.heightRatio * pageHeight}px`,
                    background: 'rgba(10, 124, 255, 0.16)',
                    border: '1.5px dashed #0a7cff',
                    borderRadius: 3
                  }}
                />
              ))}

            {/* Bi-directional Clickable Slide Link Highlights (Cross-PDF Standalone Notebooks + Legacy) */}
            {showLinkHighlights &&
              pageCrossBacklinks.map((bl) => {
                const linkKey = `xback:${bl.notebookId}:${bl.link.id}`
                const isHovered = hoveredSlideLinkKey === linkKey
                return bl.link.targetRects?.map((r, idx) => (
                  <div
                    key={`xback-${bl.notebookId}-${bl.link.id}-${idx}`}
                    className={`slide-link-highlight ${isHovered ? 'is-hovered' : ''}`}
                    title={`點擊跳轉至筆記文件「${bl.notebookTitle}」：${bl.link.sourceText || `第 ${bl.link.page || pageNumber} 頁註解`}（右鍵或點 × 可取消連結）`}
                    style={{
                      left: `${r.xRatio * pageWidth}px`,
                      top: `${r.yRatio * pageHeight}px`,
                      width: `${r.widthRatio * pageWidth}px`,
                      height: `${r.heightRatio * pageHeight}px`
                    }}
                    onMouseEnter={() => setHoveredSlideLinkKey(linkKey)}
                    onMouseLeave={() =>
                      setHoveredSlideLinkKey((cur) => (cur === linkKey ? null : cur))
                    }
                    onClick={(e) => {
                      e.stopPropagation()
                      onOpenBacklinkNotebook?.(bl.notebookId, bl.link.id)
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      setSlideLinkMenu({
                        x: Math.min(window.innerWidth - 210, e.clientX),
                        y: Math.min(window.innerHeight - 100, e.clientY),
                        title: `筆記「${bl.notebookTitle}」`,
                        onJump: () => {
                          setSlideLinkMenu(null)
                          onOpenBacklinkNotebook?.(bl.notebookId, bl.link.id)
                        },
                        onUnlink: () => {
                          void handleUnlinkCrossBacklink(bl.notebookId, bl.link.id)
                        }
                      })
                    }}
                  >
                    {idx === 0 && isHovered && (
                      <button
                        type="button"
                        className="slide-link-unlink-btn"
                        title="取消連結（保留筆記文字）"
                        aria-label="取消連結"
                        onMouseDown={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                        }}
                        onClick={(e) => {
                          e.stopPropagation()
                          void handleUnlinkCrossBacklink(bl.notebookId, bl.link.id)
                        }}
                      >
                        ×
                      </button>
                    )}
                  </div>
                ))
              })}

            {showLinkHighlights &&
              pageGlobalLinks.map((glink) => {
                const linkKey = `glink:${glink.id}`
                const isHovered = hoveredSlideLinkKey === linkKey
                return glink.targetRects?.map((r, idx) => (
                  <div
                    key={`glink-${glink.id}-${idx}`}
                    className={`slide-link-highlight ${isHovered ? 'is-hovered' : ''}`}
                    title={`點擊跳轉至全局筆記：${glink.sourceText || `第 ${glink.page || pageNumber} 頁註解`}（右鍵或點 × 可取消連結）`}
                    style={{
                      left: `${r.xRatio * pageWidth}px`,
                      top: `${r.yRatio * pageHeight}px`,
                      width: `${r.widthRatio * pageWidth}px`,
                      height: `${r.heightRatio * pageHeight}px`
                    }}
                    onMouseEnter={() => setHoveredSlideLinkKey(linkKey)}
                    onMouseLeave={() =>
                      setHoveredSlideLinkKey((cur) => (cur === linkKey ? null : cur))
                    }
                    onClick={(e) => {
                      e.stopPropagation()
                      jumpToGlobalNoteAnchor(glink.id)
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      setSlideLinkMenu({
                        x: Math.min(window.innerWidth - 210, e.clientX),
                        y: Math.min(window.innerHeight - 100, e.clientY),
                        title: glink.sourceText || '全局筆記連結',
                        onJump: () => {
                          setSlideLinkMenu(null)
                          jumpToGlobalNoteAnchor(glink.id)
                        },
                        onUnlink: () => handleUnlinkLegacyGlobalLink(glink.id)
                      })
                    }}
                  >
                    {idx === 0 && isHovered && (
                      <button
                        type="button"
                        className="slide-link-unlink-btn"
                        title="取消連結（保留筆記文字）"
                        aria-label="取消連結"
                        onMouseDown={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                        }}
                        onClick={(e) => {
                          e.stopPropagation()
                          handleUnlinkLegacyGlobalLink(glink.id)
                        }}
                      >
                        ×
                      </button>
                    )}
                  </div>
                ))
              })}

            {showLinkHighlights &&
              pageLinks.map((link) => {
                if (!link.sourceAnchorId || !link.targetRects) return null
                const linkKey = `mlink:${link.id}`
                const isHovered = hoveredSlideLinkKey === linkKey
                return link.targetRects.map((r, idx) => (
                  <div
                    key={`mlink-${link.id}-${idx}`}
                    className={`slide-link-highlight ${isHovered ? 'is-hovered' : ''}`}
                    title={`點擊跳轉至右側留白筆記：${link.sourceText || '筆記位置'}（右鍵或點 × 可取消連結）`}
                    style={{
                      left: `${r.xRatio * pageWidth}px`,
                      top: `${r.yRatio * pageHeight}px`,
                      width: `${r.widthRatio * pageWidth}px`,
                      height: `${r.heightRatio * pageHeight}px`
                    }}
                    onMouseEnter={() => setHoveredSlideLinkKey(linkKey)}
                    onMouseLeave={() =>
                      setHoveredSlideLinkKey((cur) => (cur === linkKey ? null : cur))
                    }
                    onClick={(e) => {
                      e.stopPropagation()
                      jumpToMarginAnchor(link.sourceAnchorId!)
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      setSlideLinkMenu({
                        x: Math.min(window.innerWidth - 210, e.clientX),
                        y: Math.min(window.innerHeight - 100, e.clientY),
                        title: link.sourceText || '留白筆記連結',
                        onJump: () => {
                          setSlideLinkMenu(null)
                          jumpToMarginAnchor(link.sourceAnchorId!)
                        },
                        onUnlink: () => handleUnlinkMarginLink(link.id)
                      })
                    }}
                  >
                    {idx === 0 && isHovered && (
                      <button
                        type="button"
                        className="slide-link-unlink-btn"
                        title="取消連結（保留筆記文字）"
                        aria-label="取消連結"
                        onMouseDown={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                        }}
                        onClick={(e) => {
                          e.stopPropagation()
                          handleUnlinkMarginLink(link.id)
                        }}
                      >
                        ×
                      </button>
                    )}
                  </div>
                ))
              })}

            {/* Glowing target region when jumping from Global Note or Cropped Snippet */}
            {pulsedRegion &&
              pulsedRegion.page === pageNumber &&
              pulsedRegion.rects.map((r, idx) => (
                <div
                  key={`pulse-reg-${idx}`}
                  className="pulsed-slide-region"
                  style={{
                    left: `${r.xRatio * pageWidth}px`,
                    top: `${r.yRatio * pageHeight}px`,
                    width: `${r.widthRatio * pageWidth}px`,
                    height: `${r.heightRatio * pageHeight}px`
                  }}
                />
              ))}

            {/* PDF Full-Text Search Match Highlights */}
            {pageSearchMatches.map((m) => (
              <div
                key={m.id}
                className={`pdf-search-match ${m.id === activeSearchMatchId ? 'active' : ''}`}
                style={{
                  left: `${m.rect.xRatio * pageWidth}px`,
                  top: `${m.rect.yRatio * pageHeight}px`,
                  width: `${m.rect.widthRatio * pageWidth}px`,
                  height: `${m.rect.heightRatio * pageHeight}px`
                }}
              />
            ))}

            {/* GoodNotes 6 Study Masking Tapes */}
            {pageTapes.map((tape) => {
              const revealed = Boolean(revealedTapeIds[tape.id])
              return (
                <div
                  key={tape.id}
                  className={`gn-tape-strip tape-${tape.color} ${revealed ? 'is-revealed' : ''} ${studyMode ? 'in-study' : ''}`}
                  title={
                    mode === 'eraser'
                      ? '點擊移除此遮罩膠帶'
                      : revealed
                        ? '點擊重新蓋上遮罩'
                        : '點擊揭曉遮罩下方內容'
                  }
                  style={{
                    left: `${tape.rect.xRatio * pageWidth}px`,
                    top: `${tape.rect.yRatio * pageHeight}px`,
                    width: `${tape.rect.widthRatio * pageWidth}px`,
                    height: `${tape.rect.heightRatio * pageHeight}px`
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation()
                    if (mode === 'eraser') {
                      deleteTape(tape.id)
                    } else {
                      toggleTapeReveal(tape.id)
                    }
                  }}
                >
                  {!studyMode && (
                    <button
                      className="gn-tape-del"
                      title="刪除遮罩膠帶"
                      onClick={(e) => {
                        e.stopPropagation()
                        deleteTape(tape.id)
                      }}
                    >
                      ×
                    </button>
                  )}
                </div>
              )
            })}

            {tapeDraft && (
              <div
                className={`gn-tape-strip tape-${activeTapeColor} is-draft`}
                style={{
                  left: `${tapeDraft.xRatio * pageWidth}px`,
                  top: `${tapeDraft.yRatio * pageHeight}px`,
                  width: `${tapeDraft.widthRatio * pageWidth}px`,
                  height: `${tapeDraft.heightRatio * pageHeight}px`
                }}
              />
            )}

            {/* Live Box Draft for Link-Region OR Crop */}
            {(cropDraft || linkBoxDraft) && (
              <div
                className="crop-draft-rect"
                style={{
                  left: `${(cropDraft || linkBoxDraft)!.xRatio * pageWidth}px`,
                  top: `${(cropDraft || linkBoxDraft)!.yRatio * pageHeight}px`,
                  width: `${(cropDraft || linkBoxDraft)!.widthRatio * pageWidth}px`,
                  height: `${(cropDraft || linkBoxDraft)!.heightRatio * pageHeight}px`
                }}
              />
            )}

            {/* Ready-to-Drag Cropped Snippet Box */}
            {cropReady && (
              <>
                <div
                  className="crop-ready-rect"
                  draggable
                  title="可直接按住拖進右側筆記，或點下方按鈕操作"
                  style={{
                    left: `${cropReady.rect.xRatio * pageWidth}px`,
                    top: `${cropReady.rect.yRatio * pageHeight}px`,
                    width: `${cropReady.rect.widthRatio * pageWidth}px`,
                    height: `${cropReady.rect.heightRatio * pageHeight}px`
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  onDragStart={(e) => {
                    e.dataTransfer.setData(CROP_MIME_TYPE, JSON.stringify(cropReady))
                    e.dataTransfer.effectAllowed = 'copy'
                  }}
                  onDragEnd={() => setCropReady(null)}
                />

                {(() => {
                  const halfBarW = Math.min(Math.max(40, pageWidth / 2 - 6), 148)
                  const rawCenterX = (cropReady.rect.xRatio + cropReady.rect.widthRatio / 2) * pageWidth
                  const clampedLeft = Math.max(halfBarW, Math.min(pageWidth - halfBarW, rawCenterX))
                  const belowTop = (cropReady.rect.yRatio + cropReady.rect.heightRatio) * pageHeight + 8
                  const clampedTop =
                    belowTop + 40 > pageHeight
                      ? Math.max(8, cropReady.rect.yRatio * pageHeight - 44)
                      : belowTop
                  return (
                    <div
                      className="crop-floating-bar"
                      style={{
                        left: `${clampedLeft}px`,
                        top: `${clampedTop}px`
                      }}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        className="crop-action-btn primary"
                        title="加入右側筆記（自動連結回此頁原位置）"
                        onClick={sendCropToNoteFree}
                      >
                        放入筆記
                      </button>
                      <button
                        className="crop-action-btn"
                        title="複製高畫質截圖至剪貼簿"
                        onClick={copyCropImageToClipboard}
                      >
                        複製
                      </button>
                      <button
                        className="crop-action-btn"
                        title="暫貼於目前頁面（隨時可一鍵移回筆記）"
                        onClick={sendCropToSlideFree}
                      >
                        貼在頁面
                      </button>
                      <button
                        className="crop-action-btn"
                        title="取消截圖 (Esc)"
                        onClick={() => setCropReady(null)}
                      >
                        ×
                      </button>
                    </div>
                  )
                })()}
              </>
            )}

            {showSelectionQuickbar && selQuickBar && mode === 'select' && !isLinkingActive && (
              <div
                className="pdf-sel-quickbar"
                style={{ left: `${selQuickBar.xPx}px`, top: `${selQuickBar.yPx}px` }}
                onMouseDown={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  className="pdf-sel-quickbtn"
                  title="複製選取文字 (Ctrl+C)"
                  onClick={() => {
                    window.api.writeClipboardText(selQuickBar.text).catch(() => {
                      navigator.clipboard?.writeText(selQuickBar.text).catch(() => undefined)
                    })
                    setSelQuickBar((prev) => (prev ? { ...prev, copied: true } : null))
                    window.setTimeout(() => {
                      setSelQuickBar((prev) => (prev ? { ...prev, copied: false } : null))
                    }, 1100)
                  }}
                >
                  {selQuickBar.copied ? <Check size={12} /> : <Copy size={12} />}
                  <span>{selQuickBar.copied ? '已複製' : '複製'}</span>
                </button>
                <span className="pdf-sel-quicksep" />
                <button
                  type="button"
                  className="pdf-sel-quickbtn"
                  title="螢光標記 (H)"
                  onClick={() => {
                    addHighlight({
                      page: pageNumber,
                      rects: selQuickBar.rects,
                      text: selQuickBar.text,
                      color: activeHighlightColor
                    })
                    window.getSelection()?.removeAllRanges()
                    setSelQuickBar(null)
                  }}
                >
                  <Highlighter size={12} />
                  <span>螢光</span>
                </button>
                <span className="pdf-sel-quicksep" />
                <button
                  type="button"
                  className="pdf-sel-quickbtn"
                  title="在右側筆記插入精簡頁碼角標並直接輸入你的註解（不複製原文）"
                  onClick={() => {
                    linkSlideSelectionToNote({
                      text: selQuickBar.text,
                      rects: selQuickBar.rects
                    })
                    window.getSelection()?.removeAllRanges()
                    setSelQuickBar(null)
                  }}
                >
                  <ArrowUpRight size={12} />
                  <span>寫註解</span>
                </button>
                <span className="pdf-sel-quicksep" />
                <button
                  type="button"
                  className="pdf-sel-quickbtn"
                  title="先鎖定此段文字，再到右側筆記反白已有文字完成雙向連結"
                  onClick={() => {
                    lockSlideSelectionForNoteLink({
                      text: selQuickBar.text,
                      rects: selQuickBar.rects
                    })
                    window.getSelection()?.removeAllRanges()
                    setSelQuickBar(null)
                  }}
                >
                  <span>綁筆記字</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Pure GoodNotes Extended Right Canvas (Handwriting / Shapes / Sticky Notes / Pinned Crops) */}
        {marginEnabled && (
          <div
            className={`pdf-margin-strip is-canvas-ext ${marginCropDrop ? 'crop-drop-active' : ''}`}
            style={{ width: `${marginWidth}px`, height: `${pageHeight}px` }}
            onPointerDown={handleMarginPointerDown}
            onClick={handleMarginClick}
            onDoubleClick={handleMarginDoubleClick}
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes(CROP_MIME_TYPE)) {
                e.preventDefault()
                e.dataTransfer.dropEffect = 'copy'
                setMarginCropDrop(true)
              }
            }}
            onDragLeave={(e) => {
              if (e.currentTarget === e.target) setMarginCropDrop(false)
            }}
            onDrop={handleMarginDrop}
          >
            {legacyMarginText && (
              <div
                className="pdf-margin-legacy-card"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
              >
                <div className="pdf-margin-legacy-head">
                  <span>舊版留白文字</span>
                  <button
                    type="button"
                    className="pdf-margin-legacy-btn"
                    onClick={handleConvertLegacyMarginDoc}
                  >
                    轉為自由文字貼
                  </button>
                </div>
                <div className="pdf-margin-legacy-body">{legacyMarginText}</div>
              </div>
            )}
            {!legacyMarginText &&
              pageNumber === 1 &&
              pageNotes.every((n) => n.xRatio < 0.98) &&
              pageSlideImages.every((im) => im.xRatio < 0.98) &&
              !pageDrawings.some(isDrawingInMargin) && (
                <span className="pdf-margin-ext-hint" aria-hidden="true">
                  延伸畫布 · 手繪 / 雙擊打字 / 拖入截圖
                </span>
              )}
          </div>
        )}

        {/* Lightweight Freehand Pen, Vector Arrow, Rect & Ellipse Drawings SVG Layer (Full Shell Width) */}
        {(visibleDrawings.length > 0 || penDraft || arrowDraft || shapeDraft) && (
          <svg
            className={`drawings-svg-layer ${mode === 'eraser' ? 'eraser-active' : ''}`}
            width={pageWidth + marginWidth}
            height={pageHeight}
          >
            {visibleDrawings.map((d: DrawingItem) => {
              const strokePx = d.strokeWidth * scale
              const onErase = (e: React.MouseEvent) => {
                if (mode !== 'eraser') return
                e.stopPropagation()
                deleteDrawing(d.id)
              }
              if (d.kind === 'pen' && d.points && d.points.length >= 2) {
                const pathD = d.points
                  .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.xRatio * pageWidth} ${pt.yRatio * pageHeight}`)
                  .join(' ')
                return (
                  <g key={d.id} className="drawing-item-g" onClick={onErase}>
                    {mode === 'eraser' && (
                      <path d={pathD} fill="none" stroke="transparent" strokeWidth={Math.max(14, strokePx + 10)} />
                    )}
                    <path
                      d={pathD}
                      fill="none"
                      stroke={d.color}
                      strokeWidth={strokePx}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </g>
                )
              }
              if (d.kind === 'arrow' && d.points && d.points.length >= 2) {
                const p1 = d.points[0]
                const p2 = d.points[d.points.length - 1]
                const x1 = p1.xRatio * pageWidth
                const y1 = p1.yRatio * pageHeight
                const x2 = p2.xRatio * pageWidth
                const y2 = p2.yRatio * pageHeight
                const ang = Math.atan2(y2 - y1, x2 - x1)
                const headLen = Math.max(9, strokePx * 4.2)
                const spread = Math.PI / 6
                const hx1 = x2 - headLen * Math.cos(ang - spread)
                const hy1 = y2 - headLen * Math.sin(ang - spread)
                const hx2 = x2 - headLen * Math.cos(ang + spread)
                const hy2 = y2 - headLen * Math.sin(ang + spread)
                return (
                  <g key={d.id} className="drawing-item-g" onClick={onErase}>
                    {mode === 'eraser' && (
                      <line
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke="transparent"
                        strokeWidth={Math.max(16, strokePx + 12)}
                      />
                    )}
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={d.color}
                      strokeWidth={strokePx}
                      strokeLinecap="round"
                    />
                    <polygon points={`${x2},${y2} ${hx1},${hy1} ${hx2},${hy2}`} fill={d.color} />
                  </g>
                )
              }
              if (d.kind === 'rect' && d.rect) {
                return (
                  <g key={d.id} className="drawing-item-g" onClick={onErase}>
                    <rect
                      x={d.rect.xRatio * pageWidth}
                      y={d.rect.yRatio * pageHeight}
                      width={d.rect.widthRatio * pageWidth}
                      height={d.rect.heightRatio * pageHeight}
                      rx={4}
                      fill="none"
                      stroke={d.color}
                      strokeWidth={strokePx}
                    />
                  </g>
                )
              }
              if (d.kind === 'ellipse' && d.rect) {
                return (
                  <g key={d.id} className="drawing-item-g" onClick={onErase}>
                    <ellipse
                      cx={(d.rect.xRatio + d.rect.widthRatio / 2) * pageWidth}
                      cy={(d.rect.yRatio + d.rect.heightRatio / 2) * pageHeight}
                      rx={(d.rect.widthRatio / 2) * pageWidth}
                      ry={(d.rect.heightRatio / 2) * pageHeight}
                      fill="none"
                      stroke={d.color}
                      strokeWidth={strokePx}
                    />
                  </g>
                )
              }
              return null
            })}

            {penDraft && penDraft.length >= 2 && (
              <path
                d={penDraft
                  .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.xRatio * pageWidth} ${pt.yRatio * pageHeight}`)
                  .join(' ')}
                fill="none"
                stroke={activeDrawColor}
                strokeWidth={activeDrawWidth * scale}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {arrowDraft && (() => {
              const [p1, p2] = arrowDraft
              const x1 = p1.xRatio * pageWidth
              const y1 = p1.yRatio * pageHeight
              const x2 = p2.xRatio * pageWidth
              const y2 = p2.yRatio * pageHeight
              const strokePx = activeDrawWidth * scale
              const ang = Math.atan2(y2 - y1, x2 - x1)
              const headLen = Math.max(9, strokePx * 4.2)
              const spread = Math.PI / 6
              const hx1 = x2 - headLen * Math.cos(ang - spread)
              const hy1 = y2 - headLen * Math.sin(ang - spread)
              const hx2 = x2 - headLen * Math.cos(ang + spread)
              const hy2 = y2 - headLen * Math.sin(ang + spread)
              return (
                <g opacity={0.85}>
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={activeDrawColor}
                    strokeWidth={strokePx}
                    strokeLinecap="round"
                    strokeDasharray="6 3"
                  />
                  <polygon points={`${x2},${y2} ${hx1},${hy1} ${hx2},${hy2}`} fill={activeDrawColor} />
                </g>
              )
            })()}

            {shapeDraft && mode === 'rect' && (
              <rect
                x={shapeDraft.xRatio * pageWidth}
                y={shapeDraft.yRatio * pageHeight}
                width={shapeDraft.widthRatio * pageWidth}
                height={shapeDraft.heightRatio * pageHeight}
                rx={4}
                fill="none"
                stroke={activeDrawColor}
                strokeWidth={activeDrawWidth * scale}
                strokeDasharray="5 3"
              />
            )}

            {shapeDraft && mode === 'ellipse' && (
              <ellipse
                cx={(shapeDraft.xRatio + shapeDraft.widthRatio / 2) * pageWidth}
                cy={(shapeDraft.yRatio + shapeDraft.heightRatio / 2) * pageHeight}
                rx={(shapeDraft.widthRatio / 2) * pageWidth}
                ry={(shapeDraft.heightRatio / 2) * pageHeight}
                fill="none"
                stroke={activeDrawColor}
                strokeWidth={activeDrawWidth * scale}
                strokeDasharray="5 3"
              />
            )}
          </svg>
        )}

        {/* SVG Arrow Links Layer (lines sit beneath text boxes so text boxes remain 100% clickable) */}
        {showLinkHighlights && visibleLinks.length > 0 && (
          <svg className="arrow-links-svg">
            <defs>
              <marker
                id={markerId}
                markerWidth="8"
                markerHeight="8"
                refX="7"
                refY="4"
                orient="auto"
              >
                <path d="M 0 1 L 7 4 L 0 7 z" fill="#0a7cff" />
              </marker>
            </defs>

            {visibleLinks.map((link) => {
              const geom = computeArrowGeometry(
                link,
                pageNotes,
                pageWidth,
                pageHeight,
                pageShellRef.current,
                draggingArrow
              )
              const isPulsed = highlightedPulseId === link.id || selectedLinkId === link.id
              return (
                <g
                  key={link.id}
                  className={`arrow-link-group ${isPulsed ? 'pulsed' : ''}`}
                  onMouseEnter={() => setHoveredLinkId(link.id)}
                  onMouseLeave={() => setHoveredLinkId((cur) => (cur === link.id ? null : cur))}
                  onClick={(e) => {
                    e.stopPropagation()
                    setSelectedLinkId((cur) => (cur === link.id ? null : link.id))
                  }}
                >
                  {link.targetRects?.map((r, i) => (
                    <rect
                      key={i}
                      className="arrow-link-target-rect"
                      x={r.xRatio * pageWidth}
                      y={r.yRatio * pageHeight}
                      width={r.widthRatio * pageWidth}
                      height={r.heightRatio * pageHeight}
                      rx={3}
                      fill="rgba(10, 124, 255, 0.08)"
                      stroke="rgba(10, 124, 255, 0.55)"
                      strokeWidth={1.2}
                    />
                  ))}
                  <path className="arrow-link-hit" d={geom.path} />
                  <path
                    className="arrow-link-path"
                    d={geom.path}
                    stroke={link.color || '#0a7cff'}
                    markerEnd={`url(#${markerId})`}
                  />
                </g>
              )
            })}
          </svg>
        )}

        {/* Free Text Boxes & Floating Images Overlay */}
        <div className="notes-layer">
          {visibleNotes.map((note) => (
            <NoteCard
              key={note.id}
              note={note}
              pageWidth={pageWidth}
              pageHeight={pageHeight}
              maxRightRatio={maxRightRatio}
            />
          ))}
          {pageSlideImages
            .filter((img) => marginEnabled || img.xRatio < 0.98)
            .map((img) => (
              <FloatingImageCard
                key={img.id}
                image={img}
                containerWidth={pageWidth}
                containerHeight={pageHeight}
                maxRightRatio={maxRightRatio}
                onJumpToSlide={onJumpToSlide}
                onMoveToNote={movePinnedSlideImageToNote}
              />
            ))}
        </div>

        {/* Dedicated Top-Level Arrow Endpoint Handles & Delete Controls (ABOVE NoteCards so handles are ALWAYS grabbable!) */}
        {showLinkHighlights && visibleLinks.length > 0 && (
          <div className="arrow-handles-layer">
            {visibleLinks.map((link) => {
              const geom = computeArrowGeometry(
                link,
                pageNotes,
                pageWidth,
                pageHeight,
                pageShellRef.current,
                draggingArrow
              )
              const isActive =
                hoveredLinkId === link.id ||
                selectedLinkId === link.id ||
                draggingArrow?.linkId === link.id
              return (
                <React.Fragment key={`handles-${link.id}`}>
                  <div
                    className={`arrow-endpoint-handle source ${isActive ? 'active' : ''}`}
                    title="按住拖動調整箭頭起點"
                    style={{ left: `${geom.sx}px`, top: `${geom.sy}px` }}
                    onMouseEnter={() => setHoveredLinkId(link.id)}
                    onMouseLeave={() => setHoveredLinkId((cur) => (cur === link.id ? null : cur))}
                    onPointerDown={(e) => {
                      setSelectedLinkId(link.id)
                      startArrowEndpointDrag(e, link, 'source')
                    }}
                    onClick={(e) => {
                      e.stopPropagation()
                      setSelectedLinkId(link.id)
                    }}
                  />
                  <div
                    className={`arrow-endpoint-handle target ${isActive ? 'active' : ''}`}
                    title="按住拖動調整箭頭終點"
                    style={{ left: `${geom.tx}px`, top: `${geom.ty}px` }}
                    onMouseEnter={() => setHoveredLinkId(link.id)}
                    onMouseLeave={() => setHoveredLinkId((cur) => (cur === link.id ? null : cur))}
                    onPointerDown={(e) => {
                      setSelectedLinkId(link.id)
                      startArrowEndpointDrag(e, link, 'target')
                    }}
                    onClick={(e) => {
                      e.stopPropagation()
                      setSelectedLinkId(link.id)
                    }}
                  />
                  {isActive && !draggingArrow && (
                    <div
                      className="arrow-link-del-wrap"
                      style={{ left: `${geom.midX}px`, top: `${geom.midY}px` }}
                      onMouseEnter={() => setHoveredLinkId(link.id)}
                      onMouseLeave={() => setHoveredLinkId((cur) => (cur === link.id ? null : cur))}
                    >
                      <button
                        className="arrow-link-del-btn"
                        title="移除箭頭連結"
                        onClick={(e) => {
                          e.stopPropagation()
                          deleteLink(link.id)
                          setHoveredLinkId(null)
                          setSelectedLinkId(null)
                        }}
                      >
                        ×
                      </button>
                    </div>
                  )}
                </React.Fragment>
              )
            })}
          </div>
        )}
      </div>

      <div className="pdf-page-footer">
        {pageNumber} / {numPages || pageNumber}
      </div>

      {slideLinkMenu &&
        createPortal(
          <div
            className="slide-link-ctx-menu"
            style={{ left: `${slideLinkMenu.x}px`, top: `${slideLinkMenu.y}px` }}
            onMouseDown={(e) => {
              e.preventDefault()
              e.stopPropagation()
            }}
          >
            <button type="button" className="slide-link-ctx-item" onClick={slideLinkMenu.onJump}>
              <ArrowUpRight size={13} />
              <span>跳轉至筆記位置</span>
            </button>
            <button
              type="button"
              className="slide-link-ctx-item danger"
              onClick={slideLinkMenu.onUnlink}
            >
              <Unlink size={13} />
              <span>取消連結（保留文字）</span>
            </button>
          </div>,
          document.body
        )}
    </div>
  )
})
