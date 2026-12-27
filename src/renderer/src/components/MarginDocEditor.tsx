import React, { useCallback, useEffect, useRef, useState } from 'react'
import katex from 'katex'
import { ArrowUpRight, BookText, Link2, Sticker } from 'lucide-react'
import type { HighlightRect } from '@shared/types'
import { useNoteStore } from '../store/useNoteStore'

export const CROP_MIME_TYPE = 'application/x-lecturenote-crop'

export interface CropDragPayload {
  page: number
  pdfPath?: string
  pdfName?: string
  docHash?: string
  rect: HighlightRect
  dataUrl: string
}

export interface A4PageMetrics {
  pageHeight: number
  pageGap: number
  padY: number
  visualScale?: number
}

export interface DocFormatEventDetail {
  scope?: 'margin' | 'global'
  page?: number
  command:
    | 'undo'
    | 'redo'
    | 'bold'
    | 'italic'
    | 'underline'
    | 'strike'
    | 'subscript'
    | 'superscript'
    | 'foreColor'
    | 'hiliteColor'
    | 'fontFamily'
    | 'fontSize'
    | 'textAlign'
    | 'lineHeight'
    | 'indent'
    | 'outdent'
    | 'clearFormat'
    | 'formatBlock'
    | 'insertUnorderedList'
    | 'insertOrderedList'
    | 'insertTable'
    | 'tableAddRowBefore'
    | 'tableAddRowAfter'
    | 'tableAddColBefore'
    | 'tableAddColAfter'
    | 'tableDeleteRow'
    | 'tableDeleteCol'
    | 'tableDelete'
    | 'toggleTaskList'
    | 'insertMath'
    | 'appendLinkQuote'
    | 'startLinkFromSelection'
    | 'insertPageBookmark'
    | 'insertNotebookLink'
    | 'insertPageBreak'
    | 'insertTemplate'
    | 'toggleCloze'
  value?: string
}

export interface EditorFormatState {
  block: 'p' | 'h1' | 'h2' | 'h3' | 'blockquote'
  fontFamily: string
  fontSize: number
  bold: boolean
  italic: boolean
  underline: boolean
  strike: boolean
  subscript?: boolean
  superscript?: boolean
  color: string
  highlight: string
  textAlign: 'left' | 'center' | 'right' | 'justify'
  lineHeight?: string
  indent?: number
  bulletList: boolean
  orderedList: boolean
  taskList: boolean
  inTable?: boolean
  canUndo?: boolean
  canRedo?: boolean
}

interface MarginDocEditorProps {
  scope: 'margin' | 'global'
  pageNumber?: number
  docHash: string | null
  value: string
  disabledPointer: boolean
  placeholder: string
  a4Metrics?: A4PageMetrics
  onPageCountChange?: (count: number) => void
  onChange: (html: string, recordHistory?: boolean) => void
  onFocusEditor: () => void
  onLayoutChange?: () => void
  onJumpToSlide?: (page: number, rects?: HighlightRect[], pulseId?: string) => void
  onJumpCrossPdf?: (
    pdfPath: string | undefined,
    page: number,
    rects?: HighlightRect[],
    targetDocHash?: string
  ) => void
  onOpenNotebook?: (notebookId: string) => void
}

function shortPdfLabel(name?: string): string {
  if (!name) return ''
  const clean = name.replace(/\.pdf$/i, '')
  return clean.length > 12 ? `${clean.slice(0, 12)}…` : clean
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function normalizeInitialHtml(raw: string): string {
  if (!raw) return ''
  if (/<[a-z][\s\S]*>/i.test(raw)) return raw
  return raw
    .split('\n')
    .map((line) => `<div>${escapeHtml(line) || '<br>'}</div>`)
    .join('')
}

function placeCaretAtEnd(el: HTMLElement): void {
  el.focus()
  const range = document.createRange()
  range.selectNodeContents(el)
  range.collapse(false)
  const sel = window.getSelection()
  sel?.removeAllRanges()
  sel?.addRange(range)
}

function placeCaretInside(node: HTMLElement): void {
  const range = document.createRange()
  range.selectNodeContents(node)
  range.collapse(true)
  const sel = window.getSelection()
  sel?.removeAllRanges()
  sel?.addRange(range)
}

function makeAnchorId(): string {
  return `anc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
}

// Strip transient A4 pagination CSS push properties before persisting HTML
function serializeCleanHtml(el: HTMLElement): string {
  const clone = el.cloneNode(true) as HTMLElement
  const pushed = clone.querySelectorAll('[data-a4-pushed]')
  pushed.forEach((node) => {
    const h = node as HTMLElement
    h.removeAttribute('data-a4-pushed')
    h.style.removeProperty('--a4-push')
    if (h.getAttribute('style') === '') {
      h.removeAttribute('style')
    }
  })
  return clone.innerHTML
}

export const MarginDocEditor: React.FC<MarginDocEditorProps> = ({
  scope,
  pageNumber,
  docHash,
  value,
  disabledPointer,
  placeholder,
  a4Metrics,
  onPageCountChange,
  onChange,
  onFocusEditor,
  onLayoutChange,
  onJumpToSlide,
  onJumpCrossPdf,
  onOpenNotebook
}) => {
  const editorRef = useRef<HTMLDivElement | null>(null)
  const lastHtmlRef = useRef<string>('')
  const prevDocHashRef = useRef<string | null>(null)
  const lastPageCountRef = useRef<number>(1)
  const [dropActive, setDropActive] = useState(false)
  const [selBubble, setSelBubble] = useState<{ x: number; y: number } | null>(null)
  const [showBubbleNotes, setShowBubbleNotes] = useState(false)

  const notebooksList = useNoteStore((s) => s.notebooksList)
  const activeNotebookId = useNoteStore((s) => s.activeNotebookId)
  const isPdfLoaded = useNoteStore((s) => s.isLoaded && !s.standaloneNotebookOpen)

  // Dismiss floating selection bubble when selection collapses or user scrolls
  useEffect(() => {
    const onSelChange = () => {
      const el = editorRef.current
      const sel = window.getSelection()
      if (!el || !sel || sel.isCollapsed || sel.rangeCount === 0 || !sel.toString().trim()) {
        setSelBubble(null)
        setShowBubbleNotes(false)
        return
      }
      if (!el.contains(sel.getRangeAt(0).commonAncestorContainer)) {
        setSelBubble(null)
        setShowBubbleNotes(false)
      }
    }
    const onScrollHide = () => {
      setSelBubble(null)
      setShowBubbleNotes(false)
    }
    document.addEventListener('selectionchange', onSelChange)
    window.addEventListener('scroll', onScrollHide, true)
    return () => {
      document.removeEventListener('selectionchange', onSelChange)
      window.removeEventListener('scroll', onScrollHide, true)
    }
  }, [])

  // Real Word-style A4 pagination pass:
  // Every page has identical exact height (a4Metrics.pageHeight) separated by a4Metrics.pageGap.
  // Any block overflowing a page's bottom margin OR following a manual page break is pushed
  // cleanly to the exact top printable line of the next A4 page!
  const runA4Pagination = useCallback(() => {
    const el = editorRef.current
    if (!el || !a4Metrics) return

    const { pageHeight, pageGap, padY } = a4Metrics
    if (pageHeight < 120) return
    const stride = pageHeight + pageGap
    const printableHeight = Math.max(80, pageHeight - padY * 2)

    // 1. Clear all previous pagination pushes synchronously before measuring
    const prevPushed = el.querySelectorAll('[data-a4-pushed]')
    prevPushed.forEach((node) => {
      const h = node as HTMLElement
      h.removeAttribute('data-a4-pushed')
      h.style.removeProperty('--a4-push')
    })

    // Collect top-level flow blocks (plus individual <li> items inside lists so lists split cleanly across pages)
    const flowNodes: HTMLElement[] = []
    for (const child of Array.from(el.children)) {
      const h = child as HTMLElement
      if (h.tagName === 'UL' || h.tagName === 'OL') {
        for (const li of Array.from(h.children)) {
          flowNodes.push(li as HTMLElement)
        }
      } else {
        flowNodes.push(h)
      }
    }

    const editorTop = el.getBoundingClientRect().top
    let forceNextPageMinIdx = 0
    let maxPageIdx = 0

    for (const block of flowNodes) {
      const isBreak = block.classList.contains('gn-page-break')
      const rect = block.getBoundingClientRect()
      const relTop = rect.top - editorTop
      const blockH = Math.max(1, rect.height)

      let pageIdx = Math.max(0, Math.floor(Math.max(0, relTop) / stride))

      // If previous element was a manual page break, push this block to the start of the forced page
      if (forceNextPageMinIdx > pageIdx) {
        const targetTop = forceNextPageMinIdx * stride + padY
        const pushPx = Math.max(0, Math.ceil(targetTop - relTop))
        if (pushPx > 0) {
          block.setAttribute('data-a4-pushed', '1')
          block.style.setProperty('--a4-push', `${pushPx}px`)
        }
        pageIdx = forceNextPageMinIdx
        forceNextPageMinIdx = 0
      } else {
        const pagePrintableTop = pageIdx * stride + padY
        const pagePrintableBottom = pageIdx * stride + pageHeight - padY

        // If block starts in the dead gap or bottom margin, or overflows bottom margin -> push to next A4 page!
        const startsInForbiddenZone = relTop < pagePrintableTop - 1 || relTop >= pagePrintableBottom - 2
        const overflowsBottom =
          relTop + blockH > pagePrintableBottom + 1 && blockH <= printableHeight

        if (startsInForbiddenZone || overflowsBottom) {
          const nextPageIdx = relTop < pagePrintableTop - 1 ? pageIdx : pageIdx + 1
          const targetTop = nextPageIdx * stride + padY
          const pushPx = Math.max(0, Math.ceil(targetTop - relTop))
          if (pushPx > 0) {
            block.setAttribute('data-a4-pushed', '1')
            block.style.setProperty('--a4-push', `${pushPx}px`)
          }
          pageIdx = nextPageIdx
        }
      }

      if (isBreak) {
        forceNextPageMinIdx = pageIdx + 1
        maxPageIdx = Math.max(maxPageIdx, pageIdx + 1)
      } else {
        // Re-measure bottom in case a single tall block spans multiple pages
        const finalRect = block.getBoundingClientRect()
        const finalBottom = finalRect.bottom - editorTop
        const endPageIdx = Math.max(pageIdx, Math.floor(Math.max(0, finalBottom - 2) / stride))
        maxPageIdx = Math.max(maxPageIdx, endPageIdx)
      }
    }

    const totalPages = Math.max(1, maxPageIdx + 1)
    if (totalPages !== lastPageCountRef.current) {
      lastPageCountRef.current = totalPages
      onPageCountChange?.(totalPages)
    }
  }, [a4Metrics, onPageCountChange])

  const emitHtml = useCallback(
    (recordHistory: boolean) => {
      const el = editorRef.current
      if (!el) return
      runA4Pagination()
      const cleanHtml = serializeCleanHtml(el)
      lastHtmlRef.current = cleanHtml
      onChange(cleanHtml, recordHistory)
      onLayoutChange?.()
    },
    [runA4Pagination, onChange, onLayoutChange]
  )

  // Re-run A4 pagination when panel width / A4 page metrics change
  useEffect(() => {
    if (!a4Metrics) return
    const id = requestAnimationFrame(runA4Pagination)
    return () => cancelAnimationFrame(id)
  }, [a4Metrics, runA4Pagination])

  const insertHardPageBreak = useCallback(() => {
    const el = editorRef.current
    if (!el) return
    const isFocused = document.activeElement === el || el.contains(document.activeElement)
    if (!isFocused) {
      placeCaretAtEnd(el)
    }

    const breakEl = document.createElement('div')
    breakEl.className = 'gn-page-break'
    breakEl.setAttribute('contenteditable', 'false')
    breakEl.innerHTML =
      '<span>分頁符號</span><button type="button" class="gn-page-break-del" data-remove-break="1" title="移除分頁符號">×</button>'

    const nextLine = document.createElement('div')
    nextLine.innerHTML = '<br>'

    const sel = window.getSelection()
    if (sel && sel.rangeCount > 0 && el.contains(sel.getRangeAt(0).commonAncestorContainer)) {
      const range = sel.getRangeAt(0)
      // Find top-level block containing cursor inside el
      let node: Node | null = range.endContainer
      while (node && node.parentNode !== el) {
        node = node.parentNode
      }
      if (node && node.parentNode === el) {
        el.insertBefore(breakEl, node.nextSibling)
        el.insertBefore(nextLine, breakEl.nextSibling)
      } else {
        el.appendChild(breakEl)
        el.appendChild(nextLine)
      }
    } else {
      el.appendChild(breakEl)
      el.appendChild(nextLine)
    }

    placeCaretInside(nextLine)
    emitHtml(true)
    requestAnimationFrame(() => {
      nextLine.scrollIntoView({ behavior: 'smooth', block: 'center' })
    })
  }, [emitHtml])

  const wrapCurrentSelectionAsAnchor = (
    anchorId: string,
    extraClass: string,
    extraAttrs?: Record<string, string>,
    pageSup?: string
  ): string | null => {
    const el = editorRef.current
    if (!el) return null
    const sel = window.getSelection()
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null
    const range = sel.getRangeAt(0)
    if (!el.contains(range.commonAncestorContainer)) return null
    const selectedText = sel.toString().trim()
    if (!selectedText) return null

    const span = document.createElement('span')
    span.className = extraClass
    span.setAttribute('data-anchor-id', anchorId)
    if (extraAttrs) {
      for (const [k, v] of Object.entries(extraAttrs)) {
        span.setAttribute(k, v)
      }
    }

    const frag = range.extractContents()
    span.appendChild(frag)
    if (pageSup) {
      const sup = document.createElement('sup')
      sup.className = 'gn-page-sup'
      sup.textContent = pageSup
      span.appendChild(sup)
    }

    range.insertNode(span)
    const space = document.createTextNode('\u00A0')
    span.parentNode?.insertBefore(space, span.nextSibling)
    sel.removeAllRanges()
    return selectedText
  }

  const insertCroppedSnippet = (payload: CropDragPayload) => {
    const el = editorRef.current
    if (!el) return
    placeCaretAtEnd(el)
    const rectJson = escapeHtml(JSON.stringify(payload.rect))
    const pdfPathAttr = payload.pdfPath ? ` data-pdf-path="${escapeHtml(payload.pdfPath)}"` : ''
    const pdfNameAttr = payload.pdfName ? ` data-pdf-name="${escapeHtml(payload.pdfName)}"` : ''
    const docHashAttr = payload.docHash ? ` data-doc-hash="${escapeHtml(payload.docHash)}"` : ''
    const capText = payload.pdfName
      ? `${shortPdfLabel(payload.pdfName)} · p.${payload.page} ↗`
      : `p.${payload.page} ↗`
    const figHtml =
      `<figure class="gn-snip-card" contenteditable="false" data-page="${payload.page}"${pdfPathAttr}${pdfNameAttr}${docHashAttr} data-rect="${rectJson}" style="width: 78%;">` +
      `<div class="gn-snip-tools">` +
      `<button type="button" class="gn-snip-tbtn" data-snip-action="align-left" title="靠左">左</button>` +
      `<button type="button" class="gn-snip-tbtn" data-snip-action="align-center" title="置中">中</button>` +
      `<button type="button" class="gn-snip-tbtn" data-snip-action="align-right" title="靠右">右</button>` +
      `<button type="button" class="gn-snip-tbtn" data-snip-action="float" title="轉為自由拖動擺放">自由</button>` +
      `<button type="button" class="gn-snip-tbtn gn-snip-del" data-snip-action="delete" title="刪除">×</button>` +
      `</div>` +
      `<img src="${payload.dataUrl}" alt="Slide P.${payload.page}" />` +
      `<figcaption class="gn-snip-cap">${escapeHtml(capText)}</figcaption>` +
      `<span class="gn-snip-resizer" title="拖動調整圖片大小"></span>` +
      `</figure><div><br></div>`
    document.execCommand('insertHTML', false, figHtml)
    emitHtml(true)
    window.setTimeout(runA4Pagination, 60)
  }

  // Hydrate innerHTML on mount, doc switch, or external updates (undo/redo)
  useEffect(() => {
    const el = editorRef.current
    if (!el) return
    const docChanged = prevDocHashRef.current !== docHash
    prevDocHashRef.current = docHash

    if (docChanged || value !== lastHtmlRef.current) {
      const html = normalizeInitialHtml(value)
      el.innerHTML = html
      lastHtmlRef.current = html
      requestAnimationFrame(() => {
        runA4Pagination()
        onLayoutChange?.()
      })
    }
  }, [value, docHash, runA4Pagination, onLayoutChange])

  // Listen to Word Formatting Toolbar commands
  useEffect(() => {
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<DocFormatEventDetail>).detail
      const el = editorRef.current
      if (!el || !detail) return

      const isFocused = document.activeElement === el || el.contains(document.activeElement)
      const matchesTarget =
        detail.scope === scope && (scope === 'global' || detail.page === pageNumber)

      if (!isFocused && !matchesTarget) return

      if (detail.command === 'startLinkFromSelection') {
        const anchorId = makeAnchorId()
        const wrappedText = wrapCurrentSelectionAsAnchor(anchorId, 'gn-link-anchor is-pending')
        if (wrappedText) {
          emitHtml(false)
          useNoteStore.getState().setPendingWordAnchor({
            scope,
            page: pageNumber,
            anchorId,
            text: wrappedText
          })
        } else if (scope === 'margin' && pageNumber) {
          useNoteStore.getState().setLinkingFromMarginPage(pageNumber)
        } else if (scope === 'global') {
          useNoteStore.getState().setMode('link')
        }
        return
      }

      if (detail.command === 'insertPageBreak') {
        insertHardPageBreak()
        return
      }

      if (detail.command === 'toggleCloze') {
        const sel = window.getSelection()
        if (!sel || sel.rangeCount === 0) return
        const range = sel.getRangeAt(0)
        if (!el.contains(range.commonAncestorContainer)) return

        const existingCloze = (
          range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
            ? (range.commonAncestorContainer as HTMLElement)
            : range.commonAncestorContainer.parentElement
        )?.closest('.gn-cloze') as HTMLElement | null

        if (existingCloze && el.contains(existingCloze)) {
          const parent = existingCloze.parentNode
          if (parent) {
            while (existingCloze.firstChild) {
              parent.insertBefore(existingCloze.firstChild, existingCloze)
            }
            parent.removeChild(existingCloze)
            emitHtml(true)
          }
          return
        }

        if (sel.isCollapsed || !sel.toString().trim()) return
        const span = document.createElement('span')
        span.className = 'gn-cloze'
        span.setAttribute('data-cloze', '1')
        span.appendChild(range.extractContents())
        range.insertNode(span)
        const space = document.createTextNode('\u00A0')
        span.parentNode?.insertBefore(space, span.nextSibling)
        sel.removeAllRanges()
        emitHtml(true)
        return
      }

      if (!isFocused) {
        placeCaretAtEnd(el)
      }

      if (detail.command === 'insertMath' && detail.value) {
        const latex = detail.value.trim()
        if (!latex) return
        const rendered = katex.renderToString(latex, {
          throwOnError: false,
          displayMode: false
        })
        const mathHtml = `<span class="gn-inline-math" contenteditable="false" data-latex="${escapeHtml(latex)}">${rendered}</span>&nbsp;`
        document.execCommand('insertHTML', false, mathHtml)
      } else if (detail.command === 'appendLinkQuote' && detail.value) {
        placeCaretAtEnd(el)
        const quoteHtml = `<blockquote class="gn-link-quote">↪ ${escapeHtml(detail.value)}</blockquote><div><br></div>`
        document.execCommand('insertHTML', false, quoteHtml)
      } else if (detail.command === 'insertPageBookmark' && detail.value) {
        let p = Number(detail.value)
        let linkId = ''
        let pdfPath = ''
        let targetDocHash = ''
        let label = ''
        if (detail.value.trim().startsWith('{')) {
          try {
            const parsed = JSON.parse(detail.value) as {
              linkId?: string
              page?: number
              pdfPath?: string
              docHash?: string
              label?: string
            }
            p = parsed.page || 1
            linkId = parsed.linkId || ''
            pdfPath = parsed.pdfPath || ''
            targetDocHash = parsed.docHash || ''
            label = parsed.label || `第 ${p} 頁`
          } catch {
            // fallback to plain number
          }
        }
        const idAttr = linkId ? ` data-global-link-id="${escapeHtml(linkId)}"` : ''
        const pathAttr = pdfPath ? ` data-pdf-path="${escapeHtml(pdfPath)}"` : ''
        const hashAttr = targetDocHash ? ` data-doc-hash="${escapeHtml(targetDocHash)}"` : ''
        const chipHtml = `<span class="gn-global-link" contenteditable="false"${idAttr}${pathAttr}${hashAttr} data-page="${p}">${escapeHtml(label || `第 ${p} 頁`)}<sup class="gn-page-sup">↗</sup></span>&nbsp;`
        document.execCommand('insertHTML', false, chipHtml)
      } else if (detail.command === 'insertNotebookLink' && detail.value) {
        try {
          const parsed = JSON.parse(detail.value) as {
            linkId?: string
            notebookId: string
            notebookTitle: string
          }
          const sel = window.getSelection()
          const selectedText =
            sel && !sel.isCollapsed && el.contains(sel.getRangeAt(0).commonAncestorContainer)
              ? sel.toString().trim()
              : ''
          const display = selectedText || parsed.notebookTitle
          const sup = selectedText ? `<sup class="gn-note-sup">📓 ${escapeHtml(parsed.notebookTitle)}</sup>` : ''
          const prefix = selectedText ? '' : '📓 '
          const chipHtml = `<span class="gn-note-link" contenteditable="false" data-target-notebook-id="${escapeHtml(parsed.notebookId)}" data-target-notebook-title="${escapeHtml(parsed.notebookTitle)}">${prefix}${escapeHtml(display)}${sup}</span>&nbsp;`
          document.execCommand('insertHTML', false, chipHtml)
        } catch {
          // ignore invalid payload
        }
      } else if (detail.command === 'hiliteColor' && detail.value === 'transparent') {
        document.execCommand('hiliteColor', false, 'transparent')
        document.execCommand('backColor', false, 'transparent')
      } else {
        document.execCommand(detail.command, false, detail.value)
      }

      emitHtml(true)
    }

    window.addEventListener('lecturenote:doc-format', handler)
    return () => window.removeEventListener('lecturenote:doc-format', handler)
  }, [scope, pageNumber, emitHtml, insertHardPageBreak])

  // Finalize anchor, unwrap anchor, insert crop, AND bi-directional jump from Slide -> Note
  useEffect(() => {
    const onFinalize = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        anchorId: string
        linkId: string
        page: number
        pdfPath?: string
        pdfName?: string
        docHash?: string
        isGlobal: boolean
      }>).detail
      const el = editorRef.current
      if (!el || !detail) return
      const span = el.querySelector(`[data-anchor-id="${detail.anchorId}"]`) as HTMLElement | null
      if (!span) return

      span.classList.remove('is-pending')
      if (detail.isGlobal) {
        span.className = 'gn-global-link'
        span.setAttribute('contenteditable', 'false')
        span.setAttribute('data-global-link-id', detail.linkId)
        span.setAttribute('data-page', String(detail.page))
        if (detail.pdfPath) span.setAttribute('data-pdf-path', detail.pdfPath)
        if (detail.pdfName) span.setAttribute('data-pdf-name', detail.pdfName)
        if (detail.docHash) span.setAttribute('data-doc-hash', detail.docHash)
        const sup = document.createElement('sup')
        sup.className = 'gn-page-sup'
        const shortName = shortPdfLabel(detail.pdfName)
        sup.textContent = shortName ? `${shortName} · p.${detail.page}` : `p.${detail.page}`
        span.appendChild(sup)
      } else {
        span.setAttribute('data-link-id', detail.linkId)
      }
      emitHtml(true)
    }

    const onUnwrap = (ev: Event) => {
      const detail = (ev as CustomEvent<{ anchorId: string }>).detail
      const el = editorRef.current
      if (!el || !detail?.anchorId) return
      const span = el.querySelector(`[data-anchor-id="${detail.anchorId}"]`) as HTMLElement | null
      if (!span) return
      const parent = span.parentNode
      if (!parent) return
      span.querySelectorAll('sup.gn-page-sup').forEach((s) => s.remove())
      while (span.firstChild) {
        parent.insertBefore(span.firstChild, span)
      }
      parent.removeChild(span)
      emitHtml(false)
    }

    const onInsertCrop = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        targetScope: 'margin' | 'global'
        targetPage?: number
        payload: CropDragPayload
      }>).detail
      if (!detail || detail.targetScope !== scope) return
      if (scope === 'margin' && detail.targetPage !== pageNumber) return
      insertCroppedSnippet(detail.payload)
    }

    const onJumpToAnchor = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        scope: 'margin' | 'global'
        page?: number
        globalLinkId?: string
        anchorId?: string
      }>).detail
      const el = editorRef.current
      if (!el || !detail || detail.scope !== scope) return
      if (scope === 'margin' && detail.page !== pageNumber) return

      let targetEl: HTMLElement | null = null
      if (detail.globalLinkId) {
        targetEl = el.querySelector(`[data-global-link-id="${detail.globalLinkId}"]`)
      } else if (detail.anchorId) {
        targetEl = el.querySelector(`[data-anchor-id="${detail.anchorId}"]`)
      }
      if (!targetEl) return

      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' })
      targetEl.classList.remove('gn-anchor-flash')
      void targetEl.offsetWidth
      targetEl.classList.add('gn-anchor-flash')
      window.setTimeout(() => {
        targetEl?.classList.remove('gn-anchor-flash')
      }, 1900)
    }

    window.addEventListener('lecturenote:finalize-anchor', onFinalize)
    window.addEventListener('lecturenote:unwrap-anchor', onUnwrap)
    window.addEventListener('lecturenote:insert-crop', onInsertCrop)
    window.addEventListener('lecturenote:jump-to-note-anchor', onJumpToAnchor)
    return () => {
      window.removeEventListener('lecturenote:finalize-anchor', onFinalize)
      window.removeEventListener('lecturenote:unwrap-anchor', onUnwrap)
      window.removeEventListener('lecturenote:insert-crop', onInsertCrop)
      window.removeEventListener('lecturenote:jump-to-note-anchor', onJumpToAnchor)
    }
  }, [scope, pageNumber, emitHtml])

  const handlePointerDown = (e: React.PointerEvent) => {
    const target = e.target as HTMLElement | null
    if (!target || !target.classList.contains('gn-snip-resizer')) return

    const fig = target.closest('.gn-snip-card') as HTMLElement | null
    const el = editorRef.current
    if (!fig || !el) return

    e.preventDefault()
    e.stopPropagation()

    const startX = e.clientX
    const parentWidth = Math.max(120, el.clientWidth)
    const startW = fig.getBoundingClientRect().width

    const onMove = (ev: PointerEvent) => {
      const nextPx = Math.max(70, Math.min(parentWidth, startW + (ev.clientX - startX)))
      const pct = Math.max(20, Math.min(100, Math.round((nextPx / parentWidth) * 100)))
      fig.style.width = `${pct}%`
      runA4Pagination()
    }

    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      emitHtml(true)
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const handleMouseUp = () => {
    const state = useNoteStore.getState()
    const sel = window.getSelection()
    const el = editorRef.current
    if (!sel || sel.isCollapsed || sel.rangeCount === 0 || !el) {
      setSelBubble(null)
      setShowBubbleNotes(false)
      return
    }
    const range = sel.getRangeAt(0)
    if (!el.contains(range.commonAncestorContainer)) {
      setSelBubble(null)
      return
    }
    const text = sel.toString().trim()
    if (!text) {
      setSelBubble(null)
      return
    }

    // Normal mode: show sleek Notion-style Floating Selection Bubble right above selected text!
    if (state.mode !== 'link') {
      const rect = range.getBoundingClientRect()
      if (rect.width > 0 || rect.height > 0) {
        setSelBubble({
          x: Math.max(120, Math.min(window.innerWidth - 120, rect.left + rect.width / 2)),
          y: Math.max(54, rect.top - 10)
        })
        setShowBubbleNotes(false)
      }
      return
    }

    setSelBubble(null)

    if (state.pendingLinkTarget) {
      const target = state.pendingLinkTarget
      const anchorId = makeAnchorId()

      if (scope === 'margin' && pageNumber === target.page) {
        const wrapped = wrapCurrentSelectionAsAnchor(anchorId, 'gn-link-anchor')
        if (!wrapped) return
        const linkId = state.addLink({
          page: pageNumber,
          sourceAnchorId: anchorId,
          sourceText: wrapped,
          sourceXRatio: 1.01,
          sourceYRatio: target.yRatio,
          targetXRatio: target.xRatio,
          targetYRatio: target.yRatio,
          targetText: target.text,
          targetRects: target.rects
        })
        const span = el.querySelector(`[data-anchor-id="${anchorId}"]`)
        span?.setAttribute('data-link-id', linkId)
        emitHtml(true)
        state.setMode('select')
        return
      }

      if (scope === 'global') {
        const linkId = `xlink_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
        const shortName = shortPdfLabel(state.fileName ?? undefined)
        const wrapped = wrapCurrentSelectionAsAnchor(
          anchorId,
          'gn-global-link',
          {
            contenteditable: 'false',
            'data-global-link-id': linkId,
            'data-page': String(target.page),
            ...(state.filePath ? { 'data-pdf-path': state.filePath } : {}),
            ...(state.fileName ? { 'data-pdf-name': state.fileName } : {}),
            ...(state.docHash ? { 'data-doc-hash': state.docHash } : {})
          },
          shortName ? `${shortName} · p.${target.page}` : `p.${target.page}`
        )
        if (!wrapped) return
        if (state.activeNotebook) {
          state.addCrossPdfLink({
            id: linkId,
            targetType: 'pdf',
            pdfPath: state.filePath ?? undefined,
            pdfName: state.fileName ?? undefined,
            docHash: state.docHash ?? undefined,
            page: target.page,
            sourceText: wrapped,
            targetText: target.text,
            targetRects: target.rects
          })
        } else {
          state.addGlobalLink({
            id: linkId,
            page: target.page,
            sourceText: wrapped,
            targetText: target.text,
            targetRects: target.rects
          })
        }
        emitHtml(true)
        state.setMode('select')
        return
      }
    }

    if (state.pendingWordAnchor) {
      window.dispatchEvent(
        new CustomEvent('lecturenote:unwrap-anchor', {
          detail: { anchorId: state.pendingWordAnchor.anchorId }
        })
      )
    }
    const anchorId = makeAnchorId()
    const wrapped = wrapCurrentSelectionAsAnchor(anchorId, 'gn-link-anchor is-pending')
    if (wrapped) {
      emitHtml(false)
      state.setPendingWordAnchor({
        scope,
        page: pageNumber,
        anchorId,
        text: wrapped
      })
    }
  }

  const handleClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement | null
    if (!target) return

    // 0. Study mode cloze chip click toggles reveal
    const clozeEl = target.closest('.gn-cloze') as HTMLElement | null
    if (clozeEl && useNoteStore.getState().studyMode) {
      e.preventDefault()
      e.stopPropagation()
      clozeEl.classList.toggle('is-revealed')
      return
    }

    // 0b. Remove manual page break
    if (target.closest('[data-remove-break="1"]')) {
      e.preventDefault()
      e.stopPropagation()
      const brk = target.closest('.gn-page-break')
      brk?.remove()
      emitHtml(true)
      return
    }

    // 1. Inline snippet mini toolbar actions
    const tbtn = target.closest('[data-snip-action]') as HTMLElement | null
    if (tbtn) {
      e.preventDefault()
      e.stopPropagation()
      const action = tbtn.getAttribute('data-snip-action')
      const fig = tbtn.closest('.gn-snip-card') as HTMLElement | null
      if (!fig) return

      if (action === 'align-left') {
        fig.style.marginLeft = '0'
        fig.style.marginRight = 'auto'
        emitHtml(true)
      } else if (action === 'align-center') {
        fig.style.marginLeft = 'auto'
        fig.style.marginRight = 'auto'
        emitHtml(true)
      } else if (action === 'align-right') {
        fig.style.marginLeft = 'auto'
        fig.style.marginRight = '0'
        emitHtml(true)
      } else if (action === 'float') {
        const imgEl = fig.querySelector('img') as HTMLImageElement | null
        const srcPage = Number(fig.getAttribute('data-page')) || pageNumber || 1
        const rectRaw = fig.getAttribute('data-rect')
        let sourceRect: HighlightRect | undefined
        if (rectRaw) {
          try {
            sourceRect = JSON.parse(rectRaw) as HighlightRect
          } catch {
            // ignore
          }
        }
        if (imgEl?.src) {
          useNoteStore.getState().addFloatingImage({
            scope: scope === 'global' ? 'global' : 'slide',
            page: scope === 'global' ? undefined : pageNumber,
            sourcePage: srcPage,
            sourcePdfPath: fig.getAttribute('data-pdf-path') || undefined,
            sourcePdfName: fig.getAttribute('data-pdf-name') || undefined,
            sourceDocHash: fig.getAttribute('data-doc-hash') || undefined,
            sourceRect,
            dataUrl: imgEl.src,
            xRatio: scope === 'global' ? 0.12 : 1.03,
            yRatio: 0.12,
            widthRatio: scope === 'global' ? 0.55 : 0.36
          })
          fig.remove()
          emitHtml(true)
        }
      } else if (action === 'delete') {
        fig.remove()
        emitHtml(true)
      }
      return
    }

    // 2. Cross-Notebook Link click
    const noteLinkEl = target.closest('.gn-note-link') as HTMLElement | null
    if (noteLinkEl) {
      e.stopPropagation()
      const targetNbId = noteLinkEl.getAttribute('data-target-notebook-id')
      if (targetNbId) {
        onOpenNotebook?.(targetNbId)
      }
      return
    }

    // 2b. Cross-PDF / Global Note Slide Link click
    const globalLinkEl = target.closest('.gn-global-link') as HTMLElement | null
    if (globalLinkEl) {
      e.stopPropagation()
      const page = Number(globalLinkEl.getAttribute('data-page'))
      const glinkId = globalLinkEl.getAttribute('data-global-link-id')
      const attrPdfPath = globalLinkEl.getAttribute('data-pdf-path') || undefined
      const attrDocHash = globalLinkEl.getAttribute('data-doc-hash') || undefined
      const state = useNoteStore.getState()
      const nbLink = glinkId
        ? state.activeNotebook?.links.find((l) => l.id === glinkId)
        : undefined
      const legacyLink = glinkId ? state.globalLinks.find((g) => g.id === glinkId) : undefined
      const resolvedPdfPath = attrPdfPath || nbLink?.pdfPath
      const resolvedDocHash = attrDocHash || nbLink?.docHash
      const resolvedRects = nbLink?.targetRects || legacyLink?.targetRects

      if (page > 0) {
        if (onJumpCrossPdf) {
          onJumpCrossPdf(resolvedPdfPath, page, resolvedRects, resolvedDocHash)
        } else {
          onJumpToSlide?.(page, resolvedRects, glinkId ?? undefined)
        }
      }
      return
    }

    // 3. Cropped Slide Snippet click
    const snipEl = target.closest('.gn-snip-card') as HTMLElement | null
    if (snipEl && !target.classList.contains('gn-snip-resizer')) {
      e.stopPropagation()
      const page = Number(snipEl.getAttribute('data-page'))
      const snipPdfPath = snipEl.getAttribute('data-pdf-path') || undefined
      const snipDocHash = snipEl.getAttribute('data-doc-hash') || undefined
      const rectRaw = snipEl.getAttribute('data-rect')
      let rect: HighlightRect | undefined
      if (rectRaw) {
        try {
          rect = JSON.parse(rectRaw) as HighlightRect
        } catch {
          // ignore
        }
      }
      if (page > 0) {
        if (onJumpCrossPdf) {
          onJumpCrossPdf(snipPdfPath, page, rect ? [rect] : undefined, snipDocHash)
        } else {
          onJumpToSlide?.(page, rect ? [rect] : undefined)
        }
      }
      return
    }

    // 4. Margin Word Anchor click
    const anchorEl = target.closest('.gn-link-anchor') as HTMLElement | null
    if (anchorEl) {
      const linkId = anchorEl.getAttribute('data-link-id')
      if (linkId) {
        useNoteStore.getState().pulseItem(linkId)
      }
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault()
      document.execCommand('insertHTML', false, '&nbsp;&nbsp;&nbsp;&nbsp;')
      emitHtml(false)
    } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && scope === 'global') {
      e.preventDefault()
      insertHardPageBreak()
    }
  }

  const handleDragOver = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes(CROP_MIME_TYPE)) {
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
      setDropActive(true)
    }
  }

  const handleDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget === e.target) setDropActive(false)
  }

  const handleDrop = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes(CROP_MIME_TYPE)) return
    e.preventDefault()
    e.stopPropagation()
    setDropActive(false)
    const raw = e.dataTransfer.getData(CROP_MIME_TYPE)
    if (!raw) return
    try {
      const payload = JSON.parse(raw) as CropDragPayload
      insertCroppedSnippet(payload)
    } catch {
      // ignore
    }
  }

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const items = Array.from(e.clipboardData?.items || [])
    const imgItem = items.find((item) => item.type.startsWith('image/'))
    if (!imgItem) return

    const file = imgItem.getAsFile()
    if (!file) return
    e.preventDefault()
    e.stopPropagation()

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
        const activeP = pageNumber || useNoteStore.getState().currentPage || 1
        const figHtml =
          `<figure class="gn-snip-card" contenteditable="false" data-page="${activeP}" style="width: 78%;">` +
          `<div class="gn-snip-tools">` +
          `<button type="button" class="gn-snip-tbtn" data-snip-action="align-left" title="靠左">左</button>` +
          `<button type="button" class="gn-snip-tbtn" data-snip-action="align-center" title="置中">中</button>` +
          `<button type="button" class="gn-snip-tbtn" data-snip-action="align-right" title="靠右">右</button>` +
          `<button type="button" class="gn-snip-tbtn" data-snip-action="float" title="轉為自由拖動擺放">自由</button>` +
          `<button type="button" class="gn-snip-tbtn gn-snip-del" data-snip-action="delete" title="刪除">×</button>` +
          `</div>` +
          `<img src="${pngDataUrl}" alt="貼上截圖" />` +
          `<figcaption class="gn-snip-cap">剪貼簿截圖</figcaption>` +
          `<span class="gn-snip-resizer" title="拖動調整圖片大小"></span>` +
          `</figure><div><br></div>`
        document.execCommand('insertHTML', false, figHtml)
        emitHtml(true)
        window.setTimeout(runA4Pagination, 60)
      }
      img.src = rawUrl
    }
    reader.readAsDataURL(file)
  }

  const otherNotebooksForBubble = notebooksList.filter((n) => n.id !== activeNotebookId)

  const triggerBubbleLinkToSlide = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setSelBubble(null)
    const anchorId = makeAnchorId()
    const wrappedText = wrapCurrentSelectionAsAnchor(anchorId, 'gn-link-anchor is-pending')
    if (wrappedText) {
      emitHtml(false)
      useNoteStore.getState().setPendingWordAnchor({
        scope,
        page: pageNumber,
        anchorId,
        text: wrappedText
      })
    }
  }

  const triggerBubbleCloze = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setSelBubble(null)
    window.dispatchEvent(
      new CustomEvent<DocFormatEventDetail>('lecturenote:doc-format', {
        detail: { scope, page: pageNumber, command: 'toggleCloze' }
      })
    )
  }

  const triggerBubbleLinkToNotebook = (targetId: string, targetTitle: string) => {
    setSelBubble(null)
    setShowBubbleNotes(false)
    const linkId = useNoteStore.getState().addCrossPdfLink({
      targetType: 'notebook',
      notebookId: targetId,
      notebookTitle: targetTitle,
      sourceText: targetTitle
    })
    window.dispatchEvent(
      new CustomEvent<DocFormatEventDetail>('lecturenote:doc-format', {
        detail: {
          scope: 'global',
          command: 'insertNotebookLink',
          value: JSON.stringify({ linkId, notebookId: targetId, notebookTitle: targetTitle })
        }
      })
    )
  }

  return (
    <>
      <div
        ref={editorRef}
        className={`margin-doc-editable ${a4Metrics ? 'a4-paginated-editor' : ''} ${disabledPointer ? 'pointer-pass' : ''} ${dropActive ? 'crop-drop-active' : ''}`}
        style={
          a4Metrics
            ? {
                paddingTop: `${a4Metrics.padY}px`,
                paddingBottom: `${a4Metrics.padY}px`
              }
            : undefined
        }
        contentEditable={!disabledPointer}
        suppressContentEditableWarning
        data-placeholder={placeholder}
        onFocus={() => {
          try {
            document.execCommand('defaultParagraphSeparator', false, 'div')
          } catch {
            // ignore
          }
          onFocusEditor()
        }}
        onPointerDown={handlePointerDown}
        onMouseUp={handleMouseUp}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onInput={() => emitHtml(false)}
        onBlur={() => {
          if (!editorRef.current) return
          const cleanHtml = serializeCleanHtml(editorRef.current)
          if (cleanHtml !== value) {
            lastHtmlRef.current = cleanHtml
            onChange(cleanHtml, true)
          }
        }}
      />

      {selBubble && (
        <div
          className="gn-sel-bubble"
          style={{ left: `${selBubble.x}px`, top: `${selBubble.y}px` }}
          onMouseDown={(e) => {
            e.preventDefault()
            e.stopPropagation()
          }}
        >
          {isPdfLoaded && (
            <button
              className="gn-sel-bubble-btn primary"
              title="把這段文字連結到 Slide 上的文字或框選區域"
              onClick={triggerBubbleLinkToSlide}
            >
              <ArrowUpRight size={13} />
              <span>連到 Slide</span>
            </button>
          )}

          {scope === 'global' && otherNotebooksForBubble.length > 0 && (
            <div className="popover-wrap">
              <button
                className="gn-sel-bubble-btn"
                title="連結到其他筆記文件"
                onClick={() => setShowBubbleNotes((v) => !v)}
              >
                <Link2 size={13} />
                <span>連筆記</span>
              </button>
              {showBubbleNotes && (
                <div className="gn-note-link-popover">
                  <div className="gn-note-link-title">連結到其他筆記</div>
                  {otherNotebooksForBubble.map((n) => (
                    <button
                      key={n.id}
                      className="gn-note-link-opt"
                      onClick={() => triggerBubbleLinkToNotebook(n.id, n.title)}
                    >
                      <BookText size={12} />
                      <span>{n.title}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <button
            className="gn-sel-bubble-btn"
            title="將選取文字設為考前背書挖空遮罩"
            onClick={triggerBubbleCloze}
          >
            <Sticker size={13} />
            <span>挖空</span>
          </button>
        </div>
      )}
    </>
  )
}
