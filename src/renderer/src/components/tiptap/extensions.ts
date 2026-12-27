import React from 'react'
import { Extension, Mark, Node, mergeAttributes } from '@tiptap/core'
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react'
import katex from 'katex'
import { ChevronDown, Copy, Layers, Trash2 } from 'lucide-react'
import type { HighlightRect } from '@shared/types'
import { useNoteStore } from '../../store/useNoteStore'
import { ImageLayoutPopover } from '../ImageLayoutPopover'

// =========================================================================
// 0. Word-Grade Typography Extensions (FontFamily, FontSize, TextAlign)
// =========================================================================
export const TypographyAttributesExtension = Extension.create({
  name: 'typographyAttributes',

  addGlobalAttributes() {
    return [
      {
        types: ['textStyle'],
        attributes: {
          fontFamily: {
            default: null,
            parseHTML: (el) => {
              const ff = (el as HTMLElement).style?.fontFamily
              return ff ? ff.replace(/['"]/g, '').trim() : null
            },
            renderHTML: (attrs) =>
              attrs.fontFamily ? { style: `font-family: ${attrs.fontFamily}` } : {}
          },
          fontSize: {
            default: null,
            parseHTML: (el) => {
              const fs = (el as HTMLElement).style?.fontSize
              return fs ? fs.trim() : null
            },
            renderHTML: (attrs) =>
              attrs.fontSize ? { style: `font-size: ${attrs.fontSize}` } : {}
          }
        }
      },
      {
        types: ['heading', 'paragraph'],
        attributes: {
          textAlign: {
            default: 'left',
            parseHTML: (el) => {
              const ta = (el as HTMLElement).style?.textAlign
              return ta === 'center' || ta === 'right' || ta === 'justify' ? ta : 'left'
            },
            renderHTML: (attrs) =>
              attrs.textAlign && attrs.textAlign !== 'left'
                ? { style: `text-align: ${attrs.textAlign}` }
                : {}
          },
          lineHeight: {
            default: null,
            parseHTML: (el) => {
              const lh = (el as HTMLElement).style?.lineHeight
              return lh ? lh.trim() : null
            },
            renderHTML: (attrs) =>
              attrs.lineHeight ? { style: `line-height: ${attrs.lineHeight}` } : {}
          },
          indent: {
            default: 0,
            parseHTML: (el) => {
              const rawAttr = (el as HTMLElement).getAttribute?.('data-indent')
              if (rawAttr) {
                const n = parseInt(rawAttr, 10)
                if (Number.isFinite(n) && n > 0) return Math.min(8, n)
              }
              const ml = parseFloat((el as HTMLElement).style?.marginLeft || '0')
              if (Number.isFinite(ml) && ml >= 12) return Math.min(8, Math.round(ml / 24))
              return 0
            },
            renderHTML: (attrs) => {
              const level = Number(attrs.indent) || 0
              return level > 0
                ? {
                    'data-indent': String(Math.min(8, level)),
                    style: `margin-left: ${Math.min(8, level) * 24}px`
                  }
                : {}
            }
          }
        }
      }
    ]
  }
})

// =========================================================================
// 0b. SubscriptMark & SuperscriptMark (Word x₂ / x²)
// =========================================================================
export const SubscriptMark = Mark.create({
  name: 'subscript',
  excludes: 'superscript',

  parseHTML() {
    return [{ tag: 'sub' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['sub', mergeAttributes(HTMLAttributes), 0]
  }
})

export const SuperscriptMark = Mark.create({
  name: 'superscript',
  excludes: 'subscript',

  parseHTML() {
    return [{ tag: 'sup:not(.gn-page-sup)' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['sup', mergeAttributes(HTMLAttributes), 0]
  }
})

function shortPdfLabel(name?: string | null): string {
  if (!name) return ''
  const clean = name.replace(/\.pdf$/i, '')
  return clean.length > 12 ? `${clean.slice(0, 12)}…` : clean
}

// =========================================================================
// 1. ClozeMaskMark — Exam study-mode cloze mask (<span class="gn-cloze">)
// =========================================================================
export const ClozeMaskMark = Mark.create({
  name: 'clozeMask',

  parseHTML() {
    return [
      { tag: 'span.gn-cloze' },
      { tag: 'span[data-cloze="1"]' }
    ]
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, { class: 'gn-cloze', 'data-cloze': '1' }),
      0
    ]
  }
})

// =========================================================================
// 2. PendingAnchorMark — Temporary highlight while user picks a PDF Slide target
// =========================================================================
export const PendingAnchorMark = Mark.create({
  name: 'pendingAnchor',

  addAttributes() {
    return {
      anchorId: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-anchor-id'),
        renderHTML: (attrs) => (attrs.anchorId ? { 'data-anchor-id': attrs.anchorId } : {})
      }
    }
  },

  parseHTML() {
    return [{ tag: 'span.gn-link-anchor.is-pending' }]
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, { class: 'gn-link-anchor is-pending' }),
      0
    ]
  }
})

// =========================================================================
// 3. CrossPdfLinkNode — Atomic bi-directional Notebook <-> PDF Slide link chip
// =========================================================================
export const CrossPdfLinkNode = Node.create({
  name: 'crossPdfLink',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      linkId: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-global-link-id') || ''
      },
      page: {
        default: 1,
        parseHTML: (el) => Number(el.getAttribute('data-page')) || 1
      },
      pdfPath: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-pdf-path') || ''
      },
      pdfName: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-pdf-name') || ''
      },
      docHash: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-doc-hash') || ''
      },
      label: {
        default: '',
        parseHTML: (el) => {
          const clone = el.cloneNode(true) as HTMLElement
          clone.querySelectorAll('sup').forEach((s) => s.remove())
          return (clone.textContent || '').trim()
        }
      },
      badge: {
        default: '',
        parseHTML: (el) => {
          const sup = el.querySelector('sup')
          return (sup?.textContent || '').trim()
        }
      },
      compact: {
        default: false,
        parseHTML: (el) => el.getAttribute('data-compact') === '1'
      }
    }
  },

  parseHTML() {
    return [{ tag: 'span.gn-global-link' }]
  },

  renderHTML({ node }) {
    const { linkId, page, pdfPath, pdfName, docHash, label, badge, compact } = node.attrs as {
      linkId: string
      page: number
      pdfPath: string
      pdfName: string
      docHash: string
      label: string
      badge: string
      compact?: boolean
    }
    const pageNum = page || 1
    const cleanPdfName = pdfName ? pdfName.replace(/\.pdf$/i, '') : ''
    const pdfHint = cleanPdfName ? `「${cleanPdfName}」第 ${pageNum} 頁` : `投影片第 ${pageNum} 頁`
    const attrs: Record<string, string> = {
      class: compact ? 'gn-global-link gn-global-link-pin' : 'gn-global-link',
      'data-page': String(pageNum),
      title: `${pdfHint} — 點擊跳回原頁（右鍵可取消連結）`
    }
    if (linkId) attrs['data-global-link-id'] = linkId
    if (pdfPath) attrs['data-pdf-path'] = pdfPath
    if (pdfName) attrs['data-pdf-name'] = pdfName
    if (docHash) attrs['data-doc-hash'] = docHash

    if (compact) {
      attrs['data-compact'] = '1'
      return ['span', attrs, `p.${pageNum} ↗`]
    }

    const cleanBadge = `p.${pageNum}`
    return [
      'span',
      attrs,
      label || `第 ${pageNum} 頁`,
      ['sup', { class: 'gn-page-sup' }, cleanBadge]
    ]
  }
})

// =========================================================================
// 4. NotebookLinkNode — Atomic link chip to another Notebook document
// =========================================================================
export const NotebookLinkNode = Node.create({
  name: 'notebookLink',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      notebookId: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-target-notebook-id') || ''
      },
      notebookTitle: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-target-notebook-title') || ''
      },
      label: {
        default: '',
        parseHTML: (el) => {
          const clone = el.cloneNode(true) as HTMLElement
          clone.querySelectorAll('sup').forEach((s) => s.remove())
          return (clone.textContent || '').replace(/^📓\s*/, '').trim()
        }
      }
    }
  },

  parseHTML() {
    return [{ tag: 'span.gn-note-link' }]
  },

  renderHTML({ node }) {
    const { notebookId, notebookTitle, label } = node.attrs as {
      notebookId: string
      notebookTitle: string
      label: string
    }
    const display = label || notebookTitle || '筆記'
    const showSup = Boolean(label && notebookTitle && label !== notebookTitle)
    const children: unknown[] = showSup
      ? [display, ['sup', { class: 'gn-note-sup' }, `📓 ${notebookTitle}`]]
      : [`📓 ${display}`]

    return [
      'span',
      {
        class: 'gn-note-link',
        'data-target-notebook-id': notebookId,
        'data-target-notebook-title': notebookTitle
      },
      ...children
    ] as never
  }
})

// =========================================================================
// 5. InlineMathNode — Atomic KaTeX formula node (<span class="gn-inline-math">)
// =========================================================================
const InlineMathView: React.FC<NodeViewProps> = ({ node, selected }) => {
  const latex = (node.attrs.latex as string) || ''
  const html = React.useMemo(() => {
    try {
      return katex.renderToString(latex, { throwOnError: false, displayMode: false })
    } catch {
      return latex
    }
  }, [latex])

  return React.createElement(
    NodeViewWrapper,
    {
      as: 'span',
      className: `gn-inline-math ${selected ? 'is-selected' : ''}`,
      'data-latex': latex,
      title: `LaTeX: ${latex}`
    },
    React.createElement('span', { dangerouslySetInnerHTML: { __html: html } })
  )
}

export const InlineMathNode = Node.create({
  name: 'inlineMath',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      latex: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-latex') || ''
      }
    }
  },

  parseHTML() {
    return [{ tag: 'span.gn-inline-math' }, { tag: 'span[data-latex]' }]
  },

  renderHTML({ node }) {
    const latex = (node.attrs.latex as string) || ''
    return [
      'span',
      {
        class: 'gn-inline-math',
        'data-latex': latex
      },
      latex
    ]
  },

  addNodeView() {
    return ReactNodeViewRenderer(InlineMathView)
  }
})

// =========================================================================
// 6. PageBreakNode — Hard A4 page break with one-click remove
// =========================================================================
const PageBreakView: React.FC<NodeViewProps> = ({ deleteNode }) => {
  return React.createElement(
    NodeViewWrapper,
    { className: 'gn-page-break', contentEditable: false },
    React.createElement('span', null, '分頁符號'),
    React.createElement(
      'button',
      {
        type: 'button',
        className: 'gn-page-break-del',
        title: '移除分頁符號',
        onClick: (e: React.MouseEvent) => {
          e.preventDefault()
          e.stopPropagation()
          deleteNode()
        }
      },
      '×'
    )
  )
}

export const PageBreakNode = Node.create({
  name: 'pageBreak',
  group: 'block',
  atom: true,
  selectable: true,

  parseHTML() {
    return [{ tag: 'div.gn-page-break' }]
  },

  renderHTML() {
    return ['div', { class: 'gn-page-break' }, ['span', {}, '分頁符號']]
  },

  addNodeView() {
    return ReactNodeViewRenderer(PageBreakView)
  }
})

// =========================================================================
// 7. SlideSnippetNode — Word-Style Wrapped Image (Top/Bottom, Square Left/Right, Drag-Reposition)
// =========================================================================
export type WordWrapMode = 'top-bottom' | 'wrap-left' | 'wrap-right'

const SlideSnippetView: React.FC<NodeViewProps> = ({
  node,
  editor,
  getPos,
  updateAttributes,
  deleteNode,
  selected
}) => {
  const {
    src,
    page,
    pdfPath,
    pdfName,
    docHash,
    rectJson,
    widthPct,
    align,
    wrapMode,
    caption
  } = node.attrs as {
    src: string
    page: number
    pdfPath: string
    pdfName: string
    docHash: string
    rectJson: string
    widthPct: number
    align: 'left' | 'center' | 'right'
    wrapMode: WordWrapMode
    caption: string
  }

  const effectiveWrap: WordWrapMode =
    wrapMode === 'wrap-left' || wrapMode === 'wrap-right' ? wrapMode : 'top-bottom'
  const figRef = React.useRef<HTMLElement | null>(null)
  const layoutBtnRef = React.useRef<HTMLButtonElement | null>(null)
  const [draggingMove, setDraggingMove] = React.useState(false)
  const [showLayoutPop, setShowLayoutPop] = React.useState(false)

  // Sync outer TipTap .node-slideSnippet wrapper for genuine CSS float wrapping!
  React.useLayoutEffect(() => {
    const fig = figRef.current
    if (!fig) return
    const outer = fig.closest('.node-slideSnippet') as HTMLElement | null
    if (!outer) return
    outer.setAttribute('data-wrap-mode', effectiveWrap)
    if (effectiveWrap === 'wrap-left' || effectiveWrap === 'wrap-right') {
      const clampedW = Math.max(22, Math.min(72, widthPct || 46))
      outer.style.width = `${clampedW}%`
    } else {
      outer.style.width = ''
    }
  }, [effectiveWrap, widthPct])

  const marginStyle: React.CSSProperties =
    effectiveWrap !== 'top-bottom'
      ? { width: '100%', marginLeft: 0, marginRight: 0 }
      : align === 'center'
        ? { width: `${widthPct || 78}%`, marginLeft: 'auto', marginRight: 'auto' }
        : align === 'right'
          ? { width: `${widthPct || 78}%`, marginLeft: 'auto', marginRight: 0 }
          : { width: `${widthPct || 78}%`, marginLeft: 0, marginRight: 'auto' }

  const handleResizePointerDown = (e: React.PointerEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const fig = figRef.current
    if (!fig) return
    const pm = fig.closest('.ProseMirror') as HTMLElement | null
    const outer = fig.closest('.node-slideSnippet') as HTMLElement | null
    const parentW = Math.max(
      120,
      pm ? pm.getBoundingClientRect().width : fig.parentElement?.getBoundingClientRect().width || 400
    )
    const startW = fig.getBoundingClientRect().width
    const startX = e.clientX
    const maxPct = effectiveWrap === 'top-bottom' ? 100 : 72
    let latestPct = widthPct || (effectiveWrap === 'top-bottom' ? 78 : 46)

    const onMove = (ev: PointerEvent) => {
      const delta = effectiveWrap === 'wrap-right' ? startX - ev.clientX : ev.clientX - startX
      const nextPx = Math.max(80, Math.min(parentW * (maxPct / 100), startW + delta))
      latestPct = Math.max(20, Math.min(maxPct, Math.round((nextPx / parentW) * 100)))
      if (effectiveWrap !== 'top-bottom' && outer) {
        outer.style.width = `${latestPct}%`
      } else {
        fig.style.width = `${latestPct}%`
      }
    }

    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      updateAttributes({ widthPct: latestPct })
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  // Word-style drag-to-reposition across paragraphs with live horizontal drop guide!
  const handleMovePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    const target = e.target as HTMLElement | null
    if (target?.closest('.gn-snip-tools, .gn-snip-resizer, button')) return
    const fig = figRef.current
    const pm = fig?.closest('.ProseMirror') as HTMLElement | null
    if (!fig || !pm || typeof getPos !== 'function') return

    const startX = e.clientX
    const startY = e.clientY
    let moved = false
    let targetBlockIdx = -1
    let dropSide: 'left' | 'right' | null = null
    let guideEl: HTMLDivElement | null = null

    const ensureGuide = () => {
      if (guideEl) return guideEl
      guideEl = document.createElement('div')
      guideEl.className = 'gn-word-drop-guide'
      pm.appendChild(guideEl)
      return guideEl
    }

    const onMove = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 7) return
      if (!moved) {
        moved = true
        setDraggingMove(true)
      }
      ev.preventDefault()

      const pmRect = pm.getBoundingClientRect()
      const blocks: { idx: number; top: number; bottom: number; midY: number }[] = []
      const children = Array.from(pm.children).filter(
        (el) => !el.classList.contains('gn-word-drop-guide')
      ) as HTMLElement[]
      children.forEach((el, idx) => {
        const r = el.getBoundingClientRect()
        blocks.push({ idx, top: r.top, bottom: r.bottom, midY: (r.top + r.bottom) / 2 })
      })

      let chosenIdx = blocks.length
      let guideY = pmRect.height - 6
      for (const b of blocks) {
        if (ev.clientY < b.midY) {
          chosenIdx = b.idx
          guideY = b.top - pmRect.top
          break
        }
        guideY = b.bottom - pmRect.top
      }
      targetBlockIdx = chosenIdx

      if (effectiveWrap === 'wrap-left' || effectiveWrap === 'wrap-right') {
        const relX = (ev.clientX - pmRect.left) / Math.max(1, pmRect.width)
        dropSide = relX > 0.56 ? 'right' : relX < 0.44 ? 'left' : null
      }

      const g = ensureGuide()
      g.style.top = `${Math.max(2, guideY)}px`
    }

    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      if (guideEl) {
        guideEl.remove()
        guideEl = null
      }
      if (!moved) return
      setDraggingMove(false)

      const curPos = getPos()
      if (typeof curPos !== 'number') return
      const doc = editor.state.doc
      const currentNode = doc.nodeAt(curPos)
      if (!currentNode) return

      const nextAttrs = { ...currentNode.attrs }
      if (dropSide === 'left' && effectiveWrap === 'wrap-right') {
        nextAttrs.wrapMode = 'wrap-left'
      } else if (dropSide === 'right' && effectiveWrap === 'wrap-left') {
        nextAttrs.wrapMode = 'wrap-right'
      }

      // Compute exact ProseMirror top-level offset for targetBlockIdx
      const topOffsets: number[] = []
      doc.forEach((_child, offset) => {
        topOffsets.push(offset)
      })
      const clampedIdx = Math.max(0, Math.min(topOffsets.length, targetBlockIdx))
      const rawInsertPos = clampedIdx >= topOffsets.length ? doc.content.size : topOffsets[clampedIdx]

      // Skip no-op if dropped right next to itself and wrap side didn't flip
      const unchangedPos = rawInsertPos === curPos || rawInsertPos === curPos + currentNode.nodeSize
      if (unchangedPos && nextAttrs.wrapMode === currentNode.attrs.wrapMode) return

      const tr = editor.state.tr
      const newNode = currentNode.type.create(nextAttrs)
      if (unchangedPos) {
        tr.setNodeMarkup(curPos, undefined, nextAttrs)
      } else {
        tr.delete(curPos, curPos + currentNode.nodeSize)
        const mappedPos = tr.mapping.map(rawInsertPos)
        tr.insert(mappedPos, newNode)
      }
      editor.view.dispatch(tr)
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const convertToFloatingLayer = (targetLayer: 'front' | 'back') => {
    let sourceRect: HighlightRect | undefined
    if (rectJson) {
      try {
        sourceRect = JSON.parse(rectJson) as HighlightRect
      } catch {
        // ignore
      }
    }
    let exactW = Math.max(0.2, Math.min(0.86, (widthPct || 56) / 100))
    let exactX = 0.06
    let exactY = 0.12
    const fig = figRef.current
    const stage = fig?.closest('.global-a4-stage') as HTMLElement | null
    if (fig && stage) {
      const fRect = fig.getBoundingClientRect()
      const sRect = stage.getBoundingClientRect()
      exactW = Math.max(0.18, Math.min(0.88, fRect.width / Math.max(1, sRect.width)))
      exactX = Math.max(
        0.02,
        Math.min(Math.max(0.02, 0.99 - exactW), (fRect.left - sRect.left) / Math.max(1, sRect.width))
      )
      exactY = Math.max(0.02, Math.min(0.92, (fRect.top - sRect.top) / Math.max(1, sRect.height)))
    }
    const newId = useNoteStore.getState().addFloatingImage({
      scope: 'global',
      sourcePage: page || 1,
      sourcePdfPath: pdfPath || undefined,
      sourcePdfName: pdfName || undefined,
      sourceDocHash: docHash || undefined,
      sourceRect,
      dataUrl: src,
      xRatio: exactX,
      yRatio: exactY,
      widthRatio: exactW
    })
    if (targetLayer === 'back') {
      useNoteStore.getState().setFloatingImageLayer('global', newId, 'back')
    }
    deleteNode()
  }

  const applyWrapMode = (nextWrap: WordWrapMode) => {
    const nextPatch: Record<string, unknown> = { wrapMode: nextWrap }
    if (nextWrap !== 'top-bottom' && (widthPct || 78) > 60) {
      nextPatch.widthPct = 46
    }
    updateAttributes(nextPatch)
  }

  const handleCopySnippet = async (e: React.MouseEvent) => {
    e.stopPropagation()
    const ok = await window.api?.writeClipboardImage?.(src)
    window.dispatchEvent(
      new CustomEvent('knote:notify', {
        detail: ok ? '已複製高畫質圖片到剪貼簿' : '複製圖片失敗'
      })
    )
  }

  const computedCaption =
    caption ||
    (pdfName ? `${shortPdfLabel(pdfName)} · p.${page || 1} ↗` : page > 0 ? `p.${page} ↗` : '剪貼簿截圖')

  return React.createElement(
    NodeViewWrapper,
    {
      as: 'figure',
      ref: figRef,
      className: `gn-snip-card wrap-${effectiveWrap} ${selected || showLayoutPop ? 'is-selected' : ''} ${draggingMove ? 'is-dragging-move' : ''}`,
      contentEditable: false,
      'data-page': String(page || 0),
      'data-wrap-mode': effectiveWrap,
      'data-pdf-path': pdfPath || undefined,
      'data-pdf-name': pdfName || undefined,
      'data-doc-hash': docHash || undefined,
      'data-rect': rectJson || undefined,
      style: marginStyle,
      onPointerDown: handleMovePointerDown
    },
    React.createElement(
      'div',
      {
        className: 'gn-snip-tools',
        onPointerDown: (e: React.PointerEvent) => e.stopPropagation()
      },
      React.createElement(
        'button',
        {
          ref: layoutBtnRef,
          type: 'button',
          className: `gn-snip-tbtn is-layout-btn ${showLayoutPop ? 'active' : ''}`,
          title: '調整圖片版面配置（文字環繞 / 自由圖層）',
          onClick: (e: React.MouseEvent) => {
            e.preventDefault()
            e.stopPropagation()
            setShowLayoutPop((v) => !v)
          }
        },
        React.createElement(Layers, { size: 11 }),
        React.createElement('span', null, '版面'),
        React.createElement(ChevronDown, { size: 10 })
      ),
      React.createElement('span', { className: 'gn-snip-sep' }),
      React.createElement(
        'button',
        {
          type: 'button',
          className: 'gn-snip-tbtn is-icon',
          title: '複製高畫質圖片',
          onClick: handleCopySnippet
        },
        React.createElement(Copy, { size: 11 })
      ),
      React.createElement(
        'button',
        {
          type: 'button',
          className: 'gn-snip-tbtn gn-snip-del is-icon',
          title: '刪除圖片',
          onClick: (e: React.MouseEvent) => {
            e.stopPropagation()
            setShowLayoutPop(false)
            deleteNode()
          }
        },
        React.createElement(Trash2, { size: 11 })
      )
    ),
    showLayoutPop &&
      React.createElement(ImageLayoutPopover, {
        anchorEl: layoutBtnRef.current,
        activeMode: effectiveWrap,
        align: align || 'left',
        onSelectWrap: (m: WordWrapMode) => applyWrapMode(m),
        onSelectAlign: (a: 'left' | 'center' | 'right') => updateAttributes({ align: a }),
        onSelectFloat: (layer: 'front' | 'back') => convertToFloatingLayer(layer),
        onClose: () => setShowLayoutPop(false)
      }),
    React.createElement('img', { src, alt: computedCaption, draggable: false }),
    React.createElement('figcaption', { className: 'gn-snip-cap' }, computedCaption),
    React.createElement('span', {
      className: 'gn-snip-resizer',
      title: '拖動調整圖片大小',
      onPointerDown: handleResizePointerDown
    })
  )
}

export const SlideSnippetNode = Node.create({
  name: 'slideSnippet',
  group: 'block',
  atom: true,
  draggable: false,
  selectable: true,

  addAttributes() {
    return {
      src: {
        default: '',
        parseHTML: (el) => el.querySelector('img')?.getAttribute('src') || ''
      },
      page: {
        default: 0,
        parseHTML: (el) => Number(el.getAttribute('data-page')) || 0
      },
      pdfPath: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-pdf-path') || ''
      },
      pdfName: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-pdf-name') || ''
      },
      docHash: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-doc-hash') || ''
      },
      rectJson: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-rect') || ''
      },
      widthPct: {
        default: 78,
        parseHTML: (el) => {
          const attrW = el.getAttribute('data-width-pct')
          if (attrW && Number(attrW) > 0) return Math.round(Number(attrW))
          const st = el.getAttribute('style') || ''
          const m = st.match(/width\s*:\s*(\d+(?:\.\d+)?)%/i)
          return m ? Math.round(Number(m[1])) : 78
        }
      },
      align: {
        default: 'left',
        parseHTML: (el) => {
          const dataA = el.getAttribute('data-align')
          if (dataA === 'left' || dataA === 'center' || dataA === 'right') return dataA
          const st = el.getAttribute('style') || ''
          if (/margin-left\s*:\s*auto/i.test(st) && /margin-right\s*:\s*auto/i.test(st)) {
            return 'center'
          }
          if (/margin-left\s*:\s*auto/i.test(st)) return 'right'
          return 'left'
        }
      },
      wrapMode: {
        default: 'top-bottom',
        parseHTML: (el) => {
          const w = el.getAttribute('data-wrap-mode')
          if (w === 'wrap-left' || w === 'wrap-right' || w === 'top-bottom') return w
          return 'top-bottom'
        }
      },
      caption: {
        default: '',
        parseHTML: (el) => (el.querySelector('figcaption')?.textContent || '').trim()
      }
    }
  },

  parseHTML() {
    return [{ tag: 'figure.gn-snip-card' }]
  },

  renderHTML({ node }) {
    const {
      src,
      page,
      pdfPath,
      pdfName,
      docHash,
      rectJson,
      widthPct,
      align,
      wrapMode,
      caption
    } = node.attrs as {
      src: string
      page: number
      pdfPath: string
      pdfName: string
      docHash: string
      rectJson: string
      widthPct: number
      align: 'left' | 'center' | 'right'
      wrapMode: WordWrapMode
      caption: string
    }
    const wMode: WordWrapMode =
      wrapMode === 'wrap-left' || wrapMode === 'wrap-right' ? wrapMode : 'top-bottom'
    const marginCss =
      wMode === 'wrap-left'
        ? 'float: left; margin: 4px 16px 10px 0;'
        : wMode === 'wrap-right'
          ? 'float: right; margin: 4px 0 10px 16px;'
          : align === 'center'
            ? 'margin-left: auto; margin-right: auto;'
            : align === 'right'
              ? 'margin-left: auto; margin-right: 0;'
              : ''
    const attrs: Record<string, string> = {
      class: `gn-snip-card wrap-${wMode}`,
      'data-page': String(page || 0),
      'data-wrap-mode': wMode,
      'data-align': align || 'left',
      'data-width-pct': String(widthPct || 78),
      style: `width: ${widthPct || 78}%;${marginCss}`
    }
    if (pdfPath) attrs['data-pdf-path'] = pdfPath
    if (pdfName) attrs['data-pdf-name'] = pdfName
    if (docHash) attrs['data-doc-hash'] = docHash
    if (rectJson) attrs['data-rect'] = rectJson

    const cap =
      caption ||
      (pdfName ? `${shortPdfLabel(pdfName)} · p.${page || 1} ↗` : page > 0 ? `p.${page} ↗` : '剪貼簿截圖')

    return [
      'figure',
      attrs,
      ['img', { src, alt: cap }],
      ['figcaption', { class: 'gn-snip-cap' }, cap]
    ]
  },

  addNodeView() {
    return ReactNodeViewRenderer(SlideSnippetView)
  }
})
