import fs from 'fs'
import path from 'path'
import fontkit from '@pdf-lib/fontkit'
import { PDFDocument, PDFFont, StandardFonts, rgb } from 'pdf-lib'
import type {
  ArrowLink,
  DrawingItem,
  HighlightColor,
  NoteColor,
  NoteFontSize,
  PdfAnnotationDoc,
  TextNote
} from '../shared/types'

export type AssetBufferResolver = (urlOrDataUrl: string) => Buffer | null

const WINDOWS_STATIC_CJK_FONTS = [
  'simhei.ttf',
  'kaiu.ttf',
  'STXIHEI.TTF',
  'simfang.ttf',
  'simkai.ttf',
  'arial.ttf'
]

function getPlatformFontCandidates(): { fullPath: string; supportsUnicode: boolean }[] {
  const out: { fullPath: string; supportsUnicode: boolean }[] = []
  if (process.platform === 'win32') {
    const fontsDir = process.env.WINDIR
      ? path.join(process.env.WINDIR, 'Fonts')
      : 'C:\\Windows\\Fonts'
    if (fs.existsSync(fontsDir)) {
      for (const fontFile of WINDOWS_STATIC_CJK_FONTS) {
        const lower = fontFile.toLowerCase()
        if (lower.includes('-vf') || lower.endsWith('.ttc')) continue
        const fullPath = path.join(fontsDir, fontFile)
        if (fs.existsSync(fullPath)) {
          out.push({ fullPath, supportsUnicode: lower !== 'arial.ttf' })
        }
      }
    }
    return out
  }
  if (process.platform === 'darwin') {
    for (const fullPath of [
      '/Library/Fonts/Arial Unicode.ttf',
      '/System/Library/Fonts/Supplemental/Arial Unicode.ttf',
      '/System/Library/Fonts/Supplemental/Arial.ttf'
    ]) {
      if (fs.existsSync(fullPath)) {
        out.push({ fullPath, supportsUnicode: !fullPath.endsWith('Arial.ttf') })
      }
    }
    return out
  }
  for (const fullPath of [
    '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttf',
    '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.otf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
  ]) {
    if (fs.existsSync(fullPath)) {
      out.push({ fullPath, supportsUnicode: fullPath.includes('CJK') })
    }
  }
  return out
}

const HIGHLIGHT_RGB: Record<HighlightColor, [number, number, number]> = {
  yellow: [1, 0.92, 0.23],
  green: [0.53, 0.94, 0.67],
  blue: [0.58, 0.81, 0.99],
  pink: [0.99, 0.65, 0.82]
}

const NOTE_BG_RGB: Record<Exclude<NoteColor, 'transparent'>, [number, number, number]> = {
  white: [1, 1, 1],
  yellow: [1, 0.98, 0.82],
  blue: [0.91, 0.96, 1],
  green: [0.9, 0.98, 0.92],
  pink: [1, 0.93, 0.96]
}

const NOTE_BORDER_RGB: Record<Exclude<NoteColor, 'transparent'>, [number, number, number]> = {
  white: [0.82, 0.84, 0.88],
  yellow: [0.92, 0.82, 0.45],
  blue: [0.62, 0.78, 0.96],
  green: [0.58, 0.84, 0.66],
  pink: [0.94, 0.68, 0.8]
}

const FONT_SIZE_PT: Record<NoteFontSize, number> = {
  sm: 10,
  md: 12,
  lg: 15
}

async function loadBestExportFont(pdfDoc: PDFDocument): Promise<{ font: PDFFont; supportsUnicode: boolean }> {
  for (const candidate of getPlatformFontCandidates()) {
    try {
      const bytes = fs.readFileSync(candidate.fullPath)
      try {
        const font = await pdfDoc.embedFont(bytes, { subset: true })
        return { font, supportsUnicode: candidate.supportsUnicode }
      } catch {
        const font = await pdfDoc.embedFont(bytes, { subset: false })
        return { font, supportsUnicode: candidate.supportsUnicode }
      }
    } catch {
      // Try next candidate font
    }
  }

  const fallback = await pdfDoc.embedFont(StandardFonts.Helvetica)
  return { font: fallback, supportsUnicode: false }
}

function cleanMarkdownForPdf(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '• ')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\$\$([\s\S]*?)\$\$/g, '$1')
    .replace(/\$([^$\n]+)\$/g, '$1')
}

interface ExportDocBlock {
  text: string
  color: [number, number, number]
  fontSize: number
  formulas: string[]
}

function parseHexOrRgbColor(raw: string): [number, number, number] | null {
  const hex = raw.trim().match(/^#([0-9a-f]{6})$/i)
  if (hex) {
    const n = parseInt(hex[1], 16)
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
  }
  const rgbMatch = raw.trim().match(/^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/i)
  if (rgbMatch) {
    return [
      Math.min(255, Number(rgbMatch[1])) / 255,
      Math.min(255, Number(rgbMatch[2])) / 255,
      Math.min(255, Number(rgbMatch[3])) / 255
    ]
  }
  return null
}

function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
}

function parseRichMarginDocBlocks(raw: string): ExportDocBlock[] {
  const normalized = raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h1|h2|h3|blockquote)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')

  const rawLines = normalized.split('\n')
  const blocks: ExportDocBlock[] = []

  for (const line of rawLines) {
    let fontSize = 11
    if (/<h1\b/i.test(line)) fontSize = 15
    else if (/<h2\b/i.test(line)) fontSize = 13

    let color: [number, number, number] = [0.11, 0.14, 0.19]
    const styleColor = line.match(/color\s*:\s*(#[0-9a-f]{6}|rgb\([^)]+\))/i)
    const fontColor = line.match(/<font[^>]*color=["']([^"']+)["']/i)
    const parsedColor =
      (styleColor && parseHexOrRgbColor(styleColor[1])) ||
      (fontColor && parseHexOrRgbColor(fontColor[1]))
    if (parsedColor) color = parsedColor

    const formulas: string[] = []
    const withLatexText = line.replace(
      /<span[^>]*data-latex="([^"]*)"[^>]*>[\s\S]*?<\/span>/gi,
      (_m, latex: string) => {
        const decoded = decodeHtmlEntities(latex).trim()
        if (decoded) formulas.push(decoded)
        return ` ${decoded} `
      }
    )

    const plain = decodeHtmlEntities(withLatexText.replace(/<[^>]+>/g, ''))
    blocks.push({
      text: cleanMarkdownForPdf(plain),
      color,
      fontSize,
      formulas
    })
  }

  return blocks
}

function sanitizeForFont(text: string, supportsUnicode: boolean): string {
  if (supportsUnicode) return text
  return text.replace(/[^\x20-\x7E\n]/g, '?')
}

function measureWidthSafe(font: PDFFont, text: string, size: number): number {
  try {
    return font.widthOfTextAtSize(text, size)
  } catch {
    return text.length * size * 0.6
  }
}

function wrapTextToLines(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number
): string[] {
  const safeMaxWidth = Math.max(maxWidth, fontSize * 2)
  const paragraphs = text.split('\n')
  const lines: string[] = []

  for (const para of paragraphs) {
    if (para.trim() === '') {
      lines.push('')
      continue
    }

    // Tokenize keeping CJK characters individual and Latin words grouped
    const tokens = para.match(/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]|\S+\s*|\s+/g) ?? [para]
    let current = ''

    for (const token of tokens) {
      const candidate = current + token
      if (measureWidthSafe(font, candidate, fontSize) <= safeMaxWidth) {
        current = candidate
      } else {
        if (current.length > 0) {
          lines.push(current.trimEnd())
          current = ''
        }
        // Break overly long single token character-by-character
        if (measureWidthSafe(font, token, fontSize) > safeMaxWidth) {
          for (const ch of token) {
            if (measureWidthSafe(font, current + ch, fontSize) <= safeMaxWidth) {
              current += ch
            } else {
              if (current.length > 0) lines.push(current)
              current = ch
            }
          }
        } else {
          current = token.trimStart()
        }
      }
    }

    if (current.length > 0) {
      lines.push(current.trimEnd())
    }
  }

  return lines.length > 0 ? lines : ['']
}

export async function exportAnnotatedPdfBytes(
  pdfBytes: Uint8Array,
  annotations: PdfAnnotationDoc,
  includeMargin: boolean,
  formulaImages?: Record<string, string>,
  assetResolver?: AssetBufferResolver
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(pdfBytes)
  pdfDoc.registerFontkit(fontkit)

  const { font, supportsUnicode } = await loadBestExportFont(pdfDoc)
  const pages = pdfDoc.getPages()

  const embedPngSafe = async (urlOrDataUrl: string) => {
    let buf: Buffer | null = null
    if (urlOrDataUrl.startsWith('data:image/')) {
      const m = urlOrDataUrl.match(/^data:image\/(?:png|jpeg|jpg);base64,(.+)$/i)
      if (m) buf = Buffer.from(m[1], 'base64')
    } else if (assetResolver) {
      buf = assetResolver(urlOrDataUrl)
    }
    if (!buf) return null
    try {
      return await pdfDoc.embedPng(buf)
    } catch {
      try {
        return await pdfDoc.embedJpg(buf)
      } catch {
        return null
      }
    }
  }

  for (let i = 0; i < pages.length; i++) {
    const pageNumber = i + 1
    const page = pages[i]
    const { width: origWidth, height: origHeight } = page.getSize()

    const pageHighlights = annotations.highlights.filter((h) => h.page === pageNumber)
    const pageNotes = annotations.notes.filter(
      (n) => n.page === pageNumber && n.content.trim().length > 0
    )
    const pageLinks = (annotations.links ?? []).filter((l) => l.page === pageNumber)
    const pageDrawings = (annotations.drawings ?? []).filter((d) => d.page === pageNumber)
    const pageSlideImages = (annotations.slideImages ?? []).filter((img) => img.page === pageNumber)
    const pageDocText = (annotations.pageDocs?.[pageNumber] ?? '').trim()

    const hasMarginDrawings = pageDrawings.some(
      (d) =>
        (d.rect && (d.rect.xRatio >= 0.99 || d.rect.xRatio + d.rect.widthRatio > 1.01)) ||
        (d.points && d.points.some((pt) => pt.xRatio > 1.01))
    )
    const hasMarginImages = pageSlideImages.some((im) => im.xRatio >= 0.98)
    const hasMarginNotes =
      pageNotes.some((n) => n.xRatio >= 0.98 || n.xRatio + n.widthRatio > 1.02) ||
      pageDocText.length > 0 ||
      hasMarginDrawings ||
      hasMarginImages ||
      pageLinks.some((l) => l.sourceXRatio >= 0.98)
    const expandMargin = hasMarginNotes || (includeMargin && annotations.marginEnabled)

    if (expandMargin) {
      const expandedWidth = origWidth * 1.48
      page.setWidth(expandedWidth)
      page.drawRectangle({
        x: origWidth,
        y: 0,
        width: expandedWidth - origWidth,
        height: origHeight,
        color: rgb(0.988, 0.992, 1)
      })
      page.drawLine({
        start: { x: origWidth, y: 0 },
        end: { x: origWidth, y: origHeight },
        thickness: 0.75,
        color: rgb(0.84, 0.87, 0.92)
      })
    }

    // 1. Draw highlights beneath text notes
    for (const hl of pageHighlights) {
      const [r, g, b] = HIGHLIGHT_RGB[hl.color] ?? HIGHLIGHT_RGB.yellow
      for (const rect of hl.rects) {
        const x = rect.xRatio * origWidth
        const w = rect.widthRatio * origWidth
        const h = rect.heightRatio * origHeight
        const y = origHeight - (rect.yRatio + rect.heightRatio) * origHeight
        page.drawRectangle({
          x,
          y,
          width: w,
          height: h,
          color: rgb(r, g, b),
          opacity: 0.35
        })
      }
    }

    // 2. Draw Word-mode right margin document if present (preserving colors, headings & rendered formulas)
    if (pageDocText.length > 0) {
      const marginX = origWidth + 14
      const marginW = origWidth * 0.48 - 28
      const blocks = parseRichMarginDocBlocks(pageDocText)
      let cursorY = origHeight - 24
      for (const block of blocks) {
        if (cursorY < 14) break
        const lineHeight = block.fontSize * 1.48
        const cleaned = sanitizeForFont(block.text, supportsUnicode)
        const wrapped = wrapTextToLines(cleaned, font, block.fontSize, marginW)
        for (const line of wrapped) {
          if (cursorY < 14) break
          if (line.length > 0) {
            try {
              page.drawText(line, {
                x: marginX,
                y: cursorY,
                size: block.fontSize,
                font,
                color: rgb(block.color[0], block.color[1], block.color[2])
              })
            } catch {
              // skip unencodable glyphs
            }
          }
          cursorY -= lineHeight
        }
        // Embed crisp rendered KaTeX formula PNGs directly below the block when available
        if (formulaImages && block.formulas.length > 0) {
          for (const latex of block.formulas) {
            const dataUrl = formulaImages[latex]
            if (!dataUrl || cursorY < 26) continue
            const png = await embedPngSafe(dataUrl)
            if (!png) continue
            const drawH = Math.min(20, png.height / 3)
            const drawW = Math.min(marginW, (png.width / Math.max(1, png.height)) * drawH)
            cursorY -= drawH + 2
            if (cursorY < 12) break
            page.drawImage(png, { x: marginX + 4, y: cursorY, width: drawW, height: drawH })
            cursorY -= 4
          }
        }
      }
    }

    // 2b. Draw freehand pen strokes & shapes (rect / ellipse)
    for (const drawing of pageDrawings) {
      drawAnnotationShapeOnPage(page, drawing, origWidth, origHeight)
    }

    // 2c. Draw pasted / floating images on Slide or Margin
    for (const sImg of pageSlideImages) {
      if (!expandMargin && sImg.xRatio >= 0.98) continue
      const png = await embedPngSafe(sImg.dataUrl)
      if (!png) continue
      const drawW = Math.max(40, sImg.widthRatio * origWidth)
      const drawH = (png.height / Math.max(1, png.width)) * drawW
      const x = sImg.xRatio * origWidth
      const y = Math.max(4, origHeight - sImg.yRatio * origHeight - drawH)
      page.drawImage(png, { x, y, width: drawW, height: drawH })
    }

    // 3. Draw arrow links
    for (const link of pageLinks) {
      drawArrowLinkOnPage(page, link, pageNotes, origWidth, origHeight)
    }

    // 4. Draw text note cards
    for (const note of pageNotes) {
      drawTextNoteOnPage(page, note, origWidth, origHeight, font, supportsUnicode)
    }
  }

  // 5. Append Global Course Note summary page(s) if present
  const globalHtml = (annotations.globalDoc ?? '').trim()
  const globalPlainCheck = globalHtml
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .trim()
  if (globalPlainCheck.length > 0) {
    const blocks = parseRichMarginDocBlocks(globalHtml)
    const pageW = 595
    const pageH = 842
    const padX = 48
    const maxW = pageW - padX * 2

    let gPage = pdfDoc.addPage([pageW, pageH])
    gPage.drawText(sanitizeForFont('全局筆記 Global Notes', supportsUnicode), {
      x: padX,
      y: pageH - 50,
      size: 16,
      font,
      color: rgb(0.11, 0.18, 0.3)
    })
    gPage.drawLine({
      start: { x: padX, y: pageH - 60 },
      end: { x: pageW - padX, y: pageH - 60 },
      thickness: 0.8,
      color: rgb(0.84, 0.87, 0.92)
    })

    let cursorY = pageH - 84
    for (const block of blocks) {
      const lineHeight = block.fontSize * 1.5
      const cleaned = sanitizeForFont(block.text, supportsUnicode)
      const wrapped = wrapTextToLines(cleaned, font, block.fontSize, maxW)
      for (const line of wrapped) {
        if (cursorY < 48) {
          gPage = pdfDoc.addPage([pageW, pageH])
          cursorY = pageH - 52
        }
        if (line.length > 0) {
          try {
            gPage.drawText(line, {
              x: padX,
              y: cursorY,
              size: block.fontSize,
              font,
              color: rgb(block.color[0], block.color[1], block.color[2])
            })
          } catch {
            // skip unencodable glyphs
          }
        }
        cursorY -= lineHeight
      }
      if (formulaImages && block.formulas.length > 0) {
        for (const latex of block.formulas) {
          const dataUrl = formulaImages[latex]
          if (!dataUrl) continue
          const png = await embedPngSafe(dataUrl)
          if (!png) continue
          const drawH = Math.min(22, png.height / 3)
          const drawW = Math.min(maxW, (png.width / Math.max(1, png.height)) * drawH)
          if (cursorY - drawH < 48) {
            gPage = pdfDoc.addPage([pageW, pageH])
            cursorY = pageH - 52
          }
          cursorY -= drawH + 2
          gPage.drawImage(png, { x: padX + 6, y: cursorY, width: drawW, height: drawH })
          cursorY -= 6
        }
      }
    }
  }

  return pdfDoc.save()
}

function drawAnnotationShapeOnPage(
  page: ReturnType<PDFDocument['getPages']>[number],
  drawing: DrawingItem,
  origWidth: number,
  origHeight: number
): void {
  const parsed = parseHexOrRgbColor(drawing.color) ?? [0.86, 0.15, 0.15]
  const strokeColor = rgb(parsed[0], parsed[1], parsed[2])
  const thickness = Math.max(1, drawing.strokeWidth || 2.2)

  if (drawing.kind === 'pen' && drawing.points && drawing.points.length >= 2) {
    for (let i = 1; i < drawing.points.length; i++) {
      const a = drawing.points[i - 1]
      const b = drawing.points[i]
      page.drawLine({
        start: { x: a.xRatio * origWidth, y: origHeight - a.yRatio * origHeight },
        end: { x: b.xRatio * origWidth, y: origHeight - b.yRatio * origHeight },
        thickness,
        color: strokeColor,
        opacity: 0.92
      })
    }
    return
  }

  if (drawing.kind === 'arrow' && drawing.points && drawing.points.length >= 2) {
    const a = drawing.points[0]
    const b = drawing.points[drawing.points.length - 1]
    const sx = a.xRatio * origWidth
    const sy = origHeight - a.yRatio * origHeight
    const tx = b.xRatio * origWidth
    const ty = origHeight - b.yRatio * origHeight
    page.drawLine({
      start: { x: sx, y: sy },
      end: { x: tx, y: ty },
      thickness,
      color: strokeColor,
      opacity: 0.94
    })
    const angle = Math.atan2(ty - sy, tx - sx)
    const headLen = Math.max(8, thickness * 4.2)
    const spread = Math.PI / 6
    page.drawLine({
      start: { x: tx, y: ty },
      end: {
        x: tx - headLen * Math.cos(angle - spread),
        y: ty - headLen * Math.sin(angle - spread)
      },
      thickness,
      color: strokeColor,
      opacity: 0.94
    })
    page.drawLine({
      start: { x: tx, y: ty },
      end: {
        x: tx - headLen * Math.cos(angle + spread),
        y: ty - headLen * Math.sin(angle + spread)
      },
      thickness,
      color: strokeColor,
      opacity: 0.94
    })
    return
  }

  if (drawing.kind === 'rect' && drawing.rect) {
    const r = drawing.rect
    page.drawRectangle({
      x: r.xRatio * origWidth,
      y: origHeight - (r.yRatio + r.heightRatio) * origHeight,
      width: r.widthRatio * origWidth,
      height: r.heightRatio * origHeight,
      borderColor: strokeColor,
      borderWidth: thickness,
      opacity: 0,
      borderOpacity: 0.92
    })
    return
  }

  if (drawing.kind === 'ellipse' && drawing.rect) {
    const r = drawing.rect
    page.drawEllipse({
      x: (r.xRatio + r.widthRatio / 2) * origWidth,
      y: origHeight - (r.yRatio + r.heightRatio / 2) * origHeight,
      xScale: (r.widthRatio / 2) * origWidth,
      yScale: (r.heightRatio / 2) * origHeight,
      borderColor: strokeColor,
      borderWidth: thickness,
      opacity: 0,
      borderOpacity: 0.92
    })
  }
}

function drawArrowLinkOnPage(
  page: ReturnType<PDFDocument['getPages']>[number],
  link: ArrowLink,
  pageNotes: TextNote[],
  origWidth: number,
  origHeight: number
): void {
  const arrowColor = rgb(0.04, 0.49, 1)

  if (link.targetRects && link.targetRects.length > 0) {
    for (const r of link.targetRects) {
      page.drawRectangle({
        x: r.xRatio * origWidth,
        y: origHeight - (r.yRatio + r.heightRatio) * origHeight,
        width: r.widthRatio * origWidth,
        height: r.heightRatio * origHeight,
        color: arrowColor,
        opacity: 0.14
      })
    }
  }

  let sx = link.sourceXRatio * origWidth
  let sy = origHeight - link.sourceYRatio * origHeight
  if (link.sourceNoteId) {
    const srcNote = pageNotes.find((n) => n.id === link.sourceNoteId)
    if (srcNote) {
      const noteLeft = srcNote.xRatio * origWidth
      const noteRight = (srcNote.xRatio + srcNote.widthRatio) * origWidth
      const tx = link.targetXRatio * origWidth
      sx = tx < noteLeft ? noteLeft : tx > noteRight ? noteRight : (noteLeft + noteRight) / 2
      sy = origHeight - (srcNote.yRatio + 0.03) * origHeight
    }
  }

  const tx = link.targetXRatio * origWidth
  const ty = origHeight - link.targetYRatio * origHeight

  page.drawLine({
    start: { x: sx, y: sy },
    end: { x: tx, y: ty },
    thickness: 1.4,
    color: arrowColor,
    opacity: 0.85
  })

  // Draw crisp arrowhead wings at target
  const angle = Math.atan2(ty - sy, tx - sx)
  const headLen = 8
  const spread = Math.PI / 6
  const x1 = tx - headLen * Math.cos(angle - spread)
  const y1 = ty - headLen * Math.sin(angle - spread)
  const x2 = tx - headLen * Math.cos(angle + spread)
  const y2 = ty - headLen * Math.sin(angle + spread)
  page.drawLine({ start: { x: tx, y: ty }, end: { x: x1, y: y1 }, thickness: 1.4, color: arrowColor })
  page.drawLine({ start: { x: tx, y: ty }, end: { x: x2, y: y2 }, thickness: 1.4, color: arrowColor })
}

function drawTextNoteOnPage(
  page: ReturnType<PDFDocument['getPages']>[number],
  note: TextNote,
  origWidth: number,
  origHeight: number,
  font: PDFFont,
  supportsUnicode: boolean
): void {
  const fontSize = FONT_SIZE_PT[note.fontSize] ?? 12
  const lineHeight = fontSize * 1.38
  const isTransparent = note.color === 'transparent'
  const padX = isTransparent ? 2 : 7
  const padY = isTransparent ? 2 : 6

  const x = note.xRatio * origWidth
  const cardWidth = Math.max(note.widthRatio * origWidth, 80)
  const topY = origHeight - note.yRatio * origHeight

  const cleaned = sanitizeForFont(cleanMarkdownForPdf(note.content), supportsUnicode)
  const lines = wrapTextToLines(cleaned, font, fontSize, cardWidth - padX * 2)
  const cardHeight = lines.length * lineHeight + padY * 2
  const bottomY = Math.max(4, topY - cardHeight)

  if (!isTransparent) {
    const colorKey = note.color as Exclude<NoteColor, 'transparent'>
    const [bgR, bgG, bgB] = NOTE_BG_RGB[colorKey] ?? NOTE_BG_RGB.white
    const [bdR, bdG, bdB] = NOTE_BORDER_RGB[colorKey] ?? NOTE_BORDER_RGB.white

    page.drawRectangle({
      x,
      y: bottomY,
      width: cardWidth,
      height: cardHeight,
      color: rgb(bgR, bgG, bgB),
      opacity: 0.94,
      borderColor: rgb(bdR, bdG, bdB),
      borderWidth: 0.8
    })
  }

  let cursorY = bottomY + cardHeight - padY - fontSize
  for (const line of lines) {
    if (line.length > 0) {
      try {
        page.drawText(line, {
          x: x + padX,
          y: cursorY,
          size: fontSize,
          font,
          color: rgb(0.11, 0.13, 0.17)
        })
      } catch {
        // Skip unencodable glyphs cleanly
      }
    }
    cursorY -= lineHeight
  }
}

export async function createSampleLecturePdfBytes(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create()
  const fixedDate = new Date('2026-01-01T00:00:00.000Z')
  pdfDoc.setCreationDate(fixedDate)
  pdfDoc.setModificationDate(fixedDate)
  pdfDoc.setProducer('Knote')
  pdfDoc.setCreator('Knote')
  const titleFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold)
  const bodyFont = await pdfDoc.embedFont(StandardFonts.Helvetica)
  const monoFont = await pdfDoc.embedFont(StandardFonts.Courier)

  const slideW = 960
  const slideH = 540

  // Slide 1: Cover + Quick Guide
  const p1 = pdfDoc.addPage([slideW, slideH])
  p1.drawRectangle({ x: 0, y: slideH - 110, width: slideW, height: 110, color: rgb(0.12, 0.22, 0.42) })
  p1.drawText('CS2310 Lecture 04: Algorithms & Complexity', {
    x: 52,
    y: slideH - 64,
    size: 28,
    font: titleFont,
    color: rgb(1, 1, 1)
  })
  p1.drawText('City University of Hong Kong  |  Sample Lecture Slide Deck', {
    x: 52,
    y: slideH - 92,
    size: 13,
    font: bodyFont,
    color: rgb(0.82, 0.88, 0.98)
  })

  const s1Lines = [
    'Today\'s Learning Objectives:',
    '1. Understand asymptotic notation: Big-O, Omega, and Theta bounds.',
    '2. Analyze Divide-and-Conquer recurrences using the Master Theorem.',
    '3. Compare Merge Sort O(n log n) vs Quick Sort average & worst-case runtime.',
    '',
    'Try Knote right here on this slide:',
    '- Drag across any sentence above to highlight it in yellow, green, blue, or pink.',
    '- Press T (or double-click any blank area) to type Markdown & LaTeX math notes.',
    '- Press M to open the Right Margin notebook panel when slides are crowded.'
  ]
  let y = slideH - 165
  for (let idx = 0; idx < s1Lines.length; idx++) {
    const line = s1Lines[idx]
    const isHeader = idx === 0 || idx === 5
    p1.drawText(line, {
      x: 56,
      y,
      size: isHeader ? 18 : 15,
      font: isHeader ? titleFont : bodyFont,
      color: isHeader ? rgb(0.12, 0.22, 0.42) : rgb(0.16, 0.19, 0.24)
    })
    y -= isHeader ? 34 : 28
  }

  // Slide 2: Master Theorem
  const p2 = pdfDoc.addPage([slideW, slideH])
  p2.drawRectangle({ x: 0, y: slideH - 76, width: slideW, height: 76, color: rgb(0.94, 0.96, 0.99) })
  p2.drawText('2. Divide-and-Conquer & The Master Theorem', {
    x: 48,
    y: slideH - 48,
    size: 24,
    font: titleFont,
    color: rgb(0.12, 0.22, 0.42)
  })

  p2.drawRectangle({
    x: 56,
    y: slideH - 165,
    width: 848,
    height: 62,
    color: rgb(0.97, 0.98, 1),
    borderColor: rgb(0.75, 0.83, 0.95),
    borderWidth: 1
  })
  p2.drawText('Recurrence Form:   T(n) = a * T(n / b) + f(n)    where a >= 1, b > 1', {
    x: 78,
    y: slideH - 140,
    size: 16,
    font: monoFont,
    color: rgb(0.1, 0.16, 0.3)
  })

  const s2Bullets = [
    'Case 1 (Leaf-heavy):  f(n) = O(n^(log_b(a) - eps))  =>  T(n) = Theta(n^(log_b(a)))',
    'Case 2 (Balanced):    f(n) = Theta(n^(log_b(a)))    =>  T(n) = Theta(n^(log_b(a)) * log n)',
    'Case 3 (Root-heavy):  f(n) = Omega(n^(log_b(a) + eps))  =>  T(n) = Theta(f(n))',
    '',
    'Example: Merge Sort divides input into a = 2 subproblems of size n / 2,',
    'and merges in linear time f(n) = Theta(n). By Case 2, T(n) = Theta(n log n).'
  ]
  y = slideH - 215
  for (const line of s2Bullets) {
    p2.drawText(line, {
      x: 56,
      y,
      size: 15,
      font: bodyFont,
      color: rgb(0.16, 0.19, 0.24)
    })
    y -= 32
  }

  // Slide 3: Sorting Summary Table
  const p3 = pdfDoc.addPage([slideW, slideH])
  p3.drawRectangle({ x: 0, y: slideH - 76, width: slideW, height: 76, color: rgb(0.94, 0.96, 0.99) })
  p3.drawText('3. Sorting Algorithms Comparison (Exam Key Points)', {
    x: 48,
    y: slideH - 48,
    size: 24,
    font: titleFont,
    color: rgb(0.12, 0.22, 0.42)
  })

  const tableRows = [
    'Algorithm        | Best         | Average      | Worst        | Stable',
    '------------------------------------------------------------------------',
    'Insertion Sort   | O(n)         | O(n^2)       | O(n^2)       | Yes',
    'Merge Sort       | O(n log n)   | O(n log n)   | O(n log n)   | Yes',
    'Quick Sort       | O(n log n)   | O(n log n)   | O(n^2)       | No',
    'Heap Sort        | O(n log n)   | O(n log n)   | O(n log n)   | No'
  ]
  y = slideH - 150
  for (let idx = 0; idx < tableRows.length; idx++) {
    p3.drawText(tableRows[idx], {
      x: 56,
      y,
      size: 14,
      font: monoFont,
      color: idx === 0 ? rgb(0.12, 0.22, 0.42) : rgb(0.18, 0.2, 0.25)
    })
    y -= 30
  }

  p3.drawText('Exam Tip: Always state whether Quick Sort pivot selection is randomized or deterministic.', {
    x: 56,
    y: 120,
    size: 15,
    font: titleFont,
    color: rgb(0.65, 0.22, 0.14)
  })

  return pdfDoc.save()
}
