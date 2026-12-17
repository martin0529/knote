import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type {
  BatchExportRequest,
  ElectronApi,
  ExportPdfRequest,
  ExportWordRequest,
  NotebookDoc,
  PdfAnnotationDoc,
  StorageMode,
  UpdateConfig,
  UpdateStatus
} from '../shared/types'

const api: ElectronApi = {
  openPdfDialog: () => ipcRenderer.invoke('pdf:openDialog'),
  importPdfsDialog: (folderId?: string | null) =>
    ipcRenderer.invoke('pdf:importManyDialog', folderId ?? null),
  importPdfPaths: (filePaths: string[], folderId?: string | null) =>
    ipcRenderer.invoke('pdf:importManyPaths', filePaths, folderId ?? null),
  openPdfPath: (filePath: string) => ipcRenderer.invoke('pdf:openPath', filePath),
  readPdfFileBytes: (filePath: string) => ipcRenderer.invoke('pdf:readFileBytes', filePath),
  getPdfThumbUrl: (docHash: string) => ipcRenderer.invoke('pdf:getThumbUrl', docHash),
  savePdfThumb: (docHash: string, dataUrl: string) =>
    ipcRenderer.invoke('pdf:saveThumb', docHash, dataUrl),
  openPdfByHash: (docHash: string, fallbackPath?: string) =>
    ipcRenderer.invoke('pdf:openByHash', docHash, fallbackPath),
  openSamplePdf: () => ipcRenderer.invoke('pdf:openSample'),
  saveAnnotations: (doc: PdfAnnotationDoc) => ipcRenderer.invoke('notes:save', doc),
  listRecentFiles: () => ipcRenderer.invoke('recent:list'),
  removeRecentFile: (filePath: string) => ipcRenderer.invoke('recent:remove', filePath),
  getLibraryData: () => ipcRenderer.invoke('library:get'),
  getVaultInfo: () => ipcRenderer.invoke('vault:getInfo'),
  chooseVaultFolder: () => ipcRenderer.invoke('vault:chooseFolder'),
  openVaultInExplorer: () => ipcRenderer.invoke('vault:openInExplorer'),
  updateRecentMeta: (
    filePath: string,
    patch: { folderId?: string | null; starred?: boolean; fileName?: string }
  ) => ipcRenderer.invoke('recent:updateMeta', filePath, patch),
  createFolder: (name: string, color: string, parentId?: string | null) =>
    ipcRenderer.invoke('folders:create', name, color, parentId ?? null),
  renameFolder: (id: string, name: string) => ipcRenderer.invoke('folders:rename', id, name),
  deleteFolder: (id: string) => ipcRenderer.invoke('folders:delete', id),
  listNotebooks: () => ipcRenderer.invoke('notebooks:list'),
  createNotebook: (title: string, folderId?: string | null, initialHtml?: string) =>
    ipcRenderer.invoke('notebooks:create', title, folderId ?? null, initialHtml ?? ''),
  loadNotebook: (id: string) => ipcRenderer.invoke('notebooks:load', id),
  saveNotebook: (doc: NotebookDoc) => ipcRenderer.invoke('notebooks:save', doc),
  updateNotebookMeta: (
    id: string,
    patch: { title?: string; folderId?: string | null; starred?: boolean }
  ) => ipcRenderer.invoke('notebooks:updateMeta', id, patch),
  deleteNotebook: (id: string) => ipcRenderer.invoke('notebooks:delete', id),
  findNotebookBacklinks: (docHash: string, pdfPath: string) =>
    ipcRenderer.invoke('notebooks:findBacklinks', docHash, pdfPath),
  setStorageMode: (mode: StorageMode) => ipcRenderer.invoke('settings:setStorageMode', mode),
  getPendingLaunchFile: () => ipcRenderer.invoke('app:getPendingLaunchFile'),
  onOpenFileFromOS: (callback: (filePath: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, filePath: string) => callback(filePath)
    ipcRenderer.on('os:open-pdf', listener)
    return () => ipcRenderer.removeListener('os:open-pdf', listener)
  },
  exportPdf: (req: ExportPdfRequest) => ipcRenderer.invoke('pdf:export', req),
  exportWord: (req: ExportWordRequest) => ipcRenderer.invoke('doc:exportWord', req),
  batchExport: (req: BatchExportRequest) => ipcRenderer.invoke('batch:export', req),
  openPathInExplorer: (targetPath: string) => ipcRenderer.invoke('shell:openPath', targetPath),
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
  setTitleBarTheme: (variant: 'library-light' | 'library-dark' | 'doc-light' | 'doc-dark') =>
    ipcRenderer.invoke('window:setTitleBarTheme', variant),
  windowMinimize: () => ipcRenderer.invoke('window:minimize'),
  windowToggleMaximize: () => ipcRenderer.invoke('window:toggleMaximize'),
  windowClose: () => ipcRenderer.invoke('window:close'),
  windowIsMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  onWindowMaximizedChange: (callback: (maximized: boolean) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, maximized: boolean) => callback(maximized)
    ipcRenderer.on('window:maximized-changed', listener)
    return () => ipcRenderer.removeListener('window:maximized-changed', listener)
  },
  onNavHistory: (callback: (direction: 'back' | 'forward') => void) => {
    const listener = (_event: Electron.IpcRendererEvent, direction: 'back' | 'forward') =>
      callback(direction)
    ipcRenderer.on('nav:history', listener)
    return () => ipcRenderer.removeListener('nav:history', listener)
  },
  onBeforeClose: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on('app:before-close', listener)
    return () => ipcRenderer.removeListener('app:before-close', listener)
  },
  notifyFlushDone: () => ipcRenderer.send('app:flush-done'),
  getAppVersion: () => ipcRenderer.invoke('app:getVersion'),
  consumeJustUpdated: () => ipcRenderer.invoke('app:consumeJustUpdated'),
  writeClipboardText: (text: string) => ipcRenderer.invoke('clipboard:writeText', text),
  writeClipboardImage: (dataUrl: string) => ipcRenderer.invoke('clipboard:writeImage', dataUrl),
  getUpdateConfig: () => ipcRenderer.invoke('update:getConfig'),
  saveUpdateConfig: (patch: Partial<UpdateConfig>) => ipcRenderer.invoke('update:saveConfig', patch),
  chooseUpdateFolder: () => ipcRenderer.invoke('update:chooseFolder'),
  openUpdateFolder: () => ipcRenderer.invoke('update:openFolder'),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  downloadUpdate: () => ipcRenderer.invoke('update:download'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  installUpdateFromFile: () => ipcRenderer.invoke('update:installFromFile'),
  onUpdateStatus: (callback: (status: UpdateStatus) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: UpdateStatus) => callback(status)
    ipcRenderer.on('update:status', listener)
    return () => ipcRenderer.removeListener('update:status', listener)
  }
}

contextBridge.exposeInMainWorld('api', api)
