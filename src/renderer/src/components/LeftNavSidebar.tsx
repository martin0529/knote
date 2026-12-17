import React, { useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist/types/src/display/api'
import { LayoutGrid, ListTree, X } from 'lucide-react'
import { useNoteStore } from '../store/useNoteStore'

interface LeftNavSidebarProps {
  pdfDoc: PDFDocumentProxy | null
  numPages: number
  onJumpToPageOnly: (page: number) => void
}

interface OutlineNode {
  title: string
  pageNumber: number | null
  items: OutlineNode[]
}

const PageThumbItem: React.FC<{
  pdfDoc: PDFDocumentProxy
  pageNumber: number
  active: boolean
  onSelect: (p: number) => void
}> = ({ pdfDoc, pageNumber, active, onSelect }) => {
  const wrapRef = useRef<HTMLButtonElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [visible, setVisible] = useState(pageNumber <= 8)
  const [rendered, setRendered] = useState(false)

  useEffect(() => {
    const el = wrapRef.current
    if (!el || visible) return
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true)
          obs.disconnect()
        }
      },
      { rootMargin: '220px 0px' }
    )
    obs.observe(el)
    return () => obs.disconnect()
  }, [visible])

  useEffect(() => {
    if (!visible || rendered) return
    let cancelled = false
    let renderTask: RenderTask | null = null

    async function draw() {
      try {
        const page = await pdfDoc.getPage(pageNumber)
        if (cancelled) return
        const baseVp = page.getViewport({ scale: 1 })
        const targetW = 148
        const thumbScale = targetW / Math.max(1, baseVp.width)
        const vp = page.getViewport({ scale: thumbScale })
        const canvas = canvasRef.current
        if (!canvas) return
        const dpr = Math.min(2, window.devicePixelRatio || 1)
        canvas.width = Math.floor(vp.width * dpr)
        canvas.height = Math.floor(vp.height * dpr)
        canvas.style.width = `${Math.round(vp.width)}px`
        canvas.style.height = `${Math.round(vp.height)}px`
        const ctx = canvas.getContext('2d')
        if (!ctx) return
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        renderTask = page.render({ canvasContext: ctx, viewport: vp })
        await renderTask.promise
        if (!cancelled) setRendered(true)
      } catch {
        // ignore cancelled render
      }
    }

    draw()
    return () => {
      cancelled = true
      if (renderTask) {
        try {
          renderTask.cancel()
        } catch {
          // ignore
        }
      }
    }
  }, [pdfDoc, pageNumber, visible, rendered])

  return (
    <button
      ref={wrapRef}
      className={`thumb-card ${active ? 'active' : ''}`}
      onClick={() => onSelect(pageNumber)}
    >
      <div className="thumb-canvas-wrap">
        <canvas ref={canvasRef} />
      </div>
      <span className="thumb-page-num">{pageNumber}</span>
    </button>
  )
}

export const LeftNavSidebar: React.FC<LeftNavSidebarProps> = ({
  pdfDoc,
  numPages,
  onJumpToPageOnly
}) => {
  const { currentPage, leftSidebarTab, setLeftSidebarTab, toggleLeftSidebar } = useNoteStore()
  const [outline, setOutline] = useState<OutlineNode[]>([])
  const [outlineLoaded, setOutlineLoaded] = useState(false)

  useEffect(() => {
    let cancelled = false
    setOutline([])
    setOutlineLoaded(false)
    if (!pdfDoc) return

    async function resolveDestPage(dest: unknown): Promise<number | null> {
      try {
        let destArr = dest
        if (typeof dest === 'string') {
          destArr = await pdfDoc!.getDestination(dest)
        }
        if (Array.isArray(destArr) && destArr[0]) {
          const idx = await pdfDoc!.getPageIndex(destArr[0])
          return idx + 1
        }
      } catch {
        // ignore invalid dest
      }
      return null
    }

    async function mapItems(rawItems: any[]): Promise<OutlineNode[]> {
      const out: OutlineNode[] = []
      for (const item of rawItems) {
        const pageNumber = item.dest ? await resolveDestPage(item.dest) : null
        const children =
          Array.isArray(item.items) && item.items.length > 0 ? await mapItems(item.items) : []
        out.push({
          title: item.title || '未命名章節',
          pageNumber,
          items: children
        })
      }
      return out
    }

    pdfDoc
      .getOutline()
      .then(async (raw) => {
        if (cancelled) return
        if (raw && raw.length > 0) {
          const mapped = await mapItems(raw)
          if (!cancelled) setOutline(mapped)
        }
        if (!cancelled) setOutlineLoaded(true)
      })
      .catch(() => {
        if (!cancelled) setOutlineLoaded(true)
      })

    return () => {
      cancelled = true
    }
  }, [pdfDoc])

  const renderOutlineTree = (nodes: OutlineNode[], depth = 0): React.ReactNode =>
    nodes.map((node, i) => (
      <div key={`${depth}-${i}-${node.title}`}>
        <button
          className={`outline-row ${node.pageNumber === currentPage ? 'active' : ''}`}
          style={{ paddingLeft: `${10 + depth * 14}px` }}
          disabled={!node.pageNumber}
          onClick={() => node.pageNumber && onJumpToPageOnly(node.pageNumber)}
        >
          <span className="outline-title">{node.title}</span>
          {node.pageNumber && <span className="outline-page">p.{node.pageNumber}</span>}
        </button>
        {node.items.length > 0 && renderOutlineTree(node.items, depth + 1)}
      </div>
    ))

  return (
    <aside className="left-nav-sidebar">
      <div className="left-nav-header">
        <div className="left-nav-tabs">
          <button
            className={`left-nav-tab ${leftSidebarTab === 'thumbnails' ? 'active' : ''}`}
            onClick={() => setLeftSidebarTab('thumbnails')}
          >
            <LayoutGrid size={13} />
            <span>縮圖</span>
          </button>
          <button
            className={`left-nav-tab ${leftSidebarTab === 'outline' ? 'active' : ''}`}
            onClick={() => setLeftSidebarTab('outline')}
          >
            <ListTree size={13} />
            <span>目錄</span>
          </button>
        </div>
        <button className="gn-word-btn gn-word-icon" title="關閉側欄" onClick={toggleLeftSidebar}>
          <X size={14} />
        </button>
      </div>

      <div className="left-nav-body">
        {leftSidebarTab === 'thumbnails' ? (
          <div className="thumb-list">
            {pdfDoc &&
              Array.from({ length: numPages }, (_, idx) => (
                <PageThumbItem
                  key={idx + 1}
                  pdfDoc={pdfDoc}
                  pageNumber={idx + 1}
                  active={currentPage === idx + 1}
                  onSelect={onJumpToPageOnly}
                />
              ))}
          </div>
        ) : (
          <div className="outline-list">
            {!outlineLoaded && <div className="left-nav-empty">讀取書籤目錄中…</div>}
            {outlineLoaded && outline.length === 0 && (
              <div className="left-nav-empty">此 PDF 沒有內建書籤目錄，可切換至「縮圖」快速瀏覽。</div>
            )}
            {outline.length > 0 && renderOutlineTree(outline)}
          </div>
        )}
      </div>
    </aside>
  )
}
