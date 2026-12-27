import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import 'katex/dist/katex.min.css'
import { createPortal } from 'react-dom'
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { useEditor, EditorContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { TextStyle } from '@tiptap/extension-text-style'
import Color from '@tiptap/extension-color'
import Highlight from '@tiptap/extension-highlight'
import Placeholder from '@tiptap/extension-placeholder'
import { Table, TableRow, TableHeader, TableCell } from '@tiptap/extension-table'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import {
  ArrowUpRight,
  Bold,
  BookmarkPlus,
  BookText,
  CheckSquare,
  ChevronDown,
  Code2,
  Crop,
  FilePlus2,
  Heading1,
  Heading2,
  Highlighter,
  LayoutGrid,
  Link2,
  List,
  ListOrdered,
  Quote,
  Sigma,
  Sticker,
  Table as TableIcon,
  Unlink,
  X
} from 'lucide-react'
import type { HighlightRect } from '@shared/types'
import { useNoteStore } from '../store/useNoteStore'
import {
  CROP_MIME_TYPE,
  type A4PageMetrics,
  type CropDragPayload,
  type DocFormatEventDetail,
  type EditorFormatState
} from './MarginDocEditor'
import { buildCheatSheetTemplateHtml } from '../utils/noteTemplates'
import {
  ClozeMaskMark,
  CrossPdfLinkNode,
  InlineMathNode,
  NotebookLinkNode,
  PageBreakNode,
  PendingAnchorMark,
  SlideSnippetNode,
  SubscriptMark,
  SuperscriptMark,
  TypographyAttributesExtension
} from './tiptap/extensions'

const a4PaginationPluginKey = new PluginKey<DecorationSet>('a4Pagination')

const A4PaginationExtension = Extension.create({
  name: 'a4Pagination',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: a4PaginationPluginKey,
        state: {
          init: () => DecorationSet.empty,
          apply: (tr, prev) => {
            const nextMeta = tr.getMeta(a4PaginationPluginKey) as DecorationSet | undefined
            if (nextMeta) return nextMeta
            return tr.docChanged ? prev.map(tr.mapping, tr.doc) : prev
          }
        },
        props: {
          decorations: (state) => a4PaginationPluginKey.getState(state)
        }
      })
    ]
  }
})

interface A4NotebookEditorProps {
  notebookId: string
  value: string
  placeholder: string
  a4Metrics?: A4PageMetrics
  isCheatSheet?: boolean
  cheatSheetColumns?: 1 | 2 | 3
  onPageCountChange?: (count: number) => void
  onChange: (html: string) => void
  onFocusEditor: () => void
  onJumpCrossPdf: (
    pdfPath: string | undefined,
    page: number,
    rects?: HighlightRect[],
    targetDocHash?: string
  ) => void
  onOpenNotebook: (notebookId: string) => void
}

interface SlashMenuState {
  x: number
  y: number
  from: number
  to: number
  query: string
}

interface SlashCommandItem {
  id: string
  label: string
  desc: string
  keywords: string
  icon: React.ReactNode
  run: () => void
}

function makeAnchorId(): string {
  return `anc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
}

function shortPdfLabel(name?: string | null): string {
  if (!name) return ''
  const clean = name.replace(/\.pdf$/i, '')
  return clean.length > 12 ? `${clean.slice(0, 12)}…` : clean
}

function normalizeLegacyHtml(raw: string): string {
  if (!raw) return ''
  if (/<[a-z][\s\S]*>/i.test(raw)) return raw
  return raw
    .split('\n')
    .map((line) => `<p>${line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`)
    .join('')
}

export const A4NotebookEditor: React.FC<A4NotebookEditorProps> = ({
  notebookId,
  value,
  placeholder,
  a4Metrics,
  isCheatSheet = false,
  cheatSheetColumns = 2,
  onPageCountChange,
  onChange,
  onFocusEditor,
  onJumpCrossPdf,
  onOpenNotebook
}) => {
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const lastHtmlRef = useRef<string>(value)
  const prevNotebookIdRef = useRef<string>(notebookId)
  const lastPageCountRef = useRef<number>(1)
  const dirtyLocalRef = useRef<boolean>(false)
  const htmlEmitTimerRef = useRef<number | null>(null)
  const paginationTimerRef = useRef<number | null>(null)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  const [dropActive, setDropActive] = useState(false)
  const [selBubble, setSelBubble] = useState<{ x: number; y: number } | null>(null)
  const [showBubbleNotes, setShowBubbleNotes] = useState(false)
  const [slashMenu, setSlashMenu] = useState<SlashMenuState | null>(null)
  const [slashIdx, setSlashIdx] = useState(0)
  const [isEditorEmpty, setIsEditorEmpty] = useState(
    () => !value || !value.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim()
  )
  const [coachDismissed, setCoachDismissed] = useState(() => {
    try {
      return window.sessionStorage.getItem('knote_hide_link_coach') === '1'
    } catch {
      return false
    }
  })
  const [linkCtxMenu, setLinkCtxMenu] = useState<{
    x: number
    y: number
    linkId: string
    page: number
    pdfPath?: string
    docHash?: string
    label: string
  } | null>(null)

  const notebooksList = useNoteStore((s) => s.notebooksList)
  const activeNotebookId = useNoteStore((s) => s.activeNotebookId)
  const currentPage = useNoteStore((s) => s.currentPage)
  const isPdfLoaded = useNoteStore((s) => s.isLoaded && !s.standaloneNotebookOpen)
  const lastApplyTsRef = useRef<number>(0)
  const editorRef = useRef<ReturnType<typeof useEditor>>(null)

  // Real Word-style pagination pass using native ProseMirror Node Decorations (never stripped by DOMObserver!)
  const isPaginatingRef = useRef(false)
  const runA4Pagination = useCallback(() => {
    const ed = editorRef.current
    const wrapEl = wrapRef.current
    const pm = wrapEl?.querySelector('.ProseMirror') as HTMLElement | null
    if (!ed || ed.isDestroyed || !wrapEl || !pm || isPaginatingRef.current) return

    isPaginatingRef.current = true
    lastApplyTsRef.current = performance.now()
    try {
      const existingDecos = a4PaginationPluginKey.getState(ed.state)
      if (existingDecos && existingDecos !== DecorationSet.empty) {
        ed.view.dispatch(
          ed.state.tr.setMeta(a4PaginationPluginKey, DecorationSet.empty).setMeta('addToHistory', false)
        )
      }

      if (!a4Metrics) {
        if (lastPageCountRef.current !== 1) {
          lastPageCountRef.current = 1
          onPageCountChange?.(1)
        }
        return
      }

      const { pageHeight, pageGap, padY } = a4Metrics
      const vScale = Math.max(0.1, a4Metrics.visualScale ?? 1)
      if (pageHeight < 120) return

      if (isCheatSheet && cheatSheetColumns > 1) {
        const totalPages = Math.max(
          1,
          Math.ceil((pm.scrollHeight + padY * 2) / Math.max(1, pageHeight))
        )
        if (totalPages !== lastPageCountRef.current) {
          lastPageCountRef.current = totalPages
          onPageCountChange?.(totalPages)
        }
        return
      }

      const stride = pageHeight + pageGap
      const printableHeight = Math.max(80, pageHeight - padY * 2)
      const stageTop = wrapEl.getBoundingClientRect().top

      const flowTargets: { pos: number; size: number; isBreak: boolean }[] = []
      ed.state.doc.forEach((child, offset) => {
        if (
          child.type.name === 'bulletList' ||
          child.type.name === 'orderedList' ||
          child.type.name === 'taskList'
        ) {
          child.forEach((li, liOffset) => {
            flowTargets.push({
              pos: offset + 1 + liOffset,
              size: li.nodeSize,
              isBreak: li.type.name === 'pageBreak'
            })
          })
        } else {
          flowTargets.push({
            pos: offset,
            size: child.nodeSize,
            isBreak: child.type.name === 'pageBreak'
          })
        }
      })

      const decorations: Decoration[] = []
      let forceNextPageMinIdx = 0
      let maxPageIdx = 0
      let extraShiftY = 0
      let prevRawBottom: number | null = null

      for (const target of flowTargets) {
        const dom = ed.view.nodeDOM(target.pos) as HTMLElement | null
        if (!dom || typeof dom.getBoundingClientRect !== 'function') continue
        const rect = dom.getBoundingClientRect()
        const rawTop = (rect.top - stageTop) / vScale
        const blockH = Math.max(1, rect.height / vScale)
        const curTop = rawTop + extraShiftY
        const collapsedGap = prevRawBottom !== null ? Math.max(0, rawTop - prevRawBottom) : 0

        let pageIdx = Math.max(0, Math.floor(Math.max(0, curTop) / stride))
        let finalTop = curTop

        if (forceNextPageMinIdx > pageIdx) {
          const targetTop = forceNextPageMinIdx * stride + padY
          const deltaY = Math.max(0, Math.ceil(targetTop - curTop))
          if (deltaY > 0) {
            const curMarginTop = parseFloat(window.getComputedStyle(dom).marginTop || '0') || 0
            const cssMarginTop = Math.ceil(Math.max(curMarginTop, collapsedGap) + deltaY)
            decorations.push(
              Decoration.node(target.pos, target.pos + target.size, {
                'data-a4-pushed': '1',
                style: `--a4-push: ${cssMarginTop}px`
              })
            )
            extraShiftY += deltaY
            finalTop = targetTop
          }
          pageIdx = forceNextPageMinIdx
          forceNextPageMinIdx = 0
        } else {
          const pagePrintableTop = pageIdx * stride + padY
          const pagePrintableBottom = pageIdx * stride + pageHeight - padY
          const startsInForbiddenZone =
            curTop < pagePrintableTop - 1 || curTop >= pagePrintableBottom - 2
          const overflowsBottom =
            curTop + blockH > pagePrintableBottom + 1 && blockH <= printableHeight

          if (startsInForbiddenZone || overflowsBottom) {
            const nextPageIdx = curTop < pagePrintableTop - 1 ? pageIdx : pageIdx + 1
            const targetTop = nextPageIdx * stride + padY
            const deltaY = Math.max(0, Math.ceil(targetTop - curTop))
            if (deltaY > 0) {
              const curMarginTop = parseFloat(window.getComputedStyle(dom).marginTop || '0') || 0
              const cssMarginTop = Math.ceil(Math.max(curMarginTop, collapsedGap) + deltaY)
              decorations.push(
                Decoration.node(target.pos, target.pos + target.size, {
                  'data-a4-pushed': '1',
                  style: `--a4-push: ${cssMarginTop}px`
                })
              )
              extraShiftY += deltaY
              finalTop = targetTop
            }
            pageIdx = nextPageIdx
          }
        }

        prevRawBottom = (rect.bottom - stageTop) / vScale

        if (target.isBreak) {
          forceNextPageMinIdx = pageIdx + 1
          maxPageIdx = Math.max(maxPageIdx, pageIdx + 1)
        } else {
          const finalBottom = finalTop + blockH
          const endPageIdx = Math.max(pageIdx, Math.floor(Math.max(0, finalBottom - 2) / stride))
          maxPageIdx = Math.max(maxPageIdx, endPageIdx)
        }
      }

      if (decorations.length > 0) {
        ed.view.dispatch(
          ed.state.tr
            .setMeta(a4PaginationPluginKey, DecorationSet.create(ed.state.doc, decorations))
            .setMeta('addToHistory', false)
        )
      }

      const totalPages = Math.max(1, maxPageIdx + 1)
      if (totalPages !== lastPageCountRef.current) {
        lastPageCountRef.current = totalPages
        onPageCountChange?.(totalPages)
      }
    } finally {
      lastApplyTsRef.current = performance.now()
      isPaginatingRef.current = false
    }
  }, [a4Metrics, isCheatSheet, cheatSheetColumns, onPageCountChange])

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        link: false,
        heading: { levels: [1, 2, 3] }
      }),
      TextStyle,
      TypographyAttributesExtension,
      Color,
      Highlight.configure({ multicolor: true }),
      Placeholder.configure({ placeholder }),
      Table.configure({ resizable: true, cellMinWidth: 48 }),
      TableRow,
      TableHeader,
      TableCell,
      TaskList,
      TaskItem.configure({ nested: true }),
      ClozeMaskMark,
      PendingAnchorMark,
      SubscriptMark,
      SuperscriptMark,
      CrossPdfLinkNode,
      NotebookLinkNode,
      InlineMathNode,
      PageBreakNode,
      SlideSnippetNode,
      A4PaginationExtension
    ],
    content: normalizeLegacyHtml(value),
    editorProps: {
      attributes: {
        class: 'margin-doc-editable a4-paginated-editor gn-tiptap-editor'
      },
      handleKeyDown: (_view, event) => {
        // Ctrl/Cmd + Enter inserts a hard A4 Page Break
        if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
          event.preventDefault()
          editor?.chain().focus().insertContent([{ type: 'pageBreak' }, { type: 'paragraph' }]).run()
          requestAnimationFrame(() => {
            runA4Pagination()
            editor?.commands.scrollIntoView()
          })
          return true
        }
        // Tab / Shift+Tab indents or outdents normal paragraphs/headings (leaving lists & tables untouched)
        if (event.key === 'Tab' && editor) {
          const inSpecial =
            editor.isActive('table') ||
            editor.isActive('bulletList') ||
            editor.isActive('orderedList') ||
            editor.isActive('taskList')
          if (!inSpecial) {
            event.preventDefault()
            const nodeType = editor.isActive('heading') ? 'heading' : 'paragraph'
            const curIndent = Number(editor.getAttributes(nodeType).indent || 0) || 0
            const nextIndent = event.shiftKey
              ? Math.max(0, curIndent - 1)
              : Math.min(8, curIndent + 1)
            editor.chain().focus().updateAttributes(nodeType, { indent: nextIndent }).run()
            requestAnimationFrame(runA4Pagination)
            return true
          }
        }
        return false
      },
      handlePaste: (_view, event) => {
        const items = Array.from(event.clipboardData?.items || [])
        const imgItem = items.find((item) => item.type.startsWith('image/'))
        if (!imgItem) return false
        const file = imgItem.getAsFile()
        if (!file) return false

        event.preventDefault()
        const reader = new FileReader()
        reader.onload = () => {
          const rawUrl = typeof reader.result === 'string' ? reader.result : ''
          if (!rawUrl) return
          const img = new Image()
          img.onload = () => {
            const maxW = 2000
            const ratio = img.width > maxW ? maxW / img.width : 1
            const canvas = document.createElement('canvas')
            canvas.width = Math.max(1, Math.round(img.width * ratio))
            canvas.height = Math.max(1, Math.round(img.height * ratio))
            const ctx = canvas.getContext('2d')
            if (!ctx) return
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
            const pngDataUrl = canvas.toDataURL('image/png')
            const activeP = useNoteStore.getState().currentPage || 1
            editor
              ?.chain()
              .focus()
              .insertContent([
                {
                  type: 'slideSnippet',
                  attrs: {
                    src: pngDataUrl,
                    page: activeP,
                    widthPct: 78,
                    align: 'left',
                    caption: '剪貼簿截圖'
                  }
                },
                { type: 'paragraph' }
              ])
              .run()
            window.setTimeout(runA4Pagination, 60)
          }
          img.src = rawUrl
        }
        reader.readAsDataURL(file)
        return true
      }
    },
    onFocus: () => {
      onFocusEditor()
    },
    onBlur: ({ editor: ed }) => {
      if (htmlEmitTimerRef.current !== null) {
        window.clearTimeout(htmlEmitTimerRef.current)
        htmlEmitTimerRef.current = null
      }
      if (dirtyLocalRef.current) {
        dirtyLocalRef.current = false
        const html = ed.getHTML()
        lastHtmlRef.current = html
        onChangeRef.current(html)
      }
    },
    onUpdate: ({ editor: ed }) => {
      setIsEditorEmpty(ed.isEmpty)
      dirtyLocalRef.current = true
      if (htmlEmitTimerRef.current !== null) {
        window.clearTimeout(htmlEmitTimerRef.current)
      }
      htmlEmitTimerRef.current = window.setTimeout(() => {
        htmlEmitTimerRef.current = null
        if (!dirtyLocalRef.current) return
        dirtyLocalRef.current = false
        const html = ed.getHTML()
        lastHtmlRef.current = html
        onChangeRef.current(html)
      }, 140)

      if (paginationTimerRef.current !== null) {
        window.clearTimeout(paginationTimerRef.current)
      }
      paginationTimerRef.current = window.setTimeout(() => {
        paginationTimerRef.current = null
        requestAnimationFrame(runA4Pagination)
      }, 80)

      // Detect Notion-style "/" slash command trigger at caret
      const { selection } = ed.state
      if (selection.empty) {
        const $from = selection.$from
        const textBefore = $from.parent.textBetween(0, $from.parentOffset, '\uFFFC', '\uFFFC')
        const match = textBefore.match(/(?:^|\s)\/([a-zA-Z0-9\u4e00-\u9fff]*)$/)
        if (match) {
          const query = match[1] || ''
          const from = selection.from - query.length - 1
          const coords = ed.view.coordsAtPos(selection.from)
          setSlashMenu({
            x: Math.max(16, Math.min(window.innerWidth - 250, coords.left)),
            y: Math.min(window.innerHeight - 280, coords.bottom + 6),
            from,
            to: selection.from,
            query
          })
          setSlashIdx(0)
          return
        }
      }
      setSlashMenu(null)
    },
    onTransaction: ({ editor: ed }) => {
      const tsAttrs = ed.getAttributes('textStyle') as {
        fontFamily?: string
        fontSize?: string
        color?: string
      }
      const hlAttrs = ed.getAttributes('highlight') as { color?: string }
      const pAttrs = ed.isActive('heading')
        ? (ed.getAttributes('heading') as { textAlign?: string; lineHeight?: string; indent?: number })
        : (ed.getAttributes('paragraph') as { textAlign?: string; lineHeight?: string; indent?: number })
      const block: EditorFormatState['block'] = ed.isActive('heading', { level: 1 })
        ? 'h1'
        : ed.isActive('heading', { level: 2 })
          ? 'h2'
          : ed.isActive('heading', { level: 3 })
            ? 'h3'
            : ed.isActive('blockquote')
              ? 'blockquote'
              : 'p'
      let parsedSize = NaN
      if (tsAttrs.fontSize) {
        const m = tsAttrs.fontSize.trim().match(/^(\d+(?:\.\d+)?)(pt|px)?$/i)
        if (m) {
          const num = parseFloat(m[1])
          const unit = (m[2] || 'pt').toLowerCase()
          parsedSize =
            unit === 'px' ? Math.round(num * 0.75 * 10) / 10 : Math.round(num * 10) / 10
        }
      }
      const defaultSize = isCheatSheet
        ? block === 'h1'
          ? 10
          : block === 'h2'
            ? 8.5
            : 7.5
        : block === 'h1'
          ? 18
          : block === 'h2'
            ? 14
            : block === 'h3'
              ? 12
              : 11
      const cleanParsed = Number.isFinite(parsedSize) ? parsedSize : defaultSize
      const ta = pAttrs.textAlign
      const statePayload: EditorFormatState = {
        block,
        fontFamily: tsAttrs.fontFamily || '',
        fontSize: cleanParsed,
        bold: ed.isActive('bold'),
        italic: ed.isActive('italic'),
        underline: ed.isActive('underline'),
        strike: ed.isActive('strike'),
        subscript: ed.isActive('subscript'),
        superscript: ed.isActive('superscript'),
        color: tsAttrs.color || '',
        highlight: hlAttrs.color || '',
        textAlign: ta === 'center' || ta === 'right' || ta === 'justify' ? ta : 'left',
        lineHeight: pAttrs.lineHeight || '',
        indent: Number(pAttrs.indent || 0) || 0,
        bulletList: ed.isActive('bulletList'),
        orderedList: ed.isActive('orderedList'),
        taskList: ed.isActive('taskList'),
        inTable: ed.isActive('table'),
        canUndo: ed.can().undo(),
        canRedo: ed.can().redo()
      }
      window.dispatchEvent(
        new CustomEvent<EditorFormatState>('knote:editor-format-state', { detail: statePayload })
      )
    },
    onSelectionUpdate: ({ editor: ed }) => {
      const { selection } = ed.state
      if (selection.empty) {
        setSelBubble(null)
        setShowBubbleNotes(false)
        return
      }
      const selectedText = ed.state.doc.textBetween(selection.from, selection.to, ' ').trim()
      if (!selectedText) {
        setSelBubble(null)
        return
      }

      const state = useNoteStore.getState()
      // If user already picked a Slide target (via lock-selection or box-link), immediately finalize link!
      if (state.pendingLinkTarget) {
        const target = state.pendingLinkTarget
        const linkId = `xlink_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
        ed.chain()
          .focus()
          .deleteRange({ from: selection.from, to: selection.to })
          .insertContent([
            {
              type: 'crossPdfLink',
              attrs: {
                linkId,
                page: target.page,
                pdfPath: state.filePath || '',
                pdfName: state.fileName || '',
                docHash: state.docHash || '',
                label: selectedText,
                badge: `p.${target.page}`,
                compact: false
              }
            },
            { type: 'text', text: ' ' }
          ])
          .run()

        if (state.activeNotebook) {
          state.addCrossPdfLink({
            id: linkId,
            targetType: 'pdf',
            pdfPath: state.filePath ?? undefined,
            pdfName: state.fileName ?? undefined,
            docHash: state.docHash ?? undefined,
            page: target.page,
            sourceText: selectedText,
            targetText: target.text,
            targetRects: target.rects
          })
        } else {
          state.addGlobalLink({
            id: linkId,
            page: target.page,
            sourceText: selectedText,
            targetText: target.text,
            targetRects: target.rects
          })
        }
        state.setPendingLinkTarget(null)
        if (state.mode === 'link') state.setMode('select')
        setSelBubble(null)
        window.dispatchEvent(
          new CustomEvent('knote:notify', {
            detail: `已將「${selectedText.slice(0, 14)}${selectedText.length > 14 ? '…' : ''}」雙向連結至第 ${target.page} 頁`
          })
        )
        return
      }

      if (state.mode === 'link' || state.pendingWordAnchor) {
        setSelBubble(null)
        setShowBubbleNotes(false)
        return
      }

      const startCoords = ed.view.coordsAtPos(selection.from)
      const endCoords = ed.view.coordsAtPos(selection.to)
      const midX = (startCoords.left + endCoords.right) / 2
      const topY = Math.min(startCoords.top, endCoords.top)
      setSelBubble({
        x: Math.max(150, Math.min(window.innerWidth - 150, midX)),
        y: Math.max(54, topY - 10)
      })
      setShowBubbleNotes(false)
    }
  })

  editorRef.current = editor

  // Flush any pending debounced HTML on global close/flush event or unmount
  useEffect(() => {
    const flushNow = () => {
      if (htmlEmitTimerRef.current !== null) {
        window.clearTimeout(htmlEmitTimerRef.current)
        htmlEmitTimerRef.current = null
      }
      if (dirtyLocalRef.current && editor && !editor.isDestroyed) {
        dirtyLocalRef.current = false
        const html = editor.getHTML()
        lastHtmlRef.current = html
        onChangeRef.current(html)
      }
    }
    window.addEventListener('knote:flush-editors', flushNow)
    return () => {
      window.removeEventListener('knote:flush-editors', flushNow)
      flushNow()
      if (paginationTimerRef.current !== null) {
        window.clearTimeout(paginationTimerRef.current)
        paginationTimerRef.current = null
      }
    }
  }, [editor])

  // Sync content when switching Notebook tabs or external changes
  useEffect(() => {
    if (!editor) return
    const switched = prevNotebookIdRef.current !== notebookId
    prevNotebookIdRef.current = notebookId
    if (switched) {
      if (htmlEmitTimerRef.current !== null) {
        window.clearTimeout(htmlEmitTimerRef.current)
        htmlEmitTimerRef.current = null
      }
      dirtyLocalRef.current = false
      lastHtmlRef.current = value
      editor.commands.setContent(normalizeLegacyHtml(value), { emitUpdate: false })
      setIsEditorEmpty(editor.isEmpty)
      requestAnimationFrame(runA4Pagination)
    } else if (!dirtyLocalRef.current && value !== lastHtmlRef.current) {
      lastHtmlRef.current = value
      editor.commands.setContent(normalizeLegacyHtml(value), { emitUpdate: false })
      setIsEditorEmpty(editor.isEmpty)
      requestAnimationFrame(runA4Pagination)
    }
  }, [editor, notebookId, value, runA4Pagination])

  // Re-run A4 pagination when A4 metrics change (zoom / panel resize / image load / line wrap)
  useEffect(() => {
    const id = requestAnimationFrame(runA4Pagination)
    const pm = wrapRef.current?.querySelector('.ProseMirror') as HTMLElement | null
    let ro: ResizeObserver | null = null
    let rafRo = 0
    if (pm && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        if (isPaginatingRef.current || performance.now() - lastApplyTsRef.current < 45) return
        if (rafRo) cancelAnimationFrame(rafRo)
        rafRo = requestAnimationFrame(() => {
          rafRo = 0
          runA4Pagination()
        })
      })
      ro.observe(pm)
    }
    return () => {
      cancelAnimationFrame(id)
      if (rafRo) cancelAnimationFrame(rafRo)
      ro?.disconnect()
    }
  }, [a4Metrics, runA4Pagination])

  // Dismiss floating bubble / slash menu on scroll
  useEffect(() => {
    const hide = () => {
      setSelBubble(null)
      setShowBubbleNotes(false)
      setSlashMenu(null)
    }
    window.addEventListener('scroll', hide, true)
    return () => window.removeEventListener('scroll', hide, true)
  }, [])

  // Helper: insert cropped slide snippet into TipTap AT EXACT PARAGRAPH ANCHOR (Word-style — never blindly jumps to bottom!)
  const insertCroppedSnippet = useCallback(
    (
      payload: CropDragPayload,
      opts?: {
        wrapMode?: 'top-bottom' | 'wrap-left' | 'wrap-right'
        widthPct?: number
        align?: 'left' | 'center' | 'right'
        anchorClientY?: number
      }
    ) => {
      if (!editor) return
      const capText = payload.pdfName
        ? `${shortPdfLabel(payload.pdfName)} · p.${payload.page} ↗`
        : `p.${payload.page} ↗`
      const wrapMode = opts?.wrapMode ?? 'top-bottom'
      const widthPct = opts?.widthPct ?? (wrapMode === 'top-bottom' ? 78 : 46)
      const align = opts?.align ?? 'left'

      const doc = editor.state.doc
      let insertPos: number | null = null

      if (typeof opts?.anchorClientY === 'number') {
        // Walk real top-level ProseMirror blocks and anchor right at the vertical Y where the image sits!
        const targetY = opts.anchorClientY
        let chosenPos = doc.content.size
        const blocks: { offset: number; size: number; top: number; bottom: number; midY: number }[] = []

        doc.forEach((child, offset) => {
          const dom = editor.view.nodeDOM(offset) as HTMLElement | null
          if (!dom || typeof dom.getBoundingClientRect !== 'function') return
          const r = dom.getBoundingClientRect()
          blocks.push({
            offset,
            size: child.nodeSize,
            top: r.top,
            bottom: r.bottom,
            midY: (r.top + r.bottom) / 2
          })
        })

        for (const b of blocks) {
          // For left/right wrap, anchor right BEFORE the paragraph containing targetY so CSS float wraps THAT exact paragraph!
          const threshold = wrapMode === 'top-bottom' ? b.midY : b.bottom - 6
          if (targetY <= threshold) {
            chosenPos = b.offset
            break
          }
        }
        insertPos = chosenPos
      } else {
        // Insert cleanly at current caret top-level block boundary (or end if empty)
        const $from = editor.state.selection.$from
        insertPos = $from.depth > 0 ? $from.after(1) : doc.content.size
      }

      const snippetNode = {
        type: 'slideSnippet',
        attrs: {
          src: payload.dataUrl,
          page: payload.page,
          pdfPath: payload.pdfPath || '',
          pdfName: payload.pdfName || '',
          docHash: payload.docHash || '',
          rectJson: JSON.stringify(payload.rect),
          widthPct,
          align,
          wrapMode,
          caption: capText
        }
      }

      const contentToInsert =
        insertPos >= doc.content.size ? [snippetNode, { type: 'paragraph' }] : [snippetNode]

      editor.chain().focus().insertContentAt(insertPos, contentToInsert).run()
      window.setTimeout(runA4Pagination, 60)
    },
    [editor, runA4Pagination]
  )

  // Helper: mark current selection as pending anchor waiting for Slide target
  const startPendingLinkFromSelection = useCallback(() => {
    if (!editor) return false
    const { from, to, empty } = editor.state.selection
    if (empty) return false
    const selectedText = editor.state.doc.textBetween(from, to, ' ').trim()
    if (!selectedText) return false

    const anchorId = makeAnchorId()
    setSelBubble(null)
    setShowBubbleNotes(false)
    editor.chain().focus().setMark('pendingAnchor', { anchorId }).run()
    useNoteStore.getState().setPendingWordAnchor({
      scope: 'global',
      anchorId,
      text: selectedText
    })
    return true
  }, [editor])

  // Bridge Toolbar & GlobalNotePanel formatting events to TipTap commands
  useEffect(() => {
    if (!editor) return
    const onDocFormat = (ev: Event) => {
      const detail = (ev as CustomEvent<DocFormatEventDetail>).detail
      if (!detail) return
      if (detail.scope && detail.scope !== 'global') return

      switch (detail.command) {
        case 'undo':
          editor.chain().focus().undo().run()
          break
        case 'redo':
          editor.chain().focus().redo().run()
          break
        case 'bold':
          editor.chain().focus().toggleBold().run()
          break
        case 'italic':
          editor.chain().focus().toggleItalic().run()
          break
        case 'underline':
          editor.chain().focus().toggleUnderline().run()
          break
        case 'strike':
          editor.chain().focus().toggleStrike().run()
          break
        case 'subscript':
          editor.chain().focus().toggleMark('subscript').run()
          break
        case 'superscript':
          editor.chain().focus().toggleMark('superscript').run()
          break
        case 'fontFamily':
          if (!detail.value) {
            editor.chain().focus().setMark('textStyle', { fontFamily: null }).removeEmptyTextStyle().run()
          } else {
            editor.chain().focus().setMark('textStyle', { fontFamily: detail.value }).run()
          }
          break
        case 'fontSize':
          if (!detail.value) {
            editor.chain().focus().setMark('textStyle', { fontSize: null }).removeEmptyTextStyle().run()
          } else {
            const num = parseFloat(detail.value)
            if (Number.isFinite(num)) {
              const clamped = Math.round(Math.max(5, Math.min(72, num)) * 10) / 10
              editor.chain().focus().setMark('textStyle', { fontSize: `${clamped}pt` }).run()
            } else {
              editor.chain().focus().setMark('textStyle', { fontSize: detail.value.trim() }).run()
            }
          }
          break
        case 'textAlign': {
          const nextAlign =
            detail.value === 'center' || detail.value === 'right' || detail.value === 'justify'
              ? detail.value
              : 'left'
          const nodeType = editor.isActive('heading') ? 'heading' : 'paragraph'
          editor.chain().focus().updateAttributes(nodeType, { textAlign: nextAlign }).run()
          break
        }
        case 'lineHeight': {
          const val = detail.value?.trim() || null
          const nodeType = editor.isActive('heading') ? 'heading' : 'paragraph'
          editor.chain().focus().updateAttributes(nodeType, { lineHeight: val }).run()
          requestAnimationFrame(runA4Pagination)
          break
        }
        case 'indent': {
          const nodeType = editor.isActive('heading') ? 'heading' : 'paragraph'
          const cur = Number(editor.getAttributes(nodeType).indent || 0) || 0
          editor.chain().focus().updateAttributes(nodeType, { indent: Math.min(8, cur + 1) }).run()
          requestAnimationFrame(runA4Pagination)
          break
        }
        case 'outdent': {
          const nodeType = editor.isActive('heading') ? 'heading' : 'paragraph'
          const cur = Number(editor.getAttributes(nodeType).indent || 0) || 0
          editor.chain().focus().updateAttributes(nodeType, { indent: Math.max(0, cur - 1) }).run()
          requestAnimationFrame(runA4Pagination)
          break
        }
        case 'clearFormat':
          editor.chain().focus().unsetAllMarks().clearNodes().run()
          break
        case 'foreColor':
          if (!detail.value || detail.value === 'default') {
            editor.chain().focus().unsetColor().run()
          } else {
            editor.chain().focus().setColor(detail.value).run()
          }
          break
        case 'hiliteColor':
          if (!detail.value || detail.value === 'transparent') {
            editor.chain().focus().unsetHighlight().run()
          } else {
            editor.chain().focus().setHighlight({ color: detail.value }).run()
          }
          break
        case 'formatBlock':
          if (detail.value === 'h1') {
            editor.chain().focus().toggleHeading({ level: 1 }).run()
          } else if (detail.value === 'h2') {
            editor.chain().focus().toggleHeading({ level: 2 }).run()
          } else if (detail.value === 'h3') {
            editor.chain().focus().toggleHeading({ level: 3 }).run()
          } else if (detail.value === 'blockquote') {
            editor.chain().focus().toggleBlockquote().run()
          } else {
            editor.chain().focus().setParagraph().run()
          }
          requestAnimationFrame(runA4Pagination)
          break
        case 'insertUnorderedList':
          editor.chain().focus().toggleBulletList().run()
          break
        case 'insertOrderedList':
          editor.chain().focus().toggleOrderedList().run()
          break
        case 'insertTable':
          editor
            .chain()
            .focus()
            .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
            .run()
          requestAnimationFrame(runA4Pagination)
          break
        case 'tableAddRowBefore':
          editor.chain().focus().addRowBefore().run()
          requestAnimationFrame(runA4Pagination)
          break
        case 'tableAddRowAfter':
          editor.chain().focus().addRowAfter().run()
          requestAnimationFrame(runA4Pagination)
          break
        case 'tableAddColBefore':
          editor.chain().focus().addColumnBefore().run()
          requestAnimationFrame(runA4Pagination)
          break
        case 'tableAddColAfter':
          editor.chain().focus().addColumnAfter().run()
          requestAnimationFrame(runA4Pagination)
          break
        case 'tableDeleteRow':
          editor.chain().focus().deleteRow().run()
          requestAnimationFrame(runA4Pagination)
          break
        case 'tableDeleteCol':
          editor.chain().focus().deleteColumn().run()
          requestAnimationFrame(runA4Pagination)
          break
        case 'tableDelete':
          editor.chain().focus().deleteTable().run()
          requestAnimationFrame(runA4Pagination)
          break
        case 'toggleTaskList':
          editor.chain().focus().toggleTaskList().run()
          break
        case 'insertMath':
          if (detail.value) {
            editor
              .chain()
              .focus()
              .insertContent([
                { type: 'inlineMath', attrs: { latex: detail.value.trim() } },
                { type: 'text', text: ' ' }
              ])
              .run()
          }
          break
        case 'toggleCloze':
          editor.chain().focus().toggleMark('clozeMask').run()
          break
        case 'insertPageBreak':
          editor
            .chain()
            .focus()
            .insertContent([{ type: 'pageBreak' }, { type: 'paragraph' }])
            .run()
          requestAnimationFrame(() => {
            runA4Pagination()
            editor?.commands.scrollIntoView()
          })
          break
        case 'insertTemplate': {
          const tplHtml = buildCheatSheetTemplateHtml()
          editor.chain().focus().insertContent(tplHtml).run()
          window.setTimeout(runA4Pagination, 60)
          break
        }
        case 'startLinkFromSelection': {
          const started = startPendingLinkFromSelection()
          if (!started) {
            useNoteStore.getState().setMode('link')
          }
          break
        }
        case 'insertPageBookmark':
          if (detail.value) {
            let p = Number(detail.value) || 1
            let linkId = ''
            let pdfPath = ''
            let pdfName = ''
            let docHash = ''
            let label = `第 ${p} 頁`
            let explicitSelWrap = false
            let compact = false
            if (detail.value.trim().startsWith('{')) {
              try {
                const parsed = JSON.parse(detail.value) as {
                  linkId?: string
                  page?: number
                  pdfPath?: string
                  pdfName?: string
                  docHash?: string
                  label?: string
                  wrapSelection?: boolean
                  compact?: boolean
                }
                p = parsed.page || 1
                linkId = parsed.linkId || ''
                pdfPath = parsed.pdfPath || ''
                pdfName = parsed.pdfName || ''
                docHash = parsed.docHash || ''
                label = parsed.label || `第 ${p} 頁`
                explicitSelWrap = Boolean(parsed.wrapSelection)
                compact = Boolean(parsed.compact)
              } catch {
                // ignore
              }
            }
            if (compact) {
              editor
                .chain()
                .focus()
                .insertContent([
                  {
                    type: 'crossPdfLink',
                    attrs: {
                      linkId,
                      page: p,
                      pdfPath,
                      pdfName,
                      docHash,
                      label: '',
                      badge: `p.${p} ↗`,
                      compact: true
                    }
                  },
                  { type: 'text', text: ' ' }
                ])
                .run()
              break
            }
            const { from, to, empty } = editor.state.selection
            const selText =
              !empty && !explicitSelWrap
                ? editor.state.doc.textBetween(from, to, ' ').trim()
                : ''
            if (!selText) {
              editor
                .chain()
                .focus()
                .insertContent([
                  {
                    type: 'crossPdfLink',
                    attrs: {
                      linkId,
                      page: p,
                      pdfPath,
                      pdfName,
                      docHash,
                      label: '',
                      badge: `p.${p} ↗`,
                      compact: true
                    }
                  },
                  { type: 'text', text: ' ' }
                ])
                .run()
              break
            }
            const chain = editor.chain().focus()
            chain.deleteRange({ from, to })
            chain
              .insertContent([
                {
                  type: 'crossPdfLink',
                  attrs: {
                    linkId,
                    page: p,
                    pdfPath,
                    pdfName,
                    docHash,
                    label: selText,
                    badge: `p.${p}`,
                    compact: false
                  }
                },
                { type: 'text', text: ' ' }
              ])
              .run()
          }
          break
        case 'insertNotebookLink':
          if (detail.value) {
            try {
              const parsed = JSON.parse(detail.value) as {
                notebookId: string
                notebookTitle: string
              }
              const { from, to, empty } = editor.state.selection
              const selText = empty ? '' : editor.state.doc.textBetween(from, to, ' ').trim()
              const chain = editor.chain().focus()
              if (!empty) chain.deleteRange({ from, to })
              chain
                .insertContent([
                  {
                    type: 'notebookLink',
                    attrs: {
                      notebookId: parsed.notebookId,
                      notebookTitle: parsed.notebookTitle,
                      label: selText || parsed.notebookTitle
                    }
                  },
                  { type: 'text', text: ' ' }
                ])
                .run()
            } catch {
              // ignore
            }
          }
          break
      }
    }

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
      if (!detail || !detail.isGlobal) return

      // Find exact range carrying pendingAnchor mark with matching anchorId
      let matchFrom = -1
      let matchTo = -1
      let matchText = ''
      editor.state.doc.descendants((node, pos) => {
        if (!node.isText) return
        const mark = node.marks.find(
          (m) => m.type.name === 'pendingAnchor' && m.attrs.anchorId === detail.anchorId
        )
        if (mark) {
          if (matchFrom === -1) matchFrom = pos
          matchTo = pos + node.nodeSize
          matchText += node.text || ''
        }
      })
      if (matchFrom === -1 || matchTo <= matchFrom) return

      editor
        .chain()
        .deleteRange({ from: matchFrom, to: matchTo })
        .insertContentAt(matchFrom, [
          {
            type: 'crossPdfLink',
            attrs: {
              linkId: detail.linkId,
              page: detail.page,
              pdfPath: detail.pdfPath || '',
              pdfName: detail.pdfName || '',
              docHash: detail.docHash || '',
              label: matchText.trim() || `第 ${detail.page} 頁`,
              badge: `p.${detail.page}`,
              compact: false
            }
          },
          { type: 'text', text: ' ' }
        ])
        .run()
    }

    const onUnwrap = (ev: Event) => {
      const detail = (ev as CustomEvent<{ anchorId: string }>).detail
      if (!detail?.anchorId) return
      let matchFrom = -1
      let matchTo = -1
      editor.state.doc.descendants((node, pos) => {
        if (!node.isText) return
        const mark = node.marks.find(
          (m) => m.type.name === 'pendingAnchor' && m.attrs.anchorId === detail.anchorId
        )
        if (mark) {
          if (matchFrom === -1) matchFrom = pos
          matchTo = pos + node.nodeSize
        }
      })
      if (matchFrom !== -1 && matchTo > matchFrom) {
        editor.chain().setTextSelection({ from: matchFrom, to: matchTo }).unsetMark('pendingAnchor').run()
      }
    }

    const onUnlinkGlobalLink = (ev: Event) => {
      const detail = (ev as CustomEvent<{ notebookId?: string; linkId: string }>).detail
      if (!detail?.linkId) return
      if (detail.notebookId && detail.notebookId !== notebookId) return
      const matches: { from: number; to: number; label: string; compact: boolean }[] = []
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === 'crossPdfLink' && node.attrs.linkId === detail.linkId) {
          matches.push({
            from: pos,
            to: pos + node.nodeSize,
            label: String(node.attrs.label || ''),
            compact: Boolean(node.attrs.compact)
          })
        }
      })
      if (matches.length === 0) return
      const tr = editor.state.tr
      for (let i = matches.length - 1; i >= 0; i--) {
        const m = matches[i]
        if (!m.compact && m.label) {
          tr.replaceWith(m.from, m.to, editor.state.schema.text(m.label))
        } else {
          tr.delete(m.from, m.to)
        }
      }
      editor.view.dispatch(tr)
    }

    const onStartBoxLinkFromNote = () => {
      setSelBubble(null)
      setShowBubbleNotes(false)
      if (!editor.state.selection.empty && startPendingLinkFromSelection()) {
        window.dispatchEvent(
          new CustomEvent('knote:notify', {
            detail: '請在左側投影片拖曳框選要連結的區域'
          })
        )
        return
      }
      useNoteStore.getState().setMode('link')
    }

    const onInsertPendingLinkTarget = () => {
      const st = useNoteStore.getState()
      const target = st.pendingLinkTarget
      if (!target) return
      const linkId = `xlink_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
      editor
        .chain()
        .focus()
        .insertContent([
          {
            type: 'crossPdfLink',
            attrs: {
              linkId,
              page: target.page,
              pdfPath: st.filePath || '',
              pdfName: st.fileName || '',
              docHash: st.docHash || '',
              label: '',
              badge: `p.${target.page} ↗`,
              compact: true
            }
          },
          { type: 'text', text: ' ' }
        ])
        .run()

      if (st.activeNotebook) {
        st.addCrossPdfLink({
          id: linkId,
          targetType: 'pdf',
          pdfPath: st.filePath ?? undefined,
          pdfName: st.fileName ?? undefined,
          docHash: st.docHash ?? undefined,
          page: target.page,
          sourceText: '',
          targetText: target.text,
          targetRects: target.rects
        })
      } else {
        st.addGlobalLink({
          id: linkId,
          page: target.page,
          sourceText: '',
          targetText: target.text,
          targetRects: target.rects
        })
      }
      st.setPendingLinkTarget(null)
      st.setMode('select')
      window.dispatchEvent(
        new CustomEvent('knote:notify', {
          detail: `已插入第 ${target.page} 頁註解角標，請直接輸入你的註解`
        })
      )
    }

    const onInsertCrop = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{
          targetScope: 'margin' | 'global'
          payload: CropDragPayload
          wrapMode?: 'top-bottom' | 'wrap-left' | 'wrap-right'
          widthPct?: number
          align?: 'left' | 'center' | 'right'
          anchorClientY?: number
        }>
      ).detail
      if (!detail || detail.targetScope !== 'global') return
      insertCroppedSnippet(detail.payload, {
        wrapMode: detail.wrapMode,
        widthPct: detail.widthPct,
        align: detail.align,
        anchorClientY: detail.anchorClientY
      })
    }

    const onJumpToAnchor = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        scope: 'margin' | 'global'
        globalLinkId?: string
      }>).detail
      if (!detail || detail.scope !== 'global' || !detail.globalLinkId) return
      const targetEl = wrapRef.current?.querySelector(
        `[data-global-link-id="${detail.globalLinkId}"]`
      ) as HTMLElement | null
      if (!targetEl) return
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' })
      targetEl.classList.remove('gn-anchor-flash')
      void targetEl.offsetWidth
      targetEl.classList.add('gn-anchor-flash')
      window.setTimeout(() => targetEl.classList.remove('gn-anchor-flash'), 1900)
    }

    window.addEventListener('lecturenote:doc-format', onDocFormat)
    window.addEventListener('lecturenote:finalize-anchor', onFinalize)
    window.addEventListener('lecturenote:unwrap-anchor', onUnwrap)
    window.addEventListener('lecturenote:unlink-global-link', onUnlinkGlobalLink)
    window.addEventListener('lecturenote:start-box-link-from-note', onStartBoxLinkFromNote)
    window.addEventListener('lecturenote:insert-pending-link-target', onInsertPendingLinkTarget)
    window.addEventListener('lecturenote:insert-crop', onInsertCrop)
    window.addEventListener('lecturenote:jump-to-note-anchor', onJumpToAnchor)
    return () => {
      window.removeEventListener('lecturenote:doc-format', onDocFormat)
      window.removeEventListener('lecturenote:finalize-anchor', onFinalize)
      window.removeEventListener('lecturenote:unwrap-anchor', onUnwrap)
      window.removeEventListener('lecturenote:unlink-global-link', onUnlinkGlobalLink)
      window.removeEventListener('lecturenote:start-box-link-from-note', onStartBoxLinkFromNote)
      window.removeEventListener('lecturenote:insert-pending-link-target', onInsertPendingLinkTarget)
      window.removeEventListener('lecturenote:insert-crop', onInsertCrop)
      window.removeEventListener('lecturenote:jump-to-note-anchor', onJumpToAnchor)
    }
  }, [editor, notebookId, insertCroppedSnippet, startPendingLinkFromSelection])

  useEffect(() => {
    if (!linkCtxMenu) return
    const onPointer = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null
      if (t && t.closest('.slide-link-ctx-menu')) return
      setLinkCtxMenu(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLinkCtxMenu(null)
    }
    window.addEventListener('pointerdown', onPointer, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onPointer, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [linkCtxMenu])

  // Slash command items
  const allSlashItems: SlashCommandItem[] = useMemo(() => {
    if (!editor) return []
    const runReplacingSlash = (fn: () => void) => {
      if (slashMenu) {
        editor.chain().focus().deleteRange({ from: slashMenu.from, to: slashMenu.to }).run()
      }
      setSlashMenu(null)
      fn()
    }

    const items: SlashCommandItem[] = [
      {
        id: 'h1',
        label: '大標題 H1',
        desc: '章節主標題',
        keywords: 'h1 heading title 標題',
        icon: <Heading1 size={14} />,
        run: () => runReplacingSlash(() => editor.chain().focus().toggleHeading({ level: 1 }).run())
      },
      {
        id: 'h2',
        label: '次標題 H2',
        desc: '小節與概念標題',
        keywords: 'h2 heading sub 標題',
        icon: <Heading2 size={14} />,
        run: () => runReplacingSlash(() => editor.chain().focus().toggleHeading({ level: 2 }).run())
      },
      {
        id: 'bullet',
        label: '項目清單',
        desc: '無序重點條列',
        keywords: 'ul bullet list 清單',
        icon: <List size={14} />,
        run: () => runReplacingSlash(() => editor.chain().focus().toggleBulletList().run())
      },
      {
        id: 'ordered',
        label: '編號清單',
        desc: '步驟與順序列表',
        keywords: 'ol ordered number 編號',
        icon: <ListOrdered size={14} />,
        run: () => runReplacingSlash(() => editor.chain().focus().toggleOrderedList().run())
      },
      {
        id: 'todo',
        label: '待辦核取方塊',
        desc: '複習進度 Checklist',
        keywords: 'todo task check checkbox 待辦 核取',
        icon: <CheckSquare size={14} />,
        run: () => runReplacingSlash(() => editor.chain().focus().toggleTaskList().run())
      },
      {
        id: 'table',
        label: '表格 (3×3)',
        desc: '概念比較與公式整理表',
        keywords: 'table grid 表格',
        icon: <TableIcon size={14} />,
        run: () =>
          runReplacingSlash(() =>
            editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
          )
      },
      {
        id: 'quote',
        label: '重點引用框',
        desc: '教授重點或定義摘錄',
        keywords: 'quote blockquote 引用',
        icon: <Quote size={14} />,
        run: () => runReplacingSlash(() => editor.chain().focus().toggleBlockquote().run())
      },
      {
        id: 'code',
        label: '程式碼區塊',
        desc: '演算法 / Python / SQL 筆記',
        keywords: 'code pre 程式碼',
        icon: <Code2 size={14} />,
        run: () => runReplacingSlash(() => editor.chain().focus().toggleCodeBlock().run())
      },
      {
        id: 'math',
        label: '數學公式 (LaTeX)',
        desc: '插入行內 KaTeX 公式',
        keywords: 'math latex formula 公式',
        icon: <Sigma size={14} />,
        run: () =>
          runReplacingSlash(() => {
            editor
              .chain()
              .focus()
              .insertContent([
                { type: 'inlineMath', attrs: { latex: 'E = mc^2' } },
                { type: 'text', text: ' ' }
              ])
              .run()
          })
      },
      {
        id: 'pagebreak',
        label: '分頁符號',
        desc: '強制換至下一頁',
        keywords: 'page break 分頁',
        icon: <FilePlus2 size={14} />,
        run: () =>
          runReplacingSlash(() => {
            editor.chain().focus().insertContent([{ type: 'pageBreak' }, { type: 'paragraph' }]).run()
            requestAnimationFrame(() => {
              runA4Pagination()
              editor?.commands.scrollIntoView()
            })
          })
      },
      {
        id: 'cheatsheet',
        label: '速查表模板 (Cheat Sheet)',
        desc: '插入濃縮公式表、比較表與解題流程骨架，並切換至速查表排版',
        keywords: 'cheatsheet template 速查表 大抄 考試 模板',
        icon: <LayoutGrid size={14} style={{ color: 'var(--gn-blue)' }} />,
        run: () =>
          runReplacingSlash(() => {
            useNoteStore.getState().setNotePageSize('cheatsheet')
            useNoteStore.getState().setNoteLayoutMode('paged')
            editor.chain().focus().insertContent(buildCheatSheetTemplateHtml()).run()
            window.setTimeout(runA4Pagination, 60)
          })
      }
    ]

    if (isPdfLoaded) {
      items.unshift({
        id: 'bookmark',
        label: '插入目前頁面書籤',
        desc: '快速建立目前頁面的跨文件連結',
        keywords: 'slide pdf bookmark link 書籤 連結',
        icon: <BookmarkPlus size={14} style={{ color: 'var(--gn-blue)' }} />,
        run: () =>
          runReplacingSlash(() => {
            const st = useNoteStore.getState()
            if (!st.filePath || !st.fileName) return
            const linkId = st.addCrossPdfLink({
              targetType: 'pdf',
              pdfPath: st.filePath,
              pdfName: st.fileName,
              docHash: st.docHash ?? undefined,
              page: st.currentPage,
              sourceText: ''
            })
            editor
              .chain()
              .focus()
              .insertContent([
                {
                  type: 'crossPdfLink',
                  attrs: {
                    linkId,
                    page: st.currentPage,
                    pdfPath: st.filePath,
                    pdfName: st.fileName,
                    docHash: st.docHash || '',
                    label: '',
                    badge: `p.${st.currentPage} ↗`,
                    compact: true
                  }
                },
                { type: 'text', text: ' ' }
              ])
              .run()
          })
      })
    }

    return items
  }, [editor, slashMenu, isPdfLoaded])

  const filteredSlashItems = useMemo(() => {
    if (!slashMenu) return []
    const q = slashMenu.query.trim().toLowerCase()
    if (!q) return allSlashItems
    return allSlashItems.filter(
      (it) =>
        it.label.toLowerCase().includes(q) ||
        it.desc.toLowerCase().includes(q) ||
        it.keywords.toLowerCase().includes(q)
    )
  }, [allSlashItems, slashMenu])

  // Keyboard navigation for Slash Command Menu
  useEffect(() => {
    if (!slashMenu || filteredSlashItems.length === 0) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setSlashIdx((i) => (i + 1) % filteredSlashItems.length)
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        setSlashIdx((i) => (i - 1 + filteredSlashItems.length) % filteredSlashItems.length)
      } else if (e.key === 'Enter') {
        e.preventDefault()
        filteredSlashItems[slashIdx]?.run()
      } else if (e.key === 'Escape') {
        e.preventDefault()
        setSlashMenu(null)
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [slashMenu, filteredSlashItems, slashIdx])

  // Click delegation inside TipTap editor for Links, Snippets, Cloze Study Mode
  const handleEditorClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement | null
    if (!target) return

    const clozeEl = target.closest('.gn-cloze') as HTMLElement | null
    if (clozeEl && useNoteStore.getState().studyMode) {
      e.preventDefault()
      e.stopPropagation()
      clozeEl.classList.toggle('is-revealed')
      return
    }

    const noteLinkEl = target.closest('.gn-note-link') as HTMLElement | null
    if (noteLinkEl) {
      e.stopPropagation()
      const targetNbId = noteLinkEl.getAttribute('data-target-notebook-id')
      if (targetNbId) onOpenNotebook(targetNbId)
      return
    }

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
      const resolvedPdfPath = attrPdfPath || nbLink?.pdfPath
      const resolvedDocHash = attrDocHash || nbLink?.docHash
      const resolvedRects = nbLink?.targetRects
      if (page > 0) {
        onJumpCrossPdf(resolvedPdfPath, page, resolvedRects, resolvedDocHash)
      }
      return
    }

    const snipCapEl = target.closest('.gn-snip-cap') as HTMLElement | null
    const snipEl = snipCapEl ? (snipCapEl.closest('.gn-snip-card') as HTMLElement | null) : null
    if (snipEl) {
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
        onJumpCrossPdf(snipPdfPath, page, rect ? [rect] : undefined, snipDocHash)
      }
    }
  }

  const handleContextMenu = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement | null
    const globalLinkEl = target?.closest('.gn-global-link') as HTMLElement | null
    if (!globalLinkEl) return
    const linkId = globalLinkEl.getAttribute('data-global-link-id') || ''
    if (!linkId) return
    e.preventDefault()
    e.stopPropagation()
    const isCompact = globalLinkEl.getAttribute('data-compact') === '1'
    let label = ''
    if (!isCompact) {
      const clone = globalLinkEl.cloneNode(true) as HTMLElement
      clone.querySelectorAll('sup').forEach((s) => s.remove())
      label = (clone.textContent || '').trim()
    }
    setLinkCtxMenu({
      x: Math.min(window.innerWidth - 210, e.clientX),
      y: Math.min(window.innerHeight - 100, e.clientY),
      linkId,
      page: Number(globalLinkEl.getAttribute('data-page')) || 1,
      pdfPath: globalLinkEl.getAttribute('data-pdf-path') || undefined,
      docHash: globalLinkEl.getAttribute('data-doc-hash') || undefined,
      label
    })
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
      const stageEl = wrapRef.current?.closest('.global-a4-stage') as HTMLElement | null
      let xRatio = 0.08
      let yRatio = 0.1
      if (stageEl) {
        const rect = stageEl.getBoundingClientRect()
        xRatio = Math.max(0.02, Math.min(0.55, (e.clientX - rect.left) / Math.max(1, rect.width) - 0.12))
        yRatio = Math.max(0.02, Math.min(0.88, (e.clientY - rect.top) / Math.max(1, rect.height) - 0.04))
      }
      window.dispatchEvent(
        new CustomEvent('lecturenote:drop-free-crop', {
          detail: { payload, xRatio, yRatio }
        })
      )
    } catch {
      // ignore
    }
  }

  const otherNotebooksForBubble = notebooksList.filter((n) => n.id !== activeNotebookId)

  const triggerBubbleQuickLinkCurrentPage = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setSelBubble(null)
    if (!editor) return
    const { from, to, empty } = editor.state.selection
    if (empty) return
    const selText = editor.state.doc.textBetween(from, to, ' ').trim()
    if (!selText) return
    const st = useNoteStore.getState()
    if (!st.filePath || !st.fileName) return
    const targetPage = st.currentPage || 1
    const linkId = st.addCrossPdfLink({
      targetType: 'pdf',
      pdfPath: st.filePath,
      pdfName: st.fileName,
      docHash: st.docHash ?? undefined,
      page: targetPage,
      sourceText: selText
    })
    editor
      .chain()
      .focus()
      .deleteRange({ from, to })
      .insertContent([
        {
          type: 'crossPdfLink',
          attrs: {
            linkId,
            page: targetPage,
            pdfPath: st.filePath,
            pdfName: st.fileName,
            docHash: st.docHash ?? '',
            label: selText,
            badge: `p.${targetPage}`,
            compact: false
          }
        },
        { type: 'text', text: ' ' }
      ])
      .run()
    window.dispatchEvent(
      new CustomEvent('knote:notify', {
        detail: `已直接將「${selText.slice(0, 14)}${selText.length > 14 ? '…' : ''}」連結至第 ${targetPage} 頁`
      })
    )
  }

  const triggerBubbleLinkToSlide = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setSelBubble(null)
    startPendingLinkFromSelection()
  }

  const triggerBubbleLinkToNotebook = (targetId: string, targetTitle: string) => {
    setSelBubble(null)
    setShowBubbleNotes(false)
    useNoteStore.getState().addCrossPdfLink({
      targetType: 'notebook',
      notebookId: targetId,
      notebookTitle: targetTitle,
      sourceText: targetTitle
    })
    if (!editor) return
    const { from, to, empty } = editor.state.selection
    const selText = empty ? '' : editor.state.doc.textBetween(from, to, ' ').trim()
    const chain = editor.chain().focus()
    if (!empty) chain.deleteRange({ from, to })
    chain
      .insertContent([
        {
          type: 'notebookLink',
          attrs: {
            notebookId: targetId,
            notebookTitle: targetTitle,
            label: selText || targetTitle
          }
        },
        { type: 'text', text: ' ' }
      ])
      .run()
  }

  return (
    <div
      ref={wrapRef}
      className={`gn-tiptap-wrap ${dropActive ? 'crop-drop-active' : ''}`}
      style={{
        paddingTop: `${a4Metrics ? a4Metrics.padY : 26}px`,
        paddingBottom: `${a4Metrics ? a4Metrics.padY : 48}px`
      }}
      onClick={handleEditorClick}
      onContextMenu={handleContextMenu}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <EditorContent editor={editor} />

      {/* In-Canvas First-Use Bidirectional Link Coach Card (auto-hides on first keystroke!) */}
      {isPdfLoaded && isEditorEmpty && !coachDismissed && !slashMenu && (
        <div
          className="knote-empty-link-coach"
          contentEditable={false}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="knote-coach-head">
            <div className="knote-coach-title">
              <Link2 size={14} />
              <span>筆記 ↔ 投影片 雙向連結 3 秒上手</span>
            </div>
            <button
              type="button"
              className="knote-coach-close"
              aria-label="關閉連結提示"
              title="隱藏提示（開始打字後也會自動收起）"
              onClick={() => {
                setCoachDismissed(true)
                try {
                  window.sessionStorage.setItem('knote_hide_link_coach', '1')
                } catch {
                  // ignore
                }
              }}
            >
              <X size={13} />
            </button>
          </div>
          <div className="knote-coach-rows">
            <div className="knote-coach-row">
              <span className="knote-coach-num">1</span>
              <span>
                <strong>筆記連投影片：</strong>反白筆記文字 → 點跳出的{' '}
                <code>↗ 連第 {currentPage} 頁</code>（底線＋極簡 <code>p.{currentPage}</code> 角標）；不選字點標題列「<code>連 p.{currentPage}</code>」直接插入 <code>p.{currentPage} ↗</code> 註解角標
              </span>
            </div>
            <div className="knote-coach-row">
              <span className="knote-coach-num">2</span>
              <span>
                <strong>投影片連筆記：</strong>反白投影片文字按右鍵 → 選「
                <strong>寫註解</strong>」插入 <code>p.{currentPage} ↗</code> 角標直接開寫（不複製原文），或選「
                <strong>連結到筆記已有文字</strong>」再反白右側筆記完成綁定
              </span>
            </div>
            <div className="knote-coach-row">
              <span className="knote-coach-num">3</span>
              <span>
                <strong>摘錄圖表與取消連結：</strong>底部「摘錄」截圖自動帶回原頁；懸停連結框點{' '}
                <code>×</code> 或按右鍵即可取消連結並保留筆記文字
              </span>
            </div>
          </div>
          <div className="knote-coach-actions">
            <button
              type="button"
              className="knote-coach-btn primary"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                const st = useNoteStore.getState()
                if (!st.filePath || !st.fileName || !editor) return
                const targetPage = st.currentPage || 1
                const linkId = st.addCrossPdfLink({
                  targetType: 'pdf',
                  pdfPath: st.filePath,
                  pdfName: st.fileName,
                  docHash: st.docHash ?? undefined,
                  page: targetPage,
                  sourceText: ''
                })
                editor
                  .chain()
                  .focus()
                  .insertContent([
                    {
                      type: 'crossPdfLink',
                      attrs: {
                        linkId,
                        page: targetPage,
                        pdfPath: st.filePath,
                        pdfName: st.fileName,
                        docHash: st.docHash || '',
                        label: '',
                        badge: `p.${targetPage} ↗`,
                        compact: true
                      }
                    },
                    { type: 'text', text: ' ' }
                  ])
                  .run()
                window.dispatchEvent(
                  new CustomEvent('knote:notify', {
                    detail: `已插入第 ${targetPage} 頁註解角標，請直接輸入你的註解！`
                  })
                )
              }}
            >
              <ArrowUpRight size={13} />
              <span>插入 p.{currentPage} ↗ 註解角標</span>
            </button>
            <button
              type="button"
              className="knote-coach-btn"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => useNoteStore.getState().setMode('link')}
            >
              <Crop size={12.5} />
              <span>框選投影片區域連結</span>
            </button>
            <button
              type="button"
              className="knote-coach-btn"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() =>
                window.dispatchEvent(
                  new CustomEvent('knote:open-onboarding', { detail: { step: 3 } })
                )
              }
            >
              <BookText size={12.5} />
              <span>圖解教學</span>
            </button>
          </div>
        </div>
      )}

      {/* Notion-style Floating Selection Bubble (Portal to body so scaled A4 transform never displaces it!) */}
      {selBubble &&
        editor &&
        createPortal(
          <div
            className="gn-sel-bubble"
            style={{ left: `${selBubble.x}px`, top: `${selBubble.y}px` }}
            onMouseDown={(e) => {
              e.preventDefault()
              e.stopPropagation()
            }}
          >
            {isPdfLoaded ? (
              <div className="popover-wrap gn-sel-split-wrap">
                <div className="gn-sel-split">
                  <button
                    type="button"
                    className="gn-sel-bubble-btn primary gn-sel-split-main"
                    title={`一鍵將選取文字直接連結到目前第 ${currentPage} 頁`}
                    onClick={triggerBubbleQuickLinkCurrentPage}
                  >
                    <ArrowUpRight size={13} />
                    <span>連第 {currentPage} 頁</span>
                  </button>
                  <button
                    type="button"
                    className={`gn-sel-bubble-btn primary gn-sel-split-more ${showBubbleNotes ? 'active' : ''}`}
                    aria-label="更多連結方式"
                    title="精準框選投影片位置或連結其他筆記"
                    onClick={() => setShowBubbleNotes((v) => !v)}
                  >
                    <ChevronDown size={12} />
                  </button>
                </div>

                {showBubbleNotes && (
                  <div className="gn-note-link-popover gn-sel-link-popover">
                    <div className="gn-note-link-title">進階連結方式</div>
                    <button
                      type="button"
                      className="gn-note-link-opt"
                      onClick={triggerBubbleLinkToSlide}
                    >
                      <Crop size={12.5} style={{ color: 'var(--gn-blue)' }} />
                      <span>精準框選投影片位置</span>
                    </button>

                    {otherNotebooksForBubble.length > 0 && (
                      <>
                        <div className="gn-insert-divider" />
                        <div className="gn-note-link-title">連結到其他筆記</div>
                        {otherNotebooksForBubble.map((n) => (
                          <button
                            type="button"
                            key={n.id}
                            className="gn-note-link-opt"
                            onClick={() => triggerBubbleLinkToNotebook(n.id, n.title)}
                          >
                            <BookText size={12} />
                            <span>{n.title}</span>
                          </button>
                        ))}
                      </>
                    )}
                  </div>
                )}
              </div>
            ) : (
              otherNotebooksForBubble.length > 0 && (
                <div className="popover-wrap">
                  <button
                    type="button"
                    className="gn-sel-bubble-btn primary"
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
                          type="button"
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
              )
            )}

            <button
              type="button"
              className="gn-sel-bubble-btn"
              title="將選取文字設為考前背書挖空遮罩"
              onClick={() => {
                setSelBubble(null)
                editor.chain().focus().toggleMark('clozeMask').run()
              }}
            >
              <Sticker size={13} />
              <span>挖空</span>
            </button>

            <button
              type="button"
              className="gn-sel-bubble-btn"
              aria-label="粗體"
              title="粗體 (Ctrl+B)"
              onClick={() => editor.chain().focus().toggleBold().run()}
            >
              <Bold size={12} />
            </button>

            <button
              type="button"
              className="gn-sel-bubble-btn"
              aria-label="重點螢光底色"
              title="重點螢光底色"
              onClick={() => editor.chain().focus().toggleHighlight({ color: '#fef08a' }).run()}
            >
              <Highlighter size={12} />
            </button>

            <button
              type="button"
              className="gn-sel-bubble-btn gn-sel-bubble-close"
              aria-label="關閉選取列"
              title="關閉"
              onClick={() => {
                setShowBubbleNotes(false)
                setSelBubble(null)
              }}
            >
              <X size={12} />
            </button>
          </div>,
          document.body
        )}

      {/* Link chip context menu (Portal to body) */}
      {linkCtxMenu &&
        createPortal(
          <div
            className="slide-link-ctx-menu"
            style={{ left: `${linkCtxMenu.x}px`, top: `${linkCtxMenu.y}px` }}
            onMouseDown={(e) => {
              e.preventDefault()
              e.stopPropagation()
            }}
          >
            <button
              type="button"
              className="slide-link-ctx-item"
              onClick={() => {
                const menu = linkCtxMenu
                setLinkCtxMenu(null)
                const state = useNoteStore.getState()
                const nbLink = state.activeNotebook?.links.find((l) => l.id === menu.linkId)
                const resolvedPdfPath = menu.pdfPath || nbLink?.pdfPath
                const resolvedDocHash = menu.docHash || nbLink?.docHash
                if (menu.page > 0) {
                  onJumpCrossPdf(resolvedPdfPath, menu.page, nbLink?.targetRects, resolvedDocHash)
                }
              }}
            >
              <ArrowUpRight size={13} />
              <span>跳轉至投影片</span>
            </button>
            <button
              type="button"
              className="slide-link-ctx-item danger"
              onClick={() => {
                const { linkId } = linkCtxMenu
                setLinkCtxMenu(null)
                window.dispatchEvent(
                  new CustomEvent('lecturenote:unlink-global-link', {
                    detail: { notebookId, linkId }
                  })
                )
                const st = useNoteStore.getState()
                if (st.activeNotebook) {
                  st.unlinkCrossPdfLink(notebookId, linkId)
                } else {
                  st.deleteGlobalLink(linkId)
                }
                window.dispatchEvent(
                  new CustomEvent('knote:notify', {
                    detail: '已取消此連結（已保留筆記文字）'
                  })
                )
              }}
            >
              <Unlink size={13} />
              <span>取消連結（保留文字）</span>
            </button>
          </div>,
          document.body
        )}

      {/* Notion-style "/" Slash Command Palette (Portal to body) */}
      {slashMenu &&
        filteredSlashItems.length > 0 &&
        createPortal(
          <div
            className="gn-slash-menu"
            style={{ left: `${slashMenu.x}px`, top: `${slashMenu.y}px` }}
            onMouseDown={(e) => {
              e.preventDefault()
              e.stopPropagation()
            }}
          >
            <div className="gn-slash-head">快速插入區塊（輸入關鍵字篩選）</div>
            {filteredSlashItems.map((item, idx) => (
              <button
                key={item.id}
                className={`gn-slash-item ${idx === slashIdx ? 'active' : ''}`}
                onMouseEnter={() => setSlashIdx(idx)}
                onClick={() => item.run()}
              >
                <span className="gn-slash-ico">{item.icon}</span>
                <span className="gn-slash-text">
                  <strong>{item.label}</strong>
                  <small>{item.desc}</small>
                </span>
              </button>
            ))}
          </div>,
          document.body
        )}
    </div>
  )
}
