import { create } from 'zustand'
import {
  DEFAULT_SHORTCUTS,
  loadSavedShortcuts,
  saveShortcuts,
  type ShortcutActionId,
  type ShortcutMap
} from '../utils/shortcuts'
import type {
  ArrowLink,
  CrossPdfLink,
  DrawingItem,
  DrawingKind,
  DrawingPoint,
  EditorMode,
  FloatingImage,
  GlobalLink,
  HighlightColor,
  HighlightItem,
  HighlightRect,
  NoteColor,
  NoteFontSize,
  NotebookBacklink,
  NotebookDoc,
  NotebookSummary,
  OpenedPdfPayload,
  PdfAnnotationDoc,
  StorageMode,
  TapeColor,
  TapeItem,
  TextNote
} from '@shared/types'

const prunedCrossLinksCache = new Map<string, CrossPdfLink>()
const prunedMarginLinksCache = new Map<string, ArrowLink>()
const prunedGlobalLinksCache = new Map<string, GlobalLink>()

function cacheSetBounded<T>(cache: Map<string, T>, key: string, value: T): void {
  cache.set(key, value)
  if (cache.size > 100) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
}

function extractAttrValues(html: string, attrName: string): Set<string> {
  const out = new Set<string>()
  if (!html) return out
  const re = new RegExp(`${attrName}=["']([^"']+)["']`, 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(html)) !== null) {
    if (m[1]) out.add(m[1])
  }
  return out
}

function extractCompactAnnotationTexts(html: string): Map<string, string> {
  const out = new Map<string, string>()
  if (!html || !html.includes('data-compact="1"')) return out
  const spanRe = /<span\b([^>]*?)>[\s\S]*?<\/span>/gi
  let m: RegExpExecArray | null
  while ((m = spanRe.exec(html)) !== null) {
    const attrs = m[1]
    if (!/\bdata-compact="1"/.test(attrs)) continue
    const idMatch = /\bdata-global-link-id="([^"]+)"/.exec(attrs)
    if (!idMatch?.[1]) continue
    const afterStart = spanRe.lastIndex
    const rest = html.slice(afterStart, afterStart + 400)
    const boundary = /(<\/(?:p|li|h[1-6]|div|td|th|blockquote)>|<br\s*\/?>|<span\b[^>]*\bgn-global-link\b)/i.exec(
      rest
    )
    const rawSlice = boundary ? rest.slice(0, boundary.index) : rest
    const plain = rawSlice
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60)
    out.set(idMatch[1], plain)
  }
  return out
}

interface Snapshot {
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
}

export interface SearchMatch {
  id: string
  page: number
  text: string
  rect: HighlightRect
}

export interface OpenTabState {
  id: string
  filePath: string
  fileName: string
  docHash: string
  pdfData: Uint8Array | null
  numPages: number
  currentPage: number
  scale: number
  marginEnabled: boolean
  globalNoteOpen: boolean
  dirtyVersion: number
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
  past: Snapshot[]
  future: Snapshot[]
}

export interface PendingLinkTarget {
  page: number
  xRatio: number
  yRatio: number
  text?: string
  rects?: HighlightRect[]
}

export interface PendingWordAnchor {
  scope: 'margin' | 'global'
  page?: number
  anchorId: string
  text: string
}

export interface PulsedRegion {
  page: number
  rects: HighlightRect[]
}

export interface PendingCrossJump {
  pdfPath?: string
  docHash?: string
  page: number
  rects?: HighlightRect[]
}

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error'
export type AccentTheme = 'indigo' | 'terracotta' | 'cobalt' | 'sage' | 'graphite'
export type ArcFrameTint = 'slate' | 'sage' | 'sand' | 'lavender'
export type NoteLayoutMode = 'paged' | 'flow'
export type NotePageSize = 'a4' | 'letter' | 'wide' | 'cheatsheet'
export type CheatSheetColumns = 1 | 2 | 3
export type NotePaperTexture = 'blank' | 'warm' | 'dotted' | 'lined'
export type NoteZoomMode = 'fit' | 'custom'

export const NOTE_ZOOM_STOPS = [25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 225, 250] as const

function readNumPref(key: string, min: number, max: number, fallback: number): number {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return fallback
    const num = Number(raw)
    if (!Number.isFinite(num)) return fallback
    return Math.round(Math.max(min, Math.min(max, num)))
  } catch {
    return fallback
  }
}

function readPref<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const v = window.localStorage.getItem(key) as T | null
    return v && allowed.includes(v) ? v : fallback
  } catch {
    return fallback
  }
}

function writePref(key: string, val: string): void {
  try {
    window.localStorage.setItem(key, val)
  } catch {
    // ignore
  }
}

interface NoteStoreState {
  // Multi-tab state
  tabs: OpenTabState[]
  activeTabId: string | null
  viewingLibrary: boolean

  // Standalone Cross-PDF Notebook state (multi-tab, persists across ALL PDF tabs!)
  openNotebooks: NotebookDoc[]
  activeNotebookId: string | null
  activeNotebook: NotebookDoc | null
  notebooksList: NotebookSummary[]
  standaloneNotebookOpen: boolean
  notebookDirtyVersion: number
  currentPdfBacklinks: NotebookBacklink[]
  pendingCrossJump: PendingCrossJump | null

  // Active document state (hydrated from active tab)
  filePath: string | null
  fileName: string | null
  docHash: string | null
  pdfData: Uint8Array | null
  numPages: number
  currentPage: number
  isLoaded: boolean
  dirtyVersion: number

  // Active annotations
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
  past: Snapshot[]
  future: Snapshot[]

  // UI state
  mode: EditorMode
  activeNoteColor: NoteColor
  activeHighlightColor: HighlightColor
  activeDrawColor: string
  activeDrawWidth: number
  activeTapeColor: TapeColor
  activeDocTextColor: string
  activeDocBgColor: string
  activeMarginPage: number
  activeEditorTarget: 'margin' | 'global'
  scale: number
  globalScale: number
  marginEnabled: boolean
  globalNoteOpen: boolean
  showLinkHighlights: boolean
  studyMode: boolean
  revealedTapeIds: Record<string, boolean>
  leftSidebarOpen: boolean
  leftSidebarTab: 'thumbnails' | 'outline'
  sidebarOpen: boolean
  searchOpen: boolean
  searchQuery: string
  searchMatches: SearchMatch[]
  activeSearchIndex: number
  storageMode: StorageMode
  theme: 'light' | 'dark'
  accentTheme: AccentTheme
  arcFrameTint: ArcFrameTint
  arcRailCollapsed: boolean
  libraryViewMode: 'list' | 'grid'
  showStatusHud: boolean
  showZoomHud: boolean
  showSelectionQuickbar: boolean
  shortcuts: ShortcutMap
  commandPaletteOpen: boolean
  libraryNav: 'all' | 'starred' | string
  noteLayoutMode: NoteLayoutMode
  notePageSize: NotePageSize
  cheatSheetColumns: CheatSheetColumns
  notePaperTexture: NotePaperTexture
  keepLightPaperInDark: boolean
  noteZoomMode: NoteZoomMode
  noteZoomPct: number
  showNoteRuler: boolean
  selectedNoteId: string | null
  editingNoteId: string | null
  highlightedPulseId: string | null
  pulsedRegion: PulsedRegion | null
  linkingFromNoteId: string | null
  linkingFromMarginPage: number | null
  pendingWordAnchor: PendingWordAnchor | null
  pendingLinkTarget: PendingLinkTarget | null
  saveStatus: SaveStatus

  // Standalone Cross-PDF Notebook actions (Multi-Tab!)
  setNotebooksList: (list: NotebookSummary[]) => void
  setActiveNotebook: (doc: NotebookDoc | null, openStandalone?: boolean) => void
  switchNotebookTab: (id: string) => void
  closeNotebookTab: (id: string) => void
  reorderNotebookTabs: (fromId: string, toId: string, position?: 'before' | 'after') => void
  setStandaloneNotebookOpen: (open: boolean) => void
  updateNotebookContent: (html: string) => void
  updateNotebookTitle: (title: string) => void
  addCrossPdfLink: (params: Omit<CrossPdfLink, 'id' | 'createdAt'> & { id?: string }) => string
  deleteCrossPdfLink: (id: string) => void
  unlinkCrossPdfLink: (notebookId: string, linkId: string, cleanedHtml?: string) => void
  setCurrentPdfBacklinks: (links: NotebookBacklink[]) => void
  setPendingCrossJump: (jump: PendingCrossJump | null) => void
  resetWorkspaceForVaultSwitch: () => void

  // Multi-tab & Document Actions
  openPdf: (payload: OpenedPdfPayload) => void
  restoreLazyTabs: (entries: { filePath: string; fileName: string; docHash: string }[]) => void
  switchTab: (tabId: string) => void
  closeTab: (tabId: string) => void
  closeOtherTabs: (keepId?: string) => void
  reorderTabs: (fromId: string, toId: string, position?: 'before' | 'after') => void
  renamePdfTab: (filePath: string, fileName: string) => void
  syncNotebookTitle: (id: string, title: string) => void
  showLibrary: () => void
  returnToWorkspace: () => void
  closePdf: () => void
  setNumPages: (n: number) => void
  setCurrentPage: (page: number) => void
  setMode: (mode: EditorMode) => void
  setActiveNoteColor: (color: NoteColor) => void
  setActiveHighlightColor: (color: HighlightColor) => void
  setActiveDrawColor: (color: string) => void
  setActiveDrawWidth: (width: number) => void
  setActiveTapeColor: (color: TapeColor) => void
  setActiveDocTextColor: (color: string) => void
  setActiveDocBgColor: (color: string) => void
  setActiveMarginPage: (page: number) => void
  setActiveEditorTarget: (target: 'margin' | 'global') => void
  setScale: (scale: number) => void
  setGlobalScale: (scale: number) => void
  toggleMargin: () => void
  toggleGlobalNote: () => void
  setGlobalNoteOpen: (open: boolean) => void
  toggleLinkHighlights: () => void
  toggleStudyMode: () => void
  toggleTapeReveal: (id: string) => void
  revealAllTapes: () => void
  hideAllTapes: () => void
  toggleLeftSidebar: () => void
  setLeftSidebarTab: (tab: 'thumbnails' | 'outline') => void
  toggleSidebar: () => void
  setSearchOpen: (open: boolean) => void
  setSearchQuery: (q: string) => void
  setSearchMatches: (matches: SearchMatch[]) => void
  setActiveSearchIndex: (idx: number) => void
  setStorageModeState: (mode: StorageMode) => void
  toggleTheme: () => void
  setTheme: (theme: 'light' | 'dark') => void
  setAccentTheme: (accent: AccentTheme) => void
  setArcFrameTint: (tint: ArcFrameTint) => void
  toggleArcRail: () => void
  setArcRailCollapsed: (collapsed: boolean) => void
  setLibraryViewMode: (mode: 'list' | 'grid') => void
  setShowStatusHud: (show: boolean) => void
  setShowZoomHud: (show: boolean) => void
  setShowSelectionQuickbar: (show: boolean) => void
  setShortcut: (action: ShortcutActionId, binding: string) => void
  resetShortcuts: () => void
  setCommandPaletteOpen: (open: boolean) => void
  setLibraryNav: (nav: 'all' | 'starred' | string) => void
  setNoteLayoutMode: (mode: NoteLayoutMode) => void
  setNotePageSize: (size: NotePageSize) => void
  setCheatSheetColumns: (cols: CheatSheetColumns) => void
  setNotePaperTexture: (tex: NotePaperTexture) => void
  setKeepLightPaperInDark: (val: boolean) => void
  setNoteZoomMode: (mode: NoteZoomMode) => void
  setNoteZoomPct: (pct: number) => void
  stepNoteZoom: (dir: -1 | 1, currentEffectivePct?: number) => void
  resetNoteZoomFit: () => void
  setShowNoteRuler: (show: boolean) => void
  selectNote: (id: string | null) => void
  setEditingNote: (id: string | null) => void
  setLinkingFromNoteId: (id: string | null) => void
  setLinkingFromMarginPage: (page: number | null) => void
  setPendingWordAnchor: (anchor: PendingWordAnchor | null) => void
  setPendingLinkTarget: (target: PendingLinkTarget | null) => void
  cancelLinking: () => void
  pulseItem: (id: string) => void
  pulseSlideRegion: (page: number, rects: HighlightRect[]) => void
  setSaveStatus: (status: SaveStatus) => void

  addNote: (params: {
    page: number
    xRatio: number
    yRatio: number
    widthRatio?: number
    content?: string
    color?: NoteColor
    fontSize?: NoteFontSize
    startEditing?: boolean
  }) => string
  updateNote: (
    id: string,
    patch: Partial<
      Pick<TextNote, 'content' | 'color' | 'fontSize' | 'xRatio' | 'yRatio' | 'widthRatio'>
    >,
    recordHistory?: boolean
  ) => void
  moveNote: (id: string, xRatio: number, yRatio: number) => void
  resizeNote: (id: string, widthRatio: number) => void
  deleteNote: (id: string) => void

  addHighlight: (params: {
    page: number
    rects: HighlightRect[]
    text: string
    color?: HighlightColor
    noteId?: string
  }) => string
  deleteHighlight: (id: string) => void

  setPageDoc: (page: number, content: string, recordHistory?: boolean) => void
  setGlobalDoc: (content: string, recordHistory?: boolean) => void

  addLink: (params: {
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
    color?: string
  }) => string
  updateLink: (
    id: string,
    patch: Partial<
      Pick<
        ArrowLink,
        'sourceXRatio' | 'sourceYRatio' | 'targetXRatio' | 'targetYRatio' | 'manualSource' | 'targetRects'
      >
    >
  ) => void
  deleteLink: (id: string) => void

  addGlobalLink: (params: {
    id?: string
    page: number
    sourceText?: string
    targetText?: string
    targetRects?: HighlightRect[]
  }) => string
  deleteGlobalLink: (id: string) => void

  addFloatingImage: (params: {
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
    widthRatio?: number
  }) => string
  moveFloatingImage: (scope: 'slide' | 'global', id: string, xRatio: number, yRatio: number) => void
  resizeFloatingImage: (scope: 'slide' | 'global', id: string, widthRatio: number) => void
  setFloatingImageLayer: (scope: 'slide' | 'global', id: string, zLayer: 'front' | 'back') => void
  deleteFloatingImage: (scope: 'slide' | 'global', id: string) => void

  addDrawing: (params: {
    page: number
    kind: DrawingKind
    color?: string
    strokeWidth?: number
    points?: DrawingPoint[]
    rect?: HighlightRect
  }) => string
  deleteDrawing: (id: string) => void

  addTape: (params: { page: number; rect: HighlightRect; color?: TapeColor }) => string
  deleteTape: (id: string) => void

  undo: () => void
  redo: () => void
  toAnnotationDoc: () => PdfAnnotationDoc | null
}

const MAX_HISTORY = 50

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
}

function pushHistory(state: NoteStoreState): Snapshot[] {
  const snap: Snapshot = {
    notes: state.notes,
    highlights: state.highlights,
    pageDocs: { ...state.pageDocs },
    links: state.links,
    globalDoc: state.globalDoc,
    globalLinks: state.globalLinks,
    slideImages: state.slideImages,
    globalImages: state.globalImages,
    drawings: state.drawings,
    tapes: state.tapes
  }
  const next = [...state.past, snap]
  return next.length > MAX_HISTORY ? next.slice(next.length - MAX_HISTORY) : next
}

function snapshotActiveTabIntoList(state: NoteStoreState): OpenTabState[] {
  if (!state.activeTabId || !state.filePath || !state.docHash || !state.pdfData) {
    return state.tabs
  }
  return state.tabs.map((tab) =>
    tab.id === state.activeTabId
      ? {
          ...tab,
          numPages: state.numPages,
          currentPage: state.currentPage,
          scale: state.scale,
          marginEnabled: state.marginEnabled,
          globalNoteOpen: state.globalNoteOpen,
          dirtyVersion: state.dirtyVersion,
          notes: state.notes,
          highlights: state.highlights,
          pageDocs: state.pageDocs,
          links: state.links,
          globalDoc: state.globalDoc,
          globalLinks: state.globalLinks,
          slideImages: state.slideImages,
          globalImages: state.globalImages,
          drawings: state.drawings,
          tapes: state.tapes,
          past: state.past,
          future: state.future
        }
      : tab
  )
}

function reorderById<T extends { id: string }>(
  list: T[],
  fromId: string,
  toId: string,
  position: 'before' | 'after' = 'before'
): T[] {
  if (!fromId || !toId || fromId === toId) return list
  const fromIdx = list.findIndex((item) => item.id === fromId)
  if (fromIdx === -1) return list
  const next = list.slice()
  const [moved] = next.splice(fromIdx, 1)
  const toIdx = next.findIndex((item) => item.id === toId)
  if (toIdx === -1) return list
  const insertIdx = position === 'after' ? toIdx + 1 : toIdx
  next.splice(insertIdx, 0, moved)
  return next
}

function hydrateFromTab(tab: OpenTabState): Partial<NoteStoreState> {
  return {
    activeTabId: tab.id,
    viewingLibrary: false,
    standaloneNotebookOpen: false,
    isLoaded: true,
    filePath: tab.filePath,
    fileName: tab.fileName,
    docHash: tab.docHash,
    pdfData: tab.pdfData,
    numPages: tab.numPages,
    currentPage: tab.currentPage,
    activeMarginPage: tab.currentPage,
    scale: tab.scale,
    marginEnabled: tab.marginEnabled,
    dirtyVersion: tab.dirtyVersion,
    notes: tab.notes,
    highlights: tab.highlights,
    pageDocs: tab.pageDocs,
    links: tab.links,
    globalDoc: tab.globalDoc,
    globalLinks: tab.globalLinks,
    slideImages: tab.slideImages,
    globalImages: tab.globalImages,
    drawings: tab.drawings,
    tapes: tab.tapes,
    past: tab.past,
    future: tab.future,
    selectedNoteId: null,
    editingNoteId: null,
    linkingFromNoteId: null,
    linkingFromMarginPage: null,
    pendingWordAnchor: null,
    pendingLinkTarget: null,
    searchMatches: [],
    activeSearchIndex: 0,
    revealedTapeIds: {},
    saveStatus: 'saved'
  }
}

export const useNoteStore = create<NoteStoreState>((set, get) => ({
  tabs: [],
  activeTabId: null,
  viewingLibrary: true,

  openNotebooks: [],
  activeNotebookId: null,
  activeNotebook: null,
  notebooksList: [],
  standaloneNotebookOpen: false,
  notebookDirtyVersion: 0,
  currentPdfBacklinks: [],
  pendingCrossJump: null,

  filePath: null,
  fileName: null,
  docHash: null,
  pdfData: null,
  numPages: 0,
  currentPage: 1,
  isLoaded: false,
  dirtyVersion: 0,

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
  past: [],
  future: [],

  mode: 'select',
  activeNoteColor: 'transparent',
  activeHighlightColor: 'yellow',
  activeDrawColor: '#dc2626',
  activeDrawWidth: 2.5,
  activeTapeColor: 'blue',
  activeDocTextColor: '#1c2430',
  activeDocBgColor: 'transparent',
  activeMarginPage: 1,
  activeEditorTarget: 'margin',
  scale: 1.15,
  globalScale: 1.0,
  marginEnabled: false,
  globalNoteOpen: false,
  showLinkHighlights: true,
  studyMode: false,
  revealedTapeIds: {},
  leftSidebarOpen: false,
  leftSidebarTab: 'thumbnails',
  sidebarOpen: false,
  searchOpen: false,
  searchQuery: '',
  searchMatches: [],
  activeSearchIndex: 0,
  storageMode: 'appdata',
  theme: readPref<'light' | 'dark'>('knote_theme_v1', ['light', 'dark'] as const, 'light'),
  accentTheme: readPref<AccentTheme>(
    'knote_accent_v2',
    ['indigo', 'terracotta', 'cobalt', 'sage', 'graphite'] as const,
    'indigo'
  ),
  arcFrameTint: readPref<ArcFrameTint>(
    'knote_arc_tint',
    ['slate', 'sage', 'sand', 'lavender'] as const,
    'slate'
  ),
  arcRailCollapsed: readPref<'0' | '1'>('knote_arc_collapsed', ['0', '1'] as const, '0') === '1',
  libraryViewMode: readPref<'list' | 'grid'>('knote_library_view_v1', ['list', 'grid'] as const, 'list'),
  showStatusHud: readPref<'0' | '1'>('knote_show_status_hud', ['0', '1'] as const, '1') === '1',
  showZoomHud: readPref<'0' | '1'>('knote_show_zoom_hud', ['0', '1'] as const, '1') === '1',
  showSelectionQuickbar:
    readPref<'0' | '1'>('knote_show_selection_quickbar', ['0', '1'] as const, '0') === '1',
  shortcuts: loadSavedShortcuts(),
  commandPaletteOpen: false,
  libraryNav: 'all',
  noteLayoutMode: readPref<NoteLayoutMode>(
    'knote_note_layout',
    ['paged', 'flow'] as const,
    'paged'
  ),
  notePageSize: readPref<NotePageSize>(
    'knote_note_size',
    ['a4', 'letter', 'wide', 'cheatsheet'] as const,
    'a4'
  ),
  cheatSheetColumns: Number(readPref<'1' | '2' | '3'>('knote_cs_cols', ['1', '2', '3'] as const, '2')) as CheatSheetColumns,
  notePaperTexture: readPref<NotePaperTexture>(
    'knote_note_texture',
    ['blank', 'warm', 'dotted', 'lined'] as const,
    'blank'
  ),
  noteZoomMode: readPref<NoteZoomMode>(
    'knote_note_zoom_mode',
    ['fit', 'custom'] as const,
    'fit'
  ),
  noteZoomPct: readNumPref('knote_note_zoom_pct', 25, 250, 100),
  showNoteRuler: readPref<'0' | '1'>('knote_note_ruler', ['0', '1'] as const, '1') === '1',
  keepLightPaperInDark:
    readPref<'0' | '1'>('knote_light_paper_in_dark', ['0', '1'] as const, '0') === '1',
  selectedNoteId: null,
  editingNoteId: null,
  highlightedPulseId: null,
  pulsedRegion: null,
  linkingFromNoteId: null,
  linkingFromMarginPage: null,
  pendingWordAnchor: null,
  pendingLinkTarget: null,
  saveStatus: 'idle',

  setNotebooksList: (notebooksList) => set({ notebooksList }),

  setActiveNotebook: (doc, openStandalone = false) =>
    set((s) => {
      if (!doc) {
        return {
          activeNotebook: null,
          activeNotebookId: null,
          standaloneNotebookOpen: false
        }
      }
      const exists = s.openNotebooks.some((n) => n.id === doc.id)
      const nextOpen = exists
        ? s.openNotebooks.map((n) => (n.id === doc.id ? doc : n))
        : [...s.openNotebooks, doc]
      return {
        openNotebooks: nextOpen,
        activeNotebookId: doc.id,
        activeNotebook: doc,
        standaloneNotebookOpen: openStandalone ? true : s.standaloneNotebookOpen,
        viewingLibrary: openStandalone ? false : s.viewingLibrary,
        globalNoteOpen: !openStandalone ? true : s.globalNoteOpen,
        activeEditorTarget: 'global'
      }
    }),

  switchNotebookTab: (id) =>
    set((s) => {
      const target = s.openNotebooks.find((n) => n.id === id)
      if (!target) return s
      return {
        activeNotebookId: target.id,
        activeNotebook: target,
        activeEditorTarget: 'global'
      }
    }),

  closeNotebookTab: (id) =>
    set((s) => {
      const idx = s.openNotebooks.findIndex((n) => n.id === id)
      if (idx === -1) return s
      const remaining = s.openNotebooks.filter((n) => n.id !== id)
      if (remaining.length === 0) {
        return {
          openNotebooks: [],
          activeNotebookId: null,
          activeNotebook: null,
          standaloneNotebookOpen: false,
          viewingLibrary: s.standaloneNotebookOpen && s.tabs.length === 0 ? true : s.viewingLibrary
        }
      }
      if (s.activeNotebookId === id) {
        const nextActive = remaining[Math.min(idx, remaining.length - 1)]
        return {
          openNotebooks: remaining,
          activeNotebookId: nextActive.id,
          activeNotebook: nextActive
        }
      }
      return { openNotebooks: remaining }
    }),

  reorderNotebookTabs: (fromId, toId, position = 'before') =>
    set((s) => {
      const reordered = reorderById(s.openNotebooks, fromId, toId, position)
      if (reordered === s.openNotebooks) return s
      return { openNotebooks: reordered }
    }),

  setStandaloneNotebookOpen: (open) =>
    set((s) => ({
      standaloneNotebookOpen: open,
      viewingLibrary: open ? false : s.tabs.length === 0 ? true : s.viewingLibrary
    })),

  updateNotebookContent: (html) =>
    set((s) => {
      if (!s.activeNotebook) return s
      const prevHtml = s.activeNotebook.content || ''
      const prevPdfIds = extractAttrValues(prevHtml, 'data-global-link-id')
      const alivePdfIds = extractAttrValues(html, 'data-global-link-id')
      const compactTexts = extractCompactAnnotationTexts(html)
      const now = Date.now()

      let linksChanged = false
      const nextLinks: CrossPdfLink[] = []
      const survivingPdfIds = new Set<string>()

      for (const link of s.activeNotebook.links) {
        if (link.targetType === 'pdf') {
          const isAlive = alivePdfIds.has(link.id)
          const wasInPrev = prevPdfIds.has(link.id)
          const settled = now - (link.createdAt || 0) > 600
          if (!isAlive && (wasInPrev || settled)) {
            cacheSetBounded(prunedCrossLinksCache, `${s.activeNotebook.id}:${link.id}`, link)
            linksChanged = true
            continue
          }
          survivingPdfIds.add(link.id)
          if (compactTexts.has(link.id)) {
            const nextNoteText = compactTexts.get(link.id) || ''
            if (nextNoteText !== (link.sourceText || '')) {
              linksChanged = true
              nextLinks.push({ ...link, sourceText: nextNoteText })
              continue
            }
          }
        }
        nextLinks.push(link)
      }

      // Restore via Ctrl+Z Undo if a deleted link badge reappears in the HTML!
      for (const id of alivePdfIds) {
        if (!survivingPdfIds.has(id)) {
          const cached = prunedCrossLinksCache.get(`${s.activeNotebook.id}:${id}`)
          if (cached) {
            nextLinks.push(cached)
            survivingPdfIds.add(id)
            linksChanged = true
          }
        }
      }

      const updated: NotebookDoc = {
        ...s.activeNotebook,
        content: html,
        links: linksChanged ? nextLinks : s.activeNotebook.links,
        updatedAt: now
      }

      let nextBacklinks = s.currentPdfBacklinks
      let nextNotebooksList = s.notebooksList
      if (linksChanged) {
        const matchesCurrentPdf = (l: CrossPdfLink) =>
          l.targetType === 'pdf' &&
          Boolean(
            (s.docHash && l.docHash === s.docHash) ||
              (l.pdfPath && s.filePath && l.pdfPath.toLowerCase() === s.filePath.toLowerCase())
          )
        const others = s.currentPdfBacklinks.filter((b) => b.notebookId !== updated.id)
        const currentOnes = nextLinks
          .filter(matchesCurrentPdf)
          .map((link) => ({ notebookId: updated.id, notebookTitle: updated.title, link }))
        nextBacklinks = [...others, ...currentOnes]
        nextNotebooksList = s.notebooksList.map((n) =>
          n.id === updated.id ? { ...n, linkCount: nextLinks.length, updatedAt: now } : n
        )
      }

      return {
        activeNotebook: updated,
        openNotebooks: s.openNotebooks.map((n) => (n.id === updated.id ? updated : n)),
        notebooksList: nextNotebooksList,
        currentPdfBacklinks: nextBacklinks,
        notebookDirtyVersion: s.notebookDirtyVersion + 1
      }
    }),

  updateNotebookTitle: (title) =>
    set((s) => {
      if (!s.activeNotebook) return s
      const updated: NotebookDoc = {
        ...s.activeNotebook,
        title,
        updatedAt: Date.now()
      }
      return {
        activeNotebook: updated,
        openNotebooks: s.openNotebooks.map((n) => (n.id === updated.id ? updated : n)),
        notebooksList: s.notebooksList.map((n) =>
          n.id === updated.id ? { ...n, title } : n
        ),
        notebookDirtyVersion: s.notebookDirtyVersion + 1
      }
    }),

  addCrossPdfLink: ({ id: forcedId, ...rest }) => {
    const id = forcedId || makeId('xlink')
    const item: CrossPdfLink = {
      id,
      ...rest,
      sourceText: rest.sourceText?.trim(),
      targetText: rest.targetText?.trim(),
      createdAt: Date.now()
    }
    set((s) => {
      if (!s.activeNotebook) return s
      const nextNb: NotebookDoc = {
        ...s.activeNotebook,
        links: [...s.activeNotebook.links, item],
        updatedAt: Date.now()
      }
      const nextBacklinks =
        item.targetType === 'pdf' &&
        s.docHash &&
        (item.docHash === s.docHash ||
          (item.pdfPath && s.filePath && item.pdfPath.toLowerCase() === s.filePath.toLowerCase()))
          ? [
              ...s.currentPdfBacklinks,
              { notebookId: nextNb.id, notebookTitle: nextNb.title, link: item }
            ]
          : s.currentPdfBacklinks
      return {
        activeNotebook: nextNb,
        openNotebooks: s.openNotebooks.map((n) => (n.id === nextNb.id ? nextNb : n)),
        currentPdfBacklinks: nextBacklinks,
        pendingWordAnchor: null,
        pendingLinkTarget: null,
        notebookDirtyVersion: s.notebookDirtyVersion + 1
      }
    })
    return id
  },

  deleteCrossPdfLink: (id) =>
    set((s) => {
      if (!s.activeNotebook) return s
      const nextNb: NotebookDoc = {
        ...s.activeNotebook,
        links: s.activeNotebook.links.filter((l) => l.id !== id),
        updatedAt: Date.now()
      }
      return {
        activeNotebook: nextNb,
        openNotebooks: s.openNotebooks.map((n) => (n.id === nextNb.id ? nextNb : n)),
        currentPdfBacklinks: s.currentPdfBacklinks.filter((b) => b.link.id !== id),
        notebookDirtyVersion: s.notebookDirtyVersion + 1
      }
    }),

  unlinkCrossPdfLink: (notebookId, linkId, cleanedHtml) =>
    set((s) => {
      const now = Date.now()
      let touchedActive = false
      let nextActive = s.activeNotebook
      let nextLinkCount: number | null = null

      const patchNb = (nb: NotebookDoc): NotebookDoc => {
        if (nb.id !== notebookId) return nb
        const nextLinks = nb.links.filter((l) => l.id !== linkId)
        nextLinkCount = nextLinks.length
        return {
          ...nb,
          content: cleanedHtml !== undefined ? cleanedHtml : nb.content,
          links: nextLinks,
          updatedAt: now
        }
      }

      if (s.activeNotebook && s.activeNotebook.id === notebookId) {
        nextActive = patchNb(s.activeNotebook)
        touchedActive = true
      }

      const nextOpen = s.openNotebooks.map(patchNb)
      const nextBacklinks = s.currentPdfBacklinks.filter(
        (b) => !(b.notebookId === notebookId && b.link.id === linkId)
      )
      const nextList =
        nextLinkCount !== null
          ? s.notebooksList.map((n) =>
              n.id === notebookId ? { ...n, linkCount: nextLinkCount!, updatedAt: now } : n
            )
          : s.notebooksList

      return {
        activeNotebook: nextActive,
        openNotebooks: nextOpen,
        currentPdfBacklinks: nextBacklinks,
        notebooksList: nextList,
        notebookDirtyVersion: touchedActive ? s.notebookDirtyVersion + 1 : s.notebookDirtyVersion
      }
    }),

  setCurrentPdfBacklinks: (currentPdfBacklinks) => set({ currentPdfBacklinks }),
  setPendingCrossJump: (pendingCrossJump) => set({ pendingCrossJump }),

  openPdf: (payload) => {
    const state = get()
    const savedTabs = snapshotActiveTabIntoList(state)
    const existingIdx = savedTabs.findIndex(
      (t) => t.filePath.toLowerCase() === payload.filePath.toLowerCase()
    )

    if (existingIdx !== -1) {
      const existing = savedTabs[existingIdx]
      // If this tab was restored as a lazy stub (pdfData === null), hydrate it in place
      if (!existing.pdfData) {
        const hydratedTab: OpenTabState = {
          ...existing,
          fileName: payload.fileName,
          docHash: payload.docHash,
          pdfData: payload.data,
          marginEnabled: payload.annotations.marginEnabled ?? false,
          notes: payload.annotations.notes ?? [],
          highlights: payload.annotations.highlights ?? [],
          pageDocs: payload.annotations.pageDocs ?? {},
          links: payload.annotations.links ?? [],
          globalDoc: payload.annotations.globalDoc ?? '',
          globalLinks: payload.annotations.globalLinks ?? [],
          slideImages: payload.annotations.slideImages ?? [],
          globalImages: payload.annotations.globalImages ?? [],
          drawings: payload.annotations.drawings ?? [],
          tapes: payload.annotations.tapes ?? []
        }
        const nextTabs = savedTabs.slice()
        nextTabs[existingIdx] = hydratedTab
        set({
          tabs: nextTabs,
          ...hydrateFromTab(hydratedTab)
        })
        return
      }
      set({
        tabs: savedTabs,
        ...hydrateFromTab(existing)
      })
      return
    }

    const newTab: OpenTabState = {
      id: makeId('tab'),
      filePath: payload.filePath,
      fileName: payload.fileName,
      docHash: payload.docHash,
      pdfData: payload.data,
      numPages: 0,
      currentPage: 1,
      scale: 1.15,
      marginEnabled: payload.annotations.marginEnabled ?? false,
      globalNoteOpen: false,
      dirtyVersion: 0,
      notes: payload.annotations.notes ?? [],
      highlights: payload.annotations.highlights ?? [],
      pageDocs: payload.annotations.pageDocs ?? {},
      links: payload.annotations.links ?? [],
      globalDoc: payload.annotations.globalDoc ?? '',
      globalLinks: payload.annotations.globalLinks ?? [],
      slideImages: payload.annotations.slideImages ?? [],
      globalImages: payload.annotations.globalImages ?? [],
      drawings: payload.annotations.drawings ?? [],
      tapes: payload.annotations.tapes ?? [],
      past: [],
      future: []
    }

    const nextTabs = [...savedTabs, newTab]
    set({
      tabs: nextTabs,
      ...hydrateFromTab(newTab)
    })
  },

  restoreLazyTabs: (entries) => {
    if (!entries || entries.length === 0) return
    set((state) => {
      const existingPaths = new Set(state.tabs.map((t) => t.filePath.toLowerCase()))
      const stubs: OpenTabState[] = []
      for (const entry of entries) {
        if (!entry.filePath) continue
        const key = entry.filePath.toLowerCase()
        if (existingPaths.has(key)) continue
        existingPaths.add(key)
        stubs.push({
          id: makeId('tab'),
          filePath: entry.filePath,
          fileName: entry.fileName,
          docHash: entry.docHash,
          pdfData: null,
          numPages: 0,
          currentPage: 1,
          scale: 1.15,
          marginEnabled: false,
          globalNoteOpen: false,
          dirtyVersion: 0,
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
          past: [],
          future: []
        })
      }
      if (stubs.length === 0) return state
      return { tabs: [...state.tabs, ...stubs] }
    })
  },

  renamePdfTab: (targetPath, newName) => {
    const trimmed = newName.trim()
    if (!trimmed) return
    const normalized = trimmed.toLowerCase().endsWith('.pdf') ? trimmed : `${trimmed}.pdf`
    const normTarget = targetPath.toLowerCase()
    set((state) => {
      const nextTabs = state.tabs.map((t) =>
        t.filePath.toLowerCase() === normTarget ? { ...t, fileName: normalized } : t
      )
      const activeMatches = state.filePath?.toLowerCase() === normTarget
      return {
        tabs: nextTabs,
        fileName: activeMatches ? normalized : state.fileName
      }
    })
  },

  syncNotebookTitle: (id, title) => {
    const trimmed = title.trim()
    if (!trimmed) return
    set((state) => ({
      openNotebooks: state.openNotebooks.map((n) => (n.id === id ? { ...n, title: trimmed } : n)),
      activeNotebook:
        state.activeNotebook && state.activeNotebook.id === id
          ? { ...state.activeNotebook, title: trimmed }
          : state.activeNotebook,
      notebooksList: state.notebooksList.map((n) => (n.id === id ? { ...n, title: trimmed } : n))
    }))
  },

  switchTab: (tabId) => {
    const state = get()
    if (state.activeTabId === tabId && !state.viewingLibrary && !state.standaloneNotebookOpen) return
    const savedTabs = snapshotActiveTabIntoList(state)
    const target = savedTabs.find((t) => t.id === tabId)
    if (!target) return
    set({
      tabs: savedTabs,
      ...hydrateFromTab(target)
    })
  },

  closeTab: (tabId) => {
    const state = get()
    const savedTabs = snapshotActiveTabIntoList(state)
    const idx = savedTabs.findIndex((t) => t.id === tabId)
    if (idx === -1) return
    const remaining = savedTabs.filter((t) => t.id !== tabId)

    if (remaining.length === 0) {
      set({
        tabs: [],
        activeTabId: null,
        viewingLibrary: true,
        isLoaded: false,
        filePath: null,
        fileName: null,
        docHash: null,
        pdfData: null,
        numPages: 0,
        currentPage: 1,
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
        past: [],
        future: [],
        saveStatus: 'idle'
      })
      return
    }

    if (state.activeTabId === tabId) {
      const nextTab = remaining[Math.min(idx, remaining.length - 1)]
      set({
        tabs: remaining,
        ...hydrateFromTab(nextTab)
      })
    } else {
      set({ tabs: remaining })
    }
  },

  closeOtherTabs: (keepId) => {
    const state = get()
    const savedTabs = snapshotActiveTabIntoList(state)
    const targetId = keepId ?? state.activeTabId ?? savedTabs[0]?.id
    if (!targetId) return
    const kept = savedTabs.find((t) => t.id === targetId)
    if (!kept) return
    if (kept.id === state.activeTabId && savedTabs.length === 1) return
    set({
      tabs: [kept],
      ...(kept.id === state.activeTabId ? {} : hydrateFromTab(kept))
    })
  },

  reorderTabs: (fromId, toId, position = 'before') => {
    const state = get()
    const savedTabs = snapshotActiveTabIntoList(state)
    const reordered = reorderById(savedTabs, fromId, toId, position)
    if (reordered === savedTabs) return
    set({ tabs: reordered })
  },

  showLibrary: () => {
    const state = get()
    const savedTabs = snapshotActiveTabIntoList(state)
    set({
      tabs: savedTabs,
      viewingLibrary: true,
      standaloneNotebookOpen: false,
      isLoaded: false
    })
  },

  returnToWorkspace: () => {
    const state = get()
    if (!state.activeTabId && state.tabs.length > 0) {
      set({ ...hydrateFromTab(state.tabs[0]) })
      return
    }
    if (state.activeTabId) {
      set({ viewingLibrary: false, standaloneNotebookOpen: false, isLoaded: true })
    }
  },

  closePdf: () => {
    get().showLibrary()
  },

  setNumPages: (n) => set({ numPages: n }),
  setCurrentPage: (page) => set({ currentPage: page }),
  setMode: (mode) => {
    const prevAnchor = get().pendingWordAnchor
    if (mode !== 'link' && prevAnchor) {
      window.dispatchEvent(
        new CustomEvent('lecturenote:unwrap-anchor', { detail: { anchorId: prevAnchor.anchorId } })
      )
    }
    set({
      mode,
      linkingFromNoteId: null,
      linkingFromMarginPage: null,
      pendingWordAnchor: mode === 'link' ? prevAnchor : null,
      pendingLinkTarget: mode === 'link' ? get().pendingLinkTarget : null
    })
  },
  setActiveNoteColor: (activeNoteColor) => set({ activeNoteColor }),
  setActiveHighlightColor: (activeHighlightColor) => set({ activeHighlightColor }),
  setActiveDrawColor: (activeDrawColor) => set({ activeDrawColor }),
  setActiveDrawWidth: (activeDrawWidth) => set({ activeDrawWidth }),
  setActiveTapeColor: (activeTapeColor) => set({ activeTapeColor }),
  setActiveDocTextColor: (activeDocTextColor) => set({ activeDocTextColor }),
  setActiveDocBgColor: (activeDocBgColor) => set({ activeDocBgColor }),
  setActiveMarginPage: (activeMarginPage) =>
    set({ activeMarginPage, activeEditorTarget: 'margin' }),
  setActiveEditorTarget: (activeEditorTarget) => set({ activeEditorTarget }),
  setScale: (scale) => set({ scale: Math.min(3.0, Math.max(0.15, Number(scale.toFixed(3)))) }),
  setGlobalScale: (globalScale) => {
    const pct = Math.round(Math.max(25, Math.min(250, globalScale * 100)))
    writePref('knote_note_zoom_mode', 'custom')
    writePref('knote_note_zoom_pct', String(pct))
    set({
      noteZoomMode: 'custom',
      noteZoomPct: pct,
      globalScale: Number((pct / 100).toFixed(2))
    })
  },
  toggleMargin: () =>
    set((s) => ({
      marginEnabled: !s.marginEnabled,
      activeEditorTarget: !s.marginEnabled ? 'margin' : s.activeEditorTarget,
      dirtyVersion: s.dirtyVersion + 1
    })),
  toggleGlobalNote: () =>
    set((s) => ({
      globalNoteOpen: !s.globalNoteOpen,
      activeEditorTarget: !s.globalNoteOpen ? 'global' : 'margin'
    })),
  setGlobalNoteOpen: (open) =>
    set((s) => ({
      globalNoteOpen: open,
      activeEditorTarget: open ? 'global' : s.activeEditorTarget
    })),
  toggleLinkHighlights: () => set((s) => ({ showLinkHighlights: !s.showLinkHighlights })),
  toggleStudyMode: () =>
    set((s) => ({
      studyMode: !s.studyMode,
      revealedTapeIds: {}
    })),
  toggleTapeReveal: (id) =>
    set((s) => ({
      revealedTapeIds: {
        ...s.revealedTapeIds,
        [id]: !s.revealedTapeIds[id]
      }
    })),
  revealAllTapes: () =>
    set((s) => {
      const all: Record<string, boolean> = {}
      for (const t of s.tapes) all[t.id] = true
      return { revealedTapeIds: all }
    }),
  hideAllTapes: () => set({ revealedTapeIds: {} }),
  toggleLeftSidebar: () => set((s) => ({ leftSidebarOpen: !s.leftSidebarOpen })),
  setLeftSidebarTab: (leftSidebarTab) => set({ leftSidebarTab, leftSidebarOpen: true }),
  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  setSearchOpen: (searchOpen) =>
    set((s) => ({
      searchOpen,
      ...(searchOpen ? {} : { searchMatches: [], activeSearchIndex: 0 })
    })),
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setSearchMatches: (searchMatches) => set({ searchMatches, activeSearchIndex: 0 }),
  setActiveSearchIndex: (activeSearchIndex) => set({ activeSearchIndex }),
  setStorageModeState: (storageMode) => set({ storageMode }),
  toggleTheme: () =>
    set((s) => {
      const next = s.theme === 'light' ? 'dark' : 'light'
      writePref('knote_theme_v1', next)
      return { theme: next }
    }),
  setTheme: (theme) => {
    writePref('knote_theme_v1', theme)
    set({ theme })
  },
  setAccentTheme: (accentTheme) => {
    writePref('knote_accent_v2', accentTheme)
    set({ accentTheme })
  },
  setArcFrameTint: (arcFrameTint) => {
    writePref('knote_arc_tint', arcFrameTint)
    set({ arcFrameTint })
  },
  toggleArcRail: () =>
    set((s) => {
      const next = !s.arcRailCollapsed
      writePref('knote_arc_collapsed', next ? '1' : '0')
      return { arcRailCollapsed: next }
    }),
  setArcRailCollapsed: (arcRailCollapsed) => {
    writePref('knote_arc_collapsed', arcRailCollapsed ? '1' : '0')
    set({ arcRailCollapsed })
  },
  setLibraryViewMode: (libraryViewMode) => {
    writePref('knote_library_view_v1', libraryViewMode)
    set({ libraryViewMode })
  },
  setShowStatusHud: (showStatusHud) => {
    writePref('knote_show_status_hud', showStatusHud ? '1' : '0')
    set({ showStatusHud })
  },
  setShowZoomHud: (showZoomHud) => {
    writePref('knote_show_zoom_hud', showZoomHud ? '1' : '0')
    set({ showZoomHud })
  },
  setShowSelectionQuickbar: (showSelectionQuickbar) => {
    writePref('knote_show_selection_quickbar', showSelectionQuickbar ? '1' : '0')
    set({ showSelectionQuickbar })
  },
  setShortcut: (action, binding) =>
    set((s) => {
      const next = { ...s.shortcuts, [action]: binding }
      saveShortcuts(next)
      return { shortcuts: next }
    }),
  resetShortcuts: () => {
    const fresh = { ...DEFAULT_SHORTCUTS }
    saveShortcuts(fresh)
    set({ shortcuts: fresh })
  },
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  setLibraryNav: (libraryNav) => set({ libraryNav }),
  setNoteLayoutMode: (noteLayoutMode) => {
    writePref('knote_note_layout', noteLayoutMode)
    set({ noteLayoutMode })
  },
  setNotePageSize: (notePageSize) => {
    writePref('knote_note_size', notePageSize)
    set({ notePageSize })
  },
  setCheatSheetColumns: (cheatSheetColumns) => {
    writePref('knote_cs_cols', String(cheatSheetColumns))
    set({ cheatSheetColumns })
  },
  setNotePaperTexture: (notePaperTexture) => {
    writePref('knote_note_texture', notePaperTexture)
    set({ notePaperTexture })
  },
  setKeepLightPaperInDark: (keepLightPaperInDark) => {
    writePref('knote_light_paper_in_dark', keepLightPaperInDark ? '1' : '0')
    set({ keepLightPaperInDark })
  },
  setNoteZoomMode: (noteZoomMode) => {
    writePref('knote_note_zoom_mode', noteZoomMode)
    set({ noteZoomMode })
  },
  setNoteZoomPct: (pct) => {
    const clamped = Math.round(Math.max(25, Math.min(250, pct)))
    writePref('knote_note_zoom_mode', 'custom')
    writePref('knote_note_zoom_pct', String(clamped))
    set({
      noteZoomMode: 'custom',
      noteZoomPct: clamped,
      globalScale: Number((clamped / 100).toFixed(2))
    })
  },
  stepNoteZoom: (dir, currentEffectivePct) => {
    const s = get()
    const base = s.noteZoomMode === 'fit' ? (currentEffectivePct ?? 100) : s.noteZoomPct
    const next =
      dir > 0
        ? (NOTE_ZOOM_STOPS.find((stop) => stop > base + 1) ?? 250)
        : ([...NOTE_ZOOM_STOPS].reverse().find((stop) => stop < base - 1) ?? 25)
    writePref('knote_note_zoom_mode', 'custom')
    writePref('knote_note_zoom_pct', String(next))
    set({
      noteZoomMode: 'custom',
      noteZoomPct: next,
      globalScale: Number((next / 100).toFixed(2))
    })
  },
  resetNoteZoomFit: () => {
    writePref('knote_note_zoom_mode', 'fit')
    set({ noteZoomMode: 'fit' })
  },
  setShowNoteRuler: (showNoteRuler) => {
    writePref('knote_note_ruler', showNoteRuler ? '1' : '0')
    set({ showNoteRuler })
  },
  selectNote: (id) => set({ selectedNoteId: id }),
  setEditingNote: (id) => set({ editingNoteId: id, selectedNoteId: id ?? get().selectedNoteId }),
  setLinkingFromNoteId: (id) =>
    set((s) => ({
      ...(id ? { mode: 'link' as EditorMode } : {}),
      linkingFromNoteId: id,
      linkingFromMarginPage: null,
      pendingWordAnchor: null,
      pendingLinkTarget: null,
      editingNoteId: null
    })),
  setLinkingFromMarginPage: (page) =>
    set((s) => ({
      ...(page !== null ? { mode: 'link' as EditorMode } : {}),
      linkingFromMarginPage: page,
      linkingFromNoteId: null,
      pendingWordAnchor: null,
      pendingLinkTarget: null,
      editingNoteId: null,
      marginEnabled: page !== null ? true : s.marginEnabled
    })),
  setPendingWordAnchor: (pendingWordAnchor) =>
    set({
      ...(pendingWordAnchor ? { mode: 'link' as EditorMode } : {}),
      pendingWordAnchor,
      linkingFromNoteId: null,
      linkingFromMarginPage: null,
      pendingLinkTarget: null
    }),
  setPendingLinkTarget: (pendingLinkTarget) =>
    set((s) => {
      const exitsCaptureTool =
        Boolean(pendingLinkTarget) &&
        (s.mode === 'crop' ||
          s.mode === 'pen' ||
          s.mode === 'arrow' ||
          s.mode === 'rect' ||
          s.mode === 'ellipse' ||
          s.mode === 'tape')
      return {
        pendingLinkTarget,
        ...(exitsCaptureTool ? { mode: 'select' as EditorMode } : {})
      }
    }),
  cancelLinking: () => {
    const prevAnchor = get().pendingWordAnchor
    if (prevAnchor) {
      window.dispatchEvent(
        new CustomEvent('lecturenote:unwrap-anchor', { detail: { anchorId: prevAnchor.anchorId } })
      )
    }
    set((s) => ({
      mode: s.mode === 'link' ? 'select' : s.mode,
      linkingFromNoteId: null,
      linkingFromMarginPage: null,
      pendingWordAnchor: null,
      pendingLinkTarget: null
    }))
  },
  pulseItem: (id) => {
    set({ highlightedPulseId: id })
    setTimeout(() => {
      if (get().highlightedPulseId === id) {
        set({ highlightedPulseId: null })
      }
    }, 1800)
  },
  pulseSlideRegion: (page, rects) => {
    set({ pulsedRegion: { page, rects } })
    setTimeout(() => {
      const cur = get().pulsedRegion
      if (cur && cur.page === page) {
        set({ pulsedRegion: null })
      }
    }, 2200)
  },
  setSaveStatus: (saveStatus) => set({ saveStatus }),

  addNote: ({
    page,
    xRatio,
    yRatio,
    widthRatio = 0.28,
    content = '',
    color,
    fontSize = 'md',
    startEditing = true
  }) => {
    const id = makeId('note')
    const now = Date.now()
    const newNote: TextNote = {
      id,
      page,
      xRatio: Math.max(0.01, Math.min(1.4, xRatio)),
      yRatio: Math.max(0.01, Math.min(0.95, yRatio)),
      widthRatio: Math.max(0.12, Math.min(0.85, widthRatio)),
      content,
      color: color ?? get().activeNoteColor,
      fontSize,
      createdAt: now,
      updatedAt: now
    }
    set((s) => ({
      past: pushHistory(s),
      future: [],
      notes: [...s.notes, newNote],
      selectedNoteId: id,
      editingNoteId: startEditing ? id : s.editingNoteId,
      dirtyVersion: s.dirtyVersion + 1
    }))
    return id
  },

  updateNote: (id, patch, recordHistory = false) =>
    set((s) => ({
      past: recordHistory ? pushHistory(s) : s.past,
      future: recordHistory ? [] : s.future,
      notes: s.notes.map((n) => (n.id === id ? { ...n, ...patch, updatedAt: Date.now() } : n)),
      dirtyVersion: s.dirtyVersion + 1
    })),

  moveNote: (id, xRatio, yRatio) =>
    set((s) => ({
      past: pushHistory(s),
      future: [],
      notes: s.notes.map((n) =>
        n.id === id
          ? {
              ...n,
              xRatio: Math.max(0.005, Math.min(1.4, xRatio)),
              yRatio: Math.max(0.005, Math.min(0.96, yRatio)),
              updatedAt: Date.now()
            }
          : n
      ),
      dirtyVersion: s.dirtyVersion + 1
    })),

  resizeNote: (id, widthRatio) =>
    set((s) => ({
      past: pushHistory(s),
      future: [],
      notes: s.notes.map((n) =>
        n.id === id
          ? {
              ...n,
              widthRatio: Math.max(0.12, Math.min(0.9, widthRatio)),
              updatedAt: Date.now()
            }
          : n
      ),
      dirtyVersion: s.dirtyVersion + 1
    })),

  deleteNote: (id) =>
    set((s) => ({
      past: pushHistory(s),
      future: [],
      notes: s.notes.filter((n) => n.id !== id),
      links: s.links.filter((l) => l.sourceNoteId !== id),
      selectedNoteId: s.selectedNoteId === id ? null : s.selectedNoteId,
      editingNoteId: s.editingNoteId === id ? null : s.editingNoteId,
      linkingFromNoteId: s.linkingFromNoteId === id ? null : s.linkingFromNoteId,
      dirtyVersion: s.dirtyVersion + 1
    })),

  addHighlight: ({ page, rects, text, color, noteId }) => {
    const id = makeId('hl')
    const newItem: HighlightItem = {
      id,
      page,
      rects,
      text: text.trim(),
      color: color ?? get().activeHighlightColor,
      noteId,
      createdAt: Date.now()
    }
    set((s) => ({
      past: pushHistory(s),
      future: [],
      highlights: [...s.highlights, newItem],
      dirtyVersion: s.dirtyVersion + 1
    }))
    return id
  },

  deleteHighlight: (id) =>
    set((s) => ({
      past: pushHistory(s),
      future: [],
      highlights: s.highlights.filter((h) => h.id !== id),
      dirtyVersion: s.dirtyVersion + 1
    })),

  setPageDoc: (page, content, recordHistory = false) =>
    set((s) => {
      const prevAnchorIds = extractAttrValues(s.pageDocs[page] || '', 'data-anchor-id')
      const aliveAnchorIds = extractAttrValues(content, 'data-anchor-id')
      let linksChanged = false
      const existingIds = new Set<string>()
      const nextLinks: ArrowLink[] = []

      for (const l of s.links) {
        if (l.page === page && l.sourceAnchorId) {
          if (!aliveAnchorIds.has(l.sourceAnchorId) && prevAnchorIds.has(l.sourceAnchorId)) {
            cacheSetBounded(prunedMarginLinksCache, `${page}:${l.sourceAnchorId}`, l)
            linksChanged = true
            continue
          }
          existingIds.add(l.sourceAnchorId)
        }
        nextLinks.push(l)
      }

      for (const anchorId of aliveAnchorIds) {
        if (!existingIds.has(anchorId)) {
          const cached = prunedMarginLinksCache.get(`${page}:${anchorId}`)
          if (cached) {
            nextLinks.push(cached)
            linksChanged = true
          }
        }
      }

      return {
        past: recordHistory ? pushHistory(s) : s.past,
        future: recordHistory ? [] : s.future,
        pageDocs: { ...s.pageDocs, [page]: content },
        links: linksChanged ? nextLinks : s.links,
        dirtyVersion: s.dirtyVersion + 1
      }
    }),

  setGlobalDoc: (content, recordHistory = false) =>
    set((s) => {
      const prevIds = extractAttrValues(s.globalDoc || '', 'data-global-link-id')
      const aliveIds = extractAttrValues(content, 'data-global-link-id')
      let linksChanged = false
      const survivingIds = new Set<string>()
      const nextGlobalLinks: GlobalLink[] = []

      for (const g of s.globalLinks) {
        if (!aliveIds.has(g.id) && prevIds.has(g.id)) {
          cacheSetBounded(prunedGlobalLinksCache, g.id, g)
          linksChanged = true
          continue
        }
        survivingIds.add(g.id)
        nextGlobalLinks.push(g)
      }

      for (const id of aliveIds) {
        if (!survivingIds.has(id)) {
          const cached = prunedGlobalLinksCache.get(id)
          if (cached) {
            nextGlobalLinks.push(cached)
            linksChanged = true
          }
        }
      }

      return {
        past: recordHistory ? pushHistory(s) : s.past,
        future: recordHistory ? [] : s.future,
        globalDoc: content,
        globalLinks: linksChanged ? nextGlobalLinks : s.globalLinks,
        dirtyVersion: s.dirtyVersion + 1
      }
    }),

  addLink: ({
    page,
    sourceNoteId,
    sourceAnchorId,
    sourceText,
    manualSource,
    sourceXRatio,
    sourceYRatio,
    targetXRatio,
    targetYRatio,
    targetText,
    targetRects,
    color = '#0a7cff'
  }) => {
    const id = makeId('link')
    const newLink: ArrowLink = {
      id,
      page,
      sourceNoteId,
      sourceAnchorId,
      sourceText: sourceText?.trim(),
      manualSource,
      sourceXRatio,
      sourceYRatio,
      targetXRatio,
      targetYRatio,
      targetText: targetText?.trim(),
      targetRects,
      color,
      createdAt: Date.now()
    }
    set((s) => ({
      past: pushHistory(s),
      future: [],
      links: [...s.links, newLink],
      linkingFromNoteId: null,
      linkingFromMarginPage: null,
      pendingWordAnchor: null,
      pendingLinkTarget: null,
      dirtyVersion: s.dirtyVersion + 1
    }))
    return id
  },

  updateLink: (id, patch) =>
    set((s) => ({
      past: pushHistory(s),
      future: [],
      links: s.links.map((l) => (l.id === id ? { ...l, ...patch } : l)),
      dirtyVersion: s.dirtyVersion + 1
    })),

  deleteLink: (id) => {
    const existing = get().links.find((l) => l.id === id)
    if (existing?.sourceAnchorId) {
      window.dispatchEvent(
        new CustomEvent('lecturenote:unwrap-anchor', {
          detail: { anchorId: existing.sourceAnchorId }
        })
      )
    }
    set((s) => ({
      past: pushHistory(s),
      future: [],
      links: s.links.filter((l) => l.id !== id),
      dirtyVersion: s.dirtyVersion + 1
    }))
  },

  addGlobalLink: ({ id: forcedId, page, sourceText, targetText, targetRects }) => {
    const id = forcedId || makeId('glink')
    const item: GlobalLink = {
      id,
      page,
      sourceText: sourceText?.trim(),
      targetText: targetText?.trim(),
      targetRects,
      createdAt: Date.now()
    }
    set((s) => ({
      past: pushHistory(s),
      future: [],
      globalLinks: [...s.globalLinks, item],
      pendingWordAnchor: null,
      pendingLinkTarget: null,
      dirtyVersion: s.dirtyVersion + 1
    }))
    return id
  },

  deleteGlobalLink: (id) =>
    set((s) => ({
      past: pushHistory(s),
      future: [],
      globalLinks: s.globalLinks.filter((g) => g.id !== id),
      dirtyVersion: s.dirtyVersion + 1
    })),

  addFloatingImage: ({
    scope,
    page,
    sourcePage,
    sourcePdfPath,
    sourcePdfName,
    sourceDocHash,
    sourceRect,
    dataUrl,
    xRatio,
    yRatio,
    widthRatio = 0.42
  }) => {
    const id = makeId('img')
    const item: FloatingImage = {
      id,
      scope,
      page,
      sourcePage,
      sourcePdfPath,
      sourcePdfName,
      sourceDocHash,
      sourceRect,
      dataUrl,
      xRatio: Math.max(0.01, Math.min(1.3, xRatio)),
      yRatio: Math.max(0.01, Math.min(0.95, yRatio)),
      widthRatio: Math.max(0.14, Math.min(0.95, widthRatio)),
      createdAt: Date.now()
    }
    set((s) => {
      if (scope === 'global' && s.activeNotebook) {
        const nextNb: NotebookDoc = {
          ...s.activeNotebook,
          images: [...s.activeNotebook.images, item],
          updatedAt: Date.now()
        }
        return {
          activeNotebook: nextNb,
          openNotebooks: s.openNotebooks.map((n) => (n.id === nextNb.id ? nextNb : n)),
          notebookDirtyVersion: s.notebookDirtyVersion + 1
        }
      }
      return {
        past: pushHistory(s),
        future: [],
        slideImages: scope === 'slide' ? [...s.slideImages, item] : s.slideImages,
        globalImages: scope === 'global' ? [...s.globalImages, item] : s.globalImages,
        dirtyVersion: s.dirtyVersion + 1
      }
    })
    return id
  },

  moveFloatingImage: (scope, id, xRatio, yRatio) =>
    set((s) => {
      const update = (list: FloatingImage[]) =>
        list.map((img) =>
          img.id === id
            ? {
                ...img,
                xRatio: Math.max(0.005, Math.min(1.35, xRatio)),
                yRatio: Math.max(0.005, Math.min(0.96, yRatio))
              }
            : img
        )
      if (scope === 'global' && s.activeNotebook) {
        const nextNb: NotebookDoc = {
          ...s.activeNotebook,
          images: update(s.activeNotebook.images),
          updatedAt: Date.now()
        }
        return {
          activeNotebook: nextNb,
          openNotebooks: s.openNotebooks.map((n) => (n.id === nextNb.id ? nextNb : n)),
          notebookDirtyVersion: s.notebookDirtyVersion + 1
        }
      }
      return {
        past: pushHistory(s),
        future: [],
        slideImages: scope === 'slide' ? update(s.slideImages) : s.slideImages,
        globalImages: scope === 'global' ? update(s.globalImages) : s.globalImages,
        dirtyVersion: s.dirtyVersion + 1
      }
    }),

  resizeFloatingImage: (scope, id, widthRatio) =>
    set((s) => {
      const update = (list: FloatingImage[]) =>
        list.map((img) =>
          img.id === id
            ? { ...img, widthRatio: Math.max(0.14, Math.min(0.96, widthRatio)) }
            : img
        )
      if (scope === 'global' && s.activeNotebook) {
        const nextNb: NotebookDoc = {
          ...s.activeNotebook,
          images: update(s.activeNotebook.images),
          updatedAt: Date.now()
        }
        return {
          activeNotebook: nextNb,
          openNotebooks: s.openNotebooks.map((n) => (n.id === nextNb.id ? nextNb : n)),
          notebookDirtyVersion: s.notebookDirtyVersion + 1
        }
      }
      return {
        past: pushHistory(s),
        future: [],
        slideImages: scope === 'slide' ? update(s.slideImages) : s.slideImages,
        globalImages: scope === 'global' ? update(s.globalImages) : s.globalImages,
        dirtyVersion: s.dirtyVersion + 1
      }
    }),

  setFloatingImageLayer: (scope, id, zLayer) =>
    set((s) => {
      if (scope === 'global' && s.activeNotebook) {
        const nextNb: NotebookDoc = {
          ...s.activeNotebook,
          images: s.activeNotebook.images.map((im) => (im.id === id ? { ...im, zLayer } : im)),
          updatedAt: Date.now()
        }
        return {
          activeNotebook: nextNb,
          openNotebooks: s.openNotebooks.map((n) => (n.id === nextNb.id ? nextNb : n)),
          notebookDirtyVersion: s.notebookDirtyVersion + 1
        }
      }
      if (scope === 'global') {
        return {
          globalImages: s.globalImages.map((im) => (im.id === id ? { ...im, zLayer } : im)),
          dirtyVersion: s.dirtyVersion + 1
        }
      }
      return {
        slideImages: s.slideImages.map((im) => (im.id === id ? { ...im, zLayer } : im)),
        dirtyVersion: s.dirtyVersion + 1
      }
    }),

  deleteFloatingImage: (scope, id) =>
    set((s) => {
      if (scope === 'global' && s.activeNotebook) {
        const nextNb: NotebookDoc = {
          ...s.activeNotebook,
          images: s.activeNotebook.images.filter((i) => i.id !== id),
          updatedAt: Date.now()
        }
        return {
          activeNotebook: nextNb,
          openNotebooks: s.openNotebooks.map((n) => (n.id === nextNb.id ? nextNb : n)),
          notebookDirtyVersion: s.notebookDirtyVersion + 1
        }
      }
      return {
        past: pushHistory(s),
        future: [],
        slideImages:
          scope === 'slide' ? s.slideImages.filter((i) => i.id !== id) : s.slideImages,
        globalImages:
          scope === 'global' ? s.globalImages.filter((i) => i.id !== id) : s.globalImages,
        dirtyVersion: s.dirtyVersion + 1
      }
    }),

  addDrawing: ({ page, kind, color, strokeWidth, points, rect }) => {
    const id = makeId('drw')
    const item: DrawingItem = {
      id,
      page,
      kind,
      color: color ?? get().activeDrawColor,
      strokeWidth: strokeWidth ?? get().activeDrawWidth,
      points,
      rect,
      createdAt: Date.now()
    }
    set((s) => ({
      past: pushHistory(s),
      future: [],
      drawings: [...s.drawings, item],
      dirtyVersion: s.dirtyVersion + 1
    }))
    return id
  },

  deleteDrawing: (id) =>
    set((s) => ({
      past: pushHistory(s),
      future: [],
      drawings: s.drawings.filter((d) => d.id !== id),
      dirtyVersion: s.dirtyVersion + 1
    })),

  addTape: ({ page, rect, color }) => {
    const id = makeId('tape')
    const item: TapeItem = {
      id,
      page,
      rect,
      color: color ?? get().activeTapeColor,
      createdAt: Date.now()
    }
    set((s) => ({
      past: pushHistory(s),
      future: [],
      tapes: [...s.tapes, item],
      dirtyVersion: s.dirtyVersion + 1
    }))
    return id
  },

  deleteTape: (id) =>
    set((s) => ({
      past: pushHistory(s),
      future: [],
      tapes: s.tapes.filter((t) => t.id !== id),
      dirtyVersion: s.dirtyVersion + 1
    })),

  undo: () =>
    set((s) => {
      if (s.past.length === 0) return s
      const prev = s.past[s.past.length - 1]
      return {
        past: s.past.slice(0, -1),
        future: [
          {
            notes: s.notes,
            highlights: s.highlights,
            pageDocs: s.pageDocs,
            links: s.links,
            globalDoc: s.globalDoc,
            globalLinks: s.globalLinks,
            slideImages: s.slideImages,
            globalImages: s.globalImages,
            drawings: s.drawings,
            tapes: s.tapes
          },
          ...s.future
        ].slice(0, MAX_HISTORY),
        notes: prev.notes,
        highlights: prev.highlights,
        pageDocs: prev.pageDocs,
        links: prev.links,
        globalDoc: prev.globalDoc,
        globalLinks: prev.globalLinks,
        slideImages: prev.slideImages,
        globalImages: prev.globalImages,
        drawings: prev.drawings,
        tapes: prev.tapes,
        editingNoteId: null,
        dirtyVersion: s.dirtyVersion + 1
      }
    }),

  redo: () =>
    set((s) => {
      if (s.future.length === 0) return s
      const next = s.future[0]
      return {
        past: [
          ...s.past,
          {
            notes: s.notes,
            highlights: s.highlights,
            pageDocs: s.pageDocs,
            links: s.links,
            globalDoc: s.globalDoc,
            globalLinks: s.globalLinks,
            slideImages: s.slideImages,
            globalImages: s.globalImages,
            drawings: s.drawings,
            tapes: s.tapes
          }
        ].slice(-MAX_HISTORY),
        future: s.future.slice(1),
        notes: next.notes,
        highlights: next.highlights,
        pageDocs: next.pageDocs,
        links: next.links,
        globalDoc: next.globalDoc,
        globalLinks: next.globalLinks,
        slideImages: next.slideImages,
        globalImages: next.globalImages,
        drawings: next.drawings,
        tapes: next.tapes,
        editingNoteId: null,
        dirtyVersion: s.dirtyVersion + 1
      }
    }),

  resetWorkspaceForVaultSwitch: () =>
    set({
      tabs: [],
      activeTabId: null,
      viewingLibrary: true,
      openNotebooks: [],
      activeNotebookId: null,
      activeNotebook: null,
      standaloneNotebookOpen: false,
      notebookDirtyVersion: 0,
      currentPdfBacklinks: [],
      pendingCrossJump: null,
      filePath: null,
      fileName: null,
      docHash: null,
      pdfData: null,
      numPages: 0,
      currentPage: 1,
      isLoaded: false,
      dirtyVersion: 0,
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
      past: [],
      future: [],
      saveStatus: 'idle'
    }),

  toAnnotationDoc: () => {
    const s = get()
    if (!s.docHash || !s.fileName || !s.filePath || !s.pdfData) return null
    return {
      version: 1,
      docHash: s.docHash,
      fileName: s.fileName,
      lastPdfPath: s.filePath,
      marginEnabled: s.marginEnabled,
      notes: s.notes,
      highlights: s.highlights,
      pageDocs: s.pageDocs,
      links: s.links,
      globalDoc: s.globalDoc,
      globalLinks: s.globalLinks,
      slideImages: s.slideImages,
      globalImages: s.globalImages,
      drawings: s.drawings,
      tapes: s.tapes,
      updatedAt: Date.now()
    }
  }
}))
