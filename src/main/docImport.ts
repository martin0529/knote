import fs from 'fs'
import path from 'path'
import zlib from 'zlib'

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => {
      const cp = parseInt(hex, 16)
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : ''
    })
    .replace(/&#([0-9]+);/g, (_m, dec: string) => {
      const cp = parseInt(dec, 10)
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : ''
    })
    .replace(/&amp;/g, '&')
}

/**
 * Lightweight zero-dependency ZIP reader for .docx packages.
 * Supports Stored (method 0) and Deflate (method 8) entries.
 */
function readZipEntries(buf: Buffer): Map<string, Buffer> {
  const entries = new Map<string, Buffer>()
  // Locate End of Central Directory (EOCD) signature 0x06054b50 from end of buffer
  const minPos = Math.max(0, buf.length - 65557)
  let eocdOffset = -1
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i
      break
    }
  }
  if (eocdOffset < 0) {
    throw new Error('無效的 .docx 檔案格式（找不到 ZIP 目錄表）')
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10)
  const centralDirOffset = buf.readUInt32LE(eocdOffset + 16)

  let pos = centralDirOffset
  for (let i = 0; i < totalEntries && pos + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break
    const method = buf.readUInt16LE(pos + 10)
    const compSize = buf.readUInt32LE(pos + 20)
    const nameLen = buf.readUInt16LE(pos + 28)
    const extraLen = buf.readUInt16LE(pos + 30)
    const commentLen = buf.readUInt16LE(pos + 32)
    const localHeaderOffset = buf.readUInt32LE(pos + 42)
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf-8')
    pos += 46 + nameLen + extraLen + commentLen

    if (name.endsWith('/')) continue
    if (localHeaderOffset + 30 > buf.length) continue
    if (buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) continue

    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26)
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28)
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen
    const compData = buf.subarray(dataStart, dataStart + compSize)

    if (method === 0) {
      entries.set(name, Buffer.from(compData))
    } else if (method === 8) {
      try {
        entries.set(name, zlib.inflateRawSync(compData))
      } catch {
        // skip corrupted entry
      }
    }
  }

  return entries
}

function parseImageRelationships(relsXml: string): Map<string, string> {
  const map = new Map<string, string>()
  const tagRe = /<Relationship\b([^>]+)\/?>/g
  let m: RegExpExecArray | null
  while ((m = tagRe.exec(relsXml)) !== null) {
    const attrs = m[1]
    const idMatch = attrs.match(/\bId="([^"]+)"/)
    const targetMatch = attrs.match(/\bTarget="([^"]+)"/)
    const typeMatch = attrs.match(/\bType="([^"]+)"/)
    if (idMatch && targetMatch && (!typeMatch || typeMatch[1].includes('/image'))) {
      let target = targetMatch[1].replace(/^\/+/, '')
      if (!target.startsWith('word/')) {
        target = target.startsWith('../') ? target.replace(/^\.\.\//, '') : `word/${target}`
      }
      map.set(idMatch[1], target)
    }
  }
  return map
}

function mimeFromMediaPath(mediaPath: string): string | null {
  const ext = path.extname(mediaPath).toLowerCase()
  if (ext === '.png') return 'image/png'
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg'
  if (ext === '.webp') return 'image/webp'
  if (ext === '.gif') return 'image/gif'
  return null
}

function renderDocxParagraph(
  pXml: string,
  entries: Map<string, Buffer>,
  rels: Map<string, string>,
  externalizeDataUrl?: (dataUrl: string) => string
): { html: string; isListItem: boolean } {
  const pPrMatch = pXml.match(/<w:pPr\b[^>]*>([\s\S]*?)<\/w:pPr>/)
  const pPr = pPrMatch ? pPrMatch[1] : ''

  let headingLevel = 0
  const styleMatch = pPr.match(/<w:pStyle\b[^>]*w:val="([^"]+)"/)
  if (styleMatch) {
    const sv = styleMatch[1]
    const hm = sv.match(/^(?:Heading|標題|标题|Title)(\d)?$/i)
    if (hm) {
      headingLevel = hm[1] ? Math.min(3, Math.max(1, parseInt(hm[1], 10))) : 1
    }
  }
  if (!headingLevel) {
    const outMatch = pPr.match(/<w:outlineLvl\b[^>]*w:val="(\d+)"/)
    if (outMatch) {
      const lvl = parseInt(outMatch[1], 10)
      if (lvl >= 0 && lvl <= 2) headingLevel = lvl + 1
    }
  }

  const isListItem = !headingLevel && /<w:numPr\b/.test(pPr)

  // Extract inline runs & images in order
  let inner = ''
  const runRe = /<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g
  let rm: RegExpExecArray | null
  while ((rm = runRe.exec(pXml)) !== null) {
    const rBody = rm[1]
    const rPrMatch = rBody.match(/<w:rPr\b[^>]*>([\s\S]*?)<\/w:rPr>/)
    const rPr = rPrMatch ? rPrMatch[1] : ''

    const bold = /<w:b(?:\s+w:val="(?:1|true|on)")?\s*\/>/i.test(rPr) && !/<w:b\s+w:val="(?:0|false|off)"/i.test(rPr)
    const italic = /<w:i(?:\s+w:val="(?:1|true|on)")?\s*\/>/i.test(rPr) && !/<w:i\s+w:val="(?:0|false|off)"/i.test(rPr)
    const underline = /<w:u\b[^>]*w:val="(?!none)[^"]+"/i.test(rPr)
    const strike = /<w:strike(?:\s+w:val="(?:1|true|on)")?\s*\/>/i.test(rPr)
    const colorMatch = rPr.match(/<w:color\b[^>]*w:val="([0-9a-fA-F]{6})"/)
    const textColor =
      colorMatch && colorMatch[1].toLowerCase() !== '000000' && colorMatch[1].toLowerCase() !== 'auto'
        ? `#${colorMatch[1]}`
        : null

    // Check embedded images inside this run
    const blipRe = /r:embed="([^"]+)"/g
    let bm: RegExpExecArray | null
    while ((bm = blipRe.exec(rBody)) !== null) {
      const target = rels.get(bm[1])
      if (target) {
        const imgBuf = entries.get(target)
        const mime = mimeFromMediaPath(target)
        if (imgBuf && mime) {
          const rawDataUrl = `data:${mime};base64,${imgBuf.toString('base64')}`
          const finalSrc = externalizeDataUrl ? externalizeDataUrl(rawDataUrl) : rawDataUrl
          inner += `<img src="${finalSrc}" alt="" />`
        }
      }
    }

    // Extract text nodes, line breaks, and tabs in order
    let runText = ''
    const tokenRe = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:br\b[^>]*\/>|<w:tab\b[^>]*\/>/g
    let tm: RegExpExecArray | null
    while ((tm = tokenRe.exec(rBody)) !== null) {
      if (tm[0].startsWith('<w:br')) {
        runText += '<br />'
      } else if (tm[0].startsWith('<w:tab')) {
        runText += '&nbsp;&nbsp;&nbsp;&nbsp;'
      } else if (tm[1] !== undefined) {
        runText += escapeHtml(decodeXmlEntities(tm[1]))
      }
    }

    if (runText) {
      let chunk = runText
      if (textColor) chunk = `<span style="color: ${textColor}">${chunk}</span>`
      if (strike) chunk = `<s>${chunk}</s>`
      if (underline) chunk = `<u>${chunk}</u>`
      if (italic) chunk = `<em>${chunk}</em>`
      if (bold) chunk = `<strong>${chunk}</strong>`
      inner += chunk
    }
  }

  if (!inner.trim()) {
    return { html: '', isListItem: false }
  }

  if (headingLevel > 0) {
    return { html: `<h${headingLevel}>${inner}</h${headingLevel}>`, isListItem: false }
  }
  if (isListItem) {
    return { html: `<li><p>${inner}</p></li>`, isListItem: true }
  }
  return { html: `<p>${inner}</p>`, isListItem: false }
}

function renderDocxTable(
  tblXml: string,
  entries: Map<string, Buffer>,
  rels: Map<string, string>,
  externalizeDataUrl?: (dataUrl: string) => string
): string {
  const rows: string[] = []
  const trRe = /<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g
  let trm: RegExpExecArray | null
  let rowIdx = 0
  while ((trm = trRe.exec(tblXml)) !== null) {
    const cells: string[] = []
    const tcRe = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g
    let tcm: RegExpExecArray | null
    while ((tcm = tcRe.exec(trm[1])) !== null) {
      const cellParts: string[] = []
      const pRe = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g
      let pm: RegExpExecArray | null
      while ((pm = pRe.exec(tcm[1])) !== null) {
        const rendered = renderDocxParagraph(pm[1], entries, rels, externalizeDataUrl)
        if (rendered.html) {
          cellParts.push(
            rendered.isListItem ? `<ul>${rendered.html}</ul>` : rendered.html
          )
        }
      }
      const tag = rowIdx === 0 ? 'th' : 'td'
      cells.push(`<${tag}>${cellParts.join('') || '<p></p>'}</${tag}>`)
    }
    if (cells.length > 0) {
      rows.push(`<tr>${cells.join('')}</tr>`)
      rowIdx++
    }
  }
  return rows.length > 0 ? `<table><tbody>${rows.join('')}</tbody></table>` : ''
}

export function convertDocxBufferToHtml(
  buffer: Buffer,
  externalizeDataUrl?: (dataUrl: string) => string
): string {
  const entries = readZipEntries(buffer)
  const docBuf = entries.get('word/document.xml')
  if (!docBuf) {
    throw new Error('找不到 word/document.xml，無法解析此 Word 文件')
  }
  const docXml = docBuf.toString('utf-8')
  const relsBuf = entries.get('word/_rels/document.xml.rels')
  const rels = relsBuf ? parseImageRelationships(relsBuf.toString('utf-8')) : new Map<string, string>()

  const bodyMatch = docXml.match(/<w:body\b[^>]*>([\s\S]*?)<\/w:body>/)
  const bodyXml = bodyMatch ? bodyMatch[1] : docXml

  // Walk top-level <w:p> and <w:tbl> blocks in document order
  const blocks: string[] = []
  let openList = false
  const flushList = () => {
    if (openList) {
      blocks.push('</ul>')
      openList = false
    }
  }

  let idx = 0
  while (idx < bodyXml.length) {
    const nextP = bodyXml.indexOf('<w:p', idx)
    const nextTbl = bodyXml.indexOf('<w:tbl', idx)
    if (nextP < 0 && nextTbl < 0) break

    const pickTbl = nextTbl >= 0 && (nextP < 0 || nextTbl < nextP)
    if (pickTbl) {
      // Find matching </w:tbl> respecting nested tables
      const start = nextTbl
      let depth = 0
      let scan = start
      let end = -1
      const tagRe = /<(\/?)w:tbl\b[^>]*>/g
      tagRe.lastIndex = start
      let m: RegExpExecArray | null
      while ((m = tagRe.exec(bodyXml)) !== null) {
        if (m[1] === '/') {
          depth--
          if (depth === 0) {
            end = m.index + m[0].length
            break
          }
        } else if (!m[0].endsWith('/>')) {
          depth++
        }
        scan = tagRe.lastIndex
      }
      if (end < 0) {
        idx = scan + 1
        continue
      }
      flushList()
      const tblHtml = renderDocxTable(bodyXml.slice(start, end), entries, rels, externalizeDataUrl)
      if (tblHtml) blocks.push(tblHtml)
      idx = end
    } else {
      // Ensure <w:p> or <w:p ...>, not <w:pPr> / <w:pBdr>
      const chAfter = bodyXml[nextP + 4]
      if (chAfter !== '>' && chAfter !== ' ' && chAfter !== '/') {
        idx = nextP + 4
        continue
      }
      const closeSelf = bodyXml.indexOf('/>', nextP)
      const openEnd = bodyXml.indexOf('>', nextP)
      if (openEnd < 0) break
      if (closeSelf === openEnd - 1) {
        idx = openEnd + 1
        continue
      }
      const closeTag = bodyXml.indexOf('</w:p>', openEnd)
      if (closeTag < 0) break
      const pXml = bodyXml.slice(nextP, closeTag + 6)
      const rendered = renderDocxParagraph(pXml, entries, rels, externalizeDataUrl)
      if (rendered.html) {
        if (rendered.isListItem) {
          if (!openList) {
            blocks.push('<ul>')
            openList = true
          }
          blocks.push(rendered.html)
        } else {
          flushList()
          blocks.push(rendered.html)
        }
      }
      idx = closeTag + 6
    }
  }
  flushList()

  return blocks.join('') || '<p></p>'
}

function formatMarkdownInline(raw: string): string {
  let s = escapeHtml(raw)
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>')
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>')
  s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>')
  s = s.replace(/~~([^~]+)~~/g, '<s>$1</s>')
  return s
}

export function convertMarkdownToHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const out: string[] = []
  let inUl = false
  let inOl = false
  let inCode = false
  let codeLines: string[] = []

  const closeLists = () => {
    if (inUl) {
      out.push('</ul>')
      inUl = false
    }
    if (inOl) {
      out.push('</ol>')
      inOl = false
    }
  }

  for (const line of lines) {
    if (line.trim().startsWith('```')) {
      if (inCode) {
        out.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`)
        codeLines = []
        inCode = false
      } else {
        closeLists()
        inCode = true
      }
      continue
    }
    if (inCode) {
      codeLines.push(line)
      continue
    }

    const trimmed = line.trim()
    if (!trimmed) {
      closeLists()
      continue
    }

    const hMatch = trimmed.match(/^(#{1,3})\s+(.+)$/)
    if (hMatch) {
      closeLists()
      const lvl = hMatch[1].length
      out.push(`<h${lvl}>${formatMarkdownInline(hMatch[2])}</h${lvl}>`)
      continue
    }

    if (/^[-*_]{3,}$/.test(trimmed)) {
      closeLists()
      out.push('<hr />')
      continue
    }

    const bqMatch = trimmed.match(/^>\s?(.*)$/)
    if (bqMatch) {
      closeLists()
      out.push(`<blockquote><p>${formatMarkdownInline(bqMatch[1])}</p></blockquote>`)
      continue
    }

    const ulMatch = trimmed.match(/^[-*+]\s+(.+)$/)
    if (ulMatch) {
      if (inOl) {
        out.push('</ol>')
        inOl = false
      }
      if (!inUl) {
        out.push('<ul>')
        inUl = true
      }
      out.push(`<li><p>${formatMarkdownInline(ulMatch[1])}</p></li>`)
      continue
    }

    const olMatch = trimmed.match(/^\d+\.\s+(.+)$/)
    if (olMatch) {
      if (inUl) {
        out.push('</ul>')
        inUl = false
      }
      if (!inOl) {
        out.push('<ol>')
        inOl = true
      }
      out.push(`<li><p>${formatMarkdownInline(olMatch[1])}</p></li>`)
      continue
    }

    closeLists()
    out.push(`<p>${formatMarkdownInline(trimmed)}</p>`)
  }

  if (inCode && codeLines.length > 0) {
    out.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`)
  }
  closeLists()
  return out.join('') || '<p></p>'
}

export function convertPlainTextToHtml(text: string): string {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const parts = lines
    .map((l) => l.trimEnd())
    .map((l) => (l.trim() ? `<p>${escapeHtml(l)}</p>` : ''))
    .filter(Boolean)
  return parts.join('') || '<p></p>'
}

export function isSupportedImportFile(filePath: string): boolean {
  return /\.(pdf|docx|md|markdown|txt)$/i.test(filePath)
}

export function importTextOrWordFileToHtml(
  filePath: string,
  externalizeDataUrl?: (dataUrl: string) => string
): { title: string; html: string } {
  const ext = path.extname(filePath).toLowerCase()
  const baseTitle = path.basename(filePath, path.extname(filePath)).trim() || '匯入文件'

  if (ext === '.docx') {
    const buf = fs.readFileSync(filePath)
    const html = convertDocxBufferToHtml(buf, externalizeDataUrl)
    return { title: baseTitle, html }
  }
  if (ext === '.md' || ext === '.markdown') {
    const raw = fs.readFileSync(filePath, 'utf-8')
    return { title: baseTitle, html: convertMarkdownToHtml(raw) }
  }
  if (ext === '.txt') {
    const raw = fs.readFileSync(filePath, 'utf-8')
    return { title: baseTitle, html: convertPlainTextToHtml(raw) }
  }
  throw new Error(`不支援的文件格式：${ext}`)
}
