import fs from 'fs'
import path from 'path'
import os from 'os'
import { fileURLToPath } from 'url'
import { createRequire } from 'module'
import { PDFDocument } from 'pdf-lib'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')
const require = createRequire(import.meta.url)
const ts = require('typescript')
const ModuleCtor = require('module')

function loadTsModule(relPath) {
  const fullPath = path.join(projectRoot, relPath)
  const source = fs.readFileSync(fullPath, 'utf-8')
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true
    }
  })
  const tempPath = path.join(os.tmpdir(), `ln-test-${path.basename(relPath)}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.cjs`)
  fs.writeFileSync(tempPath, transpiled.outputText, 'utf-8')
  try {
    const mod = new ModuleCtor(tempPath)
    mod.filename = tempPath
    mod.paths = [path.join(projectRoot, 'node_modules')]
    mod._compile(transpiled.outputText, tempPath)
    return mod.exports
  } finally {
    try {
      fs.unlinkSync(tempPath)
    } catch {
      // ignore
    }
  }
}

function makeFakePngDataUrl(seedByte) {
  // Valid 1x1 PNG header + seed in ancillary tEXt chunk so each image has a distinct hash
  const basePng = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
    'base64'
  )
  // Append deterministic padding comment-like bytes? Better: generate a tiny valid PNG or distinct 2KB buffer with PNG signature
  // Note docx only checks image buffer bytes & dimensions; for valid PNG we can craft a 1x1 PNG with varying pixel color? Even simpler: vary the raw PNG using zlib!
  const zlib = require('zlib')
  function crc32(buf) {
    let c = 0xffffffff
    for (let i = 0; i < buf.length; i++) {
      c ^= buf[i]
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
    }
    return (c ^ 0xffffffff) >>> 0
  }
  function chunk(type, data) {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length, 0)
    const t = Buffer.from(type, 'ascii')
    const crcBuf = Buffer.alloc(4)
    crcBuf.writeUInt32BE(crc32(Buffer.concat([t, data])), 0)
    return Buffer.concat([len, t, data, crcBuf])
  }
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(16, 0)
  ihdr.writeUInt32BE(16, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // RGB
  const rawRows = []
  for (let y = 0; y < 16; y++) {
    const row = Buffer.alloc(1 + 16 * 3)
    row[0] = 0
    for (let x = 0; x < 16; x++) {
      row[1 + x * 3] = (seedByte * 23 + x * 7) & 255
      row[1 + x * 3 + 1] = (seedByte * 41 + y * 11) & 255
      row[1 + x * 3 + 2] = (seedByte * 13 + x + y) & 255
    }
    rawRows.push(row)
  }
  const idat = zlib.deflateSync(Buffer.concat(rawRows))
  const png = Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))])
  if (png.length < basePng.length) throw new Error('Invalid generated PNG')
  return `data:image/png;base64,${png.toString('base64')}`
}

async function main() {
  const { LocalVaultStorageProvider, LN_ASSET_SCHEME } = loadTsModule('src/main/vault.ts')
  const { exportGlobalNoteToDocxBytes } = loadTsModule('src/main/docxExport.ts')

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lecturenote-vault-verify-'))
  const downloadsDir = path.join(tmpRoot, 'Downloads')
  const vaultDir = path.join(tmpRoot, 'VaultA')
  const syncedVaultDir = path.join(tmpRoot, 'OneDrive_VaultB')
  const legacyDir = path.join(tmpRoot, 'LegacyAppData')
  fs.mkdirSync(downloadsDir, { recursive: true })
  fs.mkdirSync(legacyDir, { recursive: true })

  try {
    // 1. Create a real sample PDF in "Downloads"
    const pdfDoc = await PDFDocument.create()
    const p1 = pdfDoc.addPage([600, 400])
    p1.drawText('LectureNote Vault Resilience Test', { x: 40, y: 340, size: 18 })
    const pdfBytes = Buffer.from(await pdfDoc.save())
    const origPdfPath = path.join(downloadsDir, 'CS2310_Week01.pdf')
    fs.writeFileSync(origPdfPath, pdfBytes)

    // 2. Import PDF into Vault, then DELETE the original file in Downloads!
    const vault = new LocalVaultStorageProvider(vaultDir)
    const opened = vault.importPdfFromPath(origPdfPath)
    if (!opened || !opened.docHash) throw new Error('importPdfFromPath failed')

    fs.unlinkSync(origPdfPath)
    if (fs.existsSync(origPdfPath)) throw new Error('Failed to delete original Downloads PDF')

    // Re-open by docHash AND by original path — BOTH must succeed from Vault copy!
    const reopenedByHash = vault.openPdfByHash(opened.docHash, origPdfPath)
    if (!reopenedByHash || reopenedByHash.data.length !== pdfBytes.length) {
      throw new Error('openPdfByHash failed after original Downloads PDF was deleted!')
    }
    const reopenedByOldPath = vault.importPdfFromPath(origPdfPath)
    if (!reopenedByOldPath || reopenedByOldPath.docHash !== opened.docHash) {
      throw new Error('importPdfFromPath fallback to Vault copy failed after deletion!')
    }

    // 3. Save Notebook with 10 base64 PNG screenshots & verify asset externalization + JSON size
    const nb = vault.createNotebook('CS2310 總筆記', null)
    const figures = []
    for (let i = 1; i <= 10; i++) {
      const dataUrl = makeFakePngDataUrl(i)
      figures.push(
        `<figure class="gn-snip-card" data-page="1" data-doc-hash="${opened.docHash}"><img src="${dataUrl}" /><figcaption>截圖 ${i}</figcaption></figure>`
      )
    }
    nb.content = `<h1>CS2310 整理</h1>${figures.join('')}`
    nb.images = [
      {
        id: 'img_float_1',
        scope: 'global',
        sourcePage: 1,
        sourceDocHash: opened.docHash,
        dataUrl: makeFakePngDataUrl(99),
        xRatio: 0.1,
        yRatio: 0.1,
        widthRatio: 0.5,
        createdAt: Date.now()
      }
    ]
    nb.links = [
      {
        id: 'xlink_1',
        targetType: 'pdf',
        docHash: opened.docHash,
        pdfPath: origPdfPath,
        pdfName: 'CS2310_Week01.pdf',
        page: 1,
        sourceText: 'Vault Resilience',
        createdAt: Date.now()
      }
    ]
    vault.saveNotebook(nb)
    // Save again to verify rolling backup creation
    nb.title = 'CS2310 總筆記 v2'
    vault.saveNotebook(nb)

    const loadedNb = vault.loadNotebook(nb.id)
    if (!loadedNb) throw new Error('loadNotebook returned null')
    if (loadedNb.content.includes('data:image/')) {
      throw new Error('Notebook HTML still contains inline data:image/ after save!')
    }
    if (!loadedNb.content.includes(LN_ASSET_SCHEME)) {
      throw new Error('Notebook HTML was not rewritten to ln-asset://!')
    }
    if (!loadedNb.images[0].dataUrl.startsWith(LN_ASSET_SCHEME)) {
      throw new Error('FloatingImage dataUrl was not rewritten to ln-asset://!')
    }

    const nbJsonPath = path.join(vaultDir, 'notebooks', `${nb.id}.json`)
    const nbJsonSize = fs.statSync(nbJsonPath).size
    if (nbJsonSize > 15 * 1024) {
      throw new Error(`Notebook JSON is too large (${nbJsonSize} bytes > 15KB) — externalization failed!`)
    }

    const stats = vault.getVaultStats()
    if (stats.assetCount < 11) {
      throw new Error(`Expected >= 11 externalized assets, got ${stats.assetCount}`)
    }

    const backupDir = path.join(vaultDir, '.backups')
    const backups = fs.readdirSync(backupDir)
    if (backups.length === 0) {
      throw new Error('Expected rolling backup snapshot in .backups/')
    }

    // 4. Verify Word (.docx) export resolves ln-asset:// images cleanly!
    const docxBytes = exportGlobalNoteToDocxBytes(
      loadedNb.title,
      loadedNb.content,
      loadedNb.images,
      undefined,
      (u) => vault.readAssetBuffer(u)
    )
    if (!docxBytes || docxBytes.length < 4000) {
      throw new Error(`Exported DOCX too small (${docxBytes?.length ?? 0} bytes)`)
    }
    // Check ZIP magic bytes "PK"
    if (docxBytes[0] !== 0x50 || docxBytes[1] !== 0x4b) {
      throw new Error('Exported DOCX is not a valid ZIP archive')
    }

    // 5. Verify Backlink lookup by docHash works even with a DIFFERENT machine's pdfPath!
    const backlinks = vault.findNotebookBacklinks(opened.docHash, '/Users/macbook/Documents/CS2310_Week01.pdf')
    if (backlinks.length !== 1 || backlinks[0].notebookId !== nb.id) {
      throw new Error(`Expected 1 backlink matched by docHash, got ${backlinks.length}`)
    }

    // 6. Verify Vault folder copy (OneDrive switch) copies everything cleanly
    const copiedCount = vault.copyVaultContentsTo(syncedVaultDir)
    if (copiedCount < 13) {
      throw new Error(`Expected >= 13 files copied to synced Vault, got ${copiedCount}`)
    }
    const vaultB = new LocalVaultStorageProvider(syncedVaultDir)
    const reopenedInVaultB = vaultB.openPdfByHash(opened.docHash)
    if (!reopenedInVaultB || reopenedInVaultB.data.length !== pdfBytes.length) {
      throw new Error('Synced VaultB failed to open PDF by docHash!')
    }

    // 7. Verify zero-loss legacy AppData migration
    const legacyNotesDir = path.join(legacyDir, 'notes')
    const legacyNbDir = path.join(legacyDir, 'notebooks')
    fs.mkdirSync(legacyNotesDir, { recursive: true })
    fs.mkdirSync(legacyNbDir, { recursive: true })
    fs.writeFileSync(
      path.join(legacyDir, 'folders.json'),
      JSON.stringify([{ id: 'fld_legacy', name: 'CB2101', color: '#3b82f6', parentId: null, createdAt: 1000 }])
    )
    fs.writeFileSync(
      path.join(legacyNbDir, 'nb_legacy.json'),
      JSON.stringify({
        version: 1,
        id: 'nb_legacy',
        title: '舊版課程筆記',
        folderId: 'fld_legacy',
        content: `<div>舊筆記 <img src="${makeFakePngDataUrl(7)}" /></div>`,
        links: [],
        images: [],
        createdAt: 1000,
        updatedAt: 2000
      })
    )
    const migratedVaultDir = path.join(tmpRoot, 'MigratedVault')
    const migratedVault = new LocalVaultStorageProvider(migratedVaultDir)
    const mig = migratedVault.migrateLegacyAppDataIfNeeded(legacyDir)
    if (typeof mig !== 'number' || mig < 2) {
      throw new Error(`Legacy migration failed: ${JSON.stringify(mig)}`)
    }
    const migratedNb = migratedVault.loadNotebook('nb_legacy')
    if (!migratedNb || !migratedNb.content.includes(LN_ASSET_SCHEME)) {
      throw new Error('Migrated legacy notebook did not externalize inline images!')
    }

    console.log(
      `VAULT VERIFICATION PASSED: pdfResilient=true, assets=${stats.assetCount}, nbJsonBytes=${nbJsonSize}, docxBytes=${docxBytes.length}, backups=${backups.length}, syncedFiles=${copiedCount}, legacyMigrated=${mig}`
    )
  } finally {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true })
    } catch {
      // ignore cleanup error
    }
  }
}

main().catch((err) => {
  console.error('VAULT VERIFICATION FAILED:', err)
  process.exit(1)
})
