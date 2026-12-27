import zlib from 'zlib'
import type { FloatingImage } from '../shared/types'

interface ZipEntry {
  name: string
  data: Buffer
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

function crc32(buf: Buffer): number {
  let crc = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function buildZipBuffer(entries: ZipEntry[]): Buffer {
  const localParts: Buffer[] = []
  const centralParts: Buffer[] = []
  let offset = 0

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf-8')
    const compressed = zlib.deflateRawSync(entry.data)
    const crc = crc32(entry.data)

    const localHeader = Buffer.alloc(30)
    localHeader.writeUInt32LE(0x04034b50, 0)
    localHeader.writeUInt16LE(20, 4)
    localHeader.writeUInt16LE(0, 6)
    localHeader.writeUInt16LE(8, 8)
    localHeader.writeUInt16LE(0, 10)
    localHeader.writeUInt16LE(0, 12)
    localHeader.writeUInt32LE(crc, 14)
    localHeader.writeUInt32LE(compressed.length, 18)
    localHeader.writeUInt32LE(entry.data.length, 22)
    localHeader.writeUInt16LE(nameBuf.length, 26)
    localHeader.writeUInt16LE(0, 28)

    localParts.push(localHeader, nameBuf, compressed)

    const centralHeader = Buffer.alloc(46)
    centralHeader.writeUInt32LE(0x02014b50, 0)
    centralHeader.writeUInt16LE(20, 4)
    centralHeader.writeUInt16LE(20, 6)
    centralHeader.writeUInt16LE(0, 8)
    centralHeader.writeUInt16LE(8, 10)
    centralHeader.writeUInt16LE(0, 12)
    centralHeader.writeUInt16LE(0, 14)
    centralHeader.writeUInt32LE(crc, 16)
    centralHeader.writeUInt32LE(compressed.length, 20)
    centralHeader.writeUInt32LE(entry.data.length, 24)
    centralHeader.writeUInt16LE(nameBuf.length, 28)
    centralHeader.writeUInt16LE(0, 30)
    centralHeader.writeUInt16LE(0, 32)
    centralHeader.writeUInt16LE(0, 34)
    centralHeader.writeUInt16LE(0, 36)
    centralHeader.writeUInt32LE(0, 38)
    centralHeader.writeUInt32LE(offset, 42)

    centralParts.push(centralHeader, nameBuf)
    offset += localHeader.length + nameBuf.length + compressed.length
  }

  const centralBuf = Buffer.concat(centralParts)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)

  return Buffer.concat([...localParts, centralBuf, eocd])
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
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

function cssColorToHex6(raw: string): string | null {
  const hex = raw.trim().match(/^#([0-9a-f]{6})$/i)
  if (hex) return hex[1].toUpperCase()
  const hex3 = raw.trim().match(/^#([0-9a-f]{3})$/i)
  if (hex3) {
    const [a, b, c] = hex3[1].split('')
    return `${a}${a}${b}${b}${c}${c}`.toUpperCase()
  }
  const rgbMatch = raw.trim().match(/^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/i)
  if (rgbMatch) {
    const toHex = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0')
    return (
      toHex(Number(rgbMatch[1])) +
      toHex(Number(rgbMatch[2])) +
      toHex(Number(rgbMatch[3]))
    ).toUpperCase()
  }
  return null
}

function readPngDimensions(buf: Buffer): { width: number; height: number } {
  if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    const width = buf.readUInt32BE(16)
    const height = buf.readUInt32BE(20)
    if (width > 0 && height > 0) return { width, height }
  }
  return { width: 640, height: 360 }
}

interface EmbeddedImage {
  rId: string
  fileName: string
  data: Buffer
  cx: number
  cy: number
  caption?: string
}

interface AnchoredWrapOptions {
  kind: 'wrap-left' | 'wrap-right' | 'float-front' | 'float-back'
  xEmu?: number
  yEmu?: number
  relativeHeight: number
}

interface InlineRunStyle {
  bold: boolean
  italic: boolean
  underline: boolean
  strike: boolean
  code: boolean
  color: string
  bgHex: string | null
  sz: number
  fontFamily?: string
  vertAlign?: 'subscript' | 'superscript'
}

function mapCssFontToWordFonts(cssFont?: string): { eastAsia: string; ascii: string } {
  if (!cssFont) return { eastAsia: 'Microsoft JhengHei', ascii: 'Calibri' }
  const lower = cssFont.toLowerCase()
  if (lower.includes('mono') || lower.includes('consolas') || lower.includes('cascadia')) {
    return { eastAsia: 'Microsoft JhengHei', ascii: 'Consolas' }
  }
  if (lower.includes('dfkai') || lower.includes('biaukai') || lower.includes('kaiti')) {
    return { eastAsia: 'DFKai-SB', ascii: 'Georgia' }
  }
  if (lower.includes('serif') || lower.includes('mingliu') || lower.includes('georgia')) {
    return { eastAsia: 'PMingLiU', ascii: 'Georgia' }
  }
  if (lower.includes('inter') || lower.includes('segoe')) {
    return { eastAsia: 'Microsoft JhengHei', ascii: 'Segoe UI' }
  }
  return { eastAsia: 'Microsoft JhengHei', ascii: 'Calibri' }
}

function buildPicGraphicXml(img: EmbeddedImage, docPrId: number): string {
  return `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${docPrId}" name="${img.fileName}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${img.rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${img.cx}" cy="${img.cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>`
}

function buildImageParagraphXml(
  img: EmbeddedImage,
  docPrId: number,
  align: 'left' | 'center' | 'right' = 'left'
): string {
  const jcXml = align === 'center' ? '<w:jc w:val="center"/>' : align === 'right' ? '<w:jc w:val="right"/>' : ''
  const capPara = img.caption
    ? `<w:p><w:pPr>${jcXml}<w:spacing w:after="140"/></w:pPr><w:r><w:rPr><w:color w:val="6B7280"/><w:sz w:val="18"/></w:rPr><w:t xml:space="preserve">${escapeXml(img.caption)}</w:t></w:r></w:p>`
    : ''

  return `<w:p><w:pPr>${jcXml}<w:spacing w:before="80" w:after="60"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="${img.cx}" cy="${img.cy}"/><wp:docPr id="${docPrId}" name="${img.fileName}"/>${buildPicGraphicXml(img, docPrId)}</wp:inline></w:drawing></w:r></w:p>${capPara}`
}

/**
 * Spec-compliant Microsoft Word OOXML <wp:anchor> drawing run:
 * - wrap-left / wrap-right -> <wp:wrapSquare wrapText="right|left"/> anchored to paragraph
 * - float-front / float-back -> <wp:wrapNone/> with behindDoc="0|1" at exact page EMU coordinates
 */
function buildAnchoredImageRunXml(
  img: EmbeddedImage,
  docPrId: number,
  opts: AnchoredWrapOptions
): string {
  const behindDoc = opts.kind === 'float-back' ? '1' : '0'
  const isWrapSquare = opts.kind === 'wrap-left' || opts.kind === 'wrap-right'
  const distL = isWrapSquare ? '114300' : '0'
  const distR = isWrapSquare ? '114300' : '0'
  const distT = isWrapSquare ? '45720' : '0'
  const distB = isWrapSquare ? '45720' : '0'

  const posHXml =
    opts.kind === 'wrap-left'
      ? '<wp:positionH relativeFrom="margin"><wp:align>left</wp:align></wp:positionH>'
      : opts.kind === 'wrap-right'
        ? '<wp:positionH relativeFrom="margin"><wp:align>right</wp:align></wp:positionH>'
        : `<wp:positionH relativeFrom="margin"><wp:posOffset>${Math.max(0, Math.round(opts.xEmu ?? 0))}</wp:posOffset></wp:positionH>`

  const posVXml = isWrapSquare
    ? '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>'
    : `<wp:positionV relativeFrom="page"><wp:posOffset>${Math.max(0, Math.round(opts.yEmu ?? 914400))}</wp:posOffset></wp:positionV>`

  const wrapXml =
    opts.kind === 'wrap-left'
      ? '<wp:wrapSquare wrapText="right"/>'
      : opts.kind === 'wrap-right'
        ? '<wp:wrapSquare wrapText="left"/>'
        : '<wp:wrapNone/>'

  return `<w:r><w:drawing><wp:anchor distT="${distT}" distB="${distB}" distL="${distL}" distR="${distR}" simplePos="0" relativeHeight="${opts.relativeHeight}" behindDoc="${behindDoc}" locked="0" layoutInCell="1" allowOverlap="1" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:simplePos x="0" y="0"/>${posHXml}${posVXml}<wp:extent cx="${img.cx}" cy="${img.cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>${wrapXml}<wp:docPr id="${docPrId}" name="${img.fileName}"/><wp:cNvGraphicFramePr/>${buildPicGraphicXml(img, docPrId)}</wp:anchor></w:drawing></w:r>`
}

export type AssetBufferResolver = (urlOrDataUrl: string) => Buffer | null

export interface ExportDocxOptions {
  pageLayout?: {
    pageSize: 'a4' | 'letter' | 'wide' | 'cheatsheet'
    columns?: 1 | 2 | 3
  }
  cheatSheet?: {
    enabled: boolean
    columns: 1 | 2 | 3
  }
}

export function exportGlobalNoteToDocxBytes(
  title: string,
  globalDocHtml: string,
  globalImages: FloatingImage[] = [],
  formulaImages?: Record<string, string>,
  assetResolver?: AssetBufferResolver,
  options?: ExportDocxOptions
): Uint8Array {
  const pageSize =
    options?.pageLayout?.pageSize ?? (options?.cheatSheet?.enabled ? 'cheatsheet' : 'a4')
  const isCheatSheet = pageSize === 'cheatsheet'
  const isWide = pageSize === 'wide'
  const isNarrow = pageSize === 'letter'
  const csCols = options?.pageLayout?.columns ?? options?.cheatSheet?.columns ?? 2
  const printableWidthEmu = isWide
    ? 9779000
    : isCheatSheet
      ? 7086600
      : isNarrow
        ? 6629400
        : 5715000
  const pageHeightEmu = isWide ? 7559000 : 10692000
  const images: EmbeddedImage[] = []
  const bodyBlocks: string[] = []
  let nextImgIdx = 1

  const resolveImageBuffer = (urlOrDataUrl: string): Buffer | null => {
    if (!urlOrDataUrl) return null
    if (urlOrDataUrl.startsWith('data:image/')) {
      const m = urlOrDataUrl.match(/^data:image\/[^;]+;base64,(.+)$/i)
      return m ? Buffer.from(m[1], 'base64') : null
    }
    if (assetResolver) {
      return assetResolver(urlOrDataUrl)
    }
    return null
  }

  const registerEmbeddedImage = (
    urlOrDataUrl: string,
    widthRatio = 0.78,
    caption?: string
  ): { img: EmbeddedImage; docPrId: number } | null => {
    const buf = resolveImageBuffer(urlOrDataUrl)
    if (!buf) return null
    const { width, height } = readPngDimensions(buf)
    const maxEmuW = printableWidthEmu
    const targetW = Math.round(maxEmuW * Math.max(0.2, Math.min(1, widthRatio)))
    const targetH = Math.max(200000, Math.round((targetW * height) / Math.max(1, width)))

    const rId = `rIdImg${nextImgIdx}`
    const fileName = `image${nextImgIdx}.png`
    const docPrId = nextImgIdx + 10
    nextImgIdx++
    const img: EmbeddedImage = { rId, fileName, data: buf, cx: targetW, cy: targetH, caption }
    images.push(img)
    return { img, docPrId }
  }

  const registerPngDataUrl = (
    urlOrDataUrl: string,
    widthRatio = 0.78,
    caption?: string,
    align: 'left' | 'center' | 'right' = 'left'
  ): string | null => {
    const reg = registerEmbeddedImage(urlOrDataUrl, widthRatio, caption)
    if (!reg) return null
    return buildImageParagraphXml(reg.img, reg.docPrId, align)
  }

  const registerFormulaInlineRun = (dataUrl: string): string | null => {
    const m = dataUrl.match(/^data:image\/png;base64,(.+)$/)
    if (!m) return null
    const buf = Buffer.from(m[1], 'base64')
    const { width, height } = readPngDimensions(buf)
    const targetH = Math.max(140000, Math.min(340000, Math.round((height / 3) * 9525)))
    const targetW = Math.max(
      140000,
      Math.min(4800000, Math.round((targetH * width) / Math.max(1, height)))
    )
    const rId = `rIdImg${nextImgIdx}`
    const fileName = `image${nextImgIdx}.png`
    const docPrId = nextImgIdx + 10
    nextImgIdx++
    images.push({ rId, fileName, data: buf, cx: targetW, cy: targetH })
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="${targetW}" cy="${targetH}"/><wp:docPr id="${docPrId}" name="${fileName}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${docPrId}" name="${fileName}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${targetW}" cy="${targetH}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
  }

  const formulaMap = new Map<string, string>()
  let formulaCounter = 0

  const renderInlineHtmlToRuns = (inlineHtml: string, baseStyle: InlineRunStyle): string => {
    const stack: InlineRunStyle[] = [{ ...baseStyle }]
    const runs: string[] = []
    const tokenRe = /(<\/?[a-zA-Z0-9]+(?:\s[^>]*)?>)|([^<]+)/g
    let m: RegExpExecArray | null

    const emitText = (rawText: string, style: InlineRunStyle) => {
      const text = decodeHtmlEntities(rawText)
      if (!text) return
      const parts = text.split(/(@@FORMULA_\d+@@)/g).filter((p) => p.length > 0)
      for (const part of parts) {
        if (formulaMap.has(part)) {
          const runXml = registerFormulaInlineRun(formulaMap.get(part)!)
          if (runXml) runs.push(runXml)
          continue
        }
        const mappedFont = style.code
          ? { eastAsia: 'Microsoft JhengHei', ascii: 'Consolas' }
          : mapCssFontToWordFonts(style.fontFamily)
        const fontXml = `<w:rFonts w:eastAsia="${mappedFont.eastAsia}" w:ascii="${mappedFont.ascii}" w:hAnsi="${mappedFont.ascii}"/>`
        const rPr = [
          fontXml,
          style.bold ? '<w:b/>' : '',
          style.italic ? '<w:i/>' : '',
          style.underline ? '<w:u w:val="single"/>' : '',
          style.strike ? '<w:strike/>' : '',
          style.vertAlign ? `<w:vertAlign w:val="${style.vertAlign}"/>` : '',
          `<w:color w:val="${style.color}"/>`,
          style.bgHex ? `<w:shd w:val="clear" w:color="auto" w:fill="${style.bgHex}"/>` : '',
          `<w:sz w:val="${style.sz}"/><w:szCs w:val="${style.sz}"/>`
        ].join('')
        runs.push(
          `<w:r><w:rPr>${rPr}</w:rPr><w:t xml:space="preserve">${escapeXml(part)}</w:t></w:r>`
        )
      }
    }

    while ((m = tokenRe.exec(inlineHtml)) !== null) {
      const tag = m[1]
      const text = m[2]
      if (text !== undefined) {
        emitText(text, stack[stack.length - 1])
        continue
      }
      if (!tag) continue
      const isClose = tag.startsWith('</')
      const nameMatch = tag.match(/^<\/?([a-zA-Z0-9]+)/)
      const tagName = (nameMatch?.[1] || '').toLowerCase()
      if (tagName === 'br' || tagName === 'img' || tagName === 'input' || tag.endsWith('/>')) {
        if (tagName === 'br') runs.push('<w:r><w:br/></w:r>')
        continue
      }
      if (isClose) {
        if (stack.length > 1) stack.pop()
        continue
      }
      const cur = stack[stack.length - 1]
      const next: InlineRunStyle = { ...cur }
      if (tagName === 'strong' || tagName === 'b') next.bold = true
      if (tagName === 'em' || tagName === 'i') next.italic = true
      if (tagName === 'u') next.underline = true
      if (tagName === 's' || tagName === 'del' || tagName === 'strike') next.strike = true
      if (tagName === 'sub') next.vertAlign = 'subscript'
      if (tagName === 'sup' && !/gn-page-sup/i.test(tag)) next.vertAlign = 'superscript'
      if (tagName === 'code') {
        next.code = true
        next.bgHex = 'F1F5F9'
      }
      if (tagName === 'mark') {
        const bgMatch = tag.match(/background(?:-color)?\s*:\s*(#[0-9a-f]{3,6}|rgb\([^)]+\))/i)
        const dataColor = tag.match(/data-color=["']([^"']+)["']/i)
        next.bgHex =
          (bgMatch && cssColorToHex6(bgMatch[1])) ||
          (dataColor && cssColorToHex6(dataColor[1])) ||
          'FEF08A'
      }
      if (/class="[^"]*gn-global-link[^"]*"/i.test(tag)) {
        next.color = '1D4ED8'
        next.bgHex = 'EFF6FF'
      } else if (/class="[^"]*gn-note-link[^"]*"/i.test(tag)) {
        next.color = '6D28D9'
        next.bgHex = 'F5F3FF'
      }
      const colorStyle = tag.match(/(?:^|[;\s"])color\s*:\s*(#[0-9a-f]{3,6}|rgb\([^)]+\))/i)
      const fontColor = tag.match(/<font[^>]*color=["']([^"']+)["']/i)
      const parsedColor =
        (colorStyle && cssColorToHex6(colorStyle[1])) ||
        (fontColor && cssColorToHex6(fontColor[1]))
      if (parsedColor) next.color = parsedColor
      const bgStyle = tag.match(/background(?:-color)?\s*:\s*(#[0-9a-f]{3,6}|rgb\([^)]+\))/i)
      if (bgStyle) {
        const parsedBg = cssColorToHex6(bgStyle[1])
        if (parsedBg) next.bgHex = parsedBg
      }
      const sizeStyle = tag.match(/font-size\s*:\s*(\d+(?:\.\d+)?)(pt|px)/i)
      if (sizeStyle) {
        const val = parseFloat(sizeStyle[1])
        const unit = sizeStyle[2].toLowerCase()
        const halfPts = unit === 'pt' ? Math.round(val * 2) : Math.round(val * 1.5)
        if (halfPts >= 8 && halfPts <= 160) {
          next.sz = halfPts
        }
      }
      const familyStyle = tag.match(/font-family\s*:\s*([^;"]+)/i)
      if (familyStyle) {
        next.fontFamily = decodeHtmlEntities(familyStyle[1]).trim()
      }
      stack.push(next)
    }

    return runs.join('')
  }

  // Document title paragraph
  const cleanTitle = title.replace(/\.pdf$/i, '') || 'Knote 筆記'
  bodyBlocks.push(
    `<w:p><w:pPr><w:spacing w:after="200"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="1B2E4B"/><w:sz w:val="36"/><w:rFonts w:eastAsia="Microsoft JhengHei" w:ascii="Calibri" w:hAnsi="Calibri"/></w:rPr><w:t xml:space="preserve">${escapeXml(cleanTitle)}</w:t></w:r></w:p>`
  )

  // 1. Replace hard A4 page breaks with a dedicated token
  let html = (globalDocHtml || '').replace(
    /<div[^>]*class="[^"]*gn-page-break[^"]*"[^>]*>[\s\S]*?<\/div>/gi,
    '\n@@PAGE_BREAK@@\n'
  )

  // 2. Replace inline & square-wrapped <figure> snippets with placeholder tokens
  const snipMap = new Map<
    string,
    {
      dataUrl: string
      widthRatio: number
      wrapMode: 'top-bottom' | 'wrap-left' | 'wrap-right'
      align: 'left' | 'center' | 'right'
      caption?: string
    }
  >()
  let snipCounter = 0
  html = html.replace(
    /<figure[^>]*class="[^"]*gn-snip-card[^"]*"[^>]*>[\s\S]*?<\/figure>/gi,
    (match) => {
      const srcMatch = match.match(/src="((?:data:image\/[^"]+|ln-asset:\/\/[^"]+))"/i)
      if (!srcMatch) return ''
      const dataWMatch = match.match(/data-width-pct="(\d+(?:\.\d+)?)"/i)
      const widthMatch = match.match(/width\s*:\s*(\d+(?:\.\d+)?)%/i)
      const wrapMatch = match.match(/data-wrap-mode="(top-bottom|wrap-left|wrap-right)"/i)
      const alignMatch = match.match(/data-align="(left|center|right)"/i)
      const pageMatch = match.match(/data-page="(\d+)"/i)
      const capMatch = match.match(/<figcaption[^>]*>([\s\S]*?)<\/figcaption>/i)
      const capText = capMatch
        ? decodeHtmlEntities(capMatch[1].replace(/<[^>]+>/g, '')).trim()
        : pageMatch
          ? `摘錄自第 ${pageMatch[1]} 頁`
          : undefined
      const rawW = dataWMatch ? Number(dataWMatch[1]) : widthMatch ? Number(widthMatch[1]) : 78
      const wrapMode = (wrapMatch?.[1] as 'top-bottom' | 'wrap-left' | 'wrap-right') || 'top-bottom'
      const align = (alignMatch?.[1] as 'left' | 'center' | 'right') || 'left'
      const token = `@@SNIP_${++snipCounter}@@`
      snipMap.set(token, {
        dataUrl: srcMatch[1],
        widthRatio: rawW / 100,
        wrapMode,
        align,
        caption: capText
      })
      return `\n${token}\n`
    }
  )

  // 3. Replace KaTeX spans with formula tokens (rendered inline as PNG if available)
  html = html.replace(
    /<span[^>]*data-latex="([^"]*)"[^>]*>[\s\S]*?<\/span>/gi,
    (_m, latex: string) => {
      const decoded = decodeHtmlEntities(latex).trim()
      if (formulaImages && formulaImages[decoded]) {
        const token = `@@FORMULA_${++formulaCounter}@@`
        formulaMap.set(token, formulaImages[decoded])
        return token
      }
      return ` ${decoded} `
    }
  )

  // 4. Replace HTML <table> blocks with real Word <w:tbl> tokens!
  const tableMap = new Map<string, string>()
  let tableCounter = 0
  html = html.replace(/<table\b[^>]*>[\s\S]*?<\/table>/gi, (tableHtml) => {
    const rowsXml: string[] = []
    const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi
    let rowMatch: RegExpExecArray | null
    while ((rowMatch = rowRe.exec(tableHtml)) !== null) {
      const cellsXml: string[] = []
      const cellRe = /<(th|td)\b[^>]*>([\s\S]*?)<\/\1>/gi
      let cellMatch: RegExpExecArray | null
      while ((cellMatch = cellRe.exec(rowMatch[1])) !== null) {
        const isHeader = cellMatch[1].toLowerCase() === 'th'
        const cellInner = cellMatch[2].replace(/<\/?p[^>]*>/gi, '')
        const runs = renderInlineHtmlToRuns(cellInner, {
          bold: isHeader,
          italic: false,
          underline: false,
          strike: false,
          code: false,
          color: '1C2430',
          bgHex: null,
          sz: isCheatSheet ? 14 : 20
        })
        const shd = isHeader ? '<w:shd w:val="clear" w:color="auto" w:fill="F1F5F9"/>' : ''
        const tcMar = isCheatSheet
          ? '<w:tcMar><w:top w:w="40" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/><w:left w:w="60" w:type="dxa"/><w:right w:w="60" w:type="dxa"/></w:tcMar>'
          : '<w:tcMar><w:top w:w="90" w:type="dxa"/><w:bottom w:w="90" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tcMar>'
        cellsXml.push(
          `<w:tc><w:tcPr>${shd}${tcMar}</w:tcPr><w:p><w:pPr><w:spacing w:after="20"/></w:pPr>${runs || '<w:r><w:t xml:space="preserve"> </w:t></w:r>'}</w:p></w:tc>`
        )
      }
      if (cellsXml.length > 0) {
        rowsXml.push(`<w:tr>${cellsXml.join('')}</w:tr>`)
      }
    }
    if (rowsXml.length === 0) return ''
    const tblXml = `<w:tbl><w:tblPr><w:tblW w:w="9026" w:type="dxa"/><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/></w:tblBorders></w:tblPr>${rowsXml.join('')}</w:tbl>`
    const token = `@@TABLE_${++tableCounter}@@`
    tableMap.set(token, tblXml)
    return `\n${token}\n`
  })

  // 5. Convert TipTap task items (<li data-checked="true|false">) cleanly before splitting lines
  html = html.replace(/<li[^>]*data-checked="true"[^>]*>/gi, '<li>☑ ')
  html = html.replace(/<li[^>]*data-checked="false"[^>]*>/gi, '<li>☐ ')
  html = html.replace(/<label[^>]*>[\s\S]*?<\/label>/gi, '')

  // Normalize block boundaries into lines
  const normalized = html
    .replace(/<\/(p|div|li|h1|h2|h3|blockquote)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')

  const lines = normalized.split('\n')
  let pendingWrapAnchorRuns: string[] = []
  let relHeightSeq = 251658240

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (!trimmed) continue

    if (trimmed === '@@PAGE_BREAK@@') {
      if (pendingWrapAnchorRuns.length > 0) {
        bodyBlocks.push(`<w:p>${pendingWrapAnchorRuns.join('')}</w:p>`)
        pendingWrapAnchorRuns = []
      }
      bodyBlocks.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>')
      continue
    }

    if (snipMap.has(trimmed)) {
      const snip = snipMap.get(trimmed)!
      if (snip.wrapMode === 'wrap-left' || snip.wrapMode === 'wrap-right') {
        const reg = registerEmbeddedImage(snip.dataUrl, Math.min(0.65, snip.widthRatio), snip.caption)
        if (reg) {
          pendingWrapAnchorRuns.push(
            buildAnchoredImageRunXml(reg.img, reg.docPrId, {
              kind: snip.wrapMode,
              relativeHeight: ++relHeightSeq
            })
          )
        }
      } else {
        const imgXml = registerPngDataUrl(snip.dataUrl, snip.widthRatio, snip.caption, snip.align)
        if (imgXml) bodyBlocks.push(imgXml)
      }
      continue
    }

    if (tableMap.has(trimmed)) {
      if (pendingWrapAnchorRuns.length > 0) {
        bodyBlocks.push(`<w:p>${pendingWrapAnchorRuns.join('')}</w:p>`)
        pendingWrapAnchorRuns = []
      }
      bodyBlocks.push(tableMap.get(trimmed)!)
      continue
    }

    const isH1 = /<h1\b/i.test(rawLine)
    const isH2 = /<h2\b/i.test(rawLine)
    const isH3 = /<h3\b/i.test(rawLine)
    const isQuote = /<blockquote\b/i.test(rawLine)
    const alignMatch = rawLine.match(/text-align\s*:\s*(left|center|right|justify)/i)
    const alignVal = alignMatch?.[1]?.toLowerCase()
    const jcXml =
      alignVal === 'center'
        ? '<w:jc w:val="center"/>'
        : alignVal === 'right'
          ? '<w:jc w:val="right"/>'
          : alignVal === 'justify'
            ? '<w:jc w:val="both"/>'
            : ''
    const lhMatch = rawLine.match(/line-height\s*:\s*(\d+(?:\.\d+)?)/i)
    const parsedLh = lhMatch ? parseFloat(lhMatch[1]) : NaN
    const customLineDxa =
      Number.isFinite(parsedLh) && parsedLh >= 0.8 && parsedLh <= 3.5
        ? Math.round(parsedLh * 240)
        : null
    const indentAttrMatch = rawLine.match(/data-indent=["'](\d+)["']/i)
    const indentMarginMatch = rawLine.match(/margin-left\s*:\s*(\d+(?:\.\d+)?)px/i)
    const indentLevel = indentAttrMatch
      ? Math.min(8, parseInt(indentAttrMatch[1], 10))
      : indentMarginMatch
        ? Math.min(8, Math.round(parseFloat(indentMarginMatch[1]) / 24))
        : 0

    const cleanedInner = rawLine
      .replace(/<\/?(?:p|div|h1|h2|h3|ul|ol|li|blockquote)\b[^>]*>/gi, '')
      .trim()
    if (!cleanedInner) continue

    const sz = isCheatSheet
      ? isH1
        ? 20
        : isH2
          ? 17
          : isH3
            ? 15
            : 15
      : isH1
        ? 36
        : isH2
          ? 28
          : isH3
            ? 24
            : 22
    const runsXml = renderInlineHtmlToRuns(cleanedInner, {
      bold: isH1 || isH2 || isH3,
      italic: isQuote,
      underline: false,
      strike: false,
      code: false,
      color: isQuote ? '475569' : '1C2430',
      bgHex: null,
      sz
    })
    if (!runsXml) continue

    const spacing = isCheatSheet
      ? isH1
        ? `<w:spacing w:before="80" w:after="40" w:line="${customLineDxa ?? 240}" w:lineRule="auto"/>`
        : isH2
          ? `<w:spacing w:before="70" w:after="30" w:line="${customLineDxa ?? 240}" w:lineRule="auto"/>`
          : `<w:spacing w:after="36" w:line="${customLineDxa ?? 230}" w:lineRule="auto"/>`
      : isH1
        ? `<w:spacing w:before="200" w:after="80" w:line="${customLineDxa ?? 276}" w:lineRule="auto"/>`
        : isH2
          ? `<w:spacing w:before="160" w:after="60" w:line="${customLineDxa ?? 276}" w:lineRule="auto"/>`
          : `<w:spacing w:after="100" w:line="${customLineDxa ?? 276}" w:lineRule="auto"/>`
    const quotePr = isQuote
      ? '<w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="3B82F6"/></w:pBdr><w:ind w:left="360"/>'
      : indentLevel > 0
        ? `<w:ind w:left="${indentLevel * 360}"/>`
        : ''

    const prefixAnchors = pendingWrapAnchorRuns.length > 0 ? pendingWrapAnchorRuns.join('') : ''
    pendingWrapAnchorRuns = []
    bodyBlocks.push(`<w:p><w:pPr>${jcXml}${spacing}${quotePr}</w:pPr>${prefixAnchors}${runsXml}</w:p>`)
  }

  if (pendingWrapAnchorRuns.length > 0) {
    bodyBlocks.push(`<w:p>${pendingWrapAnchorRuns.join('')}</w:p>`)
    pendingWrapAnchorRuns = []
  }

  // Export free-floating images using REAL Microsoft Word <wp:anchor behindDoc="0|1"><wp:wrapNone/>
  // at exact EMU coordinates (instead of dumping them sequentially at the bottom!)
  const floatingAnchorRuns: string[] = []
  for (const fImg of globalImages) {
    const reg = registerEmbeddedImage(
      fImg.dataUrl,
      fImg.widthRatio,
      `摘錄自第 ${fImg.sourcePage} 頁`
    )
    if (!reg) continue
    const xEmu = Math.round(Math.max(0, Math.min(0.85, fImg.xRatio)) * printableWidthEmu)
    const yEmu = Math.round(Math.max(0.03, Math.min(0.88, fImg.yRatio)) * pageHeightEmu)
    floatingAnchorRuns.push(
      buildAnchoredImageRunXml(reg.img, reg.docPrId, {
        kind: fImg.zLayer === 'back' ? 'float-back' : 'float-front',
        xEmu,
        yEmu,
        relativeHeight: ++relHeightSeq
      })
    )
  }
  if (floatingAnchorRuns.length > 0) {
    // Attach floating anchors to the first paragraph (title) so Word keeps them anchored cleanly on Page 1 at exact (x, y)
    const anchorXml = floatingAnchorRuns.join('')
    if (bodyBlocks.length > 0 && bodyBlocks[0].endsWith('</w:p>')) {
      bodyBlocks[0] = bodyBlocks[0].replace(/<\/w:p>$/, `${anchorXml}</w:p>`)
    } else {
      bodyBlocks.unshift(`<w:p>${anchorXml}</w:p>`)
    }
  }

  const sectPrXml = isCheatSheet
    ? `<w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="360" w:right="360" w:bottom="360" w:left="360" w:header="240" w:footer="240" w:gutter="0"/>
      ${csCols > 1 ? `<w:cols w:num="${csCols}" w:space="220" w:sep="1"/>` : ''}
    </w:sectPr>`
    : isWide
      ? `<w:sectPr>
      <w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/>
      <w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720" w:header="480" w:footer="480" w:gutter="0"/>
    </w:sectPr>`
      : isNarrow
        ? `<w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720" w:header="480" w:footer="480" w:gutter="0"/>
    </w:sectPr>`
        : `<w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>
    </w:sectPr>`

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>
    ${bodyBlocks.join('\n    ')}
    ${sectPrXml}
  </w:body>
</w:document>`

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`

  const imgRels = images
    .map(
      (img) =>
        `  <Relationship Id="${img.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${img.fileName}"/>`
    )
    .join('\n')

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${imgRels}
</Relationships>`

  const zipEntries: ZipEntry[] = [
    { name: '[Content_Types].xml', data: Buffer.from(contentTypesXml, 'utf-8') },
    { name: '_rels/.rels', data: Buffer.from(rootRelsXml, 'utf-8') },
    { name: 'word/document.xml', data: Buffer.from(documentXml, 'utf-8') },
    { name: 'word/_rels/document.xml.rels', data: Buffer.from(docRelsXml, 'utf-8') },
    ...images.map((img) => ({ name: `word/media/${img.fileName}`, data: img.data }))
  ]

  return new Uint8Array(buildZipBuffer(zipEntries))
}
