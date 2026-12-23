import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, protocol, screen, shell } from 'electron'
import fs from 'fs'
import path from 'path'
import { writeJsonAtomic } from './vault'
import {
  computePdfHash,
  createFolder,
  createNotebook,
  deleteFolder,
  deleteNotebook,
  findNotebookBacklinks,
  getVaultInfo,
  getVaultProvider,
  importPdfBuffer,
  importPdfFromPath,
  listNotebooks,
  loadAnnotations,
  loadLibraryData,
  loadNotebook,
  loadRecentFiles,
  openPdfByHash,
  readVaultAssetBuffer,
  removeRecentFile,
  renameFolder,
  resolveVaultAssetFilePath,
  saveAnnotations,
  saveNotebook,
  saveStorageMode,
  switchVaultFolder,
  updateNotebookMeta,
  updateRecentMeta
} from './storage'
import { applyTitleBarTheme, getWindowChromeOptions } from './platform'
import {
  checkForUpdates,
  consumeJustUpdated,
  downloadUpdate,
  getKnoteVersion,
  installUpdate,
  installUpdateFromFile,
  loadUpdateConfig,
  saveUpdateConfig
} from './updater'
import type {
  BatchExportRequest,
  BatchExportResult,
  BatchImportPdfsResult,
  ExportPdfRequest,
  ExportPdfResult,
  ExportWordRequest,
  NotebookDoc,
  OpenedPdfPayload,
  PdfAnnotationDoc,
  StorageMode,
  UpdateConfig
} from '../shared/types'

const IS_SMOKE_TEST = process.argv.includes('--smoke-test')

if (IS_SMOKE_TEST) {
  app.disableHardwareAcceleration()
}

// Register ln-asset:// as a privileged scheme BEFORE app.whenReady()
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'ln-asset',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      bypassCSP: true
    }
  }
])

let mainWindowRef: BrowserWindow | null = null
let pendingLaunchPdfPath: string | null = extractPdfArg(process.argv)

function extractPdfArg(argv: string[]): string | null {
  for (const arg of argv.slice(1)) {
    if (!arg || arg.startsWith('-')) continue
    if (arg.toLowerCase().endsWith('.pdf') && fs.existsSync(arg)) {
      return path.resolve(arg)
    }
  }
  return null
}

// Single-instance lock so double-clicking another .pdf opens it as a new tab in the running window
if (!IS_SMOKE_TEST) {
  const gotLock = app.requestSingleInstanceLock()
  if (!gotLock) {
    app.quit()
  } else {
    app.on('second-instance', (_event, commandLine) => {
      const pdfArg = extractPdfArg(commandLine)
      if (mainWindowRef) {
        if (mainWindowRef.isMinimized()) mainWindowRef.restore()
        mainWindowRef.focus()
        if (pdfArg) {
          mainWindowRef.webContents.send('os:open-pdf', pdfArg)
        }
      } else if (pdfArg) {
        pendingLaunchPdfPath = pdfArg
      }
    })
  }
}

function registerAssetProtocol(): void {
  protocol.handle('ln-asset', (request) => {
    try {
      const parsed = new URL(request.url)
      const assetName = decodeURIComponent(parsed.hostname || parsed.pathname.replace(/^\/+/, ''))
      const fullPath = resolveVaultAssetFilePath(assetName)
      if (!fullPath || !fs.existsSync(fullPath)) {
        return new Response('Asset not found', { status: 404 })
      }
      const ext = path.extname(fullPath).toLowerCase()
      const mime =
        ext === '.jpg' || ext === '.jpeg'
          ? 'image/jpeg'
          : ext === '.webp'
            ? 'image/webp'
            : 'image/png'
      const data = fs.readFileSync(fullPath)
      return new Response(data, {
        status: 200,
        headers: {
          'Content-Type': mime,
          'Cache-Control': 'public, max-age=31536000, immutable'
        }
      })
    } catch {
      return new Response('Invalid asset URL', { status: 400 })
    }
  })
}

function sanitizeExportBaseName(rawName: string, fallback = 'Untitled'): string {
  const cleaned = (rawName || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/[\s.]+$/g, '')
    .trim()
  return cleaned || fallback
}

function resolveUniqueExportPath(dir: string, baseName: string, ext: string): string {
  const safeBase = sanitizeExportBaseName(baseName)
  let candidate = path.join(dir, `${safeBase}${ext}`)
  if (!fs.existsSync(candidate)) return candidate
  let index = 2
  while (index < 1000) {
    candidate = path.join(dir, `${safeBase} (${index})${ext}`)
    if (!fs.existsSync(candidate)) return candidate
    index += 1
  }
  return path.join(dir, `${safeBase}_${Date.now()}${ext}`)
}

function isSupportedImportPath(filePath: string): boolean {
  return /\.(pdf|docx|md|markdown|txt)$/i.test(filePath || '')
}

async function importManyPdfPaths(
  filePaths: string[],
  folderId?: string | null
): Promise<BatchImportPdfsResult> {
  const uniquePaths = Array.from(
    new Set(
      (filePaths || [])
        .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
        .filter((p) => isSupportedImportPath(p))
    )
  )
  const importedPaths: string[] = []
  const importedNotebookIds: string[] = []
  const failed: { filePath: string; error: string }[] = []
  let firstPayload: OpenedPdfPayload | null = null
  let firstNotebook: NotebookDoc | null = null

  for (const fp of uniquePaths) {
    try {
      if (/\.pdf$/i.test(fp)) {
        const payload = importPdfFromPath(fp)
        if (!payload) {
          failed.push({ filePath: fp, error: '找不到該 PDF 檔案或無法讀取' })
          continue
        }
        if (folderId) {
          updateRecentMeta(payload.filePath, { folderId })
        }
        importedPaths.push(payload.filePath)
        if (uniquePaths.length === 1) {
          firstPayload = payload
        }
      } else {
        if (!fs.existsSync(fp)) {
          failed.push({ filePath: fp, error: '找不到該文件檔案' })
          continue
        }
        const provider = getVaultProvider()
        const { importTextOrWordFileToHtml } = await import('./docImport')
        const { title, html } = importTextOrWordFileToHtml(fp, (dataUrl) =>
          provider.externalizeDataUrl(dataUrl)
        )
        const nb = createNotebook(title, folderId ?? null, html)
        importedNotebookIds.push(nb.id)
        if (uniquePaths.length === 1) {
          firstNotebook = nb
        }
      }
    } catch (err) {
      failed.push({
        filePath: fp,
        error: err instanceof Error ? err.message : String(err)
      })
    }
  }

  return {
    importedCount: importedPaths.length + importedNotebookIds.length,
    importedPdfCount: importedPaths.length,
    importedNoteCount: importedNotebookIds.length,
    importedPaths,
    importedNotebookIds,
    firstPayload,
    firstNotebook,
    failed
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle('pdf:openDialog', async (): Promise<OpenedPdfPayload | null> => {
    const result = await dialog.showOpenDialog({
      title: '匯入文件',
      properties: ['openFile'],
      filters: [{ name: 'PDF 檔案', extensions: ['pdf'] }]
    })
    if (result.canceled || result.filePaths.length === 0) {
      return null
    }
    return importPdfFromPath(result.filePaths[0])
  })

  ipcMain.handle(
    'pdf:importManyDialog',
    async (_event, folderId?: string | null): Promise<BatchImportPdfsResult> => {
      const result = await dialog.showOpenDialog({
        title: '匯入文件（支援 PDF、Word、Markdown、純文字，可多選）',
        properties: ['openFile', 'multiSelections'],
        filters: [
          {
            name: '所有支援的文件 (*.pdf, *.docx, *.md, *.txt)',
            extensions: ['pdf', 'docx', 'md', 'markdown', 'txt']
          },
          { name: 'PDF 文件 (*.pdf)', extensions: ['pdf'] },
          { name: 'Word 文件 (*.docx)', extensions: ['docx'] },
          { name: 'Markdown / 純文字 (*.md, *.txt)', extensions: ['md', 'markdown', 'txt'] }
        ]
      })
      if (result.canceled || result.filePaths.length === 0) {
        return {
          canceled: true,
          importedCount: 0,
          importedPdfCount: 0,
          importedNoteCount: 0,
          importedPaths: [],
          importedNotebookIds: [],
          failed: []
        }
      }
      return importManyPdfPaths(result.filePaths, folderId ?? null)
    }
  )

  ipcMain.handle(
    'pdf:importManyPaths',
    async (_event, filePaths: string[], folderId?: string | null): Promise<BatchImportPdfsResult> => {
      return importManyPdfPaths(filePaths, folderId ?? null)
    }
  )

  ipcMain.handle('pdf:openPath', async (_event, filePath: string): Promise<OpenedPdfPayload | null> => {
    return importPdfFromPath(filePath)
  })

  ipcMain.handle('pdf:readFileBytes', async (_event, filePath: string): Promise<Uint8Array | null> => {
    try {
      if (!filePath || !fs.existsSync(filePath)) return null
      return new Uint8Array(fs.readFileSync(filePath))
    } catch {
      return null
    }
  })

  ipcMain.handle('pdf:getThumbUrl', async (_event, docHash: string): Promise<string | null> => {
    return getVaultProvider().getPdfThumbUrl(docHash)
  })

  ipcMain.handle(
    'pdf:saveThumb',
    async (_event, docHash: string, dataUrl: string): Promise<string | null> => {
      try {
        return getVaultProvider().savePdfThumb(docHash, dataUrl)
      } catch {
        return null
      }
    }
  )

  ipcMain.handle(
    'pdf:openByHash',
    async (_event, docHash: string, fallbackPath?: string): Promise<OpenedPdfPayload | null> => {
      return openPdfByHash(docHash, fallbackPath)
    }
  )

  ipcMain.handle('pdf:openSample', async (): Promise<OpenedPdfPayload> => {
    const { createSampleLecturePdfBytes } = await import('./pdfExport')
    const bytes = await createSampleLecturePdfBytes()
    return importPdfBuffer(Buffer.from(bytes), 'Sample_Lecture_CS2310.pdf')
  })

  ipcMain.handle('notes:save', async (_event, doc: PdfAnnotationDoc): Promise<{ ok: boolean }> => {
    saveAnnotations(doc)
    return { ok: true }
  })

  ipcMain.handle('recent:list', async () => {
    return loadRecentFiles()
  })

  ipcMain.handle('recent:remove', async (_event, filePath: string) => {
    return removeRecentFile(filePath)
  })

  ipcMain.handle('library:get', async () => {
    return loadLibraryData()
  })

  ipcMain.handle('vault:getInfo', async () => {
    return getVaultInfo()
  })

  ipcMain.handle('vault:chooseFolder', async () => {
    try {
      const result = await dialog.showOpenDialog({
        title: '選擇 Knote 資料庫 (Vault) 資料夾（可選 OneDrive / iCloud 同步資料夾）',
        properties: ['openDirectory', 'createDirectory'],
        defaultPath: getVaultProvider().getVaultPath()
      })
      if (result.canceled || result.filePaths.length === 0) {
        return { canceled: true }
      }
      const chosen = result.filePaths[0]
      const switched = switchVaultFolder(chosen)
      return {
        vault: switched.vault,
        migratedCount: switched.migratedCount
      }
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  })

  ipcMain.handle('vault:openInExplorer', async () => {
    await shell.openPath(getVaultProvider().getVaultPath())
  })

  ipcMain.handle(
    'recent:updateMeta',
    async (
      _event,
      filePath: string,
      patch: { folderId?: string | null; starred?: boolean; fileName?: string }
    ) => {
      return updateRecentMeta(filePath, patch)
    }
  )

  ipcMain.handle(
    'folders:create',
    async (_event, name: string, color: string, parentId?: string | null) => {
      return createFolder(name, color, parentId ?? null)
    }
  )

  ipcMain.handle('folders:rename', async (_event, id: string, name: string) => {
    return renameFolder(id, name)
  })

  ipcMain.handle('folders:delete', async (_event, id: string) => {
    return deleteFolder(id)
  })

  ipcMain.handle('notebooks:list', async () => {
    return listNotebooks()
  })

  ipcMain.handle(
    'notebooks:create',
    async (_event, title: string, folderId?: string | null, initialHtml?: string) => {
      return createNotebook(title, folderId ?? null, initialHtml ?? '')
    }
  )

  ipcMain.handle('notebooks:load', async (_event, id: string) => {
    return loadNotebook(id)
  })

  ipcMain.handle('notebooks:save', async (_event, doc: NotebookDoc) => {
    saveNotebook(doc)
    return { ok: true }
  })

  ipcMain.handle(
    'notebooks:updateMeta',
    async (
      _event,
      id: string,
      patch: { title?: string; folderId?: string | null; starred?: boolean }
    ) => {
      return updateNotebookMeta(id, patch)
    }
  )

  ipcMain.handle('notebooks:delete', async (_event, id: string) => {
    return deleteNotebook(id)
  })

  ipcMain.handle('notebooks:findBacklinks', async (_event, docHash: string, pdfPath: string) => {
    return findNotebookBacklinks(docHash, pdfPath)
  })

  ipcMain.handle('settings:setStorageMode', async (_event, mode: StorageMode) => {
    return saveStorageMode(mode)
  })

  ipcMain.handle('app:getPendingLaunchFile', async () => {
    const next = pendingLaunchPdfPath
    pendingLaunchPdfPath = null
    return next
  })

  ipcMain.handle(
    'window:setTitleBarTheme',
    (event, variant: 'library-light' | 'library-dark' | 'doc-light' | 'doc-dark') => {
      applyTitleBarTheme(BrowserWindow.fromWebContents(event.sender), variant)
    }
  )

  ipcMain.handle('window:minimize', (event) => {
    BrowserWindow.fromWebContents(event.sender)?.minimize()
  })

  ipcMain.handle('window:toggleMaximize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return false
    if (win.isMaximized()) {
      win.unmaximize()
      return false
    }
    win.maximize()
    return true
  })

  ipcMain.handle('window:close', (event) => {
    BrowserWindow.fromWebContents(event.sender)?.close()
  })

  ipcMain.handle('window:isMaximized', (event) => {
    return BrowserWindow.fromWebContents(event.sender)?.isMaximized() ?? false
  })

  ipcMain.handle('app:getVersion', () => getKnoteVersion())
  ipcMain.handle('app:consumeJustUpdated', () => consumeJustUpdated())
  ipcMain.handle('clipboard:writeText', (_event, text: string) => {
    if (typeof text === 'string') {
      clipboard.writeText(text)
    }
  })

  ipcMain.handle('clipboard:writeImage', (_event, dataUrl: string): boolean => {
    try {
      if (typeof dataUrl !== 'string' || !dataUrl) return false
      if (dataUrl.startsWith('data:image/')) {
        const img = nativeImage.createFromDataURL(dataUrl)
        if (!img.isEmpty()) {
          clipboard.writeImage(img)
          return true
        }
      } else {
        const buf = readVaultAssetBuffer(dataUrl)
        if (buf) {
          const img = nativeImage.createFromBuffer(buf)
          if (!img.isEmpty()) {
            clipboard.writeImage(img)
            return true
          }
        }
      }
    } catch {
      // ignore clipboard write errors
    }
    return false
  })

  ipcMain.handle('update:getConfig', () => loadUpdateConfig())

  ipcMain.handle('update:saveConfig', (_event, patch: Partial<UpdateConfig>) =>
    saveUpdateConfig(patch)
  )

  ipcMain.handle('update:chooseFolder', async () => {
    const cfg = loadUpdateConfig()
    let fallbackDocs = path.dirname(cfg.localFolder)
    try {
      fallbackDocs = app.getPath('documents')
    } catch {
      // use parent directory fallback
    }
    const res = await dialog.showOpenDialog({
      title: '選擇 Knote 更新資料夾（可放本機或 OneDrive／Google Drive）',
      defaultPath: fs.existsSync(cfg.localFolder) ? cfg.localFolder : fallbackDocs,
      properties: ['openDirectory', 'createDirectory']
    })
    if (res.canceled || res.filePaths.length === 0) return { canceled: true }
    const folderPath = res.filePaths[0]
    saveUpdateConfig({ localFolder: folderPath })
    return { folderPath }
  })

  ipcMain.handle('update:openFolder', async () => {
    const cfg = loadUpdateConfig()
    try {
      fs.mkdirSync(cfg.localFolder, { recursive: true })
    } catch {
      // ignore
    }
    await shell.openPath(cfg.localFolder)
  })

  ipcMain.handle('update:check', async () => checkForUpdates())

  ipcMain.handle('update:download', async () => downloadUpdate())

  ipcMain.handle('update:install', async () => installUpdate())

  ipcMain.handle('update:installFromFile', async () => installUpdateFromFile())

  ipcMain.handle('pdf:export', async (_event, req: ExportPdfRequest): Promise<ExportPdfResult> => {
    try {
      if (!req.pdfPath || !fs.existsSync(req.pdfPath)) {
        return { error: '找不到原始 PDF 檔案，無法匯出。' }
      }

      const cleanBase = (req.annotations.fileName || path.basename(req.pdfPath)).replace(/\.pdf$/i, '')
      const defaultPath = path.join(app.getPath('downloads'), `${cleanBase}_annotated.pdf`)
      const saveResult = await dialog.showSaveDialog({
        title: '匯出已批註的 PDF',
        defaultPath,
        filters: [{ name: 'PDF 檔案', extensions: ['pdf'] }]
      })

      if (saveResult.canceled || !saveResult.filePath) {
        return { canceled: true }
      }

      const origBytes = fs.readFileSync(req.pdfPath)
      const { exportAnnotatedPdfBytes } = await import('./pdfExport')
      const outBytes = await exportAnnotatedPdfBytes(
        new Uint8Array(origBytes),
        req.annotations,
        req.includeMargin,
        req.formulaImages,
        readVaultAssetBuffer
      )
      fs.writeFileSync(saveResult.filePath, outBytes)
      return { outputPath: saveResult.filePath }
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  })

  ipcMain.handle('doc:exportWord', async (_event, req: ExportWordRequest): Promise<ExportPdfResult> => {
    try {
      const baseName = (req.fileName || 'Knote').replace(/\.pdf$/i, '')
      const saveResult = await dialog.showSaveDialog({
        title: '匯出筆記為 Word (.docx)',
        defaultPath: path.join(app.getPath('downloads'), `${baseName}.docx`),
        filters: [{ name: 'Word 文件 (*.docx)', extensions: ['docx'] }]
      })
      if (saveResult.canceled || !saveResult.filePath) {
        return { canceled: true }
      }
      const { exportGlobalNoteToDocxBytes } = await import('./docxExport')
      const docxBytes = exportGlobalNoteToDocxBytes(
        baseName,
        req.globalDoc || '',
        req.globalImages || [],
        req.formulaImages,
        readVaultAssetBuffer,
        { pageLayout: req.pageLayout, cheatSheet: req.cheatSheet }
      )
      fs.writeFileSync(saveResult.filePath, docxBytes)
      return { outputPath: saveResult.filePath }
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  })

  ipcMain.handle(
    'batch:export',
    async (_event, req: BatchExportRequest): Promise<BatchExportResult> => {
      const pdfPaths = Array.isArray(req?.pdfPaths) ? req.pdfPaths : []
      const notebookIds = Array.isArray(req?.notebookIds) ? req.notebookIds : []
      if (pdfPaths.length === 0 && notebookIds.length === 0) {
        return { canceled: true, exportedCount: 0, exportedPaths: [], failed: [] }
      }

      let outputDir = typeof req?.targetDir === 'string' && req.targetDir.trim() ? req.targetDir.trim() : ''
      if (outputDir) {
        fs.mkdirSync(outputDir, { recursive: true })
      } else {
        const pick = await dialog.showOpenDialog({
          title: `選擇批量匯出資料夾（共 ${pdfPaths.length + notebookIds.length} 份檔案）`,
          defaultPath: app.getPath('downloads'),
          properties: ['openDirectory', 'createDirectory']
        })
        if (pick.canceled || pick.filePaths.length === 0) {
          return { canceled: true, exportedCount: 0, exportedPaths: [], failed: [] }
        }
        outputDir = pick.filePaths[0]
      }

      const exportedPaths: string[] = []
      const failed: { name: string; error: string }[] = []
      const recents = loadRecentFiles()
      const recentByPath = new Map(recents.map((r) => [r.filePath.toLowerCase(), r]))

      if (pdfPaths.length > 0) {
        const { exportAnnotatedPdfBytes } = await import('./pdfExport')
        for (const pdfPath of pdfPaths) {
          const rec = recentByPath.get(pdfPath.toLowerCase())
          const displayName = rec?.fileName || path.basename(pdfPath) || 'PDF'
          try {
            if (!pdfPath || !fs.existsSync(pdfPath)) {
              failed.push({ name: displayName, error: '找不到原始 PDF 檔案' })
              continue
            }
            const origBytes = fs.readFileSync(pdfPath)
            const docHash = rec?.docHash || computePdfHash(origBytes)
            const annotations = loadAnnotations(docHash, pdfPath, displayName)
            const hasMarginContent = Object.values(annotations.pageDocs || {}).some(
              (html) =>
                typeof html === 'string' &&
                html.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim().length > 0
            )
            const includeMargin =
              typeof req.includeMargin === 'boolean' ? req.includeMargin : hasMarginContent
            const outBytes = await exportAnnotatedPdfBytes(
              new Uint8Array(origBytes),
              annotations,
              includeMargin,
              req.formulaImages,
              readVaultAssetBuffer
            )
            const cleanBase = displayName.replace(/\.pdf$/i, '')
            const outPath = resolveUniqueExportPath(outputDir, `${cleanBase}_annotated`, '.pdf')
            fs.writeFileSync(outPath, outBytes)
            exportedPaths.push(outPath)
          } catch (err) {
            failed.push({
              name: displayName,
              error: err instanceof Error ? err.message : String(err)
            })
          }
        }
      }

      if (notebookIds.length > 0) {
        const { exportGlobalNoteToDocxBytes } = await import('./docxExport')
        for (const nbId of notebookIds) {
          let nbTitle = nbId
          try {
            const nb = loadNotebook(nbId)
            if (!nb) {
              failed.push({ name: nbTitle, error: '找不到筆記資料' })
              continue
            }
            nbTitle = nb.title || '未命名筆記'
            const docxBytes = exportGlobalNoteToDocxBytes(
              nbTitle,
              nb.content || '',
              nb.images || [],
              req.formulaImages,
              readVaultAssetBuffer
            )
            const outPath = resolveUniqueExportPath(outputDir, nbTitle, '.docx')
            fs.writeFileSync(outPath, docxBytes)
            exportedPaths.push(outPath)
          } catch (err) {
            failed.push({
              name: nbTitle,
              error: err instanceof Error ? err.message : String(err)
            })
          }
        }
      }

      return {
        outputDir,
        exportedCount: exportedPaths.length,
        exportedPaths,
        failed
      }
    }
  )

  ipcMain.handle('shell:openPath', async (_event, targetPath: string) => {
    if (typeof targetPath === 'string' && targetPath.trim() && fs.existsSync(targetPath)) {
      await shell.openPath(targetPath)
    }
  })
}

function resolveAppIconPath(): string | undefined {
  const candidates = [
    path.join(__dirname, '../../build/icon.ico'),
    path.join(process.resourcesPath, 'icon.ico'),
    path.join(app.getAppPath(), 'build/icon.ico')
  ]
  for (const p of candidates) {
    if (fs.existsSync(p)) return p
  }
  return undefined
}

interface WindowState {
  x?: number
  y?: number
  width: number
  height: number
  isMaximized?: boolean
}

function getWindowStatePath(): string {
  return path.join(app.getPath('userData'), 'window-state.json')
}

function loadWindowState(): WindowState {
  const fallback: WindowState = { width: 1380, height: 880, isMaximized: false }
  if (IS_SMOKE_TEST) return fallback
  try {
    const file = getWindowStatePath()
    if (!fs.existsSync(file)) return fallback
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8')) as Partial<WindowState>
    const width = Math.max(480, Math.min(3840, Number(parsed.width) || 1380))
    const height = Math.max(420, Math.min(2160, Number(parsed.height) || 880))
    const state: WindowState = { width, height, isMaximized: Boolean(parsed.isMaximized) }
    if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
      const displays = screen.getAllDisplays()
      const visible = displays.some((d) => {
        const wa = d.workArea
        const overlapX = Math.min(parsed.x! + width, wa.x + wa.width) - Math.max(parsed.x!, wa.x)
        const overlapY = Math.min(parsed.y! + height, wa.y + wa.height) - Math.max(parsed.y!, wa.y)
        return overlapX >= 120 && overlapY >= 80
      })
      if (visible) {
        state.x = parsed.x
        state.y = parsed.y
      }
    }
    return state
  } catch {
    return fallback
  }
}

function saveWindowState(win: BrowserWindow): void {
  if (IS_SMOKE_TEST || win.isDestroyed()) return
  try {
    const isMaximized = win.isMaximized()
    const b = isMaximized ? win.getNormalBounds() : win.getBounds()
    if (b.width < 480 || b.height < 420) return
    writeJsonAtomic(getWindowStatePath(), {
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      isMaximized
    })
  } catch {
    // ignore window state write errors
  }
}

function createWindow(): BrowserWindow {
  const iconPath = resolveAppIconPath()
  const winState = loadWindowState()
  const mainWindow = new BrowserWindow({
    width: winState.width,
    height: winState.height,
    ...(typeof winState.x === 'number' && typeof winState.y === 'number'
      ? { x: winState.x, y: winState.y }
      : {}),
    minWidth: 480,
    minHeight: 420,
    show: false,
    title: 'Knote',
    icon: iconPath,
    autoHideMenuBar: true,
    ...getWindowChromeOptions(),
    backgroundColor: '#f6f7f9',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  mainWindowRef = mainWindow

  if (!IS_SMOKE_TEST) {
    let revealed = false
    const revealWindow = () => {
      if (revealed || mainWindow.isDestroyed()) return
      revealed = true
      if (winState.isMaximized) {
        mainWindow.maximize()
      }
      mainWindow.show()
    }
    mainWindow.once('ready-to-show', revealWindow)
    // Safety fallback so window always appears promptly even if first paint is delayed
    setTimeout(revealWindow, 600)
  }

  // Persist window bounds cleanly on resize / move
  let boundsTimer: NodeJS.Timeout | null = null
  const scheduleBoundsSave = () => {
    if (boundsTimer) clearTimeout(boundsTimer)
    boundsTimer = setTimeout(() => {
      boundsTimer = null
      saveWindowState(mainWindow)
    }, 350)
  }
  mainWindow.on('resize', scheduleBoundsSave)
  mainWindow.on('move', scheduleBoundsSave)

  // Native right-click context menu for Copy / Cut / Paste / Select All across PDF text & editors
  mainWindow.webContents.on('context-menu', (_event, params) => {
    const hasSelection = Boolean(params.selectionText && params.selectionText.trim().length > 0)
    if (!hasSelection && !params.isEditable) return
    const template: Electron.MenuItemConstructorOptions[] = []
    if (params.isEditable) {
      template.push({ label: '復原', role: 'undo', enabled: params.editFlags.canUndo })
      template.push({ label: '重做', role: 'redo', enabled: params.editFlags.canRedo })
      template.push({ type: 'separator' })
      template.push({ label: '剪下', role: 'cut', enabled: params.editFlags.canCut })
    }
    if (hasSelection) {
      template.push({ label: '複製', role: 'copy', enabled: params.editFlags.canCopy })
      if (!params.isEditable) {
        template.push({
          label: '螢光標記',
          click: () => {
            if (!mainWindow.isDestroyed()) {
              mainWindow.webContents
                .executeJavaScript(
                  "window.dispatchEvent(new CustomEvent('lecturenote:highlight-selection'))"
                )
                .catch(() => undefined)
            }
          }
        })
        template.push({
          label: '連結到右側筆記（寫註解）',
          click: () => {
            if (!mainWindow.isDestroyed()) {
              mainWindow.webContents
                .executeJavaScript(
                  "window.dispatchEvent(new CustomEvent('lecturenote:link-selection-to-note'))"
                )
                .catch(() => undefined)
            }
          }
        })
        template.push({
          label: '連結到筆記已有文字',
          click: () => {
            if (!mainWindow.isDestroyed()) {
              mainWindow.webContents
                .executeJavaScript(
                  "window.dispatchEvent(new CustomEvent('lecturenote:lock-selection-for-note-link'))"
                )
                .catch(() => undefined)
            }
          }
        })
      }
    }
    if (params.isEditable) {
      template.push({ label: '貼上', role: 'paste', enabled: params.editFlags.canPaste })
    }
    template.push({ type: 'separator' })
    template.push({ label: '全選', role: 'selectAll', enabled: params.editFlags.canSelectAll })
    const menu = Menu.buildFromTemplate(template)
    menu.popup({ window: mainWindow })
  })

  // Security: prevent external links from hijacking the Electron window; open in OS browser instead
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url).catch(() => undefined)
    }
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const cur = mainWindow.webContents.getURL()
    const devUrl = process.env['ELECTRON_RENDERER_URL']
    const isDevUrl = Boolean(devUrl && url.startsWith(devUrl))
    if (url !== cur && !url.startsWith('file://') && !isDevUrl) {
      event.preventDefault()
      if (/^https?:\/\//i.test(url)) {
        shell.openExternal(url).catch(() => undefined)
      }
    }
  })

  // Flush pending renderer saves cleanly before closing the window
  let closeConfirmed = false
  let closeFallbackTimer: NodeJS.Timeout | null = null
  const onFlushDone = () => {
    if (closeFallbackTimer) {
      clearTimeout(closeFallbackTimer)
      closeFallbackTimer = null
    }
    closeConfirmed = true
    if (!mainWindow.isDestroyed()) {
      mainWindow.close()
    }
  }
  ipcMain.on('app:flush-done', onFlushDone)

  mainWindow.on('close', (e) => {
    if (boundsTimer) {
      clearTimeout(boundsTimer)
      boundsTimer = null
    }
    saveWindowState(mainWindow)
    if (!IS_SMOKE_TEST && !closeConfirmed && !mainWindow.webContents.isDestroyed()) {
      e.preventDefault()
      try {
        mainWindow.webContents.send('app:before-close')
      } catch {
        closeConfirmed = true
        mainWindow.close()
        return
      }
      if (!closeFallbackTimer) {
        closeFallbackTimer = setTimeout(() => {
          closeFallbackTimer = null
          closeConfirmed = true
          if (!mainWindow.isDestroyed()) {
            mainWindow.close()
          }
        }, 1200)
      }
    }
  })

  mainWindow.on('closed', () => {
    ipcMain.removeListener('app:flush-done', onFlushDone)
    if (closeFallbackTimer) {
      clearTimeout(closeFallbackTimer)
      closeFallbackTimer = null
    }
    if (boundsTimer) {
      clearTimeout(boundsTimer)
      boundsTimer = null
    }
    if (mainWindowRef === mainWindow) mainWindowRef = null
  })

  mainWindow.on('maximize', () => {
    mainWindow.webContents.send('window:maximized-changed', true)
  })
  mainWindow.on('unmaximize', () => {
    mainWindow.webContents.send('window:maximized-changed', false)
  })
  // Windows mouse side buttons (XButton1 Back / XButton2 Forward)
  mainWindow.on('app-command', (_event, cmd) => {
    if (cmd === 'browser-backward') {
      mainWindow.webContents.send('nav:history', 'back')
    } else if (cmd === 'browser-forward') {
      mainWindow.webContents.send('nav:history', 'forward')
    }
  })
  // macOS trackpad 2-finger swipe back/forward
  mainWindow.on('swipe', (_event, direction) => {
    if (direction === 'left') {
      mainWindow.webContents.send('nav:history', 'back')
    } else if (direction === 'right') {
      mainWindow.webContents.send('nav:history', 'forward')
    }
  })

  if (IS_SMOKE_TEST) {
    const errors: string[] = []
    const timer = setTimeout(() => {
      console.error('SMOKE TEST TIMEOUT')
      app.exit(1)
    }, 25000)

    mainWindow.webContents.on('console-message', (_event, level, message) => {
      if (level >= 2) {
        errors.push(`Renderer console error: ${message}`)
      }
    })

    mainWindow.webContents.on('render-process-gone', (_event, details) => {
      clearTimeout(timer)
      console.error('Renderer process gone:', details)
      app.exit(1)
    })

    mainWindow.webContents.on('did-fail-load', (_event, code, desc) => {
      clearTimeout(timer)
      console.error('Failed to load renderer:', code, desc)
      app.exit(1)
    })

    mainWindow.webContents.on('did-finish-load', async () => {
      try {
        const result = await mainWindow.webContents.executeJavaScript(`
          (async () => {
            const wait = (ms) => new Promise((r) => setTimeout(r, ms));
            for (let i = 0; i < 60; i++) {
              if (document.querySelector('.app-shell')) break;
              await wait(100);
            }
            const rootLen = document.getElementById('root')?.innerHTML.trim().length || 0;
            const hasApi =
              typeof window.api?.importPdfsDialog === 'function' &&
              typeof window.api?.batchExport === 'function' &&
              typeof window.api?.getVaultInfo === 'function';
            const hasLibrary = Boolean(document.querySelector('.arc-library-view'));
            const sample = await window.api.openSamplePdf();
            const sampleBytes = sample?.data?.length || 0;
            return { rootLen, hasApi, hasLibrary, sampleBytes };
          })()
        `)

        clearTimeout(timer)
        if (errors.length > 0) {
          console.error('SMOKE TEST FAILED with console errors:\n' + errors.join('\n'))
          app.exit(1)
          return
        }
        if (!result.hasApi || result.rootLen === 0 || !result.hasLibrary || result.sampleBytes === 0) {
          console.error('SMOKE TEST FAILED:', JSON.stringify(result))
          app.exit(1)
          return
        }
        console.log('SMOKE TEST PASSED:', JSON.stringify(result))
        app.exit(0)
      } catch (err) {
        clearTimeout(timer)
        console.error('SMOKE TEST EXCEPTION:', err)
        app.exit(1)
      }
    })
  }

  if (process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }

  return mainWindow
}

process.on('uncaughtException', (err) => {
  console.error('Main process uncaughtException:', err)
  if (IS_SMOKE_TEST) app.exit(1)
})

app.whenReady().then(() => {
  // Initialize Vault early (triggers seamless one-time legacy AppData migration if needed)
  getVaultProvider()
  registerAssetProtocol()
  registerIpcHandlers()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
