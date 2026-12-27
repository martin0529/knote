import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import 'pdfjs-dist/web/pdf_viewer.css'
import * as pdfjsLib from 'pdfjs-dist'
import type { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { useShallow } from 'zustand/react/shallow'
import type { CourseFolder, HighlightRect } from '@shared/types'
import { useNoteStore, type SearchMatch } from '../store/useNoteStore'
import { PdfPageView } from './PdfPageView'
import { NotesSidebar } from './NotesSidebar'
import { LeftNavSidebar } from './LeftNavSidebar'
import { PdfSearchBar } from './PdfSearchBar'
import { StatusBar } from './StatusBar'
import { PdfToolDock } from './PdfToolDock'
import { matchesShortcut } from '../utils/shortcuts'
import type { NoteTemplateKind } from '../utils/noteTemplates'

const GlobalNotePanel = React.lazy(() =>
  import('./GlobalNotePanel').then((m) => ({ default: m.GlobalNotePanel }))
)

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

interface PdfWorkspaceProps {
  folders: CourseFolder[]
  currentPdfFolderId?: string | null
  onOpenDialog: () => void
  onExportPdf: () => void
  onDropPdfFiles: (files: File[]) => void
  onJumpCrossPdf: (
    pdfPath: string | undefined,
    page: number,
    rects?: HighlightRect[],
    targetDocHash?: string
  ) => void
  onSwitchNotebook: (notebookId: string, standalone?: boolean) => void
  onCreateNotebook: (title: string, folderId?: string | null, template?: NoteTemplateKind) => void
  onOpenBacklinkNotebook: (notebookId: string, linkId: string) => void
  onNotify?: (msg: string) => void
}

interface PageMeta {
  pageNumber: number
  width: number
  height: number
}

export const PdfWorkspace: React.FC<PdfWorkspaceProps> = ({
  folders,
  currentPdfFolderId,
  onOpenDialog,
  onExportPdf,
  onDropPdfFiles,
  onJumpCrossPdf,
  onSwitchNotebook,
  onCreateNotebook,
  onOpenBacklinkNotebook,
  onNotify
}) => {
  const {
    pdfData,
    filePath,
    docHash,
    scale,
    numPages,
    marginEnabled,
    leftSidebarOpen,
    sidebarOpen,
    globalNoteOpen,
    pendingCrossJump,
    setPendingCrossJump,
    currentPage,
    selectedNoteId,
    editingNoteId,
    linkingFromNoteId,
    linkingFromMarginPage,
    pendingWordAnchor,
    pendingLinkTarget,
    mode,
    setNumPages,
    setCurrentPage,
    setMode,
    setScale,
    toggleMargin,
    toggleGlobalNote,
    toggleSidebar,
    toggleArcRail,
    setSearchOpen,
    addFloatingImage,
    deleteNote,
    setEditingNote,
    selectNote,
    cancelLinking,
    pulseItem,
    pulseSlideRegion,
    undo,
    redo
  } = useNoteStore(
    useShallow((s) => ({
      pdfData: s.pdfData,
      filePath: s.filePath,
      docHash: s.docHash,
      scale: s.scale,
      numPages: s.numPages,
      marginEnabled: s.marginEnabled,
      leftSidebarOpen: s.leftSidebarOpen,
      sidebarOpen: s.sidebarOpen,
      globalNoteOpen: s.globalNoteOpen,
      pendingCrossJump: s.pendingCrossJump,
      setPendingCrossJump: s.setPendingCrossJump,
      currentPage: s.currentPage,
      selectedNoteId: s.selectedNoteId,
      editingNoteId: s.editingNoteId,
      linkingFromNoteId: s.linkingFromNoteId,
      linkingFromMarginPage: s.linkingFromMarginPage,
      pendingWordAnchor: s.pendingWordAnchor,
      pendingLinkTarget: s.pendingLinkTarget,
      mode: s.mode,
      setNumPages: s.setNumPages,
      setCurrentPage: s.setCurrentPage,
      setMode: s.setMode,
      setScale: s.setScale,
      toggleMargin: s.toggleMargin,
      toggleGlobalNote: s.toggleGlobalNote,
      toggleSidebar: s.toggleSidebar,
      toggleArcRail: s.toggleArcRail,
      setSearchOpen: s.setSearchOpen,
      addFloatingImage: s.addFloatingImage,
      deleteNote: s.deleteNote,
      setEditingNote: s.setEditingNote,
      selectNote: s.selectNote,
      cancelLinking: s.cancelLinking,
      pulseItem: s.pulseItem,
      pulseSlideRegion: s.pulseSlideRegion,
      undo: s.undo,
      redo: s.redo
    }))
  )

  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null)
  const [pagesMeta, setPagesMeta] = useState<PageMeta[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [isDraggingFile, setIsDraggingFile] = useState(false)

  const scrollAreaRef = useRef<HTMLElement | null>(null)
  const pagesStageRef = useRef<HTMLDivElement | null>(null)
  const pageElsRef = useRef<Map<number, HTMLDivElement>>(new Map())

  const registerElement = useCallback((pageNumber: number, el: HTMLDivElement | null) => {
    if (el) {
      pageElsRef.current.set(pageNumber, el)
    } else {
      pageElsRef.current.delete(pageNumber)
    }
  }, [])

  // Fast First-Page PDF loading: read Page 1 immediately so large 200-page PDFs render in <100ms,
  // then refine exact dimensions for remaining pages in background batches!
  useEffect(() => {
    if (!pdfData) {
      setPdfDoc(null)
      setPagesMeta([])
      return
    }
    let cancelled = false
    let activeTask: pdfjsLib.PDFDocumentLoadingTask | null = null
    let loadedDoc: PDFDocumentProxy | null = null

    async function load() {
      try {
        setLoadError(null)
        const copy = new Uint8Array(pdfData!)
        activeTask = pdfjsLib.getDocument({ data: copy })
        const doc = await activeTask.promise
        if (cancelled) {
          await doc.destroy()
          return
        }
        loadedDoc = doc
        setNumPages(doc.numPages)

        // Immediately load Page 1 so the document is readable with zero upfront stall
        const firstPage = await doc.getPage(1)
        if (cancelled) return
        const firstVp = firstPage.getViewport({ scale: 1 })
        const initialMetas: PageMeta[] = Array.from({ length: doc.numPages }, (_, idx) => ({
          pageNumber: idx + 1,
          width: firstVp.width,
          height: firstVp.height
        }))
        setPagesMeta(initialMetas)
        setPdfDoc(doc)

        // Refine exact dimensions for pages 2..N in background batches (only re-set if sizes differ)
        if (doc.numPages > 1) {
          const refined = [...initialMetas]
          let anyChanged = false
          const BATCH = 20
          for (let start = 2; start <= doc.numPages; start += BATCH) {
            if (cancelled) return
            const end = Math.min(doc.numPages, start + BATCH - 1)
            const batchResults = await Promise.all(
              Array.from({ length: end - start + 1 }, (_, i) =>
                doc.getPage(start + i).then((pg) => {
                  const vp = pg.getViewport({ scale: 1 })
                  return { pageNumber: start + i, width: vp.width, height: vp.height }
                })
              )
            )
            if (cancelled) return
            for (const item of batchResults) {
              const prev = refined[item.pageNumber - 1]
              if (Math.abs(prev.width - item.width) > 0.5 || Math.abs(prev.height - item.height) > 0.5) {
                refined[item.pageNumber - 1] = item
                anyChanged = true
              }
            }
          }
          if (!cancelled && anyChanged) {
            setPagesMeta(refined)
          }
        }
      } catch (err) {
        if (!cancelled) {
          console.error('Failed to load PDF:', err)
          setLoadError(err instanceof Error ? err.message : '無法解析此 PDF 檔案')
        }
      }
    }

    load()

    return () => {
      cancelled = true
      if (activeTask) {
        activeTask.destroy().catch(() => undefined)
      }
      if (loadedDoc) {
        loadedDoc.destroy().catch(() => undefined)
      }
    }
  }, [pdfData, docHash, setNumPages])

  // Accurate viewport-reading-line current page tracker (works reliably even at 15%-45% zoom
  // where 3+ slides fit simultaneously in the viewport!)
  useEffect(() => {
    const scrollEl = scrollAreaRef.current
    if (!scrollEl || pagesMeta.length === 0) return

    let rafId: number | null = null
    const computeCurrentPage = () => {
      rafId = null
      const sc = scrollAreaRef.current
      if (!sc) return
      const scRect = sc.getBoundingClientRect()
      if (scRect.height <= 0) return
      const readingLineY = scRect.top + Math.min(180, scRect.height * 0.28)

      let bestPage = 1
      let bestDist = Infinity
      for (const [pNum, el] of pageElsRef.current.entries()) {
        const r = el.getBoundingClientRect()
        if (r.height <= 0) continue
        if (readingLineY >= r.top && readingLineY <= r.bottom) {
          bestPage = pNum
          bestDist = 0
          break
        }
        const dist = readingLineY < r.top ? r.top - readingLineY : readingLineY - r.bottom
        if (dist < bestDist) {
          bestDist = dist
          bestPage = pNum
        }
      }

      if (bestPage !== useNoteStore.getState().currentPage) {
        setCurrentPage(bestPage)
      }
    }

    const onScroll = () => {
      if (rafId === null) {
        rafId = requestAnimationFrame(computeCurrentPage)
      }
    }

    scrollEl.addEventListener('scroll', onScroll, { passive: true })
    rafId = requestAnimationFrame(computeCurrentPage)
    return () => {
      scrollEl.removeEventListener('scroll', onScroll)
      if (rafId !== null) cancelAnimationFrame(rafId)
    }
  }, [pagesMeta.length, scale, setCurrentPage])

  // Smart Crowded-Pane Relief: auto-collapse left Arc rail when opening Left Thumbnails
  // alongside the Right Notebook panel on normal laptop screens (< 1380px)
  const prevLeftNavOpenRef = useRef(leftSidebarOpen)
  useEffect(() => {
    const justOpenedLeft = leftSidebarOpen && !prevLeftNavOpenRef.current
    prevLeftNavOpenRef.current = leftSidebarOpen
    if (
      justOpenedLeft &&
      globalNoteOpen &&
      window.innerWidth < 1380 &&
      !useNoteStore.getState().arcRailCollapsed
    ) {
      toggleArcRail()
    }
  }, [leftSidebarOpen, globalNoteOpen, toggleArcRail])

  // Preserve viewport center cleanly on programmatic button/keyboard zoom (+/-, Ctrl+=/-)
  const pinchCommittingRef = useRef(false)
  const prevScaleForFocusRef = useRef(scale)
  useEffect(() => {
    const prev = prevScaleForFocusRef.current
    prevScaleForFocusRef.current = scale
    if (pinchCommittingRef.current || Math.abs(scale - prev) < 0.002) return
    const sc = scrollAreaRef.current
    if (!sc || prev <= 0) return
    const ratio = scale / prev
    const centerX = sc.scrollLeft + sc.clientWidth / 2
    const centerY = sc.scrollTop + sc.clientHeight / 2
    requestAnimationFrame(() => {
      if (!scrollAreaRef.current) return
      scrollAreaRef.current.scrollLeft = Math.max(0, centerX * ratio - sc.clientWidth / 2)
      scrollAreaRef.current.scrollTop = Math.max(0, centerY * ratio - sc.clientHeight / 2)
    })
  }, [scale])

  // Execute pending cross-PDF jump once the target PDF's pages have finished mounting!
  useEffect(() => {
    if (!pendingCrossJump || !pdfDoc || pagesMeta.length === 0) return
    const matchesHash = Boolean(
      pendingCrossJump.docHash && docHash && pendingCrossJump.docHash === docHash
    )
    const matchesPath = Boolean(
      pendingCrossJump.pdfPath &&
        filePath &&
        pendingCrossJump.pdfPath.toLowerCase() === filePath.toLowerCase()
    )
    if (!matchesHash && !matchesPath) return
    const targetPage = Math.max(1, Math.min(pagesMeta.length, pendingCrossJump.page))
    const rects = pendingCrossJump.rects
    setPendingCrossJump(null)
    window.setTimeout(() => {
      const el = pageElsRef.current.get(targetPage)
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
      setCurrentPage(targetPage)
      if (rects && rects.length > 0) {
        pulseSlideRegion(targetPage, rects)
      }
    }, 90)
  }, [
    pendingCrossJump,
    pdfDoc,
    pagesMeta.length,
    docHash,
    filePath,
    setPendingCrossJump,
    setCurrentPage,
    pulseSlideRegion
  ])

  // Silky 60/120fps GPU-composited trackpad pinch-to-zoom & Ctrl+wheel zoom!
  // Uses direct GPU CSS transform during the active gesture (ZERO React re-render or reflow),
  // then commits the crisp final scale + exact page-relative focal scroll position atomically
  // in ONE synchronous frame via flushSync (ZERO snap-back frame or flicker!).
  useEffect(() => {
    const scrollEl = scrollAreaRef.current
    const stageEl = pagesStageRef.current
    if (!scrollEl || !stageEl) return

    let gestureActive = false
    let startScale = useNoteStore.getState().scale
    let liveScale = startScale
    let anchorContentX = 0
    let anchorContentY = 0
    let anchorViewportX = 0
    let anchorViewportY = 0
    let anchorPageNum: number | null = null
    let anchorFracX = 0.5
    let anchorFracY = 0.5
    let rafId: number | null = null
    let commitTimer: number | null = null

    const findAnchorPage = (clientX: number, clientY: number) => {
      let bestNum: number | null = null
      let bestDist = Infinity
      let bestRect: DOMRect | null = null
      for (const [pNum, el] of pageElsRef.current.entries()) {
        const shell = (el.querySelector('.pdf-page-shell') as HTMLElement | null) ?? el
        const r = shell.getBoundingClientRect()
        if (r.width <= 0 || r.height <= 0) continue
        const dx = clientX < r.left ? r.left - clientX : clientX > r.right ? clientX - r.right : 0
        const dy = clientY < r.top ? r.top - clientY : clientY > r.bottom ? clientY - r.bottom : 0
        const dist = dx * dx + dy * dy
        if (dist < bestDist) {
          bestDist = dist
          bestNum = pNum
          bestRect = r
        }
      }
      if (bestNum === null || !bestRect) return null
      return {
        pageNum: bestNum,
        fracX: (clientX - bestRect.left) / bestRect.width,
        fracY: (clientY - bestRect.top) / bestRect.height
      }
    }

    const applyGpuPreview = () => {
      rafId = null
      if (!gestureActive || !pagesStageRef.current) return
      const ratio = liveScale / startScale
      pagesStageRef.current.style.willChange = 'transform'
      pagesStageRef.current.style.transformOrigin = `${anchorContentX}px ${anchorContentY}px`
      pagesStageRef.current.style.transform = `scale(${ratio})`
      window.dispatchEvent(new CustomEvent('knote:zoom-preview', { detail: { scale: liveScale } }))
    }

    const commitGesture = () => {
      commitTimer = null
      if (!gestureActive) return
      if (rafId !== null) {
        cancelAnimationFrame(rafId)
        rafId = null
      }
      const finalScale = Math.min(3.0, Math.max(0.15, Number(liveScale.toFixed(3))))
      const ratio = finalScale / startScale
      const savedPageNum = anchorPageNum
      const savedFracX = anchorFracX
      const savedFracY = anchorFracY
      gestureActive = false

      if (Math.abs(finalScale - startScale) >= 0.002) {
        // 1. Synchronously commit new layout dimensions BEFORE clearing GPU scale (same paint frame!)
        pinchCommittingRef.current = true
        flushSync(() => {
          setScale(finalScale)
        })
        pinchCommittingRef.current = false
      }
      window.dispatchEvent(new CustomEvent('knote:zoom-preview', { detail: { scale: null } }))

      // 2. Remove GPU preview transform in the EXACT same synchronous tick
      if (pagesStageRef.current) {
        pagesStageRef.current.style.transform = ''
        pagesStageRef.current.style.transformOrigin = ''
        pagesStageRef.current.style.willChange = ''
      }

      // 3. Synchronously pin scroll offset to the exact page-relative focal pixel (0px drift!)
      if (Math.abs(finalScale - startScale) >= 0.002 && scrollAreaRef.current) {
        const sc = scrollAreaRef.current
        const anchorBlock = savedPageNum !== null ? pageElsRef.current.get(savedPageNum) : null
        const anchorShell = anchorBlock
          ? ((anchorBlock.querySelector('.pdf-page-shell') as HTMLElement | null) ?? anchorBlock)
          : null
        if (anchorShell) {
          const newScrollRect = sc.getBoundingClientRect()
          const newPageRect = anchorShell.getBoundingClientRect()
          const newScreenX = newPageRect.left + savedFracX * newPageRect.width
          const newScreenY = newPageRect.top + savedFracY * newPageRect.height
          const targetScreenX = newScrollRect.left + anchorViewportX
          const targetScreenY = newScrollRect.top + anchorViewportY
          sc.scrollLeft = Math.max(0, sc.scrollLeft + (newScreenX - targetScreenX))
          sc.scrollTop = Math.max(0, sc.scrollTop + (newScreenY - targetScreenY))
        } else {
          sc.scrollLeft = Math.max(0, anchorContentX * ratio - anchorViewportX)
          sc.scrollTop = Math.max(0, anchorContentY * ratio - anchorViewportY)
        }
      }
    }

    const handleWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()

      if (!scrollEl.contains(e.target as Node)) return

      const scrollRect = scrollEl.getBoundingClientRect()
      const stageRect = stageEl.getBoundingClientRect()

      if (!gestureActive) {
        gestureActive = true
        startScale = useNoteStore.getState().scale
        liveScale = startScale
        anchorViewportX = e.clientX - scrollRect.left
        anchorViewportY = e.clientY - scrollRect.top
        anchorContentX = e.clientX - stageRect.left
        anchorContentY = e.clientY - stageRect.top
        const found = findAnchorPage(e.clientX, e.clientY)
        anchorPageNum = found ? found.pageNum : null
        anchorFracX = found ? found.fracX : 0.5
        anchorFracY = found ? found.fracY : 0.5
      }

      const clampedDelta = Math.max(-100, Math.min(100, e.deltaY))
      const factor = Math.exp(-clampedDelta * 0.0042)
      liveScale = Math.min(3.0, Math.max(0.15, liveScale * factor))

      if (rafId === null) {
        rafId = requestAnimationFrame(applyGpuPreview)
      }

      if (commitTimer !== null) window.clearTimeout(commitTimer)
      commitTimer = window.setTimeout(commitGesture, 135)
    }

    window.addEventListener('wheel', handleWheel, { passive: false })
    return () => {
      window.removeEventListener('wheel', handleWheel)
      if (rafId !== null) cancelAnimationFrame(rafId)
      if (commitTimer !== null) window.clearTimeout(commitTimer)
      if (pagesStageRef.current) {
        pagesStageRef.current.style.transform = ''
        pagesStageRef.current.style.transformOrigin = ''
        pagesStageRef.current.style.willChange = ''
      }
    }
  }, [setScale, docHash])

  // Global Ctrl+V clipboard screenshot paste directly onto current PDF Slide!
  useEffect(() => {
    const onGlobalPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.isContentEditable)
      ) {
        return
      }
      const items = Array.from(e.clipboardData?.items || [])
      const imgItem = items.find((item) => item.type.startsWith('image/'))
      if (!imgItem) return

      const file = imgItem.getAsFile()
      if (!file) return
      e.preventDefault()

      const reader = new FileReader()
      reader.onload = () => {
        const rawUrl = typeof reader.result === 'string' ? reader.result : ''
        if (!rawUrl) return
        const img = new Image()
        img.onload = () => {
          const maxW = 960
          const ratio = img.width > maxW ? maxW / img.width : 1
          const canvas = document.createElement('canvas')
          canvas.width = Math.max(1, Math.round(img.width * ratio))
          canvas.height = Math.max(1, Math.round(img.height * ratio))
          const ctx = canvas.getContext('2d')
          if (!ctx) return
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
          const pngDataUrl = canvas.toDataURL('image/png')
          const state = useNoteStore.getState()
          addFloatingImage({
            scope: 'slide',
            page: state.currentPage || 1,
            sourcePage: state.currentPage || 1,
            dataUrl: pngDataUrl,
            xRatio: 0.14,
            yRatio: 0.16,
            widthRatio: 0.42
          })
          onNotify?.(`已貼上剪貼簿截圖至第 ${state.currentPage || 1} 頁（可自由拖動與縮放）`)
        }
        img.src = rawUrl
      }
      reader.readAsDataURL(file)
    }

    window.addEventListener('paste', onGlobalPaste)
    return () => window.removeEventListener('paste', onGlobalPaste)
  }, [addFloatingImage, onNotify])

  const scrollToPage = useCallback(
    (page: number) => {
      const clamped = Math.max(1, Math.min(numPages || 1, page))
      const el = pageElsRef.current.get(clamped)
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }
      setCurrentPage(clamped)
    },
    [numPages, setCurrentPage]
  )

  // Listen for StatusBar page jump & Fit-Width requests
  useEffect(() => {
    const onJumpPage = (ev: Event) => {
      const p = (ev as CustomEvent<{ page: number }>).detail?.page
      if (typeof p === 'number') scrollToPage(p)
    }
    const onFitWidth = () => {
      const scrollEl = scrollAreaRef.current
      const meta = pagesMeta[0]
      if (!scrollEl || !meta) return
      const avail = Math.max(200, scrollEl.clientWidth - 44)
      const factor = marginEnabled ? 1.45 : 1.0
      const fitScale = avail / (meta.width * factor)
      setScale(fitScale)
    }
    window.addEventListener('lecturenote:jump-page', onJumpPage)
    window.addEventListener('lecturenote:fit-width', onFitWidth)
    return () => {
      window.removeEventListener('lecturenote:jump-page', onJumpPage)
      window.removeEventListener('lecturenote:fit-width', onFitWidth)
    }
  }, [scrollToPage, pagesMeta, marginEnabled, setScale])

  // Smart Viewport Fit: when opening the right Notebook panel, automatically collapse Right Margin
  // on normal laptop widths and auto-fit the PDF Slide so the entire slide stays visible (never chopped in half)!
  const pagesMetaRef = useRef<PageMeta[]>([])
  pagesMetaRef.current = pagesMeta

  const prevGlobalOpenRef = useRef(globalNoteOpen)
  useEffect(() => {
    const justOpened = globalNoteOpen && !prevGlobalOpenRef.current
    prevGlobalOpenRef.current = globalNoteOpen
    if (!justOpened) return

    if (useNoteStore.getState().marginEnabled && window.innerWidth < 1560) {
      toggleMargin()
    }

    const timer = window.setTimeout(() => {
      const scrollEl = scrollAreaRef.current
      const meta = pagesMetaRef.current[0]
      if (!scrollEl || !meta) return
      const avail = Math.max(200, scrollEl.clientWidth - 40)
      const factor = useNoteStore.getState().marginEnabled ? 1.45 : 1.0
      const fitScale = Math.min(1.15, avail / (meta.width * factor))
      if (fitScale < useNoteStore.getState().scale - 0.03) {
        setScale(fitScale)
      }
    }, 90)
    return () => window.clearTimeout(timer)
  }, [globalNoteOpen, toggleMargin, setScale])

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const inInput =
        target &&
        (target.tagName === 'TEXTAREA' ||
          target.tagName === 'INPUT' ||
          target.isContentEditable)
      if (document.querySelector('.knote-settings-backdrop')) return

      const sc = useNoteStore.getState().shortcuts

      if (matchesShortcut(e, sc.searchInDoc)) {
        e.preventDefault()
        setSearchOpen(true)
        return
      }
      if (matchesShortcut(e, sc.exportPdf)) {
        e.preventDefault()
        onExportPdf()
        return
      }

      if (e.ctrlKey || e.metaKey) {
        const key = e.key.toLowerCase()
        const inNotePanel = Boolean(target?.closest('.global-note-panel'))
        if (key === '=' || key === '+') {
          if (inNotePanel) return
          e.preventDefault()
          setScale(scale + (scale < 0.6 ? 0.08 : 0.15))
          return
        }
        if (key === '-') {
          if (inNotePanel) return
          e.preventDefault()
          setScale(scale - (scale <= 0.6 ? 0.08 : 0.15))
          return
        }
        if (key === '0') {
          if (inNotePanel) return
          e.preventDefault()
          setScale(1.0)
          return
        }
        if (!inInput && key === 'c') {
          const selText = window.getSelection()?.toString() || ''
          if (selText.length > 0) {
            e.preventDefault()
            window.api.writeClipboardText(selText).catch(() => {
              navigator.clipboard?.writeText(selText).catch(() => undefined)
            })
            onNotify?.('已複製選取文字')
          }
          return
        }
        if (!inInput && key === 'z') {
          e.preventDefault()
          if (e.shiftKey) redo()
          else undo()
          return
        }
        if (!inInput && key === 'y') {
          e.preventDefault()
          redo()
          return
        }
        // Let standard OS/browser shortcuts (Ctrl+C, Ctrl+V, Ctrl+X, Ctrl+A, etc.) pass through untouched!
        if (!inInput) {
          // Check if user rebound a tool shortcut to a Ctrl+combo
          if (matchesShortcut(e, sc.toolSelect)) {
            e.preventDefault()
            setMode('select')
          } else if (matchesShortcut(e, sc.toolHighlight)) {
            e.preventDefault()
            setMode('highlight')
          } else if (matchesShortcut(e, sc.toolType)) {
            e.preventDefault()
            setMode('type')
          } else if (matchesShortcut(e, sc.toolCrop)) {
            e.preventDefault()
            setMode(mode === 'crop' ? 'select' : 'crop')
          } else if (matchesShortcut(e, sc.toolLink)) {
            e.preventDefault()
            if (mode === 'link') setMode('select')
            else {
              if (!useNoteStore.getState().globalNoteOpen) toggleGlobalNote()
              setMode('link')
            }
          } else if (matchesShortcut(e, sc.toolPen)) {
            e.preventDefault()
            setMode(mode === 'pen' ? 'select' : 'pen')
          } else if (matchesShortcut(e, sc.toolArrow)) {
            e.preventDefault()
            setMode(mode === 'arrow' ? 'select' : 'arrow')
          } else if (matchesShortcut(e, sc.toolRect)) {
            e.preventDefault()
            setMode(mode === 'rect' ? 'select' : 'rect')
          } else if (matchesShortcut(e, sc.toolTape)) {
            e.preventDefault()
            setMode(mode === 'tape' ? 'select' : 'tape')
          } else if (matchesShortcut(e, sc.toolEraser)) {
            e.preventDefault()
            setMode(mode === 'eraser' ? 'select' : 'eraser')
          } else if (matchesShortcut(e, sc.toggleMargin)) {
            e.preventDefault()
            toggleMargin()
          } else if (matchesShortcut(e, sc.toggleGlobalNote)) {
            e.preventDefault()
            toggleGlobalNote()
          } else if (matchesShortcut(e, sc.toggleOutline)) {
            e.preventDefault()
            toggleSidebar()
          }
        }
        return
      }
      if (e.altKey) return

      if (e.key === 'Escape') {
        if (useNoteStore.getState().searchOpen) {
          e.preventDefault()
          setSearchOpen(false)
          return
        }
        if (
          linkingFromNoteId ||
          linkingFromMarginPage !== null ||
          pendingWordAnchor ||
          pendingLinkTarget ||
          mode !== 'select'
        ) {
          e.preventDefault()
          cancelLinking()
          if (mode !== 'select') setMode('select')
          return
        }
      }

      if (inInput) return

      if (e.key === 'PageDown') {
        e.preventDefault()
        scrollToPage(currentPage + 1)
        return
      }
      if (e.key === 'PageUp') {
        e.preventDefault()
        scrollToPage(currentPage - 1)
        return
      }

      if (matchesShortcut(e, sc.toolSelect)) {
        e.preventDefault()
        setMode('select')
      } else if (matchesShortcut(e, sc.toolHighlight)) {
        e.preventDefault()
        const sel = window.getSelection()
        if (sel && sel.toString().trim().length > 0) {
          window.dispatchEvent(new CustomEvent('lecturenote:highlight-selection'))
        } else {
          setMode('highlight')
        }
      } else if (matchesShortcut(e, sc.toolType)) {
        e.preventDefault()
        setMode('type')
      } else if (matchesShortcut(e, sc.toolCrop)) {
        e.preventDefault()
        setMode(mode === 'crop' ? 'select' : 'crop')
      } else if (matchesShortcut(e, sc.toolLink)) {
        e.preventDefault()
        if (mode === 'link') {
          setMode('select')
        } else {
          if (!useNoteStore.getState().globalNoteOpen) {
            toggleGlobalNote()
          }
          setMode('link')
        }
      } else if (matchesShortcut(e, sc.toolPen)) {
        e.preventDefault()
        setMode(mode === 'pen' ? 'select' : 'pen')
      } else if (matchesShortcut(e, sc.toolArrow)) {
        e.preventDefault()
        setMode(mode === 'arrow' ? 'select' : 'arrow')
      } else if (matchesShortcut(e, sc.toolRect)) {
        e.preventDefault()
        setMode(mode === 'rect' ? 'select' : 'rect')
      } else if (matchesShortcut(e, sc.toolTape)) {
        e.preventDefault()
        setMode(mode === 'tape' ? 'select' : 'tape')
      } else if (matchesShortcut(e, sc.toolEraser)) {
        e.preventDefault()
        setMode(mode === 'eraser' ? 'select' : 'eraser')
      } else if (matchesShortcut(e, sc.toggleMargin)) {
        e.preventDefault()
        toggleMargin()
      } else if (matchesShortcut(e, sc.toggleGlobalNote)) {
        e.preventDefault()
        toggleGlobalNote()
      } else if (matchesShortcut(e, sc.toggleOutline)) {
        e.preventDefault()
        toggleSidebar()
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedNoteId && !editingNoteId) {
        e.preventDefault()
        deleteNote(selectedNoteId)
      } else if (e.key === 'Enter' && selectedNoteId && !editingNoteId) {
        e.preventDefault()
        setEditingNote(selectedNoteId)
      } else if (e.key === 'Escape') {
        selectNote(null)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    scale,
    currentPage,
    selectedNoteId,
    editingNoteId,
    linkingFromNoteId,
    linkingFromMarginPage,
    pendingWordAnchor,
    pendingLinkTarget,
    mode,
    onOpenDialog,
    onExportPdf,
    setMode,
    setScale,
    setSearchOpen,
    toggleMargin,
    toggleGlobalNote,
    toggleSidebar,
    scrollToPage,
    deleteNote,
    setEditingNote,
    selectNote,
    cancelLinking,
    undo,
    redo
  ])

  const handleJumpToPage = useCallback(
    (page: number, itemId: string) => {
      const el = pageElsRef.current.get(page)
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
      setCurrentPage(page)
      pulseItem(itemId)
    },
    [setCurrentPage, pulseItem]
  )

  const handleJumpToSlide = useCallback(
    (page: number, rects?: HighlightRect[], pulseId?: string) => {
      const el = pageElsRef.current.get(page)
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
      setCurrentPage(page)
      if (rects && rects.length > 0) {
        pulseSlideRegion(page, rects)
      } else if (pulseId) {
        pulseItem(pulseId)
      }
    },
    [setCurrentPage, pulseSlideRegion, pulseItem]
  )

  const handleJumpToSearchMatch = useCallback(
    (match: SearchMatch) => {
      const el = pageElsRef.current.get(match.page)
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
      setCurrentPage(match.page)
    },
    [setCurrentPage]
  )

  return (
    <div
      className="workspace-body"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          setIsDraggingFile(true)
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingFile(false)
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        setIsDraggingFile(false)
        const files = Array.from(e.dataTransfer.files).filter((f) =>
          /\.(pdf|docx|md|markdown|txt)$/i.test(f.name)
        )
        if (files.length > 0) onDropPdfFiles(files)
      }}
    >
      {leftSidebarOpen && (
        <LeftNavSidebar pdfDoc={pdfDoc} numPages={numPages} onJumpToPageOnly={scrollToPage} />
      )}

      <div className="pdf-center-col">
        <PdfSearchBar pdfDoc={pdfDoc} onJumpToMatch={handleJumpToSearchMatch} />

        {(pendingWordAnchor || pendingLinkTarget || mode === 'link') && (
          <div className="knote-link-guide-banner" role="status" aria-live="polite">
            <span className="knote-link-guide-dot" aria-hidden="true" />
            {pendingWordAnchor ? (
              <span className="knote-link-guide-text">
                正在連結筆記「<strong>{pendingWordAnchor.text.slice(0, 18)}{pendingWordAnchor.text.length > 18 ? '…' : ''}</strong>」→ 請在下方投影片拖曳框選區域或反白文字
              </span>
            ) : pendingLinkTarget ? (
              <>
                <span className="knote-link-guide-text">
                  已鎖定第 <strong>{pendingLinkTarget.page}</strong> 頁選取區 → 直接在右側筆記反白文字即可完成連結，或
                </span>
                <button
                  type="button"
                  className="knote-link-guide-btn primary"
                  onClick={() => {
                    if (!useNoteStore.getState().globalNoteOpen) toggleGlobalNote()
                    window.setTimeout(() => {
                      window.dispatchEvent(new CustomEvent('lecturenote:insert-pending-link-target'))
                    }, useNoteStore.getState().globalNoteOpen ? 10 : 120)
                  }}
                >
                  插入角標寫註解
                </button>
              </>
            ) : (
              <span className="knote-link-guide-text">
                框選連結模式：請在下方投影片拖曳框選要連結的段落或圖表區域
              </span>
            )}
            <button
              type="button"
              className="knote-link-guide-btn"
              onClick={() => {
                cancelLinking()
                if (mode !== 'select') setMode('select')
              }}
            >
              取消 (Esc)
            </button>
          </div>
        )}

        <div className="pdf-viewport-stage">
          <main
            ref={scrollAreaRef}
            className={`pdf-scroll-area ${pendingWordAnchor || pendingLinkTarget || mode === 'link' ? 'is-linking-guided' : ''}`}
            onClick={() => selectNote(null)}
          >
            {loadError && (
              <div style={{ color: 'var(--danger)', padding: 24, fontSize: 14 }}>
                讀取 PDF 失敗：{loadError}
              </div>
            )}

            {!loadError && !pdfDoc && (
              <div style={{ color: 'var(--text-muted)', padding: 36, fontSize: 13 }}>
                載入中…
              </div>
            )}

            <div ref={pagesStageRef} className="pdf-pages-stage">
              {pdfDoc &&
                pagesMeta.map((meta) => (
                  <PdfPageView
                    key={`${docHash}-${meta.pageNumber}`}
                    pdfDoc={pdfDoc}
                    pageNumber={meta.pageNumber}
                    baseWidth={meta.width}
                    baseHeight={meta.height}
                    scale={scale}
                    onBecomeVisible={setCurrentPage}
                    registerElement={registerElement}
                    onJumpToSlide={handleJumpToSlide}
                    onOpenBacklinkNotebook={onOpenBacklinkNotebook}
                  />
                ))}
            </div>
          </main>
          <PdfToolDock />
          <StatusBar scrollContainerRef={scrollAreaRef} />
        </div>
      </div>

      {globalNoteOpen && (
        <Suspense fallback={<div style={{ width: 420, background: 'var(--bg-surface)' }} />}>
          <GlobalNotePanel
            standalone={false}
            folders={folders}
            defaultFolderId={currentPdfFolderId ?? null}
            onJumpCrossPdf={onJumpCrossPdf}
            onSwitchNotebook={onSwitchNotebook}
            onCreateNotebook={onCreateNotebook}
            onOpenPdfDialog={onOpenDialog}
            onNotify={onNotify}
          />
        </Suspense>
      )}
      {sidebarOpen && (
        <NotesSidebar
          onJumpToPage={handleJumpToPage}
          onJumpToSlide={handleJumpToSlide}
          onOpenBacklinkNotebook={onOpenBacklinkNotebook}
        />
      )}

      {isDraggingFile && (
        <div className="drag-overlay">
          <div className="drag-overlay-box">放開即可匯入文件（PDF / Word / Markdown / TXT）</div>
        </div>
      )}
    </div>
  )
}
