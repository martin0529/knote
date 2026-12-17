import katex from 'katex'

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
}

export function extractLatexFormulas(sources: string[]): string[] {
  const found = new Set<string>()

  for (const src of sources) {
    if (!src) continue

    // 1. MarginDocEditor / GlobalNote inline KaTeX spans: data-latex="..."
    const dataLatexRe = /data-latex="([^"]+)"/gi
    let m: RegExpExecArray | null
    while ((m = dataLatexRe.exec(src)) !== null) {
      const latex = decodeEntities(m[1]).trim()
      if (latex) found.add(latex)
    }

    // 2. Markdown display/inline math in free NoteCards: $$...$$ and $...$
    const blockMathRe = /\$\$([\s\S]+?)\$\$/g
    while ((m = blockMathRe.exec(src)) !== null) {
      const latex = m[1].trim()
      if (latex) found.add(latex)
    }

    const inlineMathRe = /(^|[^\\$])\$([^$\n]+?)\$/g
    while ((m = inlineMathRe.exec(src)) !== null) {
      const latex = m[2].trim()
      if (latex) found.add(latex)
    }
  }

  return Array.from(found)
}

async function renderSingleLatexToPng(latex: string): Promise<string | null> {
  try {
    const mathmlHtml = katex.renderToString(latex, {
      output: 'mathml',
      throwOnError: false,
      displayMode: false
    })

    // Extract pure <math ...>...</math>
    const mathMatch = mathmlHtml.match(/<math[\s\S]*?<\/math>/i)
    if (!mathMatch) return null
    const mathXml = mathMatch[0].replace(/&nbsp;/g, '&#160;')

    // Measure exact rendered size using an invisible offscreen element
    const probe = document.createElement('div')
    probe.style.position = 'fixed'
    probe.style.left = '-9999px'
    probe.style.top = '-9999px'
    probe.style.visibility = 'hidden'
    probe.style.fontFamily = '"Cambria Math", "STIX Two Math", "Times New Roman", serif'
    probe.style.fontSize = '18px'
    probe.style.lineHeight = '1.25'
    probe.style.color = '#111827'
    probe.style.padding = '2px 5px'
    probe.style.display = 'inline-block'
    probe.innerHTML = mathXml
    document.body.appendChild(probe)

    const rect = probe.getBoundingClientRect()
    document.body.removeChild(probe)

    const width = Math.max(20, Math.ceil(rect.width) + 6)
    const height = Math.max(20, Math.ceil(rect.height) + 4)
    const scale = 3

    const svgStr = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <foreignObject width="100%" height="100%">
    <div xmlns="http://www.w3.org/1999/xhtml" style="font-family: 'Cambria Math', 'Times New Roman', serif; font-size: 18px; line-height: 1.25; color: #111827; padding: 2px 5px; display: inline-block; white-space: nowrap;">
      ${mathXml}
    </div>
  </foreignObject>
</svg>`

    const imgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgStr)}`

    const pngUrl = await new Promise<string | null>((resolve) => {
      const img = new Image()
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas')
          canvas.width = width * scale
          canvas.height = height * scale
          const ctx = canvas.getContext('2d')
          if (!ctx) {
            resolve(null)
            return
          }
          ctx.scale(scale, scale)
          ctx.drawImage(img, 0, 0, width, height)
          resolve(canvas.toDataURL('image/png'))
        } catch {
          resolve(null)
        }
      }
      img.onerror = () => resolve(null)
      img.src = imgUrl
    })

    return pngUrl
  } catch {
    return null
  }
}

export async function renderFormulasToPngMap(sources: string[]): Promise<Record<string, string>> {
  const formulas = extractLatexFormulas(sources)
  const map: Record<string, string> = {}
  if (formulas.length === 0) return map

  await Promise.all(
    formulas.slice(0, 60).map(async (latex) => {
      const png = await renderSingleLatexToPng(latex)
      if (png) {
        map[latex] = png
      }
    })
  )
  return map
}
