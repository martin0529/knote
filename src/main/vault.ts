import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import type {
  CourseFolder,
  FloatingImage,
  NotebookBacklink,
  NotebookDoc,
  NotebookSummary,
  OpenedPdfPayload,
  PdfAnnotationDoc,
  RecentFileEntry
} from '../shared/types'

export const LN_ASSET_SCHEME = 'ln-asset://'
const MAX_BACKUPS_PER_KEY = 5

function extractHtmlAttrValues(html: string, attrName: string): Set<string> {
  const ids = new Set<string>()
  if (!html) return ids
  const re = new RegExp(`${attrName}=["']([^"']+)["']`, 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(html)) !== null) {
    if (m[1]) ids.add(m[1])
  }
  return ids
}

export interface VaultPdfRecord {
  docHash: string
  fileName: string
  vaultFileName: string
  originalPath?: string
  folderId?: string | null
  starred?: boolean
  noteCount: number
  highlightCount: number
  lastOpenedAt: number
  addedAt: number
}

export interface VaultLibraryFile {
  version: 2
  folders: CourseFolder[]
  pdfs: VaultPdfRecord[]
  updatedAt: number
}

export interface VaultStats {
  vaultPath: string
  pdfCount: number
  notebookCount: number
  assetCount: number
}

/**
 * Abstract StorageProvider contract so Local Vault (Free Forever) and future
 * optional Pro Cloud Sync providers can plug in behind the exact same boundary.
 */
export interface StorageProvider {
  getVaultPath(): string
  getVaultStats(): VaultStats
  importPdfFromPath(sourcePath: string): OpenedPdfPayload | null
  importPdfBuffer(buffer: Buffer, fileName: string, originalPath?: string): OpenedPdfPayload
  openPdfByHash(docHash: string, fallbackPath?: string): OpenedPdfPayload | null
  loadAnnotations(docHash: string, filePath: string, fileName: string): PdfAnnotationDoc
  saveAnnotations(doc: PdfAnnotationDoc): void
  listRecentFiles(): RecentFileEntry[]
  updateRecentMeta(
    filePathOrHash: string,
    patch: { folderId?: string | null; starred?: boolean; fileName?: string }
  ): RecentFileEntry[]
  removeRecentFile(filePathOrHash: string): RecentFileEntry[]
  listFolders(): CourseFolder[]
  createFolder(name: string, color: string, parentId?: string | null): CourseFolder[]
  renameFolder(id: string, name: string): CourseFolder[]
  deleteFolder(id: string): {
    recentFiles: RecentFileEntry[]
    folders: CourseFolder[]
    notebooks: NotebookSummary[]
  }
  listNotebooks(): NotebookSummary[]
  createNotebook(title: string, folderId?: string | null, initialHtml?: string): NotebookDoc
  loadNotebook(id: string): NotebookDoc | null
  saveNotebook(doc: NotebookDoc): void
  updateNotebookMeta(
    id: string,
    patch: { title?: string; folderId?: string | null; starred?: boolean }
  ): NotebookSummary[]
  deleteNotebook(id: string): NotebookSummary[]
  findNotebookBacklinks(docHash: string, pdfPath: string): NotebookBacklink[]
  resolveAssetFilePath(assetUrl: string): string | null
  readAssetBuffer(urlOrDataUrl: string): Buffer | null
}

export function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true })
  }
}

export function writeJsonAtomic(filePath: string, data: unknown): void {
  ensureDir(path.dirname(filePath))
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`
  const content = JSON.stringify(data, null, 2)
  fs.writeFileSync(tmpPath, content, 'utf-8')
  try {
    fs.renameSync(tmpPath, filePath)
  } catch {
    fs.writeFileSync(filePath, content, 'utf-8')
    try {
      fs.unlinkSync(tmpPath)
    } catch {
      // ignore cleanup failure
    }
  }
}

export function computePdfHash(buffer: Buffer): string {
  const hash = crypto.createHash('sha256')
  hash.update(`${buffer.length}|`)
  const chunkSize = 65536
  if (buffer.length <= chunkSize * 2) {
    hash.update(buffer)
  } else {
    hash.update(buffer.subarray(0, chunkSize))
    hash.update(buffer.subarray(buffer.length - chunkSize))
  }
  return hash.digest('hex').slice(0, 24)
}

export function createEmptyAnnotationDoc(
  docHash: string,
  filePath: string,
  fileName: string
): PdfAnnotationDoc {
  return {
    version: 1,
    docHash,
    fileName,
    lastPdfPath: filePath,
    marginEnabled: false,
    notes: [],
    highlights: [],
    pageDocs: {},
    links: [],
    globalDoc: '',
    globalLinks: [],
    slideImages: [],
    globalImages: [],
    drawings: [],
    tapes: [],
    updatedAt: Date.now()
  }
}

function countNonEmptyPageDocs(pageDocs?: Record<number, string>): number {
  return Object.values(pageDocs || {}).filter((t) => {
    if (!t) return false
    return t.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim().length > 0
  }).length
}

function copyDirContentsRecursive(srcDir: string, destDir: string): number {
  if (!fs.existsSync(srcDir)) return 0
  ensureDir(destDir)
  let count = 0
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const src = path.join(srcDir, entry.name)
    const dest = path.join(destDir, entry.name)
    if (entry.isDirectory()) {
      count += copyDirContentsRecursive(src, dest)
    } else if (entry.isFile()) {
      if (!fs.existsSync(dest)) {
        fs.copyFileSync(src, dest)
        count++
      }
    }
  }
  return count
}

export class LocalVaultStorageProvider implements StorageProvider {
  private vaultRoot: string

  constructor(vaultRoot: string) {
    this.vaultRoot = path.resolve(vaultRoot)
    this.ensureStructure()
  }

  private ensureStructure(): void {
    ensureDir(this.vaultRoot)
    ensureDir(this.pdfsDir())
    ensureDir(this.annotationsDir())
    ensureDir(this.notebooksDir())
    ensureDir(this.assetsDir())
    ensureDir(this.backupsDir())
  }

  getVaultPath(): string {
    return this.vaultRoot
  }

  private libraryFilePath(): string {
    return path.join(this.vaultRoot, 'library.json')
  }

  private pdfsDir(): string {
    return path.join(this.vaultRoot, 'pdfs')
  }

  private annotationsDir(): string {
    return path.join(this.vaultRoot, 'annotations')
  }

  private notebooksDir(): string {
    return path.join(this.vaultRoot, 'notebooks')
  }

  private assetsDir(): string {
    return path.join(this.vaultRoot, 'assets')
  }

  private backupsDir(): string {
    return path.join(this.vaultRoot, '.backups')
  }

  private pdfFilePath(docHash: string): string {
    return path.join(this.pdfsDir(), `${docHash}.pdf`)
  }

  private annotationFilePath(docHash: string): string {
    return path.join(this.annotationsDir(), `${docHash}.json`)
  }

  private notebookFilePath(id: string): string {
    return path.join(this.notebooksDir(), `${id}.json`)
  }

  private writeRollingBackup(key: string, filePath: string): void {
    if (!fs.existsSync(filePath)) return
    try {
      const safeKey = key.replace(/[^a-zA-Z0-9_-]/g, '_')
      const bDir = this.backupsDir()
      ensureDir(bDir)
      const stamp = Date.now()
      const backupPath = path.join(bDir, `${safeKey}.${stamp}.json`)
      fs.copyFileSync(filePath, backupPath)

      const matching = fs
        .readdirSync(bDir)
        .filter((f) => f.startsWith(`${safeKey}.`) && f.endsWith('.json'))
        .sort()
      if (matching.length > MAX_BACKUPS_PER_KEY) {
        for (const stale of matching.slice(0, matching.length - MAX_BACKUPS_PER_KEY)) {
          try {
            fs.unlinkSync(path.join(bDir, stale))
          } catch {
            // ignore
          }
        }
      }
    } catch {
      // never fail primary save if backup cannot be written
    }
  }

  // Extract inline base64 data:image/... strings into content-addressed files under assets/
  externalizeDataUrl(rawUrl: string): string {
    if (!rawUrl || !rawUrl.startsWith('data:image/')) return rawUrl
    const match = rawUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i)
    if (!match) return rawUrl
    const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase()
    const buf = Buffer.from(match[2], 'base64')
    const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 20)
    const assetName = `${hash}.${ext}`
    const fullPath = path.join(this.assetsDir(), assetName)
    if (!fs.existsSync(fullPath)) {
      ensureDir(this.assetsDir())
      fs.writeFileSync(fullPath, buf)
    }
    return `${LN_ASSET_SCHEME}${assetName}`
  }

  externalizeHtmlAssets(html: string): string {
    if (!html || !html.includes('data:image/')) return html
    return html.replace(
      /src="(data:image\/(?:png|jpeg|jpg|webp);base64,[^"]+)"/gi,
      (_m, dataUrl: string) => `src="${this.externalizeDataUrl(dataUrl)}"`
    )
  }

  private externalizeFloatingImages(images: FloatingImage[]): FloatingImage[] {
    return (images || []).map((img) => ({
      ...img,
      dataUrl: this.externalizeDataUrl(img.dataUrl)
    }))
  }

  resolveAssetFilePath(assetUrl: string): string | null {
    if (!assetUrl) return null
    let name = assetUrl
    if (name.startsWith(LN_ASSET_SCHEME)) {
      name = name.slice(LN_ASSET_SCHEME.length)
    }
    // Strip any leading/trailing slashes and prevent path traversal
    name = name.replace(/^\/+|\/+$/g, '')
    if (!name || name.includes('..') || name.includes('/') || name.includes('\\')) {
      return null
    }
    const full = path.join(this.assetsDir(), name)
    return fs.existsSync(full) ? full : null
  }

  getPdfThumbUrl(docHash: string): string | null {
    const safe = (docHash || '').replace(/[^a-zA-Z0-9_-]/g, '')
    if (!safe) return null
    const fileName = `thumb_${safe}.jpg`
    const fullPath = path.join(this.assetsDir(), fileName)
    return fs.existsSync(fullPath) ? `${LN_ASSET_SCHEME}${fileName}` : null
  }

  savePdfThumb(docHash: string, dataUrl: string): string | null {
    const safe = (docHash || '').replace(/[^a-zA-Z0-9_-]/g, '')
    if (!safe || !dataUrl) return null
    const match = dataUrl.match(/^data:image\/(?:jpeg|jpg|png|webp);base64,(.+)$/i)
    if (!match) return null
    const fileName = `thumb_${safe}.jpg`
    const fullPath = path.join(this.assetsDir(), fileName)
    ensureDir(this.assetsDir())
    fs.writeFileSync(fullPath, Buffer.from(match[1], 'base64'))
    return `${LN_ASSET_SCHEME}${fileName}`
  }

  readAssetBuffer(urlOrDataUrl: string): Buffer | null {
    if (!urlOrDataUrl) return null
    if (urlOrDataUrl.startsWith('data:image/')) {
      const m = urlOrDataUrl.match(/^data:image\/[^;]+;base64,(.+)$/i)
      return m ? Buffer.from(m[1], 'base64') : null
    }
    if (urlOrDataUrl.startsWith(LN_ASSET_SCHEME)) {
      const filePath = this.resolveAssetFilePath(urlOrDataUrl)
      if (!filePath) return null
      try {
        return fs.readFileSync(filePath)
      } catch {
        return null
      }
    }
    return null
  }

  private readLibrary(): VaultLibraryFile {
    const libPath = this.libraryFilePath()
    if (!fs.existsSync(libPath)) {
      return { version: 2, folders: [], pdfs: [], updatedAt: Date.now() }
    }
    try {
      const raw = fs.readFileSync(libPath, 'utf-8')
      const parsed = JSON.parse(raw) as Partial<VaultLibraryFile>
      return {
        version: 2,
        folders: Array.isArray(parsed.folders) ? parsed.folders : [],
        pdfs: Array.isArray(parsed.pdfs) ? parsed.pdfs : [],
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now()
      }
    } catch {
      return { version: 2, folders: [], pdfs: [], updatedAt: Date.now() }
    }
  }

  private saveLibrary(lib: VaultLibraryFile): void {
    const libPath = this.libraryFilePath()
    this.writeRollingBackup('library', libPath)
    writeJsonAtomic(libPath, { ...lib, version: 2, updatedAt: Date.now() })
  }

  getVaultStats(): VaultStats {
    const lib = this.readLibrary()
    const pdfCount = lib.pdfs.filter((p) => fs.existsSync(this.pdfFilePath(p.docHash))).length
    const notebookCount = this.listNotebooks().length
    let assetCount = 0
    try {
      assetCount = fs
        .readdirSync(this.assetsDir())
        .filter((f) => /\.(png|jpg|jpeg|webp)$/i.test(f) && !f.startsWith('thumb_')).length
    } catch {
      assetCount = 0
    }
    return {
      vaultPath: this.vaultRoot,
      pdfCount,
      notebookCount,
      assetCount
    }
  }

  private recordToRecentEntry(rec: VaultPdfRecord): RecentFileEntry {
    return {
      filePath: this.pdfFilePath(rec.docHash),
      fileName: rec.fileName,
      docHash: rec.docHash,
      noteCount: rec.noteCount,
      highlightCount: rec.highlightCount,
      lastOpenedAt: rec.lastOpenedAt,
      folderId: rec.folderId ?? null,
      starred: Boolean(rec.starred)
    }
  }

  importPdfBuffer(buffer: Buffer, fileName: string, originalPath?: string): OpenedPdfPayload {
    const docHash = computePdfHash(buffer)
    const vaultPdf = this.pdfFilePath(docHash)
    if (!fs.existsSync(vaultPdf)) {
      ensureDir(this.pdfsDir())
      fs.writeFileSync(vaultPdf, buffer)
    }

    const lib = this.readLibrary()
    const existing = lib.pdfs.find((p) => p.docHash === docHash)
    const effectiveName = existing?.fileName || fileName
    const annotations = this.loadAnnotations(docHash, vaultPdf, effectiveName)

    const noteCount = annotations.notes.length + countNonEmptyPageDocs(annotations.pageDocs)
    const now = Date.now()

    if (existing) {
      existing.lastOpenedAt = now
      existing.noteCount = noteCount
      existing.highlightCount = annotations.highlights.length
      if (originalPath && !existing.originalPath) existing.originalPath = originalPath
    } else {
      lib.pdfs.unshift({
        docHash,
        fileName: effectiveName,
        vaultFileName: `${docHash}.pdf`,
        originalPath,
        folderId: null,
        starred: false,
        noteCount,
        highlightCount: annotations.highlights.length,
        lastOpenedAt: now,
        addedAt: now
      })
    }
    this.saveLibrary(lib)

    return {
      filePath: vaultPdf,
      fileName: effectiveName,
      docHash,
      data: new Uint8Array(buffer),
      annotations
    }
  }

  importPdfFromPath(sourcePath: string): OpenedPdfPayload | null {
    if (!sourcePath) return null

    // If caller passed a Vault PDF path (or originalPath of an already-imported PDF), resolve cleanly even if original was deleted!
    const lib = this.readLibrary()
    const norm = sourcePath.toLowerCase()
    const matched = lib.pdfs.find(
      (p) =>
        this.pdfFilePath(p.docHash).toLowerCase() === norm ||
        (p.originalPath && p.originalPath.toLowerCase() === norm)
    )
    if (matched) {
      const byHash = this.openPdfByHash(matched.docHash)
      if (byHash) return byHash
    }

    if (!fs.existsSync(sourcePath)) return null
    const buffer = fs.readFileSync(sourcePath)
    const fileName = path.basename(sourcePath)
    return this.importPdfBuffer(buffer, fileName, sourcePath)
  }

  openPdfByHash(docHash: string, fallbackPath?: string): OpenedPdfPayload | null {
    if (!docHash) {
      return fallbackPath ? this.importPdfFromPath(fallbackPath) : null
    }
    const vaultPdf = this.pdfFilePath(docHash)
    const lib = this.readLibrary()
    const rec = lib.pdfs.find((p) => p.docHash === docHash)

    if (fs.existsSync(vaultPdf)) {
      const buffer = fs.readFileSync(vaultPdf)
      const fileName = rec?.fileName || (fallbackPath ? path.basename(fallbackPath) : `${docHash}.pdf`)
      const annotations = this.loadAnnotations(docHash, vaultPdf, fileName)
      if (rec) {
        const now = Date.now()
        if (now - (rec.lastOpenedAt || 0) >= 30_000) {
          rec.lastOpenedAt = now
          lib.updatedAt = now
          writeJsonAtomic(this.libraryFilePath(), lib)
        }
      }
      return {
        filePath: vaultPdf,
        fileName,
        docHash,
        data: new Uint8Array(buffer),
        annotations
      }
    }

    if (fallbackPath && fs.existsSync(fallbackPath)) {
      return this.importPdfFromPath(fallbackPath)
    }
    return null
  }

  loadAnnotations(docHash: string, filePath: string, fileName: string): PdfAnnotationDoc {
    const annPath = this.annotationFilePath(docHash)
    if (!fs.existsSync(annPath)) {
      return createEmptyAnnotationDoc(docHash, filePath, fileName)
    }
    try {
      const raw = fs.readFileSync(annPath, 'utf-8')
      const parsed = JSON.parse(raw) as Partial<PdfAnnotationDoc>
      const pageDocs = parsed.pageDocs && typeof parsed.pageDocs === 'object' ? parsed.pageDocs : {}
      const rawLinks = Array.isArray(parsed.links) ? parsed.links : []
      const globalDoc = typeof parsed.globalDoc === 'string' ? parsed.globalDoc : ''
      const rawGlobalLinks = Array.isArray(parsed.globalLinks) ? parsed.globalLinks : []

      // Auto-heal legacy pre-v2.2.4 orphaned links whose note badge/anchor no longer exists
      const now = Date.now()
      const aliveGlobalIds = extractHtmlAttrValues(globalDoc, 'data-global-link-id')
      const globalLinks = rawGlobalLinks.filter(
        (g) => now - (g.createdAt || 0) <= 5000 || aliveGlobalIds.has(g.id)
      )
      const anchorCache = new Map<number, Set<string>>()
      const links = rawLinks.filter((l) => {
        if (!l.sourceAnchorId) return true
        if (now - (l.createdAt || 0) <= 5000) return true
        let set = anchorCache.get(l.page)
        if (!set) {
          set = extractHtmlAttrValues(pageDocs[l.page] || '', 'data-anchor-id')
          anchorCache.set(l.page, set)
        }
        return set.has(l.sourceAnchorId)
      })

      const docOut: PdfAnnotationDoc = {
        version: 1,
        docHash,
        fileName: parsed.fileName || fileName,
        lastPdfPath: filePath,
        marginEnabled: Boolean(parsed.marginEnabled),
        notes: Array.isArray(parsed.notes) ? parsed.notes : [],
        highlights: Array.isArray(parsed.highlights) ? parsed.highlights : [],
        pageDocs,
        links,
        globalDoc,
        globalLinks,
        slideImages: Array.isArray(parsed.slideImages) ? parsed.slideImages : [],
        globalImages: Array.isArray(parsed.globalImages) ? parsed.globalImages : [],
        drawings: Array.isArray(parsed.drawings) ? parsed.drawings : [],
        tapes: Array.isArray(parsed.tapes) ? parsed.tapes : [],
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now()
      }

      if (globalLinks.length !== rawGlobalLinks.length || links.length !== rawLinks.length) {
        try {
          writeJsonAtomic(annPath, docOut)
        } catch {
          // ignore cleanup write errors during read
        }
      }
      return docOut
    } catch {
      return createEmptyAnnotationDoc(docHash, filePath, fileName)
    }
  }

  saveAnnotations(doc: PdfAnnotationDoc): void {
    const extPageDocs: Record<number, string> = {}
    for (const [k, html] of Object.entries(doc.pageDocs || {})) {
      extPageDocs[Number(k)] = this.externalizeHtmlAssets(html)
    }

    const payload: PdfAnnotationDoc = {
      ...doc,
      version: 1,
      lastPdfPath: this.pdfFilePath(doc.docHash),
      pageDocs: extPageDocs,
      globalDoc: this.externalizeHtmlAssets(doc.globalDoc || ''),
      slideImages: this.externalizeFloatingImages(doc.slideImages || []),
      globalImages: this.externalizeFloatingImages(doc.globalImages || []),
      drawings: Array.isArray(doc.drawings) ? doc.drawings : [],
      tapes: Array.isArray(doc.tapes) ? doc.tapes : [],
      updatedAt: Date.now()
    }

    writeJsonAtomic(this.annotationFilePath(doc.docHash), payload)

    const lib = this.readLibrary()
    const rec = lib.pdfs.find((p) => p.docHash === doc.docHash)
    if (rec) {
      rec.noteCount = payload.notes.length + countNonEmptyPageDocs(payload.pageDocs)
      rec.highlightCount = payload.highlights.length
      rec.lastOpenedAt = Date.now()
      this.saveLibrary(lib)
    }
  }

  listRecentFiles(): RecentFileEntry[] {
    const lib = this.readLibrary()
    return lib.pdfs
      .filter((p) => fs.existsSync(this.pdfFilePath(p.docHash)))
      .sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)
      .map((rec) => this.recordToRecentEntry(rec))
  }

  private matchesPdfRecord(rec: VaultPdfRecord, filePathOrHash: string): boolean {
    const target = filePathOrHash.toLowerCase()
    return (
      rec.docHash.toLowerCase() === target ||
      this.pdfFilePath(rec.docHash).toLowerCase() === target ||
      Boolean(rec.originalPath && rec.originalPath.toLowerCase() === target)
    )
  }

  updateRecentMeta(
    filePathOrHash: string,
    patch: { folderId?: string | null; starred?: boolean; fileName?: string }
  ): RecentFileEntry[] {
    const lib = this.readLibrary()
    for (const rec of lib.pdfs) {
      if (this.matchesPdfRecord(rec, filePathOrHash)) {
        if (patch.folderId !== undefined) rec.folderId = patch.folderId
        if (patch.starred !== undefined) rec.starred = patch.starred
        if (patch.fileName !== undefined) {
          const trimmed = patch.fileName.trim()
          if (trimmed) {
            const normalized = trimmed.toLowerCase().endsWith('.pdf') ? trimmed : `${trimmed}.pdf`
            rec.fileName = normalized
            const annPath = this.annotationFilePath(rec.docHash)
            if (fs.existsSync(annPath)) {
              try {
                const parsed = JSON.parse(fs.readFileSync(annPath, 'utf-8')) as Partial<PdfAnnotationDoc>
                parsed.fileName = normalized
                writeJsonAtomic(annPath, parsed)
              } catch {
                // ignore malformed annotation file
              }
            }
          }
        }
      }
    }
    this.saveLibrary(lib)
    return this.listRecentFiles()
  }

  removeRecentFile(filePathOrHash: string): RecentFileEntry[] {
    const lib = this.readLibrary()
    const removed = lib.pdfs.filter((rec) => this.matchesPdfRecord(rec, filePathOrHash))
    lib.pdfs = lib.pdfs.filter((rec) => !this.matchesPdfRecord(rec, filePathOrHash))
    this.saveLibrary(lib)

    // Remove the Vault PDF copy so disk space is reclaimed cleanly
    for (const r of removed) {
      const p = this.pdfFilePath(r.docHash)
      if (fs.existsSync(p)) {
        try {
          fs.unlinkSync(p)
        } catch {
          // ignore if currently open
        }
      }
    }
    return this.listRecentFiles()
  }

  listFolders(): CourseFolder[] {
    return this.readLibrary().folders
  }

  createFolder(name: string, color: string, parentId: string | null = null): CourseFolder[] {
    const trimmed = name.trim()
    const lib = this.readLibrary()
    if (!trimmed) return lib.folders
    const validParentId =
      parentId && lib.folders.some((f) => f.id === parentId) ? parentId : null
    const folder: CourseFolder = {
      id: `fld_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: trimmed,
      color: color || '#5b8def',
      parentId: validParentId,
      createdAt: Date.now()
    }
    lib.folders = [...lib.folders, folder]
    this.saveLibrary(lib)
    return lib.folders
  }

  renameFolder(id: string, name: string): CourseFolder[] {
    const trimmed = name.trim()
    const lib = this.readLibrary()
    if (!trimmed) return lib.folders
    lib.folders = lib.folders.map((f) => (f.id === id ? { ...f, name: trimmed } : f))
    this.saveLibrary(lib)
    return lib.folders
  }

  deleteFolder(id: string): {
    recentFiles: RecentFileEntry[]
    folders: CourseFolder[]
    notebooks: NotebookSummary[]
  } {
    const lib = this.readLibrary()
    const target = lib.folders.find((f) => f.id === id)
    const fallbackParent = target?.parentId ?? null

    const toDelete = new Set<string>([id])
    let added = true
    while (added) {
      added = false
      for (const f of lib.folders) {
        if (f.parentId && toDelete.has(f.parentId) && !toDelete.has(f.id)) {
          toDelete.add(f.id)
          added = true
        }
      }
    }

    lib.folders = lib.folders.filter((f) => !toDelete.has(f.id))
    for (const rec of lib.pdfs) {
      if (rec.folderId && toDelete.has(rec.folderId)) {
        rec.folderId = fallbackParent
      }
    }
    this.saveLibrary(lib)

    // Move notebooks in deleted folders up to fallbackParent
    for (const fname of fs.readdirSync(this.notebooksDir())) {
      if (!fname.endsWith('.json')) continue
      const fullPath = path.join(this.notebooksDir(), fname)
      const nb = this.readNotebookFile(fullPath)
      if (nb && nb.folderId && toDelete.has(nb.folderId)) {
        nb.folderId = fallbackParent
        writeJsonAtomic(fullPath, nb)
      }
    }

    return {
      recentFiles: this.listRecentFiles(),
      folders: lib.folders,
      notebooks: this.listNotebooks()
    }
  }

  private readNotebookFile(fullPath: string): NotebookDoc | null {
    if (!fs.existsSync(fullPath)) return null
    try {
      const raw = fs.readFileSync(fullPath, 'utf-8')
      const parsed = JSON.parse(raw) as Partial<NotebookDoc>
      if (!parsed || typeof parsed.id !== 'string') return null
      return {
        id: parsed.id,
        title: parsed.title || '未命名筆記',
        folderId: parsed.folderId ?? null,
        starred: Boolean(parsed.starred),
        content: typeof parsed.content === 'string' ? parsed.content : '',
        links: Array.isArray(parsed.links) ? parsed.links : [],
        images: Array.isArray(parsed.images) ? parsed.images : [],
        createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : Date.now(),
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now()
      }
    } catch {
      return null
    }
  }

  listNotebooks(): NotebookSummary[] {
    const dir = this.notebooksDir()
    const out: NotebookSummary[] = []
    for (const fname of fs.readdirSync(dir)) {
      if (!fname.endsWith('.json')) continue
      const nb = this.readNotebookFile(path.join(dir, fname))
      if (!nb) continue
      out.push({
        id: nb.id,
        title: nb.title,
        folderId: nb.folderId ?? null,
        starred: Boolean(nb.starred),
        linkCount: nb.links.length,
        createdAt: nb.createdAt,
        updatedAt: nb.updatedAt
      })
    }
    return out.sort((a, b) => b.updatedAt - a.updatedAt)
  }

  createNotebook(title: string, folderId: string | null = null, initialHtml = ''): NotebookDoc {
    const now = Date.now()
    const id = `nb_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`
    const doc: NotebookDoc = {
      id,
      title: title.trim() || '未命名筆記',
      folderId: folderId ?? null,
      starred: false,
      content: this.externalizeHtmlAssets(initialHtml),
      links: [],
      images: [],
      createdAt: now,
      updatedAt: now
    }
    writeJsonAtomic(this.notebookFilePath(id), doc)
    return doc
  }

  loadNotebook(id: string): NotebookDoc | null {
    if (!id) return null
    return this.readNotebookFile(this.notebookFilePath(id))
  }

  saveNotebook(doc: NotebookDoc): void {
    if (!doc || !doc.id) return
    const targetPath = this.notebookFilePath(doc.id)
    this.writeRollingBackup(`nb_${doc.id}`, targetPath)

    const payload: NotebookDoc = {
      ...doc,
      content: this.externalizeHtmlAssets(doc.content || ''),
      links: Array.isArray(doc.links) ? doc.links : [],
      images: this.externalizeFloatingImages(doc.images || []),
      updatedAt: Date.now()
    }
    writeJsonAtomic(targetPath, payload)
  }

  updateNotebookMeta(
    id: string,
    patch: { title?: string; folderId?: string | null; starred?: boolean }
  ): NotebookSummary[] {
    const existing = this.loadNotebook(id)
    if (existing) {
      const next: NotebookDoc = {
        ...existing,
        title: patch.title !== undefined ? patch.title.trim() || existing.title : existing.title,
        folderId: patch.folderId !== undefined ? patch.folderId : existing.folderId ?? null,
        starred: patch.starred !== undefined ? patch.starred : existing.starred ?? false,
        updatedAt: Date.now()
      }
      writeJsonAtomic(this.notebookFilePath(id), next)
    }
    return this.listNotebooks()
  }

  deleteNotebook(id: string): NotebookSummary[] {
    const target = this.notebookFilePath(id)
    if (fs.existsSync(target)) {
      this.writeRollingBackup(`nb_${id}_deleted`, target)
      try {
        fs.unlinkSync(target)
      } catch {
        // ignore
      }
    }
    return this.listNotebooks()
  }

  findNotebookBacklinks(docHash: string, pdfPath: string): NotebookBacklink[] {
    const dir = this.notebooksDir()
    const results: NotebookBacklink[] = []
    const normPath = (pdfPath || '').toLowerCase()

    const now = Date.now()

    for (const fname of fs.readdirSync(dir)) {
      if (!fname.endsWith('.json')) continue
      const fullPath = path.join(dir, fname)
      const nb = this.readNotebookFile(fullPath)
      if (!nb) continue

      const aliveIds = extractHtmlAttrValues(nb.content, 'data-global-link-id')
      let hadOrphan = false
      const cleanedLinks = nb.links.filter((link) => {
        if (link.targetType !== 'pdf') return true
        const isOrphan = now - (link.createdAt || 0) > 5000 && !aliveIds.has(link.id)
        if (isOrphan) {
          hadOrphan = true
          return false
        }
        return true
      })

      if (hadOrphan) {
        try {
          writeJsonAtomic(fullPath, { ...nb, links: cleanedLinks })
        } catch {
          // ignore cleanup write errors during backlink scan
        }
      }

      for (const link of cleanedLinks) {
        if (link.targetType !== 'pdf') continue
        const matchesHash = Boolean(docHash && link.docHash && link.docHash === docHash)
        const matchesPath = Boolean(
          normPath && link.pdfPath && link.pdfPath.toLowerCase() === normPath
        )
        if (matchesHash || matchesPath) {
          results.push({
            notebookId: nb.id,
            notebookTitle: nb.title,
            link
          })
        }
      }
    }
    return results
  }

  /**
   * Automatic zero-loss migration from legacy AppData layout (recent.json, folders.json, notes/, notebooks/)
   * into the managed Vault directory. Only runs once when library.json does not yet exist.
   */
  migrateLegacyAppDataIfNeeded(legacyUserDataDir: string): number {
    if (fs.existsSync(this.libraryFilePath())) return 0
    if (!legacyUserDataDir || !fs.existsSync(legacyUserDataDir)) return 0

    const legacyFoldersPath = path.join(legacyUserDataDir, 'folders.json')
    const legacyRecentPath = path.join(legacyUserDataDir, 'recent.json')
    const legacyNotesDir = path.join(legacyUserDataDir, 'notes')
    const legacyNotebooksDir = path.join(legacyUserDataDir, 'notebooks')

    const hasAnything =
      fs.existsSync(legacyFoldersPath) ||
      fs.existsSync(legacyRecentPath) ||
      fs.existsSync(legacyNotebooksDir)
    if (!hasAnything) return 0

    let migratedCount = 0
    const lib: VaultLibraryFile = { version: 2, folders: [], pdfs: [], updatedAt: Date.now() }

    // 1. Migrate folders
    if (fs.existsSync(legacyFoldersPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(legacyFoldersPath, 'utf-8'))
        if (Array.isArray(parsed)) {
          lib.folders = parsed as CourseFolder[]
          migratedCount += lib.folders.length
        }
      } catch {
        // ignore
      }
    }

    // Map old filePath (lowercase) -> { docHash, vaultPdfPath } for rewriting cross-PDF links cleanly
    const migratedPathMap = new Map<string, { docHash: string; vaultPdfPath: string }>()

    // 2. Migrate recent PDFs & their annotations
    if (fs.existsSync(legacyRecentPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(legacyRecentPath, 'utf-8'))
        if (Array.isArray(parsed)) {
          for (const entry of parsed as RecentFileEntry[]) {
            if (!entry?.filePath || !fs.existsSync(entry.filePath)) continue
            const buf = fs.readFileSync(entry.filePath)
            const docHash = entry.docHash || computePdfHash(buf)
            const vaultPdf = this.pdfFilePath(docHash)
            if (!fs.existsSync(vaultPdf)) {
              fs.writeFileSync(vaultPdf, buf)
            }
            migratedPathMap.set(entry.filePath.toLowerCase(), { docHash, vaultPdfPath: vaultPdf })

            // Migrate annotation sidecar if present
            const legacyNotePath = path.join(legacyNotesDir, `${docHash}.json`)
            if (fs.existsSync(legacyNotePath) && !fs.existsSync(this.annotationFilePath(docHash))) {
              try {
                const ann = JSON.parse(fs.readFileSync(legacyNotePath, 'utf-8')) as PdfAnnotationDoc
                this.saveAnnotations({
                  ...ann,
                  docHash,
                  fileName: entry.fileName,
                  lastPdfPath: vaultPdf
                })
              } catch {
                // ignore malformed legacy note
              }
            }

            if (!lib.pdfs.some((p) => p.docHash === docHash)) {
              lib.pdfs.push({
                docHash,
                fileName: entry.fileName,
                vaultFileName: `${docHash}.pdf`,
                originalPath: entry.filePath,
                folderId: entry.folderId ?? null,
                starred: Boolean(entry.starred),
                noteCount: entry.noteCount || 0,
                highlightCount: entry.highlightCount || 0,
                lastOpenedAt: entry.lastOpenedAt || Date.now(),
                addedAt: Date.now()
              })
              migratedCount++
            }
          }
        }
      } catch {
        // ignore
      }
    }

    this.saveLibrary(lib)

    // 3. Migrate standalone notebooks (externalizing base64 images & enriching cross-PDF docHash!)
    if (fs.existsSync(legacyNotebooksDir)) {
      for (const fname of fs.readdirSync(legacyNotebooksDir)) {
        if (!fname.endsWith('.json')) continue
        const nb = this.readNotebookFile(path.join(legacyNotebooksDir, fname))
        if (!nb) continue
        if (fs.existsSync(this.notebookFilePath(nb.id))) continue

        const upgradedLinks = nb.links.map((l) => {
          if (l.targetType === 'pdf' && l.pdfPath) {
            const mapped = migratedPathMap.get(l.pdfPath.toLowerCase())
            if (mapped) {
              return { ...l, docHash: l.docHash || mapped.docHash, pdfPath: mapped.vaultPdfPath }
            }
          }
          return l
        })

        this.saveNotebook({ ...nb, links: upgradedLinks })
        migratedCount++
      }
    }

    return migratedCount
  }

  /**
   * Copy current Vault into a new target folder (e.g. OneDrive/LectureNote) if target doesn't already have a Vault.
   */
  copyVaultContentsTo(targetVaultRoot: string): number {
    const dest = path.resolve(targetVaultRoot)
    if (dest.toLowerCase() === this.vaultRoot.toLowerCase()) return 0
    ensureDir(dest)
    let copied = 0
    if (fs.existsSync(this.libraryFilePath()) && !fs.existsSync(path.join(dest, 'library.json'))) {
      fs.copyFileSync(this.libraryFilePath(), path.join(dest, 'library.json'))
      copied++
    }
    copied += copyDirContentsRecursive(this.pdfsDir(), path.join(dest, 'pdfs'))
    copied += copyDirContentsRecursive(this.annotationsDir(), path.join(dest, 'annotations'))
    copied += copyDirContentsRecursive(this.notebooksDir(), path.join(dest, 'notebooks'))
    copied += copyDirContentsRecursive(this.assetsDir(), path.join(dest, 'assets'))
    return copied
  }
}
