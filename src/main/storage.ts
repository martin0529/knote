import { app } from 'electron'
import fs from 'fs'
import path from 'path'
import type {
  AppSettings,
  CourseFolder,
  LibraryData,
  NotebookBacklink,
  NotebookDoc,
  NotebookSummary,
  OpenedPdfPayload,
  PdfAnnotationDoc,
  RecentFileEntry,
  StorageMode,
  VaultInfo
} from '../shared/types'
import { getDefaultVaultPath, getPlatformInfo } from './platform'
import {
  computePdfHash,
  createEmptyAnnotationDoc,
  ensureDir,
  LocalVaultStorageProvider,
  writeJsonAtomic
} from './vault'

export { computePdfHash, createEmptyAnnotationDoc }

interface BootstrapConfig {
  vaultPath: string
}

let activeProvider: LocalVaultStorageProvider | null = null

function getBootstrapPath(): string {
  const dir = app.getPath('userData')
  ensureDir(dir)
  return path.join(dir, 'bootstrap.json')
}

function loadBootstrapVaultPath(): string {
  const bp = getBootstrapPath()
  if (fs.existsSync(bp)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(bp, 'utf-8')) as Partial<BootstrapConfig>
      if (parsed.vaultPath && typeof parsed.vaultPath === 'string') {
        return parsed.vaultPath
      }
    } catch {
      // fall through to default
    }
  }
  return getDefaultVaultPath()
}

function saveBootstrapVaultPath(vaultPath: string): void {
  writeJsonAtomic(getBootstrapPath(), { vaultPath: path.resolve(vaultPath) })
}

export function getVaultProvider(): LocalVaultStorageProvider {
  if (!activeProvider) {
    const vaultPath = loadBootstrapVaultPath()
    activeProvider = new LocalVaultStorageProvider(vaultPath)
    // Seamless one-time zero-loss migration from legacy AppData storage
    activeProvider.migrateLegacyAppDataIfNeeded(app.getPath('userData'))
    if (!fs.existsSync(getBootstrapPath())) {
      saveBootstrapVaultPath(vaultPath)
    }
  }
  return activeProvider
}

export function getVaultInfo(): VaultInfo {
  const stats = getVaultProvider().getVaultStats()
  const plat = getPlatformInfo()
  return {
    ...stats,
    platform: plat.platform,
    modKey: plat.modKey
  }
}

export function switchVaultFolder(targetFolder: string): { vault: VaultInfo; migratedCount: number } {
  const resolved = path.resolve(targetFolder)
  const current = getVaultProvider()
  let migratedCount = 0

  // If the chosen folder does NOT already contain an existing LectureNote Vault, copy our current Vault into it!
  if (!fs.existsSync(path.join(resolved, 'library.json'))) {
    migratedCount = current.copyVaultContentsTo(resolved)
  }

  saveBootstrapVaultPath(resolved)
  activeProvider = new LocalVaultStorageProvider(resolved)
  return {
    vault: getVaultInfo(),
    migratedCount
  }
}

export function resolveVaultAssetFilePath(assetUrl: string): string | null {
  return getVaultProvider().resolveAssetFilePath(assetUrl)
}

export function readVaultAssetBuffer(urlOrDataUrl: string): Buffer | null {
  return getVaultProvider().readAssetBuffer(urlOrDataUrl)
}

export function importPdfFromPath(sourcePath: string): OpenedPdfPayload | null {
  return getVaultProvider().importPdfFromPath(sourcePath)
}

export function importPdfBuffer(
  buffer: Buffer,
  fileName: string,
  originalPath?: string
): OpenedPdfPayload {
  return getVaultProvider().importPdfBuffer(buffer, fileName, originalPath)
}

export function openPdfByHash(docHash: string, fallbackPath?: string): OpenedPdfPayload | null {
  return getVaultProvider().openPdfByHash(docHash, fallbackPath)
}

export function loadAnnotations(
  docHash: string,
  filePath: string,
  fileName: string
): PdfAnnotationDoc {
  return getVaultProvider().loadAnnotations(docHash, filePath, fileName)
}

export function saveAnnotations(doc: PdfAnnotationDoc): void {
  getVaultProvider().saveAnnotations(doc)
}

export function loadRecentFiles(): RecentFileEntry[] {
  return getVaultProvider().listRecentFiles()
}

export function updateRecentMeta(
  filePath: string,
  patch: { folderId?: string | null; starred?: boolean; fileName?: string }
): RecentFileEntry[] {
  return getVaultProvider().updateRecentMeta(filePath, patch)
}

export function removeRecentFile(filePath: string): RecentFileEntry[] {
  return getVaultProvider().removeRecentFile(filePath)
}

export function loadFolders(): CourseFolder[] {
  return getVaultProvider().listFolders()
}

export function createFolder(
  name: string,
  color: string,
  parentId: string | null = null
): CourseFolder[] {
  return getVaultProvider().createFolder(name, color, parentId)
}

export function renameFolder(id: string, name: string): CourseFolder[] {
  return getVaultProvider().renameFolder(id, name)
}

export function deleteFolder(id: string): LibraryData {
  const res = getVaultProvider().deleteFolder(id)
  return {
    ...res,
    settings: loadSettings(),
    vault: getVaultInfo()
  }
}

export function listNotebooks(): NotebookSummary[] {
  return getVaultProvider().listNotebooks()
}

export function createNotebook(
  title: string,
  folderId: string | null = null,
  initialHtml = ''
): NotebookDoc {
  return getVaultProvider().createNotebook(title, folderId, initialHtml)
}

export function loadNotebook(id: string): NotebookDoc | null {
  return getVaultProvider().loadNotebook(id)
}

export function saveNotebook(doc: NotebookDoc): void {
  getVaultProvider().saveNotebook(doc)
}

export function updateNotebookMeta(
  id: string,
  patch: { title?: string; folderId?: string | null; starred?: boolean }
): NotebookSummary[] {
  return getVaultProvider().updateNotebookMeta(id, patch)
}

export function deleteNotebook(id: string): NotebookSummary[] {
  return getVaultProvider().deleteNotebook(id)
}

export function findNotebookBacklinks(docHash: string, pdfPath: string): NotebookBacklink[] {
  return getVaultProvider().findNotebookBacklinks(docHash, pdfPath)
}

export function loadSettings(): AppSettings {
  return { storageMode: 'adjacent' }
}

export function saveStorageMode(storageMode: StorageMode): AppSettings {
  return { storageMode }
}

export function loadLibraryData(): LibraryData {
  return {
    recentFiles: loadRecentFiles(),
    folders: loadFolders(),
    notebooks: listNotebooks(),
    settings: loadSettings(),
    vault: getVaultInfo()
  }
}
