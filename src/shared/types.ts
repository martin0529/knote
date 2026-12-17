export type NoteColor = 'transparent' | 'white' | 'yellow' | 'blue' | 'green' | 'pink'
export type HighlightColor = 'yellow' | 'green' | 'blue' | 'pink'
export type NoteFontSize = 'sm' | 'md' | 'lg'
export type TapeColor = 'blue' | 'yellow' | 'pink' | 'mint'
export type DrawingKind = 'pen' | 'arrow' | 'rect' | 'ellipse'
export type StorageMode = 'appdata' | 'adjacent'

export type EditorMode =
  | 'select'
  | 'highlight'
  | 'type'
  | 'link'
  | 'crop'
  | 'pen'
  | 'arrow'
  | 'rect'
  | 'ellipse'
  | 'tape'
  | 'eraser'

export interface TextNote {
  id: string
  page: number
  xRatio: number
  yRatio: number
  widthRatio: number
  content: string
  color: NoteColor
  fontSize: NoteFontSize
  createdAt: number
  updatedAt: number
}

export interface HighlightRect {
  xRatio: number
  yRatio: number
  widthRatio: number
  heightRatio: number
}

export interface HighlightItem {
  id: string
  page: number
  rects: HighlightRect[]
  text: string
  color: HighlightColor
  noteId?: string
  createdAt: number
}

export interface ArrowLink {
  id: string
  page: number
  sourceNoteId?: string
  sourceAnchorId?: string
  sourceText?: string
  manualSource?: boolean
  sourceXRatio: number
  sourceYRatio: number
  targetXRatio: number
  targetYRatio: number
  targetText?: string
  targetRects?: HighlightRect[]
  color: string
  createdAt: number
}

export interface GlobalLink {
  id: string
  page: number
  sourceText?: string
  targetText?: string
  targetRects?: HighlightRect[]
  createdAt: number
}

export interface FloatingImage {
  id: string
  scope: 'slide' | 'global'
  page?: number
  sourcePage: number
  sourcePdfPath?: string
  sourcePdfName?: string
  sourceDocHash?: string
  sourceRect?: HighlightRect
  dataUrl: string
  xRatio: number
  yRatio: number
  widthRatio: number
  zLayer?: 'front' | 'back'
  createdAt: number
}

export interface CrossPdfLink {
  id: string
  targetType: 'pdf' | 'notebook'
  pdfPath?: string
  pdfName?: string
  docHash?: string
  page?: number
  targetText?: string
  targetRects?: HighlightRect[]
  notebookId?: string
  notebookTitle?: string
  sourceText?: string
  createdAt: number
}

export interface NotebookDoc {
  id: string
  title: string
  folderId?: string | null
  starred?: boolean
  content: string
  links: CrossPdfLink[]
  images: FloatingImage[]
  createdAt: number
  updatedAt: number
}

export interface NotebookSummary {
  id: string
  title: string
  folderId?: string | null
  starred?: boolean
  linkCount: number
  createdAt: number
  updatedAt: number
}

export interface NotebookBacklink {
  notebookId: string
  notebookTitle: string
  link: CrossPdfLink
}

export interface DrawingPoint {
  xRatio: number
  yRatio: number
}

export interface DrawingItem {
  id: string
  page: number
  kind: DrawingKind
  color: string
  strokeWidth: number
  points?: DrawingPoint[]
  rect?: HighlightRect
  createdAt: number
}

export interface TapeItem {
  id: string
  page: number
  rect: HighlightRect
  color: TapeColor
  createdAt: number
}

export interface PdfAnnotationDoc {
  version: 1
  docHash: string
  fileName: string
  lastPdfPath: string
  marginEnabled: boolean
  notes: TextNote[]
  highlights: HighlightItem[]
  pageDocs: Record<number, string>
  links: ArrowLink[]
  globalDoc: string
  globalLinks: GlobalLink[]
  slideImages: FloatingImage[]
  globalImages: FloatingImage[]
  drawings: DrawingItem[]
  tapes: TapeItem[]
  updatedAt: number
}

export interface CourseFolder {
  id: string
  name: string
  color: string
  parentId?: string | null
  createdAt: number
}

export interface AppSettings {
  storageMode: StorageMode
}

export interface RecentFileEntry {
  filePath: string
  fileName: string
  docHash: string
  noteCount: number
  highlightCount: number
  lastOpenedAt: number
  folderId?: string | null
  starred?: boolean
}

export interface VaultInfo {
  vaultPath: string
  pdfCount: number
  notebookCount: number
  assetCount: number
  platform: 'win32' | 'darwin' | 'linux'
  modKey: string
}

export interface LibraryData {
  recentFiles: RecentFileEntry[]
  folders: CourseFolder[]
  notebooks: NotebookSummary[]
  settings: AppSettings
  vault: VaultInfo
}

export interface OpenedPdfPayload {
  filePath: string
  fileName: string
  docHash: string
  data: Uint8Array
  annotations: PdfAnnotationDoc
}

export interface ExportPdfRequest {
  pdfPath: string
  annotations: PdfAnnotationDoc
  includeMargin: boolean
  formulaImages?: Record<string, string>
}

export interface ExportWordRequest {
  fileName: string
  globalDoc: string
  globalImages: FloatingImage[]
  formulaImages?: Record<string, string>
  pageLayout?: {
    pageSize: 'a4' | 'letter' | 'wide' | 'cheatsheet'
    columns?: 1 | 2 | 3
  }
  cheatSheet?: {
    enabled: boolean
    columns: 1 | 2 | 3
  }
}

export interface ExportPdfResult {
  canceled?: boolean
  outputPath?: string
  error?: string
}

export type UpdateSourceMode = 'both' | 'github' | 'folder'

export interface UpdateConfig {
  mode: UpdateSourceMode
  githubRepo: string
  localFolder: string
  autoCheckOnStart: boolean
}

export type UpdateState =
  | 'idle'
  | 'checking'
  | 'available'
  | 'up-to-date'
  | 'downloading'
  | 'ready'
  | 'error'

export interface UpdateStatus {
  state: UpdateState
  currentVersion: string
  latestVersion?: string
  source?: 'github' | 'folder' | 'manual'
  releaseNotes?: string
  publishedAt?: string
  downloadUrl?: string
  installerPath?: string
  fileName?: string
  percent?: number
  transferredBytes?: number
  totalBytes?: number
  checkedAt?: number
  error?: string
}

export interface BatchImportPdfsResult {
  canceled?: boolean
  importedCount: number
  importedPdfCount?: number
  importedNoteCount?: number
  importedPaths: string[]
  importedNotebookIds?: string[]
  /** Returned only when importing a single PDF so it opens immediately without sending huge buffers for multi-file batches */
  firstPayload?: OpenedPdfPayload | null
  /** Returned only when importing a single Word / Markdown / Text document */
  firstNotebook?: NotebookDoc | null
  failed: { filePath: string; error: string }[]
}

export interface BatchExportRequest {
  pdfPaths: string[]
  notebookIds: string[]
  includeMargin?: boolean
  formulaImages?: Record<string, string>
  /** Optional direct target folder; if omitted, opens OS folder picker */
  targetDir?: string
}

export interface BatchExportResult {
  canceled?: boolean
  outputDir?: string
  exportedCount: number
  exportedPaths: string[]
  failed: { name: string; error: string }[]
}

export interface ElectronApi {
  openPdfDialog: () => Promise<OpenedPdfPayload | null>
  importPdfsDialog: (folderId?: string | null) => Promise<BatchImportPdfsResult>
  importPdfPaths: (filePaths: string[], folderId?: string | null) => Promise<BatchImportPdfsResult>
  openPdfPath: (filePath: string) => Promise<OpenedPdfPayload | null>
  readPdfFileBytes: (filePath: string) => Promise<Uint8Array | null>
  getPdfThumbUrl: (docHash: string) => Promise<string | null>
  savePdfThumb: (docHash: string, dataUrl: string) => Promise<string | null>
  openPdfByHash: (docHash: string, fallbackPath?: string) => Promise<OpenedPdfPayload | null>
  openSamplePdf: () => Promise<OpenedPdfPayload>
  saveAnnotations: (doc: PdfAnnotationDoc) => Promise<{ ok: boolean }>
  listRecentFiles: () => Promise<RecentFileEntry[]>
  removeRecentFile: (filePath: string) => Promise<RecentFileEntry[]>
  getLibraryData: () => Promise<LibraryData>
  getVaultInfo: () => Promise<VaultInfo>
  chooseVaultFolder: () => Promise<{ canceled?: boolean; vault?: VaultInfo; migratedCount?: number; error?: string }>
  openVaultInExplorer: () => Promise<void>
  updateRecentMeta: (
    filePath: string,
    patch: { folderId?: string | null; starred?: boolean; fileName?: string }
  ) => Promise<RecentFileEntry[]>
  createFolder: (name: string, color: string, parentId?: string | null) => Promise<CourseFolder[]>
  renameFolder: (id: string, name: string) => Promise<CourseFolder[]>
  deleteFolder: (id: string) => Promise<LibraryData>
  listNotebooks: () => Promise<NotebookSummary[]>
  createNotebook: (title: string, folderId?: string | null, initialHtml?: string) => Promise<NotebookDoc>
  loadNotebook: (id: string) => Promise<NotebookDoc | null>
  saveNotebook: (doc: NotebookDoc) => Promise<{ ok: boolean }>
  updateNotebookMeta: (
    id: string,
    patch: { title?: string; folderId?: string | null; starred?: boolean }
  ) => Promise<NotebookSummary[]>
  deleteNotebook: (id: string) => Promise<NotebookSummary[]>
  findNotebookBacklinks: (docHash: string, pdfPath: string) => Promise<NotebookBacklink[]>
  setStorageMode: (mode: StorageMode) => Promise<AppSettings>
  getPendingLaunchFile: () => Promise<string | null>
  onOpenFileFromOS: (callback: (filePath: string) => void) => () => void
  exportPdf: (req: ExportPdfRequest) => Promise<ExportPdfResult>
  exportWord: (req: ExportWordRequest) => Promise<ExportPdfResult>
  batchExport: (req: BatchExportRequest) => Promise<BatchExportResult>
  openPathInExplorer: (targetPath: string) => Promise<void>
  getPathForFile: (file: File) => string
  setTitleBarTheme: (
    variant: 'library-light' | 'library-dark' | 'doc-light' | 'doc-dark'
  ) => Promise<void>
  windowMinimize: () => Promise<void>
  windowToggleMaximize: () => Promise<boolean>
  windowClose: () => Promise<void>
  windowIsMaximized: () => Promise<boolean>
  onWindowMaximizedChange: (callback: (maximized: boolean) => void) => () => void
  onNavHistory: (callback: (direction: 'back' | 'forward') => void) => () => void
  onBeforeClose: (callback: () => void) => () => void
  notifyFlushDone: () => void
  getAppVersion: () => Promise<string>
  consumeJustUpdated: () => Promise<boolean>
  writeClipboardText: (text: string) => Promise<void>
  writeClipboardImage: (dataUrl: string) => Promise<boolean>
  getUpdateConfig: () => Promise<UpdateConfig>
  saveUpdateConfig: (patch: Partial<UpdateConfig>) => Promise<UpdateConfig>
  chooseUpdateFolder: () => Promise<{ canceled?: boolean; folderPath?: string }>
  openUpdateFolder: () => Promise<void>
  checkForUpdates: () => Promise<UpdateStatus>
  downloadUpdate: () => Promise<UpdateStatus>
  installUpdate: () => Promise<{ ok: boolean; error?: string }>
  installUpdateFromFile: () => Promise<{ canceled?: boolean; ok?: boolean; error?: string }>
  onUpdateStatus: (callback: (status: UpdateStatus) => void) => () => void
}
