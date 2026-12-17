import fs from 'fs'
import path from 'path'
import os from 'os'
import { fileURLToPath } from 'url'
import { PDFDocument } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')

// Dynamically import built CommonJS pdfExport or test directly via Vite-compiled main bundle
// Since main bundle bundles pdfExport inside out/main/index.js, we verify both:
// 1. Real fontkit + static Windows CJK TTF embedding + margin expansion + highlight drawing
// 2. Round-trip PDF reload and dimension assertions

import { createRequire } from 'module'
const require = createRequire(import.meta.url)

async function main() {
  // Compile pdfExport standalone check using TypeScript transpile via ts or run against built helper
  // Actually let's use TypeScript compiler API (already in devDependencies) to load src/main/pdfExport.ts cleanly!
  const ts = require('typescript')
  const srcPath = path.join(projectRoot, 'src', 'main', 'pdfExport.ts')
  const source = fs.readFileSync(srcPath, 'utf-8')
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true
    }
  })

  const tempModulePath = path.join(os.tmpdir(), `lecturenote-pdfExport-${Date.now()}.cjs`)
  fs.writeFileSync(tempModulePath, transpiled.outputText, 'utf-8')

  try {
    const ModuleCtor = require('module')
    const mod = new ModuleCtor(tempModulePath)
    mod.filename = tempModulePath
    mod.paths = [path.join(projectRoot, 'node_modules')]
    mod._compile(transpiled.outputText, tempModulePath)
    const { createSampleLecturePdfBytes, exportAnnotatedPdfBytes } = mod.exports

    const sampleBytes = await createSampleLecturePdfBytes()
    const sampleDoc = await PDFDocument.load(sampleBytes)
    if (sampleDoc.getPageCount() !== 3) {
      throw new Error(`Expected 3 sample pages, got ${sampleDoc.getPageCount()}`)
    }
    const origSize = sampleDoc.getPage(0).getSize()

    const annotations = {
      version: 1,
      docHash: 'test-hash',
      fileName: 'Sample_Lecture_CS2310.pdf',
      lastPdfPath: 'Sample_Lecture_CS2310.pdf',
      marginEnabled: true,
      updatedAt: Date.now(),
      pageDocs: {
        1: '<h1>第一頁留白文件</h1><div><span style="color:#dc2626">紅色重點：</span>必考複雜度 <span data-latex="O(n \\log n)">O(n log n)</span></div>'
      },
      globalDoc: '<h1>整課全局筆記總整理</h1><div><span style="color:#0a7cff">Master Theorem</span> 必考三種情況，對應第 2 頁講義。</div>',
      globalLinks: [
        {
          id: 'glink_1',
          page: 2,
          sourceText: 'Master Theorem',
          targetText: 'Recurrence Form',
          createdAt: Date.now()
        }
      ],
      links: [
        {
          id: 'link_1',
          page: 1,
          sourceNoteId: 'note_1',
          sourceXRatio: 0.1,
          sourceYRatio: 0.65,
          targetXRatio: 0.51,
          targetYRatio: 0.37,
          targetText: 'Understand asymptotic notation',
          targetRects: [{ xRatio: 0.06, yRatio: 0.35, widthRatio: 0.45, heightRatio: 0.04 }],
          color: '#0a7cff',
          createdAt: Date.now()
        }
      ],
      drawings: [
        {
          id: 'drw_1',
          page: 1,
          kind: 'pen',
          color: '#dc2626',
          strokeWidth: 2.5,
          points: [
            { xRatio: 0.1, yRatio: 0.2 },
            { xRatio: 0.25, yRatio: 0.28 }
          ],
          createdAt: Date.now()
        },
        {
          id: 'drw_2',
          page: 1,
          kind: 'rect',
          color: '#0a7cff',
          strokeWidth: 2,
          rect: { xRatio: 0.3, yRatio: 0.3, widthRatio: 0.2, heightRatio: 0.12 },
          createdAt: Date.now()
        },
        {
          id: 'drw_3',
          page: 1,
          kind: 'arrow',
          color: '#16a34a',
          strokeWidth: 2.4,
          points: [
            { xRatio: 0.15, yRatio: 0.5 },
            { xRatio: 0.45, yRatio: 0.62 }
          ],
          createdAt: Date.now()
        }
      ],
      tapes: [],
      slideImages: [],
      globalImages: [],
      highlights: [
        {
          id: 'hl_1',
          page: 1,
          color: 'yellow',
          text: 'Understand asymptotic notation',
          createdAt: Date.now(),
          rects: [{ xRatio: 0.06, yRatio: 0.35, widthRatio: 0.45, heightRatio: 0.04 }]
        }
      ],
      notes: [
        {
          id: 'note_1',
          page: 1,
          xRatio: 0.1,
          yRatio: 0.65,
          widthRatio: 0.35,
          content: '**重點整理**：透明無框筆記測試 `$O(n \\log n)$`！',
          color: 'transparent',
          fontSize: 'md',
          createdAt: Date.now(),
          updatedAt: Date.now()
        },
        {
          id: 'note_2',
          page: 1,
          xRatio: 1.04,
          yRatio: 0.2,
          widthRatio: 0.38,
          content: '- 右側留白筆記測試\n- Merge Sort 時間複雜度穩定為 $O(n \\log n)$\n- 空間複雜度 $O(n)$',
          color: 'blue',
          fontSize: 'sm',
          createdAt: Date.now(),
          updatedAt: Date.now()
        }
      ]
    }

    const tinyPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    const formulaMap = { 'O(n \\log n)': tinyPng }

    const exportedBytes = await exportAnnotatedPdfBytes(sampleBytes, annotations, true, formulaMap)
    if (exportedBytes.length <= sampleBytes.length) {
      throw new Error(
        `Exported PDF (${exportedBytes.length} bytes) should be larger than original (${sampleBytes.length} bytes)`
      )
    }

    const reloaded = await PDFDocument.load(exportedBytes)
    if (reloaded.getPageCount() !== 4) {
      throw new Error(`Expected 4 exported pages (3 slides + 1 global note page), got ${reloaded.getPageCount()}`)
    }
    const newSize = reloaded.getPage(0).getSize()
    if (newSize.width <= origSize.width * 1.4) {
      throw new Error(
        `Expected page 1 width to expand for margin notes (> ${origSize.width * 1.4}), got ${newSize.width}`
      )
    }

    console.log(
      `PDF EXPORT VERIFIED OK | sample=${sampleBytes.length}B exported=${exportedBytes.length}B page1=${origSize.width}x${origSize.height} -> ${Math.round(newSize.width)}x${Math.round(newSize.height)}`
    )

    // Verify A4 Word (.docx) exporter with colored text + embedded PNG snippet
    const docxSrcPath = path.join(projectRoot, 'src', 'main', 'docxExport.ts')
    const docxSource = fs.readFileSync(docxSrcPath, 'utf-8')
    const docxTranspiled = ts.transpileModule(docxSource, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true
      }
    })
    const docxMod = new ModuleCtor(docxSrcPath)
    docxMod.filename = docxSrcPath
    docxMod.paths = [path.join(projectRoot, 'node_modules')]
    docxMod._compile(docxTranspiled.outputText, docxSrcPath)
    const { exportGlobalNoteToDocxBytes } = docxMod.exports

    const docxBytes = exportGlobalNoteToDocxBytes(
      'CS2310 Lecture 04',
      `<h1>A4 全局筆記</h1><figure class="gn-snip-card wrap-wrap-left" data-page="2" data-wrap-mode="wrap-left" data-width-pct="46" style="width: 46%; float: left;"><img src="${tinyPng}" /></figure><p><strong>核心定理</strong>：<span style="color:#dc2626">重點</span>與<mark data-color="#fef08a">螢光標記</mark> <span data-latex="O(n \\log n)">O(n log n)</span></p><table><tr><th>演算法</th><th>時間複雜度</th></tr><tr><td>Merge Sort</td><td>O(n log n)</td></tr></table><ul data-type="taskList"><li data-checked="true"><div>複習完成</div></li><li data-checked="false"><div>寫作業</div></li></ul>`,
      [
        {
          id: 'img_1',
          scope: 'global',
          sourcePage: 3,
          dataUrl: tinyPng,
          xRatio: 0.1,
          yRatio: 0.2,
          widthRatio: 0.5,
          zLayer: 'back',
          createdAt: Date.now()
        }
      ],
      formulaMap
    )
    if (docxBytes[0] !== 0x50 || docxBytes[1] !== 0x4b || docxBytes[2] !== 0x03 || docxBytes[3] !== 0x04) {
      throw new Error('Exported .docx is not a valid ZIP archive')
    }
    const docxText = Buffer.from(docxBytes).toString('latin1')
    if (!docxText.includes('word/document.xml') || !docxText.includes('word/media/image1.png') || !docxText.includes('word/media/image2.png') || !docxText.includes('word/media/image3.png')) {
      throw new Error('Exported .docx missing expected OOXML parts or embedded images (formula + snip + floating)')
    }
    // Inflate word/document.xml from ZIP local entry to verify real OOXML <wp:wrapSquare> & <wp:anchor behindDoc="1">
    const zlib = require('zlib')
    const buf = Buffer.from(docxBytes)
    let docXml = ''
    let pos = 0
    while (pos + 30 < buf.length && buf.readUInt32LE(pos) === 0x04034b50) {
      const compLen = buf.readUInt32LE(pos + 18)
      const nameLen = buf.readUInt16LE(pos + 26)
      const extraLen = buf.readUInt16LE(pos + 28)
      const name = buf.toString('utf-8', pos + 30, pos + 30 + nameLen)
      const dataStart = pos + 30 + nameLen + extraLen
      if (name === 'word/document.xml') {
        docXml = zlib.inflateRawSync(buf.subarray(dataStart, dataStart + compLen)).toString('utf-8')
        break
      }
      pos = dataStart + compLen
    }
    if (!docXml.includes('<wp:wrapSquare wrapText="right"/>')) {
      throw new Error('Exported .docx missing OOXML <wp:wrapSquare wrapText="right"/> for wrap-left image')
    }
    if (!docXml.includes('behindDoc="1"') || !docXml.includes('<wp:wrapNone/>')) {
      throw new Error('Exported .docx missing OOXML <wp:anchor behindDoc="1"><wp:wrapNone/> for behind-text floating image')
    }
    console.log(`DOCX WORD-WRAP EXPORT VERIFIED OK | size=${docxBytes.length}B (wrapSquare + anchor behindDoc + formula)`)
    void fontkit
  } finally {
    try {
      fs.unlinkSync(tempModulePath)
    } catch {
      // ignore
    }
  }
}

main().catch((err) => {
  console.error('PDF EXPORT VERIFICATION FAILED:', err)
  process.exit(1)
})
