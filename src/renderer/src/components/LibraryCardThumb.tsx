import React, { useEffect, useRef, useState } from 'react'

type PdfJsModule = typeof import('pdfjs-dist')
let pdfjsPromise: Promise<PdfJsModule> | null = null

async function loadPdfJs(): Promise<PdfJsModule> {
  if (!pdfjsPromise) {
    pdfjsPromise = Promise.all([
      import('pdfjs-dist'),
      import('pdfjs-dist/build/pdf.worker.min.mjs?url')
    ]).then(([pdfjsLib, workerMod]) => {
      pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default
      return pdfjsLib
    })
  }
  return pdfjsPromise
}

// In-memory caches so switching folders / views is instant (0ms)
const pdfThumbUrlCache = new Map<string, string>()
const notebookHtmlCache = new Map<string, { updatedAt: number; html: string }>()

// Concurrency queue (max 2 PDF thumbnail renders at once to keep scrolling silky smooth)
const renderQueue: Array<() => Promise<void>> = []
let activeRenders = 0
const MAX_CONCURRENT = 2

function enqueueRender(task: () => Promise<void>): void {
  renderQueue.push(task)
  drainQueue()
}

function drainQueue(): void {
  while (activeRenders < MAX_CONCURRENT && renderQueue.length > 0) {
    const next = renderQueue.shift()!
    activeRenders += 1
    next()
      .catch(() => undefined)
      .finally(() => {
        activeRenders -= 1
        drainQueue()
      })
  }
}

async function renderPdfPageOneDataUrl(filePath: string): Promise<string | null> {
  const bytes = await window.api.readPdfFileBytes(filePath)
  if (!bytes || bytes.length === 0) return null

  const pdfjsLib = await loadPdfJs()
  const loadingTask = pdfjsLib.getDocument({
    data: bytes,
    useSystemFonts: true,
    disableFontFace: false
  })
  let pdfDoc: Awaited<typeof loadingTask.promise> | null = null
  try {
    pdfDoc = await loadingTask.promise
    const page = await pdfDoc.getPage(1)
    const baseViewport = page.getViewport({ scale: 1 })
    const targetWidth = 480
    const scale = Math.min(2.2, Math.max(0.4, targetWidth / Math.max(1, baseViewport.width)))
    const viewport = page.getViewport({ scale })

    // Cap tall portrait canvases so aspect stays crisp & compact
    const maxHeight = Math.round(viewport.width * 1.45)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(viewport.width))
    canvas.height = Math.max(1, Math.min(maxHeight, Math.round(viewport.height)))

    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)

    await page.render({ canvasContext: ctx, viewport }).promise
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85)
    page.cleanup()
    return dataUrl
  } finally {
    if (pdfDoc) {
      await pdfDoc.destroy().catch(() => undefined)
    }
  }
}

interface PdfCoverThumbProps {
  docHash: string
  filePath: string
  bandColor: string
}

export const PdfCoverThumb: React.FC<PdfCoverThumbProps> = React.memo(
  ({ docHash, filePath, bandColor }) => {
    const hostRef = useRef<HTMLDivElement | null>(null)
    const [thumbUrl, setThumbUrl] = useState<string | null>(
      () => pdfThumbUrlCache.get(docHash) ?? null
    )
    const [visible, setVisible] = useState(() => pdfThumbUrlCache.has(docHash))

    useEffect(() => {
      if (thumbUrl) return
      const el = hostRef.current
      if (!el) return
      const io = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            setVisible(true)
            io.disconnect()
          }
        },
        { rootMargin: '240px' }
      )
      io.observe(el)
      return () => io.disconnect()
    }, [thumbUrl])

    useEffect(() => {
      if (!visible || thumbUrl) return
      let cancelled = false

      const load = async () => {
        // 1. Check Vault persistent disk cache first (<1ms)
        const cachedDiskUrl = await window.api.getPdfThumbUrl(docHash).catch(() => null)
        if (cancelled) return
        if (cachedDiskUrl) {
          pdfThumbUrlCache.set(docHash, cachedDiskUrl)
          setThumbUrl(cachedDiskUrl)
          return
        }

        // 2. Render Page 1 cleanly in background queue and persist to Vault cache
        enqueueRender(async () => {
          if (cancelled) return
          const existing = pdfThumbUrlCache.get(docHash)
          if (existing) {
            setThumbUrl(existing)
            return
          }
          const dataUrl = await renderPdfPageOneDataUrl(filePath)
          if (cancelled || !dataUrl) return
          const savedUrl = await window.api.savePdfThumb(docHash, dataUrl).catch(() => null)
          const finalUrl = savedUrl || dataUrl
          pdfThumbUrlCache.set(docHash, finalUrl)
          if (!cancelled) {
            setThumbUrl(finalUrl)
          }
        })
      }

      load().catch(() => undefined)
      return () => {
        cancelled = true
      }
    }, [visible, thumbUrl, docHash, filePath])

    return (
      <div ref={hostRef} className="bento-real-thumb-wrap" aria-hidden="true">
        {thumbUrl ? (
          <img
            src={thumbUrl}
            alt=""
            className="bento-real-thumb-img"
            draggable={false}
          />
        ) : (
          <div className="bento-sheet-thumb is-pdf is-loading">
            <span className="bento-slide-band" style={{ background: bandColor }} />
            <div className="bento-slide-body">
              <span className="bento-sheet-line w-75 strong" />
              <span className="bento-sheet-line w-100" />
              <span className="bento-sheet-line w-60" />
            </div>
          </div>
        )}
      </div>
    )
  }
)

interface NotebookCoverThumbProps {
  notebookId: string
  title: string
  updatedAt: number
  spineColor: string
}

function sanitizePreviewHtml(rawHtml: string): string {
  if (!rawHtml) return ''
  return rawHtml
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/\son\w+="[^"]*"/gi, '')
    .replace(/\son\w+='[^']*'/gi, '')
}

export const NotebookCoverThumb: React.FC<NotebookCoverThumbProps> = React.memo(
  ({ notebookId, title, updatedAt, spineColor }) => {
    const hostRef = useRef<HTMLDivElement | null>(null)
    const [html, setHtml] = useState<string | null>(() => {
      const hit = notebookHtmlCache.get(notebookId)
      return hit && hit.updatedAt === updatedAt ? hit.html : null
    })
    const [visible, setVisible] = useState(() => html !== null)

    useEffect(() => {
      const hit = notebookHtmlCache.get(notebookId)
      if (hit && hit.updatedAt === updatedAt) {
        setHtml(hit.html)
        return
      }
      const el = hostRef.current
      if (!el) return
      const io = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            setVisible(true)
            io.disconnect()
          }
        },
        { rootMargin: '220px' }
      )
      io.observe(el)
      return () => io.disconnect()
    }, [notebookId, updatedAt])

    useEffect(() => {
      if (!visible) return
      const hit = notebookHtmlCache.get(notebookId)
      if (hit && hit.updatedAt === updatedAt) {
        setHtml(hit.html)
        return
      }
      let cancelled = false
      window.api
        .loadNotebook(notebookId)
        .then((doc) => {
          if (cancelled) return
          const clean = sanitizePreviewHtml(doc?.content || '')
          notebookHtmlCache.set(notebookId, { updatedAt, html: clean })
          setHtml(clean)
        })
        .catch(() => {
          if (!cancelled) setHtml('')
        })
      return () => {
        cancelled = true
      }
    }, [visible, notebookId, updatedAt])

    const hasContent = Boolean(
      html &&
        (html.includes('<img') ||
          html.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim().length > 0)
    )

    return (
      <div ref={hostRef} className="bento-real-thumb-wrap is-note-wrap" aria-hidden="true">
        {hasContent && html ? (
          <div className="bento-note-paper-frame">
            <span className="bento-note-paper-accent" style={{ background: spineColor }} />
            <div
              className="bento-note-paper-content"
              dangerouslySetInnerHTML={{ __html: html }}
            />
          </div>
        ) : (
          <div className="bento-note-paper-frame is-blank-note">
            <span className="bento-note-paper-accent" style={{ background: spineColor }} />
            <div className="bento-note-blank-preview">
              <div className="bento-note-blank-title">{title}</div>
              <span className="bento-sheet-line w-85" />
              <span className="bento-sheet-line w-100" />
              <span className="bento-sheet-line w-65" />
            </div>
          </div>
        )}
      </div>
    )
  }
)
