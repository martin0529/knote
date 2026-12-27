import React, { useEffect, useMemo, useRef, useState } from 'react'
import katex from 'katex'
import { useShallow } from 'zustand/react/shallow'
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowUpDown,
  ArrowUpRight,
  Bold,
  BookText,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  Crop,
  FileDown,
  FilePlus2,
  FileText,
  Folder,
  GraduationCap,
  HelpCircle,
  Highlighter,
  IndentDecrease,
  IndentIncrease,
  Italic,
  LayoutGrid,
  Link2,
  List,
  ListOrdered,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  Pencil,
  Plus,
  Quote,
  Redo2,
  RemoveFormatting,
  Ruler,
  ScrollText,
  Sigma,
  SlidersHorizontal,
  Sticker,
  Strikethrough,
  Subscript,
  Sun,
  Superscript,
  Table as TableIcon,
  Trash2,
  Underline,
  Undo2,
  X
} from 'lucide-react'
import type { CourseFolder, FloatingImage, HighlightRect } from '@shared/types'
import {
  useNoteStore,
  type CheatSheetColumns,
  type NoteLayoutMode,
  type NotePageSize,
  type NotePaperTexture
} from '../store/useNoteStore'
import {
  type A4PageMetrics,
  type CropDragPayload,
  type DocFormatEventDetail,
  type EditorFormatState
} from './MarginDocEditor'
import { A4NotebookEditor } from './A4NotebookEditor'
import { FloatingImageCard } from './FloatingImageCard'
import { WindowControls } from './WindowControls'
import { type NoteTemplateKind } from '../utils/noteTemplates'
import { runThemeTransition } from '../utils/themeTransition'

interface GlobalNotePanelProps {
  standalone?: boolean
  platform?: 'win32' | 'darwin' | 'linux'
  folders: CourseFolder[]
  defaultFolderId?: string | null
  onJumpCrossPdf: (
    pdfPath: string | undefined,
    page: number,
    rects?: HighlightRect[],
    targetDocHash?: string
  ) => void
  onSwitchNotebook: (notebookId: string, standalone?: boolean) => void
  onCreateNotebook: (title: string, folderId?: string | null, template?: NoteTemplateKind) => void
  onOpenPdfDialog?: () => void
  onNotify?: (msg: string) => void
}

const A4_PAGE_GAP = 18
const PX_PER_CM = 37.7952756
const ZOOM_PRESETS = [50, 75, 90, 100, 125, 150, 200] as const

const DOC_STYLE_OPTIONS: {
  value: EditorFormatState['block']
  label: string
  hint: string
  previewClass: string
}[] = [
  { value: 'p', label: '正文', hint: '11 pt', previewClass: 'is-p' },
  { value: 'h1', label: '標題 1', hint: '18 pt', previewClass: 'is-h1' },
  { value: 'h2', label: '標題 2', hint: '14 pt', previewClass: 'is-h2' },
  { value: 'h3', label: '標題 3', hint: '12 pt', previewClass: 'is-h3' },
  { value: 'blockquote', label: '引言', hint: '引用區塊', previewClass: 'is-quote' }
]

const DOC_LINE_HEIGHT_OPTIONS: { value: string; label: string; desc: string }[] = [
  { value: '1', label: '1.0', desc: '單行間距' },
  { value: '1.15', label: '1.15', desc: 'Word 預設' },
  { value: '1.5', label: '1.5', desc: '寬鬆易讀' },
  { value: '2', label: '2.0', desc: '雙倍行距' }
]

const DOC_FONT_FAMILIES = [
  { label: '預設字體', sub: '系統 / Inter', value: '' },
  { label: '微軟正黑體', sub: '黑體', value: '"Microsoft JhengHei", "PingFang TC", sans-serif' },
  { label: '思源宋體', sub: '襯線', value: '"Noto Serif TC", "PMingLiU", Georgia, serif' },
  { label: '標楷體', sub: '楷書', value: '"DFKai-SB", "BiauKai", "Kaiti TC", serif' },
  { label: 'Calibri', sub: 'Word 預設', value: 'Calibri, "Segoe UI", "Microsoft JhengHei", sans-serif' },
  { label: 'Times New Roman', sub: '學術襯線', value: '"Times New Roman", "PMingLiU", serif' },
  { label: 'Georgia', sub: '優雅襯線', value: 'Georgia, "Times New Roman", serif' },
  { label: 'Arial', sub: '無襯線', value: 'Arial, Helvetica, sans-serif' },
  { label: '等寬字體', sub: '程式碼', value: '"Cascadia Code", "JetBrains Mono", Consolas, monospace' }
]

const DOC_FONT_SIZES = [
  5, 6, 7, 8, 9, 10, 10.5, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 28, 32, 36, 48, 72
]

const FONT_SIZE_HINTS: Record<number, string> = {
  5: '超微縮',
  6: '極小大抄',
  7: '速查表',
  8: '精簡',
  10.5: 'Word 五號',
  11: 'Word 預設',
  12: '小四',
  14: '四號'
}

const WORD_TEXT_COLORS = [
  { color: '#111827', label: '墨黑' },
  { color: '#475569', label: '深灰' },
  { color: '#64748b', label: '石板灰' },
  { color: '#991b1b', label: '酒紅' },
  { color: '#dc2626', label: '重點紅' },
  { color: '#c45b3e', label: '陶土橘' },
  { color: '#ea580c', label: '亮橘' },
  { color: '#d97706', label: '琥珀' },
  { color: '#15803d', label: '森林綠' },
  { color: '#16a34a', label: '翠綠' },
  { color: '#0d9488', label: '青綠' },
  { color: '#0284c7', label: '天藍' },
  { color: '#2563eb', label: '寶藍' },
  { color: '#4f46e5', label: '靛藍' },
  { color: '#7c3aed', label: '紫羅蘭' },
  { color: '#db2777', label: '洋紅' }
]

const WORD_HIGHLIGHT_COLORS = [
  { color: '#fef08a', label: '檸檬黃' },
  { color: '#fed7aa', label: '暖杏橘' },
  { color: '#bbf7d0', label: '薄荷綠' },
  { color: '#bae6fd', label: '天空藍' },
  { color: '#e9d5ff', label: '薰衣草' },
  { color: '#fbcfe8', label: '蜜桃粉' },
  { color: '#fecaca', label: '珊瑚紅' },
  { color: '#e2e8f0', label: '淺灰底' }
]

const DEFAULT_FMT_STATE: EditorFormatState = {
  block: 'p',
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  subscript: false,
  superscript: false,
  fontFamily: '',
  fontSize: 11,
  color: '#111827',
  highlight: 'transparent',
  textAlign: 'left',
  lineHeight: '',
  indent: 0,
  bulletList: false,
  orderedList: false,
  taskList: false,
  inTable: false,
  canUndo: false,
  canRedo: false
}

function computeDocStats(html: string): { words: number; chars: number; paragraphs: number } {
  if (!html) return { words: 0, chars: 0, paragraphs: 0 }
  const stripped = html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<div[^>]*gn-page-break[^>]*>[\s\S]*?<\/div>/gi, ' ')
    .replace(/<figcaption[\s\S]*?<\/figcaption>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
  const chars = stripped.replace(/\s+/g, '').length
  const cjkMatches = stripped.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/g)
  const nonCjk = stripped.replace(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/g, ' ')
  const latinWords = nonCjk.trim() ? nonCjk.trim().split(/\s+/).filter(Boolean).length : 0
  const words = (cjkMatches ? cjkMatches.length : 0) + latinWords
  const paraMatches = html.match(/<(p|h1|h2|h3|li|blockquote)\b/gi)
  const paragraphs = paraMatches ? paraMatches.length : chars > 0 ? 1 : 0
  return { words, chars, paragraphs }
}

function shortPdfTitle(name: string | null | undefined): string {
  if (!name) return 'PDF'
  const clean = name.replace(/\.pdf$/i, '')
  return clean.length > 14 ? `${clean.slice(0, 14)}…` : clean
}

export const GlobalNotePanel: React.FC<GlobalNotePanelProps> = ({
  standalone = false,
  platform,
  folders,
  defaultFolderId = null,
  onJumpCrossPdf,
  onSwitchNotebook,
  onCreateNotebook,
  onOpenPdfDialog,
  onNotify
}) => {
  const {
    tabs,
    filePath,
    fileName,
    docHash,
    currentPage,
    openNotebooks,
    activeNotebookId,
    activeNotebook,
    notebooksList,
    noteZoomMode,
    noteZoomPct,
    showNoteRuler,
    noteLayoutMode,
    notePageSize,
    cheatSheetColumns,
    notePaperTexture,
    keepLightPaperInDark,
    arcRailCollapsed,
    studyMode,
    theme,
    activeDocTextColor,
    activeDocBgColor,
    switchNotebookTab,
    closeNotebookTab,
    reorderNotebookTabs,
    updateNotebookContent,
    updateNotebookTitle,
    addCrossPdfLink,
    addFloatingImage,
    deleteFloatingImage,
    setNoteZoomPct,
    stepNoteZoom,
    resetNoteZoomFit,
    setShowNoteRuler,
    setNoteLayoutMode,
    setNotePageSize,
    setCheatSheetColumns,
    setNotePaperTexture,
    setKeepLightPaperInDark,
    setActiveEditorTarget,
    setGlobalNoteOpen,
    setStandaloneNotebookOpen,
    showLibrary,
    returnToWorkspace,
    toggleStudyMode,
    toggleTheme,
    setActiveDocTextColor,
    setActiveDocBgColor
  } = useNoteStore(
    useShallow((s) => ({
      tabs: s.tabs,
      filePath: s.filePath,
      fileName: s.fileName,
      docHash: s.docHash,
      currentPage: s.currentPage,
      openNotebooks: s.openNotebooks,
      activeNotebookId: s.activeNotebookId,
      activeNotebook: s.activeNotebook,
      notebooksList: s.notebooksList,
      noteZoomMode: s.noteZoomMode,
      noteZoomPct: s.noteZoomPct,
      showNoteRuler: s.showNoteRuler,
      noteLayoutMode: s.noteLayoutMode,
      notePageSize: s.notePageSize,
      cheatSheetColumns: s.cheatSheetColumns,
      notePaperTexture: s.notePaperTexture,
      keepLightPaperInDark: s.keepLightPaperInDark,
      arcRailCollapsed: s.arcRailCollapsed,
      studyMode: s.studyMode,
      theme: s.theme,
      activeDocTextColor: s.activeDocTextColor,
      activeDocBgColor: s.activeDocBgColor,
      switchNotebookTab: s.switchNotebookTab,
      closeNotebookTab: s.closeNotebookTab,
      reorderNotebookTabs: s.reorderNotebookTabs,
      updateNotebookContent: s.updateNotebookContent,
      updateNotebookTitle: s.updateNotebookTitle,
      addCrossPdfLink: s.addCrossPdfLink,
      addFloatingImage: s.addFloatingImage,
      deleteFloatingImage: s.deleteFloatingImage,
      setNoteZoomPct: s.setNoteZoomPct,
      stepNoteZoom: s.stepNoteZoom,
      resetNoteZoomFit: s.resetNoteZoomFit,
      setShowNoteRuler: s.setShowNoteRuler,
      setNoteLayoutMode: s.setNoteLayoutMode,
      setNotePageSize: s.setNotePageSize,
      setCheatSheetColumns: s.setCheatSheetColumns,
      setNotePaperTexture: s.setNotePaperTexture,
      setKeepLightPaperInDark: s.setKeepLightPaperInDark,
      setActiveEditorTarget: s.setActiveEditorTarget,
      setGlobalNoteOpen: s.setGlobalNoteOpen,
      setStandaloneNotebookOpen: s.setStandaloneNotebookOpen,
      showLibrary: s.showLibrary,
      returnToWorkspace: s.returnToWorkspace,
      toggleStudyMode: s.toggleStudyMode,
      toggleTheme: s.toggleTheme,
      setActiveDocTextColor: s.setActiveDocTextColor,
      setActiveDocBgColor: s.setActiveDocBgColor
    }))
  )

  const [panelWidth, setPanelWidth] = useState(() => {
    try {
      const saved = Number(window.localStorage.getItem('knote_note_panel_w'))
      if (saved >= 320 && saved <= 920) return saved
    } catch {
      // ignore
    }
    return 520
  })
  const [viewportW, setViewportW] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1440
  )
  useEffect(() => {
    const onResize = () => setViewportW(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  const railW = arcRailCollapsed ? 52 : 224
  const maxAllowedPanelW = Math.max(320, Math.min(920, Math.round((viewportW - railW) * 0.5)))
  const effectivePanelWidth = Math.min(panelWidth, maxAllowedPanelW)
  const forceLightPaper = theme === 'dark' && keepLightPaperInDark

  const [editingNbTabId, setEditingNbTabId] = useState<string | null>(null)
  const [editingNbTabVal, setEditingNbTabVal] = useState('')
  const startNbTabRename = (nbId: string, currentTitle: string) => {
    if (nbId !== activeNotebookId) switchNotebookTab(nbId)
    setEditingNbTabId(nbId)
    setEditingNbTabVal(currentTitle)
  }
  const commitNbTabRename = (original: string) => {
    const clean = editingNbTabVal.trim()
    setEditingNbTabId(null)
    if (clean && clean !== original) updateNotebookTitle(clean)
  }

  const [exportingWord, setExportingWord] = useState(false)
  const [draggingNbTabId, setDraggingNbTabId] = useState<string | null>(null)
  const [dropNbTabTarget, setDropNbTabTarget] = useState<{ id: string; pos: 'before' | 'after' } | null>(null)
  const [pageCount, setPageCount] = useState(1)
  const [showLinkNotePopover, setShowLinkNotePopover] = useState(false)
  const [linkNoteAnchor, setLinkNoteAnchor] = useState<{ top: number; left: number } | null>(null)
  const [showQuickLinkMenu, setShowQuickLinkMenu] = useState(false)
  const [quickLinkAnchor, setQuickLinkAnchor] = useState<{ top: number; left: number } | null>(null)
  const [showLayoutPopover, setShowLayoutPopover] = useState(false)
  const [layoutAnchor, setLayoutAnchor] = useState<{ top: number; left: number } | null>(null)
  const [showPickerPopover, setShowPickerPopover] = useState(false)
  const [pickerAnchor, setPickerAnchor] = useState<{ top: number; left: number } | null>(null)
  const [newNbTitle, setNewNbTitle] = useState('')
  const [newNbFolderId, setNewNbFolderId] = useState<string>(defaultFolderId ?? '')
  const [newNbTemplate, setNewNbTemplate] = useState<NoteTemplateKind>('blank')
  const [showMathPopover, setShowMathPopover] = useState(false)
  const [mathAnchor, setMathAnchor] = useState<{ top: number; left: number } | null>(null)
  const [mathInput, setMathInput] = useState('')
  const [showTextColorPopover, setShowTextColorPopover] = useState(false)
  const [textColorAnchor, setTextColorAnchor] = useState<{ top: number; left: number } | null>(null)
  const [showBgColorPopover, setShowBgColorPopover] = useState(false)
  const [bgColorAnchor, setBgColorAnchor] = useState<{ top: number; left: number } | null>(null)
  const [showFontSizePopover, setShowFontSizePopover] = useState(false)
  const [fontSizeAnchor, setFontSizeAnchor] = useState<{ top: number; left: number } | null>(null)
  const [showStylePopover, setShowStylePopover] = useState(false)
  const [styleAnchor, setStyleAnchor] = useState<{ top: number; left: number } | null>(null)
  const [showFamilyPopover, setShowFamilyPopover] = useState(false)
  const [familyAnchor, setFamilyAnchor] = useState<{ top: number; left: number } | null>(null)
  const [showLineHeightPopover, setShowLineHeightPopover] = useState(false)
  const [lineHeightAnchor, setLineHeightAnchor] = useState<{ top: number; left: number } | null>(null)
  const [showAlignPopover, setShowAlignPopover] = useState(false)
  const [alignAnchor, setAlignAnchor] = useState<{ top: number; left: number } | null>(null)
  const [showZoomPopover, setShowZoomPopover] = useState(false)
  const [zoomAnchor, setZoomAnchor] = useState<{ top: number; left: number } | null>(null)
  const [showPageJumpPopover, setShowPageJumpPopover] = useState(false)
  const [pageJumpAnchor, setPageJumpAnchor] = useState<{ top: number; left: number } | null>(null)
  const [showStatsPopover, setShowStatsPopover] = useState(false)
  const [statsAnchor, setStatsAnchor] = useState<{ top: number; left: number } | null>(null)
  const [activeNotePage, setActiveNotePage] = useState(1)
  const [deskScrollLeft, setDeskScrollLeft] = useState(0)
  const [paperOffsetLeft, setPaperOffsetLeft] = useState(0)
  const [flowStageHeight, setFlowStageHeight] = useState(680)
  const hoveredPanelRef = useRef(false)
  const scaleBoxRef = useRef<HTMLDivElement | null>(null)
  const [fmtState, setFmtState] = useState<EditorFormatState>(DEFAULT_FMT_STATE)
  const [sizeInputDraft, setSizeInputDraft] = useState('11')
  const sizeInputEditingRef = useRef(false)
  const [selectedBackImgId, setSelectedBackImgId] = useState<string | null>(null)
  const [backImgHint, setBackImgHint] = useState<{ id: string; x: number; y: number } | null>(null)
  const backHintTimerRef = useRef<number | null>(null)
  const autoOpenedNbRef = useRef(false)

  // Listen for live editor selection formatting state (Word-grade ribbon sync!)
  useEffect(() => {
    const onFmtState = (ev: Event) => {
      const detail = (ev as CustomEvent<EditorFormatState>).detail
      if (!detail) return
      setFmtState(detail)
      if (!sizeInputEditingRef.current) {
        setSizeInputDraft(String(detail.fontSize))
      }
    }
    window.addEventListener('knote:editor-format-state', onFmtState)
    return () => window.removeEventListener('knote:editor-format-state', onFmtState)
  }, [])

  // Smart Auto-Open: when side-by-side panel mounts with no open notebook yet,
  // automatically open the latest notebook in the same folder (or overall latest) once!
  useEffect(() => {
    if (standalone || autoOpenedNbRef.current) return
    if (activeNotebook || openNotebooks.length > 0) {
      autoOpenedNbRef.current = true
      return
    }
    if (notebooksList.length === 0) return
    autoOpenedNbRef.current = true
    const sameFolder = defaultFolderId
      ? notebooksList
          .filter((n) => n.folderId === defaultFolderId)
          .sort((a, b) => b.updatedAt - a.updatedAt)
      : []
    const best =
      sameFolder[0] ?? [...notebooksList].sort((a, b) => b.updatedAt - a.updatedAt)[0]
    if (best) {
      onSwitchNotebook(best.id, false)
    }
  }, [standalone, activeNotebook, openNotebooks.length, notebooksList, defaultFolderId, onSwitchNotebook])

  const deskRef = useRef<HTMLDivElement | null>(null)
  const stageRef = useRef<HTMLDivElement | null>(null)
  const panelRef = useRef<HTMLElement | null>(null)
  const [deskWidth, setDeskWidth] = useState(standalone ? 760 : 500)

  // Close any open Note popover on click-outside or Escape
  useEffect(() => {
    const anyOpen =
      showLayoutPopover ||
      showPickerPopover ||
      showLinkNotePopover ||
      showQuickLinkMenu ||
      showMathPopover ||
      showTextColorPopover ||
      showBgColorPopover ||
      showFontSizePopover ||
      showStylePopover ||
      showFamilyPopover ||
      showLineHeightPopover ||
      showAlignPopover ||
      showZoomPopover ||
      showPageJumpPopover ||
      showStatsPopover
    if (!anyOpen) return
    const closeAll = () => {
      setShowLayoutPopover(false)
      setShowPickerPopover(false)
      setShowLinkNotePopover(false)
      setShowQuickLinkMenu(false)
      setShowMathPopover(false)
      setShowTextColorPopover(false)
      setShowBgColorPopover(false)
      setShowFontSizePopover(false)
      setShowStylePopover(false)
      setShowFamilyPopover(false)
      setShowLineHeightPopover(false)
      setShowAlignPopover(false)
      setShowZoomPopover(false)
      setShowPageJumpPopover(false)
      setShowStatsPopover(false)
    }
    const onPointer = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null
      if (target && (target.closest('.popover-wrap') || target.closest('.gn-fixed-popover'))) return
      closeAll()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeAll()
    }
    window.addEventListener('pointerdown', onPointer, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onPointer, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [
    showLayoutPopover,
    showPickerPopover,
    showLinkNotePopover,
    showQuickLinkMenu,
    showMathPopover,
    showTextColorPopover,
    showBgColorPopover,
    showFontSizePopover,
    showStylePopover,
    showFamilyPopover,
    showLineHeightPopover,
    showAlignPopover,
    showZoomPopover,
    showPageJumpPopover,
    showStatsPopover
  ])

  // Keep default folder synced when switching PDFs from different course folders
  useEffect(() => {
    setNewNbFolderId(defaultFolderId ?? '')
  }, [defaultFolderId])

  useEffect(() => {
    const el = deskRef.current
    if (!el) return
    const update = () => {
      setDeskWidth(Math.max(300, el.clientWidth - 40))
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [panelWidth, standalone])

  // Build hierarchical folder path labels ("CB2101 / Lectures") for folder picker & badges
  const folderById = useMemo(() => {
    const m = new Map<string, CourseFolder>()
    for (const f of folders) m.set(f.id, f)
    return m
  }, [folders])

  const folderOptions = useMemo(() => {
    const childrenMap = new Map<string | null, CourseFolder[]>()
    for (const f of folders) {
      const pid = f.parentId && folderById.has(f.parentId) ? f.parentId : null
      const arr = childrenMap.get(pid) ?? []
      arr.push(f)
      childrenMap.set(pid, arr)
    }
    const out: { id: string; label: string }[] = []
    const walk = (pid: string | null, prefix: string) => {
      for (const f of childrenMap.get(pid) ?? []) {
        const label = prefix ? `${prefix} / ${f.name}` : f.name
        out.push({ id: f.id, label })
        walk(f.id, label)
      }
    }
    walk(null, '')
    return out
  }, [folders, folderById])

  const folderPathOf = (fid?: string | null) =>
    fid ? folderOptions.find((o) => o.id === fid)?.label ?? folderById.get(fid)?.name ?? '' : ''

  const mathPreviewHtml = useMemo(() => {
    if (!mathInput.trim()) return ''
    try {
      return katex.renderToString(mathInput.trim(), { throwOnError: false })
    } catch {
      return ''
    }
  }, [mathInput])

  // True 1:1 Microsoft Word Logical Page Geometry (96 DPI) + Proportional WYSIWYG Scaling:
  // 'a4'         = 標準 A4 (794 x 1123px, Word 標準邊距 2.54cm = 96px)
  // 'letter'     = 窄邊距 (794 x 1123px, Word 窄邊距 1.27cm = 48px)
  // 'wide'       = 橫向 A4 (1123 x 794px, Word 窄邊距 1.27cm = 48px)
  // 'cheatsheet' = 速查表 (794 x 1123px, 考試超窄邊距 0.635cm = 24px + 1/2/3 欄)
  // 'flow'       = 流式長頁 (Word 網頁版面配置，未縮放自適應寬度)
  const isFlow = noteLayoutMode === 'flow'
  const isCheatSheet = !isFlow && notePageSize === 'cheatsheet'
  const logicalWidth = isFlow
    ? Math.round(Math.max(320, Math.min(900, deskWidth * 0.96)))
    : notePageSize === 'wide'
      ? 1123
      : 794
  const logicalPageHeight = notePageSize === 'wide' ? 794 : 1123
  const padX = isFlow
    ? 48
    : notePageSize === 'a4'
      ? 96
      : notePageSize === 'letter' || notePageSize === 'wide'
        ? 48
        : 24
  const padY = isFlow
    ? 28
    : notePageSize === 'cheatsheet'
      ? 24
      : notePageSize === 'a4'
        ? 96
        : 48
  const fitScale = isFlow
    ? 1
    : Math.min(1.15, Math.max(0.32, (deskWidth - 16) / logicalWidth))
  const paperScale =
    noteZoomMode === 'fit'
      ? fitScale
      : Math.max(0.25, Math.min(2.5, noteZoomPct / 100))
  const effectiveZoomPct = Math.round(paperScale * 100)

  const docStats = useMemo(
    () => computeDocStats(activeNotebook?.content || ''),
    [activeNotebook?.content]
  )

  const a4Metrics: A4PageMetrics | undefined = useMemo(() => {
    if (isFlow) return undefined
    return {
      pageHeight: logicalPageHeight,
      pageGap: A4_PAGE_GAP,
      padY,
      visualScale: paperScale
    }
  }, [isFlow, logicalPageHeight, padY, paperScale])

  const totalStackHeight = a4Metrics
    ? pageCount * a4Metrics.pageHeight + Math.max(0, pageCount - 1) * A4_PAGE_GAP
    : Math.max(680, flowStageHeight)

  // Keep flow-mode stage height measured accurately so CSS transform scaling has exact scroll height
  useEffect(() => {
    if (!isFlow) return
    const stageEl = stageRef.current
    if (!stageEl) return
    const syncH = () => {
      const h = Math.max(680, Math.ceil(stageEl.scrollHeight))
      setFlowStageHeight((prev) => (Math.abs(prev - h) > 2 ? h : prev))
    }
    syncH()
    const ro = new ResizeObserver(syncH)
    ro.observe(stageEl)
    return () => ro.disconnect()
  }, [isFlow, activeNotebook?.id, logicalWidth])

  // Sync ruler position (pixel-locked to A4 sheet) and live scrolled page indicator
  useEffect(() => {
    const deskEl = deskRef.current
    if (!deskEl) return
    const syncScroll = () => {
      const sb = scaleBoxRef.current
      setDeskScrollLeft(deskEl.scrollLeft)
      if (sb) {
        setPaperOffsetLeft(sb.offsetLeft)
      }
      if (!isFlow) {
        const stride = logicalPageHeight + A4_PAGE_GAP
        const logicalScroll = deskEl.scrollTop / Math.max(0.1, paperScale) + 140
        const nextPage = Math.max(1, Math.min(pageCount, Math.floor(logicalScroll / stride) + 1))
        setActiveNotePage(nextPage)
      } else {
        setActiveNotePage(1)
      }
    }
    syncScroll()
    deskEl.addEventListener('scroll', syncScroll, { passive: true })
    const ro = new ResizeObserver(syncScroll)
    ro.observe(deskEl)
    if (scaleBoxRef.current) ro.observe(scaleBoxRef.current)
    return () => {
      deskEl.removeEventListener('scroll', syncScroll)
      ro.disconnect()
    }
  }, [isFlow, logicalPageHeight, pageCount, paperScale, deskWidth, activeNotebook?.id, panelWidth, standalone])

  // 60fps cursor-centered trackpad pinch & Ctrl/Cmd+Wheel zoom on the A4 / Flow desk
  const paperScaleRef = useRef(paperScale)
  paperScaleRef.current = paperScale
  useEffect(() => {
    const deskEl = deskRef.current
    if (!deskEl) return
    let rafId: number | null = null
    let pendingTarget: { pct: number; docX: number; docY: number; cursorX: number; cursorY: number } | null = null

    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      e.stopPropagation()
      const curScale = paperScaleRef.current
      const deskRect = deskEl.getBoundingClientRect()
      const sb = scaleBoxRef.current
      const offsetL = sb ? sb.offsetLeft : 0
      const cursorX = e.clientX - deskRect.left
      const cursorY = e.clientY - deskRect.top
      const docX = (deskEl.scrollLeft + cursorX - offsetL) / Math.max(0.1, curScale)
      const docY = (deskEl.scrollTop + cursorY - 18) / Math.max(0.1, curScale)

      const clampedDelta = Math.max(-100, Math.min(100, e.deltaY))
      const factor = Math.exp(-clampedDelta * 0.0038)
      const nextPct = Math.round(Math.max(25, Math.min(250, curScale * factor * 100)))
      paperScaleRef.current = nextPct / 100
      pendingTarget = { pct: nextPct, docX, docY, cursorX, cursorY }

      if (rafId === null) {
        rafId = requestAnimationFrame(() => {
          rafId = null
          const target = pendingTarget
          pendingTarget = null
          if (!target) return
          setNoteZoomPct(target.pct)
          requestAnimationFrame(() => {
            const newScale = target.pct / 100
            const newOffsetL = scaleBoxRef.current ? scaleBoxRef.current.offsetLeft : 0
            deskEl.scrollLeft = Math.max(0, target.docX * newScale + newOffsetL - target.cursorX)
            deskEl.scrollTop = Math.max(0, target.docY * newScale + 18 - target.cursorY)
          })
        })
      }
    }

    deskEl.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      deskEl.removeEventListener('wheel', onWheel)
      if (rafId !== null) cancelAnimationFrame(rafId)
    }
  }, [setNoteZoomPct, activeNotebook?.id])

  // Keyboard zoom shortcuts (Ctrl/Cmd + =, -, 0, Shift+0) scoped to active/hovered Note panel
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      if (document.querySelector('.knote-settings-backdrop')) return
      const activeInPanel = Boolean(panelRef.current?.contains(document.activeElement))
      if (!standalone && !activeInPanel && !hoveredPanelRef.current) return
      const k = e.key.toLowerCase()
      if (k === '=' || k === '+') {
        e.preventDefault()
        stepNoteZoom(1, Math.round(paperScaleRef.current * 100))
      } else if (k === '-') {
        e.preventDefault()
        stepNoteZoom(-1, Math.round(paperScaleRef.current * 100))
      } else if (k === '0') {
        e.preventDefault()
        if (e.shiftKey) resetNoteZoomFit()
        else setNoteZoomPct(100)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [standalone, stepNoteZoom, resetNoteZoomFit, setNoteZoomPct])

  // Listen for free-floating crop drops (from PDF "摘錄到筆記" or direct drag-and-drop!)
  useEffect(() => {
    const onFreeCrop = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{ payload: CropDragPayload; xRatio?: number; yRatio?: number }>
      ).detail
      if (!detail?.payload) return
      const { payload } = detail
      const state = useNoteStore.getState()

      const placeImage = () => {
        const deskEl = deskRef.current
        const scrollTop = deskEl ? deskEl.scrollTop : 0
        const logicalScrollTop = scrollTop / Math.max(0.1, paperScale)
        const defaultY = Math.max(
          0.03,
          Math.min(0.84, (logicalScrollTop + 60) / Math.max(400, totalStackHeight))
        )
        const wRatio = 0.62
        const clampedX = Math.max(0.04, Math.min(1 - wRatio - 0.04, detail.xRatio ?? 0.08))
        const clampedY = Math.max(0.03, Math.min(0.84, detail.yRatio ?? defaultY))
        addFloatingImage({
          scope: 'global',
          sourcePage: payload.page,
          sourcePdfPath: payload.pdfPath,
          sourcePdfName: payload.pdfName,
          sourceDocHash: payload.docHash,
          sourceRect: payload.rect,
          dataUrl: payload.dataUrl,
          xRatio: clampedX,
          yRatio: clampedY,
          widthRatio: wRatio
        })
        onNotify?.('已高畫質貼入筆記（已自動連結原頁，點擊圖片「版面」可切換文字繞圖）')
      }

      if (!state.activeNotebook) {
        const title = state.fileName ? `${shortPdfTitle(state.fileName)} 筆記` : '未命名筆記'
        onCreateNotebook(title, defaultFolderId)
        window.setTimeout(placeImage, 160)
      } else {
        placeImage()
      }
    }

    window.addEventListener('lecturenote:drop-free-crop', onFreeCrop)
    return () => window.removeEventListener('lecturenote:drop-free-crop', onFreeCrop)
  }, [addFloatingImage, onCreateNotebook, defaultFolderId, totalStackHeight, paperScale, onNotify])

  const handleConvertFloatingToInline = (
    img: FloatingImage,
    wrapMode: 'top-bottom' | 'wrap-left' | 'wrap-right' = 'top-bottom',
    cardRect?: DOMRect
  ) => {
    const payload: CropDragPayload = {
      page: img.sourcePage,
      pdfPath: img.sourcePdfPath,
      pdfName: img.sourcePdfName,
      docHash: img.sourceDocHash,
      rect: img.sourceRect ?? { xRatio: 0, yRatio: 0, widthRatio: 1, heightRatio: 1 },
      dataUrl: img.dataUrl
    }
    const resolvedRect =
      cardRect ||
      (
        stageRef.current?.querySelector(
          `[data-floating-img-id="${img.id}"]`
        ) as HTMLElement | null
      )?.getBoundingClientRect()
    const pmEl = stageRef.current?.querySelector('.ProseMirror') as HTMLElement | null
    const pmW = pmEl
      ? Math.max(120, pmEl.getBoundingClientRect().width)
      : Math.max(120, (logicalWidth - padX * 2) * paperScale)
    const rawPct = resolvedRect
      ? Math.round((resolvedRect.width / pmW) * 100)
      : Math.round((img.widthRatio || 0.56) * 100)
    const targetWidthPct =
      wrapMode === 'top-bottom'
        ? Math.max(24, Math.min(100, rawPct))
        : Math.max(24, Math.min(54, rawPct))
    const align =
      img.xRatio > 0.36 ? 'right' : img.xRatio > 0.16 ? 'center' : 'left'

    window.dispatchEvent(
      new CustomEvent('lecturenote:insert-crop', {
        detail: {
          targetScope: 'global',
          payload,
          wrapMode,
          widthPct: targetWidthPct,
          align,
          anchorClientY: resolvedRect ? resolvedRect.top + 8 : undefined
        }
      })
    )
    deleteFloatingImage('global', img.id)
    setSelectedBackImgId(null)
    setBackImgHint(null)
    const labelMap = {
      'top-bottom': '上下排開文字（已錨定於目前段落位置）',
      'wrap-left': '矩形左繞圖（文字自動繞行右側）',
      'wrap-right': '矩形右繞圖（文字自動繞行左側）'
    }
    onNotify?.(`已切換為「${labelMap[wrapMode]}」`)
  }

  // Google Docs-style "Behind Text" hit-test:
  // - Right-click anywhere over a back-layer image -> immediately select it!
  // - Left-click on empty paper space over a back-layer image -> immediately select it!
  // - Left-click directly on a text character over a back-layer image -> let user edit text AND show a clean non-overlapping "選取底層圖片" pill at the image's bottom-right corner!
  const findBackImageAtPoint = (clientX: number, clientY: number): { id: string; rect: DOMRect } | null => {
    const stageEl = stageRef.current
    if (!stageEl || !activeNotebook) return null
    const backImgs = activeNotebook.images.filter(
      (im) => im.zLayer === 'back' && im.id !== selectedBackImgId
    )
    for (let i = backImgs.length - 1; i >= 0; i--) {
      const im = backImgs[i]
      const cardEl = stageEl.querySelector(
        `[data-floating-img-id="${im.id}"]`
      ) as HTMLElement | null
      if (!cardEl) continue
      const r = cardEl.getBoundingClientRect()
      if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
        return { id: im.id, rect: r }
      }
    }
    return null
  }

  const isClickDirectlyOnText = (clientX: number, clientY: number, target: HTMLElement | null): boolean => {
    if (!target) return false
    if (target.closest('.gn-global-link, .gn-note-link, .gn-inline-math, .gn-snip-card')) {
      return true
    }
    const pm = stageRef.current?.querySelector('.ProseMirror')
    if (!pm || !pm.contains(target)) return false
    if (target === pm || target.classList.contains('gn-tiptap-wrap')) return false
    const text = (target.textContent || '').trim()
    if (!text) return false
    // Check if click point actually falls inside one of the text line bounding rects (not trailing empty right margin of a short line!)
    try {
      const range = document.createRange()
      range.selectNodeContents(target)
      const rects = Array.from(range.getClientRects())
      return rects.some(
        (r) =>
          clientX >= r.left - 2 &&
          clientX <= r.right + 4 &&
          clientY >= r.top - 2 &&
          clientY <= r.bottom + 2
      )
    } catch {
      return false
    }
  }

  const handleStageMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    const target = e.target as HTMLElement | null
    if (target?.closest('.floating-img-card, .floating-back-hint')) return

    const hit = findBackImageAtPoint(e.clientX, e.clientY)
    if (!hit) {
      setBackImgHint(null)
      return
    }

    const onText = isClickDirectlyOnText(e.clientX, e.clientY, target)
    if (!onText) {
      e.preventDefault()
      e.stopPropagation()
      setBackImgHint(null)
      setSelectedBackImgId(hit.id)
    } else if (stageRef.current) {
      const sRect = stageRef.current.getBoundingClientRect()
      const inv = 1 / Math.max(0.1, paperScale)
      setBackImgHint({
        id: hit.id,
        x: Math.max(8, Math.min(logicalWidth - 118, (hit.rect.right - sRect.left) * inv - 110)),
        y: Math.min(totalStackHeight - 28, (hit.rect.bottom - sRect.top) * inv + 6)
      })
      if (backHintTimerRef.current) window.clearTimeout(backHintTimerRef.current)
      backHintTimerRef.current = window.setTimeout(() => setBackImgHint(null), 5000)
    }
  }

  const handleStageContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    const hit = findBackImageAtPoint(e.clientX, e.clientY)
    if (!hit) return
    e.preventDefault()
    e.stopPropagation()
    setBackImgHint(null)
    setSelectedBackImgId(hit.id)
  }

  const startResize = (e: React.PointerEvent) => {
    e.preventDefault()
    const startX = e.clientX
    const origW = panelWidth
    let latestW = origW
    const maxW = Math.min(920, Math.max(400, Math.round(window.innerWidth * 0.62)))
    const onMove = (ev: PointerEvent) => {
      latestW = Math.max(340, Math.min(maxW, origW + (startX - ev.clientX)))
      setPanelWidth(latestW)
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      try {
        window.localStorage.setItem('knote_note_panel_w', String(latestW))
      } catch {
        // ignore
      }
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const dispatchDocFormat = (command: DocFormatEventDetail['command'], value?: string) => {
    setActiveEditorTarget('global')
    window.dispatchEvent(
      new CustomEvent<DocFormatEventDetail>('lecturenote:doc-format', {
        detail: { scope: 'global', command, value }
      })
    )
  }

  const keepFocus = (e: React.MouseEvent) => e.preventDefault()

  const insertCurrentPdfBookmark = (e: React.MouseEvent) => {
    e.preventDefault()
    if (!filePath || !fileName) return
    const selObj = window.getSelection()
    const editorDom = stageRef.current?.querySelector('.ProseMirror')
    const selInsideEditor = Boolean(
      selObj &&
        !selObj.isCollapsed &&
        editorDom &&
        selObj.anchorNode &&
        editorDom.contains(selObj.anchorNode)
    )
    const selText = selInsideEditor ? (selObj?.toString().trim() ?? '') : ''
    const linkId = addCrossPdfLink({
      targetType: 'pdf',
      pdfPath: filePath,
      pdfName: fileName,
      docHash: docHash ?? undefined,
      page: currentPage,
      sourceText: selText
    })
    dispatchDocFormat(
      'insertPageBookmark',
      JSON.stringify({
        linkId,
        page: currentPage,
        pdfPath: filePath,
        pdfName: fileName,
        docHash: docHash ?? undefined,
        compact: !selText
      })
    )
    onNotify?.(
      selText
        ? `已將「${selText.slice(0, 14)}${selText.length > 14 ? '…' : ''}」雙向連結至第 ${currentPage} 頁`
        : `已插入第 ${currentPage} 頁註解角標，請直接輸入你的註解`
    )
  }

  const insertLinkToOtherNotebook = (targetId: string, targetTitle: string) => {
    setShowLinkNotePopover(false)
    const linkId = addCrossPdfLink({
      targetType: 'notebook',
      notebookId: targetId,
      notebookTitle: targetTitle,
      sourceText: targetTitle
    })
    dispatchDocFormat(
      'insertNotebookLink',
      JSON.stringify({
        linkId,
        notebookId: targetId,
        notebookTitle: targetTitle
      })
    )
  }

  const handleInsertMath = () => {
    if (!mathInput.trim()) return
    dispatchDocFormat('insertMath', mathInput.trim())
    setMathInput('')
    setShowMathPopover(false)
  }

  const handleExportWord = async () => {
    if (!activeNotebook) return
    setExportingWord(true)
    try {
      const { renderFormulasToPngMap } = await import('../utils/formulaRasterizer')
      const formulaImages = await renderFormulasToPngMap([activeNotebook.content])
      const res = await window.api.exportWord({
        fileName: activeNotebook.title || 'Knote',
        globalDoc: activeNotebook.content,
        globalImages: activeNotebook.images,
        formulaImages,
        pageLayout: {
          pageSize: notePageSize,
          columns: cheatSheetColumns
        },
        cheatSheet: {
          enabled: isCheatSheet,
          columns: cheatSheetColumns
        }
      })
      if (res.error) {
        onNotify?.(`匯出 Word 失敗：${res.error}`)
      } else if (res.outputPath) {
        onNotify?.(`已匯出 Word：${res.outputPath}`)
      }
    } finally {
      setExportingWord(false)
    }
  }

  const submitCreateNotebook = () => {
    const chosenFolder = newNbFolderId || null
    const folderName = chosenFolder ? folderById.get(chosenFolder)?.name : null
    const suffix = newNbTemplate === 'cheatsheet' ? '速查表' : '筆記'
    const fallbackTitle = folderName
      ? `${folderName} ${suffix}`
      : fileName
        ? `${shortPdfTitle(fileName)} ${suffix}`
        : newNbTemplate === 'cheatsheet'
          ? '考試速查表'
          : '未命名筆記'
    const title = newNbTitle.trim() || fallbackTitle
    const tpl = newNbTemplate
    setShowPickerPopover(false)
    setNewNbTitle('')
    onCreateNotebook(title, chosenFolder, tpl)
  }

  const otherNotebooks = useMemo(
    () => notebooksList.filter((n) => n.id !== activeNotebook?.id),
    [notebooksList, activeNotebook?.id]
  )

  const computePopoverAnchor = (el: HTMLElement, popWidth: number, estHeight = 320) => {
    const r = el.getBoundingClientRect()
    const left = Math.max(12, Math.min(window.innerWidth - popWidth - 12, r.left))
    const top = Math.min(window.innerHeight - estHeight - 12, r.bottom + 6)
    return { top: Math.max(44, top), left }
  }

  const closeAllNotePopovers = () => {
    setShowPickerPopover(false)
    setShowLayoutPopover(false)
    setShowMathPopover(false)
    setShowLinkNotePopover(false)
    setShowQuickLinkMenu(false)
    setShowTextColorPopover(false)
    setShowBgColorPopover(false)
    setShowFontSizePopover(false)
    setShowStylePopover(false)
    setShowFamilyPopover(false)
    setShowLineHeightPopover(false)
    setShowAlignPopover(false)
    setShowZoomPopover(false)
    setShowPageJumpPopover(false)
    setShowStatsPopover(false)
  }

  const toggleAlignPopover = (el: HTMLElement) => {
    const wasOpen = showAlignPopover
    closeAllNotePopovers()
    if (wasOpen) return
    setAlignAnchor(computePopoverAnchor(el, 132, 148))
    setShowAlignPopover(true)
  }

  const computeUpwardAnchor = (el: HTMLElement, popWidth: number, estHeight = 250) => {
    const r = el.getBoundingClientRect()
    const left = Math.max(12, Math.min(window.innerWidth - popWidth - 12, r.right - popWidth))
    const top = Math.max(44, r.top - estHeight - 8)
    return { top, left }
  }

  const toggleStylePopover = (el: HTMLElement) => {
    const wasOpen = showStylePopover
    closeAllNotePopovers()
    if (wasOpen) return
    setStyleAnchor(computePopoverAnchor(el, 188, 224))
    setShowStylePopover(true)
  }

  const toggleFamilyPopover = (el: HTMLElement) => {
    const wasOpen = showFamilyPopover
    closeAllNotePopovers()
    if (wasOpen) return
    setFamilyAnchor(computePopoverAnchor(el, 212, 312))
    setShowFamilyPopover(true)
  }

  const toggleLineHeightPopover = (el: HTMLElement) => {
    const wasOpen = showLineHeightPopover
    closeAllNotePopovers()
    if (wasOpen) return
    setLineHeightAnchor(computePopoverAnchor(el, 152, 160))
    setShowLineHeightPopover(true)
  }

  const toggleZoomPopover = (el: HTMLElement, upward = false) => {
    const wasOpen = showZoomPopover
    closeAllNotePopovers()
    if (wasOpen) return
    setZoomAnchor(
      upward ? computeUpwardAnchor(el, 178, 286) : computePopoverAnchor(el, 178, 286)
    )
    setShowZoomPopover(true)
  }

  const togglePageJumpPopover = (el: HTMLElement) => {
    const wasOpen = showPageJumpPopover
    closeAllNotePopovers()
    if (wasOpen) return
    const r = el.getBoundingClientRect()
    const estH = Math.min(260, 48 + pageCount * 28)
    setPageJumpAnchor({
      top: Math.max(44, r.top - estH - 8),
      left: Math.max(12, Math.min(window.innerWidth - 156, r.left))
    })
    setShowPageJumpPopover(true)
  }

  const toggleStatsPopover = (el: HTMLElement) => {
    const wasOpen = showStatsPopover
    closeAllNotePopovers()
    if (wasOpen) return
    const r = el.getBoundingClientRect()
    setStatsAnchor({
      top: Math.max(44, r.top - 156),
      left: Math.max(12, Math.min(window.innerWidth - 208, r.left))
    })
    setShowStatsPopover(true)
  }

  const scrollToNotePage = (p: number) => {
    const deskEl = deskRef.current
    if (!deskEl) return
    const target = Math.max(1, Math.min(pageCount, p))
    const stride = logicalPageHeight + A4_PAGE_GAP
    deskEl.scrollTo({
      top: Math.max(0, Math.round((target - 1) * stride * paperScale)),
      behavior: 'smooth'
    })
    setActiveNotePage(target)
    setShowPageJumpPopover(false)
  }

  const togglePickerPopover = (el: HTMLElement) => {
    const wasOpen = showPickerPopover
    closeAllNotePopovers()
    if (wasOpen) return
    setPickerAnchor(computePopoverAnchor(el, 316, 360))
    setShowPickerPopover(true)
  }

  const toggleMathPopover = (el: HTMLElement) => {
    const wasOpen = showMathPopover
    closeAllNotePopovers()
    if (wasOpen) return
    setMathAnchor(computePopoverAnchor(el, 320, 180))
    setShowMathPopover(true)
  }

  const toggleLinkNotePopover = (el: HTMLElement) => {
    const wasOpen = showLinkNotePopover
    closeAllNotePopovers()
    if (wasOpen) return
    setLinkNoteAnchor(computePopoverAnchor(el, 240, 220))
    setShowLinkNotePopover(true)
  }

  const toggleQuickLinkMenu = (el: HTMLElement) => {
    const wasOpen = showQuickLinkMenu
    closeAllNotePopovers()
    if (wasOpen) return
    setQuickLinkAnchor(computePopoverAnchor(el, 232, 165))
    setShowQuickLinkMenu(true)
  }

  const toggleLayoutPopover = (el: HTMLElement) => {
    const wasOpen = showLayoutPopover
    closeAllNotePopovers()
    if (wasOpen) return
    setLayoutAnchor(computePopoverAnchor(el, 244, 280))
    setShowLayoutPopover(true)
  }

  const toggleTextColorPopover = (el: HTMLElement) => {
    const wasOpen = showTextColorPopover
    closeAllNotePopovers()
    if (wasOpen) return
    setTextColorAnchor(computePopoverAnchor(el, 220, 210))
    setShowTextColorPopover(true)
  }

  const toggleBgColorPopover = (el: HTMLElement) => {
    const wasOpen = showBgColorPopover
    closeAllNotePopovers()
    if (wasOpen) return
    setBgColorAnchor(computePopoverAnchor(el, 210, 145))
    setShowBgColorPopover(true)
  }

  const toggleFontSizePopover = (el: HTMLElement) => {
    const wasOpen = showFontSizePopover
    closeAllNotePopovers()
    if (wasOpen) return
    setFontSizeAnchor(computePopoverAnchor(el, 152, 268))
    setShowFontSizePopover(true)
  }

  const applyFontSizeNumeric = (raw: string | number) => {
    const num = typeof raw === 'number' ? raw : parseFloat(String(raw).trim())
    if (!Number.isFinite(num)) {
      setSizeInputDraft(String(fmtState.fontSize || (isCheatSheet ? 7.5 : 11)))
      return
    }
    const clamped = Math.round(Math.max(5, Math.min(72, num)) * 10) / 10
    setSizeInputDraft(String(clamped))
    setFmtState((prev) => ({ ...prev, fontSize: clamped }))
    dispatchDocFormat('fontSize', `${clamped}pt`)
  }

  const stepFontSize = (delta: number) => {
    const cur = fmtState.fontSize || (isCheatSheet ? 7.5 : 11)
    let next = cur
    if (delta > 0) {
      next = DOC_FONT_SIZES.find((s) => s > cur) ?? Math.min(72, Math.round((cur + 2) * 10) / 10)
    } else {
      const smaller = [...DOC_FONT_SIZES].reverse().find((s) => s < cur)
      next = smaller ?? Math.max(5, Math.round((cur - 1) * 10) / 10)
    }
    applyFontSizeNumeric(next)
  }

  const renderZoomPresetPopover = () =>
    showZoomPopover && zoomAnchor ? (
      <div
        className="knote-zoom-popover gn-fixed-popover"
        style={{ top: `${zoomAnchor.top}px`, left: `${zoomAnchor.left}px` }}
      >
        <button
          type="button"
          className={`knote-zoom-opt ${noteZoomMode === 'fit' ? 'active' : ''}`}
          onMouseDown={keepFocus}
          onClick={() => {
            resetNoteZoomFit()
            setShowZoomPopover(false)
          }}
        >
          <span>適合頁寬（自動）</span>
          {noteZoomMode === 'fit' && <Check size={12} />}
        </button>
        <div className="gn-insert-divider" />
        {ZOOM_PRESETS.map((pct) => {
          const isActive = noteZoomMode === 'custom' && noteZoomPct === pct
          return (
            <button
              key={pct}
              type="button"
              className={`knote-zoom-opt ${isActive ? 'active' : ''}`}
              onMouseDown={keepFocus}
              onClick={() => {
                setNoteZoomPct(pct)
                setShowZoomPopover(false)
              }}
            >
              <span>
                {pct}%
                {pct === 100 && <em className="knote-zoom-opt-hint"> 實際 A4</em>}
              </span>
              {isActive && <Check size={12} />}
            </button>
          )
        })}
      </div>
    ) : null

  const renderWordTypographyBar = (isStandalone: boolean) => {
    const curStyleObj =
      DOC_STYLE_OPTIONS.find((opt) => opt.value === fmtState.block) ?? DOC_STYLE_OPTIONS[0]
    const curFamilyObj =
      DOC_FONT_FAMILIES.find(
        (f) =>
          f.value &&
          fmtState.fontFamily &&
          fmtState.fontFamily.toLowerCase().includes(f.value.split(',')[0].replace(/"/g, '').toLowerCase())
      ) ?? DOC_FONT_FAMILIES[0]
    const activeTextCol =
      fmtState.color && fmtState.color !== 'inherit'
        ? fmtState.color
        : activeDocTextColor || '#111827'
    const activeHighlightCol =
      fmtState.highlight && fmtState.highlight !== 'transparent'
        ? fmtState.highlight
        : activeDocBgColor && activeDocBgColor !== 'transparent'
          ? activeDocBgColor
          : '#fef08a'
    const zoomLabel = noteZoomMode === 'fit' ? `適寬 ${effectiveZoomPct}%` : `${effectiveZoomPct}%`

    const undoRedoGroup = (
      <div className="knote-ribbon-group">
        <button
          type="button"
          className="gn-word-btn gn-word-icon"
          title="復原筆記編輯 (Ctrl+Z)"
          aria-label="復原筆記編輯"
          disabled={fmtState.canUndo === false}
          onMouseDown={keepFocus}
          onClick={() => dispatchDocFormat('undo')}
        >
          <Undo2 size={12.5} />
        </button>
        <button
          type="button"
          className="gn-word-btn gn-word-icon"
          title="重做筆記編輯 (Ctrl+Y)"
          aria-label="重做筆記編輯"
          disabled={fmtState.canRedo === false}
          onMouseDown={keepFocus}
          onClick={() => dispatchDocFormat('redo')}
        >
          <Redo2 size={12.5} />
        </button>
      </div>
    )

    const fontStyleGroup = (
      <div className="knote-ribbon-group">
        {/* Custom Style Dropdown (no native OS select!) */}
        <div className="popover-wrap">
          <button
            type="button"
            className={`knote-combo-trigger is-style ${showStylePopover ? 'active' : ''}`}
            title="段落樣式（正文 / 標題 / 引言）"
            aria-label="段落樣式"
            onMouseDown={keepFocus}
            onClick={(e) => toggleStylePopover(e.currentTarget)}
          >
            <span className="knote-combo-label">{curStyleObj.label}</span>
            <ChevronDown size={11} className="knote-combo-chev" />
          </button>
          {showStylePopover && styleAnchor && (
            <div
              className="knote-style-popover gn-fixed-popover"
              style={{ top: `${styleAnchor.top}px`, left: `${styleAnchor.left}px` }}
            >
              {DOC_STYLE_OPTIONS.map((opt) => {
                const isActive = fmtState.block === opt.value
                return (
                  <button
                    key={opt.value}
                    type="button"
                    className={`knote-style-opt ${isActive ? 'active' : ''}`}
                    onMouseDown={keepFocus}
                    onClick={() => {
                      setFmtState((prev) => ({ ...prev, block: opt.value }))
                      dispatchDocFormat('formatBlock', opt.value)
                      setShowStylePopover(false)
                    }}
                  >
                    <span className={`knote-style-preview ${opt.previewClass}`}>{opt.label}</span>
                    <span className="knote-style-hint">{opt.hint}</span>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* Custom Font Family Dropdown (previewed in its own typeface!) */}
        <div className="popover-wrap">
          <button
            type="button"
            className={`knote-combo-trigger is-family ${showFamilyPopover ? 'active' : ''}`}
            title="選擇字型"
            aria-label="字型"
            style={curFamilyObj.value ? { fontFamily: curFamilyObj.value } : undefined}
            onMouseDown={keepFocus}
            onClick={(e) => toggleFamilyPopover(e.currentTarget)}
          >
            <span className="knote-combo-label">{curFamilyObj.label}</span>
            <ChevronDown size={11} className="knote-combo-chev" />
          </button>
          {showFamilyPopover && familyAnchor && (
            <div
              className="knote-family-popover gn-fixed-popover"
              style={{ top: `${familyAnchor.top}px`, left: `${familyAnchor.left}px` }}
            >
              {DOC_FONT_FAMILIES.map((f) => {
                const isActive = curFamilyObj.label === f.label
                return (
                  <button
                    key={f.label}
                    type="button"
                    className={`knote-family-opt ${isActive ? 'active' : ''}`}
                    onMouseDown={keepFocus}
                    onClick={() => {
                      setFmtState((prev) => ({ ...prev, fontFamily: f.value }))
                      dispatchDocFormat('fontFamily', f.value)
                      setShowFamilyPopover(false)
                    }}
                  >
                    <span
                      className="knote-family-name"
                      style={f.value ? { fontFamily: f.value } : undefined}
                    >
                      {f.label}
                    </span>
                    <span className="knote-family-right">
                      {isActive ? <Check size={12} /> : f.sub}
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* Font Size Stepper + Dropdown */}
        <div className="knote-size-stepper popover-wrap">
          <button
            type="button"
            className="knote-size-step-btn"
            title="縮小字體 (最低可設為 5)"
            onMouseDown={keepFocus}
            onClick={() => stepFontSize(-1)}
          >
            <Minus size={10} />
          </button>
          <input
            type="text"
            inputMode="decimal"
            className="knote-size-input"
            aria-label="字體大小"
            value={sizeInputDraft}
            onFocus={(e) => {
              sizeInputEditingRef.current = true
              e.currentTarget.select()
            }}
            onChange={(e) => setSizeInputDraft(e.target.value)}
            onBlur={() => {
              sizeInputEditingRef.current = false
              applyFontSizeNumeric(sizeInputDraft)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                sizeInputEditingRef.current = false
                applyFontSizeNumeric(sizeInputDraft)
              } else if (e.key === 'Escape') {
                sizeInputEditingRef.current = false
                setSizeInputDraft(String(fmtState.fontSize || (isCheatSheet ? 7.5 : 11)))
              }
            }}
          />
          <button
            type="button"
            className={`knote-size-drop-btn ${showFontSizePopover ? 'active' : ''}`}
            aria-label="選擇預設字體大小"
            onMouseDown={keepFocus}
            onClick={(e) => toggleFontSizePopover(e.currentTarget)}
          >
            <ChevronDown size={10} />
          </button>
          <button
            type="button"
            className="knote-size-step-btn"
            title="放大字體 (最高 72)"
            onMouseDown={keepFocus}
            onClick={() => stepFontSize(1)}
          >
            <Plus size={10} />
          </button>

          {showFontSizePopover && fontSizeAnchor && (
            <div
              className="knote-size-popover gn-fixed-popover"
              style={{ top: `${fontSizeAnchor.top}px`, left: `${fontSizeAnchor.left}px` }}
            >
              {DOC_FONT_SIZES.map((sz) => {
                const isActive = Math.abs((fmtState.fontSize || (isCheatSheet ? 7.5 : 11)) - sz) < 0.05
                const hint = FONT_SIZE_HINTS[sz]
                return (
                  <button
                    key={sz}
                    type="button"
                    className={`knote-size-opt ${isActive ? 'active' : ''}`}
                    onMouseDown={keepFocus}
                    onClick={() => {
                      applyFontSizeNumeric(sz)
                      setShowFontSizePopover(false)
                    }}
                  >
                    <span className="knote-size-opt-num">{sz}</span>
                    {hint && <span className="knote-size-opt-hint">{hint}</span>}
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </div>
    )

    const formatMarksGroup = (
      <div className="knote-ribbon-group">
        <button
          type="button"
          className={`gn-word-btn gn-word-icon ${fmtState.bold ? 'active' : ''}`}
          title="粗體 (Ctrl+B)"
          onMouseDown={keepFocus}
          onClick={() => dispatchDocFormat('bold')}
        >
          <Bold size={12.5} />
        </button>
        <button
          type="button"
          className={`gn-word-btn gn-word-icon ${fmtState.italic ? 'active' : ''}`}
          title="斜體 (Ctrl+I)"
          onMouseDown={keepFocus}
          onClick={() => dispatchDocFormat('italic')}
        >
          <Italic size={12.5} />
        </button>
        <button
          type="button"
          className={`gn-word-btn gn-word-icon ${fmtState.underline ? 'active' : ''}`}
          title="底線 (Ctrl+U)"
          onMouseDown={keepFocus}
          onClick={() => dispatchDocFormat('underline')}
        >
          <Underline size={12.5} />
        </button>
        <button
          type="button"
          className={`gn-word-btn gn-word-icon ${fmtState.strike ? 'active' : ''}`}
          title="刪除線"
          onMouseDown={keepFocus}
          onClick={() => dispatchDocFormat('strike')}
        >
          <Strikethrough size={12.5} />
        </button>
        <button
          type="button"
          className={`gn-word-btn gn-word-icon ${fmtState.subscript ? 'active' : ''}`}
          title="下標 (x₂)"
          aria-label="下標"
          onMouseDown={keepFocus}
          onClick={() => dispatchDocFormat('subscript')}
        >
          <Subscript size={12.5} />
        </button>
        <button
          type="button"
          className={`gn-word-btn gn-word-icon ${fmtState.superscript ? 'active' : ''}`}
          title="上標 (x²)"
          aria-label="上標"
          onMouseDown={keepFocus}
          onClick={() => dispatchDocFormat('superscript')}
        >
          <Superscript size={12.5} />
        </button>

        {/* Word-Style Text Color Trigger + Rich Popover */}
        <div className="popover-wrap">
          <button
            type="button"
            className={`gn-word-btn knote-color-trigger ${showTextColorPopover ? 'active' : ''}`}
            title="文字顏色"
            onMouseDown={keepFocus}
            onClick={(e) => toggleTextColorPopover(e.currentTarget)}
          >
            <span className="knote-color-letter">
              A
              <span className="knote-color-bar" style={{ background: activeTextCol }} />
            </span>
            <ChevronDown size={10} />
          </button>
          {showTextColorPopover && textColorAnchor && (
            <div
              className="knote-color-popover gn-fixed-popover"
              style={{ top: `${textColorAnchor.top}px`, left: `${textColorAnchor.left}px` }}
            >
              <div className="knote-color-pop-head">
                <span>文字顏色</span>
                <button
                  type="button"
                  className="knote-color-reset"
                  onMouseDown={keepFocus}
                  onClick={() => {
                    setActiveDocTextColor('#111827')
                    dispatchDocFormat('foreColor', 'default')
                    setShowTextColorPopover(false)
                  }}
                >
                  恢復預設
                </button>
              </div>
              <div className="knote-color-grid">
                {WORD_TEXT_COLORS.map((c) => (
                  <button
                    key={c.color}
                    type="button"
                    className={`knote-color-swatch ${activeTextCol.toLowerCase() === c.color.toLowerCase() ? 'active' : ''}`}
                    style={{ background: c.color }}
                    title={c.label}
                    onMouseDown={keepFocus}
                    onClick={() => {
                      setActiveDocTextColor(c.color)
                      setFmtState((prev) => ({ ...prev, color: c.color }))
                      dispatchDocFormat('foreColor', c.color)
                      setShowTextColorPopover(false)
                    }}
                  />
                ))}
              </div>
              <label className="knote-custom-color-row">
                <span>自訂色盤</span>
                <input
                  type="color"
                  value={activeTextCol.startsWith('#') ? activeTextCol : '#111827'}
                  onChange={(e) => {
                    const col = e.target.value
                    setActiveDocTextColor(col)
                    setFmtState((prev) => ({ ...prev, color: col }))
                    dispatchDocFormat('foreColor', col)
                  }}
                />
              </label>
            </div>
          )}
        </div>

        {/* Word-Style Text Highlight Trigger + Rich Popover */}
        <div className="popover-wrap">
          <button
            type="button"
            className={`gn-word-btn knote-color-trigger ${showBgColorPopover ? 'active' : ''}`}
            title="文字底色 / 螢光標記"
            onMouseDown={keepFocus}
            onClick={(e) => toggleBgColorPopover(e.currentTarget)}
          >
            <span className="knote-color-letter">
              <Highlighter size={12} />
              <span className="knote-color-bar" style={{ background: activeHighlightCol }} />
            </span>
            <ChevronDown size={10} />
          </button>
          {showBgColorPopover && bgColorAnchor && (
            <div
              className="knote-color-popover gn-fixed-popover"
              style={{ top: `${bgColorAnchor.top}px`, left: `${bgColorAnchor.left}px` }}
            >
              <div className="knote-color-pop-head">
                <span>文字醒目底色</span>
                <button
                  type="button"
                  className="knote-color-reset"
                  onMouseDown={keepFocus}
                  onClick={() => {
                    setActiveDocBgColor('transparent')
                    setFmtState((prev) => ({ ...prev, highlight: 'transparent' }))
                    dispatchDocFormat('hiliteColor', 'transparent')
                    setShowBgColorPopover(false)
                  }}
                >
                  無底色
                </button>
              </div>
              <div className="knote-color-grid is-bg">
                {WORD_HIGHLIGHT_COLORS.map((c) => (
                  <button
                    key={c.color}
                    type="button"
                    className={`knote-color-swatch ${fmtState.highlight === c.color ? 'active' : ''}`}
                    style={{ background: c.color }}
                    title={c.label}
                    onMouseDown={keepFocus}
                    onClick={() => {
                      setActiveDocBgColor(c.color)
                      setFmtState((prev) => ({ ...prev, highlight: c.color }))
                      dispatchDocFormat('hiliteColor', c.color)
                      setShowBgColorPopover(false)
                    }}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    )

    const ActiveAlignIcon =
      fmtState.textAlign === 'center'
        ? AlignCenter
        : fmtState.textAlign === 'right'
          ? AlignRight
          : fmtState.textAlign === 'justify'
            ? AlignJustify
            : AlignLeft

    const paragraphGroup = (
      <div className="knote-ribbon-group">
        <div className="popover-wrap">
          <button
            type="button"
            className={`gn-word-btn knote-align-trigger ${showAlignPopover ? 'active' : ''}`}
            title="對齊方式"
            aria-label="對齊方式"
            onMouseDown={keepFocus}
            onClick={(e) => toggleAlignPopover(e.currentTarget)}
          >
            <ActiveAlignIcon size={12.5} />
            <ChevronDown size={9.5} />
          </button>
          {showAlignPopover && alignAnchor && (
            <div
              className="knote-zoom-popover is-align gn-fixed-popover"
              style={{ top: `${alignAnchor.top}px`, left: `${alignAnchor.left}px` }}
            >
              {(
                [
                  ['left', '靠左對齊', AlignLeft],
                  ['center', '置中對齊', AlignCenter],
                  ['right', '靠右對齊', AlignRight],
                  ['justify', '左右對齊', AlignJustify]
                ] as const
              ).map(([val, label, IconComp]) => (
                <button
                  key={val}
                  type="button"
                  className={`knote-zoom-opt ${fmtState.textAlign === val ? 'active' : ''}`}
                  aria-label={label}
                  onMouseDown={keepFocus}
                  onClick={() => {
                    setFmtState((prev) => ({ ...prev, textAlign: val }))
                    dispatchDocFormat('textAlign', val)
                    setShowAlignPopover(false)
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <IconComp size={12.5} />
                    <span>{label}</span>
                  </span>
                  {fmtState.textAlign === val && <Check size={11} />}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Line Spacing Popover */}
        <div className="popover-wrap">
          <button
            type="button"
            className={`gn-word-btn gn-word-icon ${showLineHeightPopover || fmtState.lineHeight ? 'active' : ''}`}
            title={`行距（目前 ${fmtState.lineHeight || '預設'}）`}
            aria-label="調整行距"
            onMouseDown={keepFocus}
            onClick={(e) => toggleLineHeightPopover(e.currentTarget)}
          >
            <ArrowUpDown size={12} />
          </button>
          {showLineHeightPopover && lineHeightAnchor && (
            <div
              className="knote-zoom-popover is-lh gn-fixed-popover"
              style={{ top: `${lineHeightAnchor.top}px`, left: `${lineHeightAnchor.left}px` }}
            >
              <div className="gn-note-link-title" style={{ padding: '2px 8px 4px' }}>
                行距
              </div>
              {DOC_LINE_HEIGHT_OPTIONS.map((opt) => {
                const isActive = fmtState.lineHeight === opt.value
                return (
                  <button
                    key={opt.value}
                    type="button"
                    className={`knote-zoom-opt ${isActive ? 'active' : ''}`}
                    onMouseDown={keepFocus}
                    onClick={() => {
                      setFmtState((prev) => ({ ...prev, lineHeight: opt.value }))
                      dispatchDocFormat('lineHeight', opt.value)
                      setShowLineHeightPopover(false)
                    }}
                  >
                    <span>
                      {opt.label}
                      <em className="knote-zoom-opt-hint"> · {opt.desc}</em>
                    </span>
                    {isActive && <Check size={12} />}
                  </button>
                )
              })}
              <div className="gn-insert-divider" />
              <button
                type="button"
                className={`knote-zoom-opt ${!fmtState.lineHeight ? 'active' : ''}`}
                onMouseDown={keepFocus}
                onClick={() => {
                  setFmtState((prev) => ({ ...prev, lineHeight: '' }))
                  dispatchDocFormat('lineHeight', '')
                  setShowLineHeightPopover(false)
                }}
              >
                <span>恢復預設行距</span>
                {!fmtState.lineHeight && <Check size={12} />}
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          className="gn-word-btn gn-word-icon"
          title="減少縮排 (Shift+Tab)"
          aria-label="減少縮排"
          disabled={(fmtState.indent ?? 0) <= 0}
          onMouseDown={keepFocus}
          onClick={() => dispatchDocFormat('outdent')}
        >
          <IndentDecrease size={12.5} />
        </button>
        <button
          type="button"
          className="gn-word-btn gn-word-icon"
          title="增加縮排 (Tab)"
          aria-label="增加縮排"
          onMouseDown={keepFocus}
          onClick={() => dispatchDocFormat('indent')}
        >
          <IndentIncrease size={12.5} />
        </button>
      </div>
    )

    const listQuoteClearGroup = (
      <div className="knote-ribbon-group">
        <button
          type="button"
          className={`gn-word-btn gn-word-icon ${fmtState.bulletList ? 'active' : ''}`}
          title="項目符號清單"
          aria-label="項目符號清單"
          onMouseDown={keepFocus}
          onClick={() => dispatchDocFormat('insertUnorderedList')}
        >
          <List size={13} />
        </button>
        <button
          type="button"
          className={`gn-word-btn gn-word-icon ${fmtState.orderedList ? 'active' : ''}`}
          title="編號清單"
          aria-label="編號清單"
          onMouseDown={keepFocus}
          onClick={() => dispatchDocFormat('insertOrderedList')}
        >
          <ListOrdered size={13} />
        </button>
        <button
          type="button"
          className={`gn-word-btn gn-word-icon ${fmtState.taskList ? 'active' : ''}`}
          title="待辦核取清單"
          aria-label="待辦核取清單"
          onMouseDown={keepFocus}
          onClick={() => dispatchDocFormat('toggleTaskList')}
        >
          <CheckSquare size={12.5} />
        </button>
        <button
          type="button"
          className={`gn-word-btn gn-word-icon ${fmtState.block === 'blockquote' ? 'active' : ''}`}
          title="引用段落"
          aria-label="引用段落"
          onMouseDown={keepFocus}
          onClick={() => dispatchDocFormat('formatBlock', 'blockquote')}
        >
          <Quote size={12} />
        </button>
        <button
          type="button"
          className="gn-word-btn gn-word-icon"
          title="清除所選文字格式"
          aria-label="清除格式"
          onMouseDown={keepFocus}
          onClick={() => dispatchDocFormat('clearFormat')}
        >
          <RemoveFormatting size={12.5} />
        </button>
      </div>
    )

    const richInsertGroup = (
      <div className="knote-ribbon-group">
        <button
          type="button"
          className={`gn-word-btn gn-word-icon ${fmtState.inTable ? 'active' : ''}`}
          title="插入 3×3 可調欄寬表格"
          aria-label="插入表格"
          onMouseDown={keepFocus}
          onClick={() => dispatchDocFormat('insertTable')}
        >
          <TableIcon size={12.5} />
        </button>

        <div className="popover-wrap">
          <button
            type="button"
            className={`gn-word-btn gn-word-icon ${showMathPopover ? 'active' : ''}`}
            title="插入 LaTeX 數學公式"
            aria-label="插入公式"
            onMouseDown={keepFocus}
            onClick={(e) => toggleMathPopover(e.currentTarget)}
          >
            <Sigma size={12.5} />
          </button>
          {showMathPopover && mathAnchor && (
            <div
              className="gn-math-popover gn-fixed-popover"
              style={{ top: `${mathAnchor.top}px`, left: `${mathAnchor.left}px` }}
            >
              <input
                type="text"
                autoFocus
                placeholder="輸入 LaTeX，例如 \sum_{i=1}^n x_i"
                value={mathInput}
                onChange={(e) => setMathInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    handleInsertMath()
                  } else if (e.key === 'Escape') {
                    setShowMathPopover(false)
                  }
                }}
              />
              {mathPreviewHtml && (
                <div
                  className="gn-math-preview"
                  dangerouslySetInnerHTML={{ __html: mathPreviewHtml }}
                />
              )}
              <div className="gn-math-actions">
                <button className="gn-word-btn" onClick={() => setShowMathPopover(false)}>
                  取消
                </button>
                <button className="gn-word-btn gn-word-primary" onClick={handleInsertMath}>
                  插入公式
                </button>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          className="gn-word-btn gn-word-icon"
          title="挖空背書遮罩"
          aria-label="挖空遮罩"
          onMouseDown={keepFocus}
          onClick={() => dispatchDocFormat('toggleCloze')}
        >
          <Sticker size={12.5} />
        </button>

        <button
          type="button"
          className="gn-word-btn gn-word-icon"
          title="插入分頁符號 (Ctrl+Enter)"
          aria-label="插入分頁符號"
          onMouseDown={keepFocus}
          onClick={() => dispatchDocFormat('insertPageBreak')}
        >
          <FilePlus2 size={12.5} />
        </button>
      </div>
    )

    const topZoomPill = (
      <div className="popover-wrap knote-top-zoom-wrap">
        <button
          type="button"
          className={`knote-combo-trigger is-zoom ${showZoomPopover ? 'active' : ''}`}
          title="筆記縮放比例（也可在紙張上 Ctrl+滾輪 或觸控板雙指縮放）"
          aria-label="筆記縮放比例"
          onMouseDown={keepFocus}
          onClick={(e) => toggleZoomPopover(e.currentTarget, false)}
        >
          <span className="knote-combo-label">{zoomLabel}</span>
          <ChevronDown size={11} className="knote-combo-chev" />
        </button>
      </div>
    )

    if (isStandalone) {
      return (
        <div className="knote-word-ribbon is-standalone">
          {undoRedoGroup}
          <span className="gn-word-sep" />
          {fontStyleGroup}
          <span className="gn-word-sep" />
          {formatMarksGroup}
          <span className="gn-word-sep" />
          {paragraphGroup}
          <span className="gn-word-sep" />
          {listQuoteClearGroup}
          <span className="gn-word-sep" />
          {richInsertGroup}
          <span className="gn-word-sep" />
          {topZoomPill}
        </div>
      )
    }

    // Docked side-by-side mode: clean balanced 2-row Google Docs toolbar (fits 520px with zero overflow!)
    return (
      <div className="knote-word-ribbon is-docked">
        <div className="knote-ribbon-row">
          {undoRedoGroup}
          <span className="gn-word-sep" />
          {fontStyleGroup}
          <span className="gn-word-sep" />
          {richInsertGroup}
          <div className="knote-ribbon-spacer" />
          {topZoomPill}
        </div>
        <div className="knote-ribbon-row">
          {formatMarksGroup}
          <span className="gn-word-sep" />
          {paragraphGroup}
          <span className="gn-word-sep" />
          {listQuoteClearGroup}
        </div>
      </div>
    )
  }

  const renderTableContextBar = () =>
    fmtState.inTable ? (
      <div className="knote-table-ctx-bar" role="toolbar" aria-label="表格操作工具列">
        <span className="knote-table-ctx-label">表格</span>
        <button
          type="button"
          className="knote-table-ctx-btn"
          onMouseDown={keepFocus}
          onClick={() => dispatchDocFormat('tableAddRowBefore')}
        >
          +上方列
        </button>
        <button
          type="button"
          className="knote-table-ctx-btn"
          onMouseDown={keepFocus}
          onClick={() => dispatchDocFormat('tableAddRowAfter')}
        >
          +下方列
        </button>
        <span className="knote-table-ctx-sep" />
        <button
          type="button"
          className="knote-table-ctx-btn"
          onMouseDown={keepFocus}
          onClick={() => dispatchDocFormat('tableAddColBefore')}
        >
          +左欄
        </button>
        <button
          type="button"
          className="knote-table-ctx-btn"
          onMouseDown={keepFocus}
          onClick={() => dispatchDocFormat('tableAddColAfter')}
        >
          +右欄
        </button>
        <span className="knote-table-ctx-sep" />
        <button
          type="button"
          className="knote-table-ctx-btn"
          onMouseDown={keepFocus}
          onClick={() => dispatchDocFormat('tableDeleteRow')}
        >
          刪列
        </button>
        <button
          type="button"
          className="knote-table-ctx-btn"
          onMouseDown={keepFocus}
          onClick={() => dispatchDocFormat('tableDeleteCol')}
        >
          刪欄
        </button>
        <button
          type="button"
          className="knote-table-ctx-btn is-danger"
          onMouseDown={keepFocus}
          onClick={() => dispatchDocFormat('tableDelete')}
        >
          <Trash2 size={11} />
          <span>刪表</span>
        </button>
      </div>
    ) : null

  const cycleMarginPreset = () => {
    if (notePageSize === 'a4') setNotePageSize('letter')
    else if (notePageSize === 'letter') setNotePageSize('cheatsheet')
    else setNotePageSize('a4')
  }

  const renderWordRuler = () => {
    if (!activeNotebook || isFlow || !showNoteRuler) return null
    const scaledW = Math.round(logicalWidth * paperScale)
    const scaledPadX = Math.round(padX * paperScale)
    const marginCm = (padX / PX_PER_CM).toFixed(2)
    const totalCm = logicalWidth / PX_PER_CM
    const leftMarginCm = padX / PX_PER_CM
    const maxRelRight = Math.floor(totalCm - leftMarginCm)
    const maxRelLeft = Math.floor(leftMarginCm)
    const labelStep = paperScale < 0.55 ? 2 : 1

    const ticks: React.ReactNode[] = []
    for (let half = -maxRelLeft * 2; half <= maxRelRight * 2; half++) {
      const cmFromMargin = half / 2
      const posCm = leftMarginCm + cmFromMargin
      if (posCm <= 0.1 || posCm >= totalCm - 0.1) continue
      const xPx = posCm * PX_PER_CM * paperScale
      const isMajor = half % 2 === 0
      const cmInt = Math.abs(Math.round(cmFromMargin))
      const showLabel = isMajor && cmInt > 0 && cmInt % labelStep === 0
      ticks.push(
        <div
          key={half}
          className={`knote-ruler-tick ${isMajor ? 'is-major' : 'is-half'}`}
          style={{ left: `${xPx}px` }}
        >
          {showLabel && <span className="knote-ruler-num">{cmInt}</span>}
        </div>
      )
    }

    return (
      <div className="knote-word-ruler" aria-hidden="false">
        <div
          className="knote-ruler-track"
          style={{
            width: `${scaledW}px`,
            transform: `translateX(${Math.round(paperOffsetLeft - deskScrollLeft)}px)`
          }}
        >
          <div className="knote-ruler-margin is-left" style={{ width: `${scaledPadX}px` }} />
          <div className="knote-ruler-printable" style={{ left: `${scaledPadX}px`, right: `${scaledPadX}px` }} />
          <div className="knote-ruler-margin is-right" style={{ width: `${scaledPadX}px` }} />
          {ticks}
          <button
            type="button"
            className="knote-ruler-handle is-left"
            style={{ left: `${scaledPadX}px` }}
            title={`左邊距：${marginCm} cm（點擊切換 標準 2.54 / 窄 1.27 / 速查 0.64 cm）`}
            aria-label="切換紙張邊距"
            onClick={cycleMarginPreset}
          />
          <button
            type="button"
            className="knote-ruler-handle is-right"
            style={{ left: `${scaledW - scaledPadX}px` }}
            title={`右邊距：${marginCm} cm（點擊切換 標準 2.54 / 窄 1.27 / 速查 0.64 cm）`}
            aria-label="切換紙張邊距"
            onClick={cycleMarginPreset}
          />
        </div>
      </div>
    )
  }

  const renderWordStatusBar = () => {
    if (!activeNotebook) return null
    const zoomLabel = noteZoomMode === 'fit' ? `適寬 ${effectiveZoomPct}%` : `${effectiveZoomPct}%`
    return (
      <footer className="knote-word-statusbar" role="status" aria-label="筆記狀態列">
        <div className="knote-wsb-left">
          {!isFlow ? (
            <div className="popover-wrap">
              <button
                type="button"
                className="knote-wsb-btn"
                title="點擊跳至指定頁碼"
                onMouseDown={keepFocus}
                onClick={(e) => togglePageJumpPopover(e.currentTarget)}
              >
                第 {activeNotePage} / {pageCount} 頁
              </button>
              {showPageJumpPopover && pageJumpAnchor && (
                <div
                  className="knote-wsb-popover gn-fixed-popover"
                  style={{ top: `${pageJumpAnchor.top}px`, left: `${pageJumpAnchor.left}px`, width: 144 }}
                >
                  <div className="gn-note-link-title" style={{ padding: '2px 8px 4px' }}>
                    跳至頁碼
                  </div>
                  <div className="knote-wsb-page-list">
                    {Array.from({ length: pageCount }, (_, i) => {
                      const p = i + 1
                      return (
                        <button
                          key={p}
                          type="button"
                          className={`knote-zoom-opt ${p === activeNotePage ? 'active' : ''}`}
                          onClick={() => scrollToNotePage(p)}
                        >
                          <span>第 {p} 頁</span>
                          {p === activeNotePage && <Check size={12} />}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <span className="knote-wsb-pill">流式長頁</span>
          )}

          <span className="knote-wsb-sep" />

          <div className="popover-wrap">
            <button
              type="button"
              className="knote-wsb-btn"
              title="查看字數與文件統計"
              onMouseDown={keepFocus}
              onClick={(e) => toggleStatsPopover(e.currentTarget)}
            >
              {docStats.words.toLocaleString()} 字
            </button>
            {showStatsPopover && statsAnchor && (
              <div
                className="knote-wsb-popover gn-fixed-popover"
                style={{ top: `${statsAnchor.top}px`, left: `${statsAnchor.left}px`, width: 196 }}
              >
                <div className="gn-note-link-title" style={{ padding: '2px 6px 6px' }}>
                  文件統計
                </div>
                <div className="knote-stats-row">
                  <span>字數</span>
                  <strong>{docStats.words.toLocaleString()}</strong>
                </div>
                <div className="knote-stats-row">
                  <span>字元（不含空白）</span>
                  <strong>{docStats.chars.toLocaleString()}</strong>
                </div>
                <div className="knote-stats-row">
                  <span>段落數</span>
                  <strong>{docStats.paragraphs.toLocaleString()}</strong>
                </div>
                <div className="knote-stats-row">
                  <span>頁數</span>
                  <strong>{isFlow ? '流式' : pageCount}</strong>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="knote-wsb-right">
          <div className="knote-wsb-modes">
            <button
              type="button"
              className={`knote-wsb-icon ${!isFlow ? 'active' : ''}`}
              title="整頁列印版面 (A4)"
              aria-label="整頁列印版面"
              onClick={() => setNoteLayoutMode('paged')}
            >
              <FileText size={12} />
            </button>
            <button
              type="button"
              className={`knote-wsb-icon ${isFlow ? 'active' : ''}`}
              title="流式長頁（網頁版面）"
              aria-label="流式長頁"
              onClick={() => setNoteLayoutMode('flow')}
            >
              <ScrollText size={12} />
            </button>
            {!isFlow && (
              <button
                type="button"
                className={`knote-wsb-icon ${showNoteRuler ? 'active' : ''}`}
                title={showNoteRuler ? '隱藏水平尺規' : '顯示水平尺規'}
                aria-label="切換水平尺規"
                onClick={() => setShowNoteRuler(!showNoteRuler)}
              >
                <Ruler size={12} />
              </button>
            )}
          </div>

          <span className="knote-wsb-sep" />

          <div className="knote-word-zoom-bar">
            <button
              type="button"
              className="knote-wsb-icon"
              title="縮小筆記 (Ctrl+-)"
              aria-label="縮小筆記"
              onClick={() => stepNoteZoom(-1, effectiveZoomPct)}
            >
              <Minus size={11} />
            </button>
            <input
              type="range"
              className="knote-word-zoom-slider"
              min={25}
              max={250}
              step={1}
              value={effectiveZoomPct}
              aria-label="筆記縮放滑桿"
              title={`縮放比例：${effectiveZoomPct}%`}
              onChange={(e) => setNoteZoomPct(Number(e.target.value))}
            />
            <button
              type="button"
              className="knote-wsb-icon"
              title="放大筆記 (Ctrl+=)"
              aria-label="放大筆記"
              onClick={() => stepNoteZoom(1, effectiveZoomPct)}
            >
              <Plus size={11} />
            </button>
            <div className="popover-wrap">
              <button
                type="button"
                className={`knote-wsb-zoom-pct ${showZoomPopover ? 'active' : ''}`}
                title="選擇縮放比例或適合頁寬"
                aria-label="選擇筆記縮放比例"
                onMouseDown={keepFocus}
                onClick={(e) => toggleZoomPopover(e.currentTarget, true)}
              >
                <span>{zoomLabel}</span>
                <ChevronDown size={9.5} />
              </button>
            </div>
          </div>
        </div>
      </footer>
    )
  }

  const renderLayoutPopoverContent = () => (
    <>
      <div className="gn-note-link-title">檢視版面</div>
      <div className="knote-opt-seg">
        {(
          [
            ['paged', '整頁分頁'],
            ['flow', '流式長頁']
          ] as [NoteLayoutMode, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            className={noteLayoutMode === id ? 'active' : ''}
            onClick={() => setNoteLayoutMode(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {noteLayoutMode === 'paged' && (
        <>
          <div className="gn-note-link-title" style={{ marginTop: 8 }}>
            頁面比例與邊距
          </div>
          <div className="knote-opt-seg">
            {(
              [
                ['a4', '標準'],
                ['letter', '窄邊距'],
                ['wide', '橫向'],
                ['cheatsheet', '速查表']
              ] as [NotePageSize, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                className={notePageSize === id ? 'active' : ''}
                onClick={() => setNotePageSize(id)}
              >
                {label}
              </button>
            ))}
          </div>

          {notePageSize === 'cheatsheet' && (
            <>
              <div className="gn-note-link-title" style={{ marginTop: 8 }}>
                速查表分欄（A4 窄邊距高密度）
              </div>
              <div className="knote-opt-seg">
                {([1, 2, 3] as CheatSheetColumns[]).map((cols) => (
                  <button
                    key={cols}
                    className={cheatSheetColumns === cols ? 'active' : ''}
                    onClick={() => setCheatSheetColumns(cols)}
                  >
                    {cols} 欄
                  </button>
                ))}
              </div>
            </>
          )}
        </>
      )}

      <div className="gn-note-link-title" style={{ marginTop: 8 }}>
        紙張底紋
      </div>
      <div className="knote-opt-seg">
        {(
          [
            ['blank', '純白'],
            ['warm', '暖紙'],
            ['dotted', '點陣'],
            ['lined', '橫線']
          ] as [NotePaperTexture, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            className={notePaperTexture === id ? 'active' : ''}
            onClick={() => setNotePaperTexture(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="gn-note-link-title" style={{ marginTop: 8 }}>
        深色模式紙張
      </div>
      <div className="knote-opt-seg">
        <button
          type="button"
          className={!keepLightPaperInDark ? 'active' : ''}
          onClick={() => setKeepLightPaperInDark(false)}
        >
          護眼深色
        </button>
        <button
          type="button"
          className={keepLightPaperInDark ? 'active' : ''}
          onClick={() => setKeepLightPaperInDark(true)}
        >
          保持白紙
        </button>
      </div>

      <div className="gn-insert-divider" />
      <div className="gn-insert-zoom-row">
        <span>顯示比例</span>
        <div className="global-zoom-pill">
          <button type="button" onClick={() => stepNoteZoom(-1, effectiveZoomPct)}>
            <Minus size={11} />
          </button>
          <button
            type="button"
            title={`邏輯畫布 ${logicalWidth}×${logicalPageHeight}px · 點擊重設為適合頁寬`}
            onClick={resetNoteZoomFit}
          >
            {noteZoomMode === 'fit' ? `適寬 ${effectiveZoomPct}%` : `${effectiveZoomPct}%`}
          </button>
          <button type="button" onClick={() => stepNoteZoom(1, effectiveZoomPct)}>
            <Plus size={11} />
          </button>
        </div>
      </div>
    </>
  )

  const openIdSet = useMemo(() => new Set(openNotebooks.map((n) => n.id)), [openNotebooks])

  // Reusable Notebook Picker & Folder Creator Popover (Add Tab from Existing OR Create in Folder!)
  const renderNotebookPickerBody = () => (
    <div className="gn-nb-picker-body">
      <div className="gn-nb-picker-sec">
        <div className="gn-nb-picker-sec-title">建立新筆記</div>
        <div className="knote-opt-seg" style={{ marginBottom: 8 }}>
          <button
            type="button"
            className={newNbTemplate === 'blank' ? 'active' : ''}
            onClick={() => setNewNbTemplate('blank')}
          >
            空白筆記
          </button>
          <button
            type="button"
            className={newNbTemplate === 'cheatsheet' ? 'active' : ''}
            onClick={() => setNewNbTemplate('cheatsheet')}
          >
            速查表模板 (Cheat Sheet)
          </button>
        </div>
        <input
          type="text"
          autoFocus
          className="gn-nb-picker-input"
          placeholder={newNbTemplate === 'cheatsheet' ? '輸入速查表名稱…' : '輸入筆記名稱…'}
          value={newNbTitle}
          onChange={(e) => setNewNbTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submitCreateNotebook()
            if (e.key === 'Escape') setShowPickerPopover(false)
          }}
        />
        <div className="gn-nb-picker-row">
          <Folder size={13} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
          <select
            className="gn-nb-picker-folder"
            value={newNbFolderId}
            onChange={(e) => setNewNbFolderId(e.target.value)}
          >
            <option value="">未分類（書庫頂層）</option>
            {folderOptions.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
          <button className="gn-folder-save-btn" onClick={submitCreateNotebook}>
            建立並開分頁
          </button>
        </div>
      </div>

      <div className="gn-nb-picker-sec">
        <div className="gn-nb-picker-sec-title">
          選擇已建立的筆記（開啟分頁 · 共 {notebooksList.length} 份）
        </div>
        {notebooksList.length === 0 ? (
          <div className="gn-note-link-empty">尚未建立任何筆記文件，可在上方直接建立</div>
        ) : (
          <div className="gn-nb-picker-list">
            {notebooksList.map((n) => {
              const fLabel = folderPathOf(n.folderId)
              const isOpen = openIdSet.has(n.id)
              const isCurrent = n.id === activeNotebookId
              return (
                <button
                  key={n.id}
                  className={`gn-nb-picker-item ${isCurrent ? 'current' : ''}`}
                  onClick={() => {
                    setShowPickerPopover(false)
                    if (isOpen) {
                      switchNotebookTab(n.id)
                    } else {
                      onSwitchNotebook(n.id, standalone)
                    }
                  }}
                >
                  <BookText size={13} style={{ color: 'var(--gn-blue)', flexShrink: 0 }} />
                  <div className="gn-nb-picker-item-info">
                    <span className="gn-nb-picker-item-name">{n.title}</span>
                    {fLabel && <span className="gn-nb-picker-item-folder">{fLabel}</span>}
                  </div>
                  {isOpen && (
                    <span className="gn-nb-open-tag">{isCurrent ? '使用中' : '已開分頁'}</span>
                  )}
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )

  const makeNbTabDragProps = (nbId: string) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      e.stopPropagation()
      setDraggingNbTabId(nbId)
      e.dataTransfer.setData('application/x-knote-nb-tab-reorder', nbId)
      e.dataTransfer.effectAllowed = 'move'
    },
    onDragOver: (e: React.DragEvent<HTMLElement>) => {
      if (!e.dataTransfer.types.includes('application/x-knote-nb-tab-reorder')) return
      if (draggingNbTabId === nbId) return
      e.preventDefault()
      e.stopPropagation()
      const rect = e.currentTarget.getBoundingClientRect()
      const pos: 'before' | 'after' = e.clientX < rect.left + rect.width / 2 ? 'before' : 'after'
      setDropNbTabTarget((cur) => (cur && cur.id === nbId && cur.pos === pos ? cur : { id: nbId, pos }))
    },
    onDragLeave: (e: React.DragEvent<HTMLElement>) => {
      const related = e.relatedTarget as Node | null
      if (related && e.currentTarget.contains(related)) return
      setDropNbTabTarget((cur) => (cur?.id === nbId ? null : cur))
    },
    onDrop: (e: React.DragEvent<HTMLElement>) => {
      if (!e.dataTransfer.types.includes('application/x-knote-nb-tab-reorder')) return
      e.preventDefault()
      e.stopPropagation()
      const fromId = e.dataTransfer.getData('application/x-knote-nb-tab-reorder') || draggingNbTabId
      const rect = e.currentTarget.getBoundingClientRect()
      const pos: 'before' | 'after' = e.clientX < rect.left + rect.width / 2 ? 'before' : 'after'
      if (fromId && fromId !== nbId) {
        reorderNotebookTabs(fromId, nbId, pos)
      }
      setDraggingNbTabId(null)
      setDropNbTabTarget(null)
    },
    onDragEnd: () => {
      setDraggingNbTabId(null)
      setDropNbTabTarget(null)
    }
  })

  return (
    <aside
      ref={panelRef}
      className={standalone ? 'standalone-notebook-shell' : 'global-note-panel'}
      style={standalone ? undefined : { width: `${effectivePanelWidth}px` }}
      onMouseEnter={() => {
        hoveredPanelRef.current = true
      }}
      onMouseLeave={() => {
        hoveredPanelRef.current = false
      }}
    >
      {!standalone && (
        <div
          className="global-note-resizer"
          title="拖動調整筆記寬度"
          onPointerDown={startResize}
        />
      )}

      {standalone ? (
        /* Standalone Full-Screen Multi-Tab Notebook Mode */
        <>
          <header className="gn-navy-bar">
            <div className="gn-bar-group gn-tabs-container">
              <button className="gn-navy-btn" title="返回檔案庫" onClick={showLibrary}>
                <ChevronLeft size={18} />
                <span>檔案庫</span>
              </button>

              <div className="gn-tabs-strip">
                {openNotebooks.map((nb) => {
                  const isActive = nb.id === activeNotebookId
                  const dropCls =
                    dropNbTabTarget?.id === nb.id
                      ? dropNbTabTarget.pos === 'before'
                        ? 'is-drop-before'
                        : 'is-drop-after'
                      : ''
                  return (
                    <div
                      key={nb.id}
                      {...(editingNbTabId === nb.id ? {} : makeNbTabDragProps(nb.id))}
                      className={`gn-doc-tab ${isActive ? 'active' : ''} ${draggingNbTabId === nb.id ? 'is-dragging' : ''} ${dropCls}`}
                      title={`${nb.title}（${isActive ? '雙擊重新命名 · ' : ''}可左右拖曳排序）`}
                      onClick={() => {
                        if (editingNbTabId !== nb.id) switchNotebookTab(nb.id)
                      }}
                    >
                      <BookText size={12} style={{ color: 'var(--gn-blue)', flexShrink: 0 }} />
                      {editingNbTabId === nb.id ? (
                        <input
                          type="text"
                          className="gn-tab-rename-input"
                          autoFocus
                          value={editingNbTabVal}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setEditingNbTabVal(e.target.value)}
                          onFocus={(e) => e.currentTarget.select()}
                          onBlur={() => commitNbTabRename(nb.title)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault()
                              commitNbTabRename(nb.title)
                            } else if (e.key === 'Escape') {
                              e.preventDefault()
                              setEditingNbTabId(null)
                            }
                          }}
                        />
                      ) : (
                        <>
                          <span
                            className="gn-doc-tab-text"
                            onDoubleClick={(e) => {
                              e.stopPropagation()
                              startNbTabRename(nb.id, nb.title)
                            }}
                          >
                            {nb.title}
                          </span>
                          {isActive && (
                            <button
                              type="button"
                              className="gn-nb-tab-edit"
                              title="重新命名此筆記"
                              aria-label="重新命名此筆記"
                              onClick={(e) => {
                                e.stopPropagation()
                                startNbTabRename(nb.id, nb.title)
                              }}
                            >
                              <Pencil size={10.5} />
                            </button>
                          )}
                        </>
                      )}
                      <button
                        className="gn-tab-close"
                        title="關閉此筆記分頁"
                        onClick={(e) => {
                          e.stopPropagation()
                          closeNotebookTab(nb.id)
                        }}
                      >
                        <X size={11} />
                      </button>
                    </div>
                  )
                })}
              </div>

              <div className="popover-wrap">
                <button
                  className={`gn-navy-btn ${showPickerPopover ? 'active' : ''}`}
                  title="開啟已建立的筆記，或在資料夾新建筆記分頁"
                  onClick={(e) => togglePickerPopover(e.currentTarget)}
                >
                  <Plus size={16} />
                </button>
                {showPickerPopover && pickerAnchor && (
                  <div
                    className="gn-nb-picker-popover gn-fixed-popover"
                    style={{ top: `${pickerAnchor.top}px`, left: `${pickerAnchor.left}px` }}
                  >
                    {renderNotebookPickerBody()}
                  </div>
                )}
              </div>
            </div>

            <div className="gn-bar-group">
              <div className="popover-wrap">
                <button
                  type="button"
                  className={`gn-navy-btn ${showLinkNotePopover ? 'active' : ''}`}
                  title="連結到其他筆記文件"
                  onMouseDown={keepFocus}
                  onClick={(e) => toggleLinkNotePopover(e.currentTarget)}
                >
                  <Link2 size={13} strokeWidth={1.75} />
                  <span>連筆記</span>
                </button>
                {showLinkNotePopover && linkNoteAnchor && (
                  <div
                    className="gn-note-link-popover gn-fixed-popover"
                    style={{ top: `${linkNoteAnchor.top}px`, left: `${linkNoteAnchor.left}px` }}
                  >
                    <div className="gn-note-link-title">連結到其他筆記文件</div>
                    {otherNotebooks.length === 0 ? (
                      <div className="gn-note-link-empty">按頂部 + 新建第二份筆記即可互連</div>
                    ) : (
                      otherNotebooks.map((n) => (
                        <button
                          key={n.id}
                          className="gn-note-link-opt"
                          onMouseDown={keepFocus}
                          onClick={() => insertLinkToOtherNotebook(n.id, n.title)}
                        >
                          <BookText size={13} />
                          <span>{n.title}</span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>

              <div className="popover-wrap">
                <button
                  type="button"
                  className={`gn-navy-btn ${showLayoutPopover ? 'active' : ''}`}
                  title="版面與紙張底紋設定"
                  onMouseDown={keepFocus}
                  onClick={(e) => toggleLayoutPopover(e.currentTarget)}
                >
                  <SlidersHorizontal size={13} strokeWidth={1.75} />
                  <span>
                    {noteLayoutMode === 'flow'
                      ? '流式'
                      : notePageSize === 'a4'
                        ? '標準'
                        : notePageSize === 'letter'
                          ? '窄邊距'
                          : notePageSize === 'cheatsheet'
                            ? '速查表'
                            : '橫向'}
                  </span>
                </button>
                {showLayoutPopover && layoutAnchor && (
                  <div
                    className="gn-nb-insert-popover knote-layout-popover gn-fixed-popover"
                    style={{ top: `${layoutAnchor.top}px`, left: `${layoutAnchor.left}px` }}
                  >
                    {renderLayoutPopoverContent()}
                  </div>
                )}
              </div>

              {tabs.length > 0 ? (
                <button
                  className="gn-navy-btn"
                  title="返回 PDF 並排閱讀此筆記"
                  onClick={() => {
                    setStandaloneNotebookOpen(false)
                    setGlobalNoteOpen(true)
                    returnToWorkspace()
                  }}
                >
                  <Minimize2 size={13.5} strokeWidth={1.75} />
                  <span>並排 PDF</span>
                </button>
              ) : (
                onOpenPdfDialog && (
                  <button
                    className="gn-navy-btn"
                    title="開啟一份 PDF 與此筆記並排對照"
                    onClick={onOpenPdfDialog}
                  >
                    <Plus size={14} strokeWidth={1.75} />
                    <span>開 PDF 對照</span>
                  </button>
                )
              )}

              <button
                className={`gn-navy-btn ${studyMode ? 'active' : ''}`}
                onClick={toggleStudyMode}
              >
                <GraduationCap size={14} strokeWidth={1.75} />
                <span>{studyMode ? '背書中' : '背書'}</span>
              </button>

              <button
                className="gn-navy-btn"
                title={theme === 'light' ? '切換深色模式' : '切換淺色模式'}
                onClick={(e) => runThemeTransition(toggleTheme, e)}
              >
                {theme === 'light' ? (
                  <Moon size={14} strokeWidth={1.75} />
                ) : (
                  <Sun size={14} strokeWidth={1.75} />
                )}
              </button>

              <button
                className="gn-navy-btn knote-export-btn"
                disabled={exportingWord}
                onClick={handleExportWord}
              >
                <FileDown size={13} strokeWidth={1.8} />
                <span>{exportingWord ? '匯出中…' : '匯出 Word'}</span>
              </button>

              <WindowControls platform={platform} />
            </div>
          </header>

          {/* Standalone Word-Grade Typography Ribbon */}
          <div className="gn-subbar">
            {renderWordTypographyBar(true)}
          </div>
          {renderTableContextBar()}
        </>
      ) : (
        /* Docked Side-by-Side Single Ultra-Clean Header: Tabs + Unified "+ 插入" Menu + Word + Expand + Close */
        <div className="gn-nb-tabbar">
          <div className="gn-nb-tabs-group">
            {openNotebooks.length > 0 && (
              <div className="gn-nb-tabs-scroll">
                {openNotebooks.map((nb) => {
                  const isActive = nb.id === activeNotebookId
                  const fPath = folderPathOf(nb.folderId)
                  const dropCls =
                    dropNbTabTarget?.id === nb.id
                      ? dropNbTabTarget.pos === 'before'
                        ? 'is-drop-before'
                        : 'is-drop-after'
                      : ''
                  return (
                    <div
                      key={nb.id}
                      {...(editingNbTabId === nb.id ? {} : makeNbTabDragProps(nb.id))}
                      className={`gn-nb-tab ${isActive ? 'active' : ''} ${draggingNbTabId === nb.id ? 'is-dragging' : ''} ${dropCls}`}
                      title={`${fPath ? `${fPath} / ${nb.title}` : nb.title}（${isActive ? '雙擊重新命名 · ' : ''}可左右拖曳排序）`}
                      onClick={() => {
                        if (editingNbTabId !== nb.id) switchNotebookTab(nb.id)
                      }}
                    >
                      <BookText
                        size={12}
                        style={{
                          color: isActive ? 'var(--gn-blue)' : 'var(--text-muted)',
                          flexShrink: 0
                        }}
                      />
                      {editingNbTabId === nb.id ? (
                        <input
                          type="text"
                          className="gn-tab-rename-input"
                          autoFocus
                          value={editingNbTabVal}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setEditingNbTabVal(e.target.value)}
                          onFocus={(e) => e.currentTarget.select()}
                          onBlur={() => commitNbTabRename(nb.title)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault()
                              commitNbTabRename(nb.title)
                            } else if (e.key === 'Escape') {
                              e.preventDefault()
                              setEditingNbTabId(null)
                            }
                          }}
                        />
                      ) : (
                        <>
                          <span
                            className="gn-nb-tab-name"
                            onDoubleClick={(e) => {
                              e.stopPropagation()
                              startNbTabRename(nb.id, nb.title)
                            }}
                          >
                            {nb.title}
                          </span>
                          {isActive && (
                            <button
                              type="button"
                              className="gn-nb-tab-edit"
                              title="重新命名此筆記"
                              aria-label="重新命名此筆記"
                              onClick={(e) => {
                                e.stopPropagation()
                                startNbTabRename(nb.id, nb.title)
                              }}
                            >
                              <Pencil size={10} />
                            </button>
                          )}
                        </>
                      )}
                      <button
                        className="gn-nb-tab-x"
                        title="關閉此分頁"
                        onClick={(e) => {
                          e.stopPropagation()
                          closeNotebookTab(nb.id)
                        }}
                      >
                        <X size={11} />
                      </button>
                    </div>
                  )
                })}
              </div>
            )}

            <div className="popover-wrap">
              <button
                className={`gn-nb-tab-add ${showPickerPopover ? 'active' : ''}`}
                title="開啟已建立的筆記，或在資料夾新建筆記分頁"
                onClick={(e) => togglePickerPopover(e.currentTarget)}
              >
                <Plus size={13} />
                <span>{openNotebooks.length === 0 ? '選擇／新增筆記' : ''}</span>
              </button>
              {showPickerPopover && pickerAnchor && (
                <div
                  className="gn-nb-picker-popover gn-fixed-popover"
                  style={{ top: `${pickerAnchor.top}px`, left: `${pickerAnchor.left}px` }}
                >
                  {renderNotebookPickerBody()}
                </div>
              )}
            </div>
          </div>

          <div className="gn-nb-tabbar-right">
            {activeNotebook && (
              <>
                <div className="popover-wrap">
                  <button
                    className={`gn-word-btn ${showLayoutPopover ? 'active' : ''}`}
                    title="版面與紙張設定（整頁分頁 / 流式長頁 / 底紋）"
                    onMouseDown={keepFocus}
                    onClick={(e) => toggleLayoutPopover(e.currentTarget)}
                  >
                    <SlidersHorizontal size={12} />
                    <span>
                      {noteLayoutMode === 'flow'
                        ? '流式'
                        : notePageSize === 'a4'
                          ? '標準'
                          : notePageSize === 'letter'
                            ? '窄邊距'
                            : notePageSize === 'cheatsheet'
                              ? '速查表'
                              : '橫向'}
                    </span>
                  </button>

                  {showLayoutPopover && layoutAnchor && (
                    <div
                      className="gn-nb-insert-popover knote-layout-popover gn-fixed-popover"
                      style={{ top: `${layoutAnchor.top}px`, left: `${layoutAnchor.left}px` }}
                    >
                      {renderLayoutPopoverContent()}
                    </div>
                  )}
                </div>

                {filePath && fileName ? (
                  <div className="popover-wrap knote-quick-link-split">
                    <button
                      type="button"
                      className="gn-word-btn knote-quick-link-btn knote-ql-main"
                      title={`反白文字後點選可加底線連至第 ${currentPage} 頁；未選字則插入 p.${currentPage} ↗ 註解角標`}
                      onMouseDown={keepFocus}
                      onClick={insertCurrentPdfBookmark}
                    >
                      <ArrowUpRight size={12.5} />
                      <span>連 p.{currentPage}</span>
                    </button>
                    <button
                      type="button"
                      className={`gn-word-btn knote-quick-link-btn knote-ql-more ${showQuickLinkMenu ? 'active' : ''}`}
                      aria-label="更多連結方式與教學"
                      title="精準框選投影片、連結其他筆記、速查表模板或教學"
                      onMouseDown={keepFocus}
                      onClick={(e) => toggleQuickLinkMenu(e.currentTarget)}
                    >
                      <ChevronDown size={11} />
                    </button>
                    {showQuickLinkMenu && quickLinkAnchor && (
                      <div
                        className="gn-nb-insert-popover gn-fixed-popover knote-ql-popover"
                        style={{ top: `${quickLinkAnchor.top}px`, left: `${quickLinkAnchor.left}px` }}
                      >
                        <div className="gn-note-link-title">雙向連結操作</div>
                        <button
                          type="button"
                          className="gn-note-link-opt"
                          onMouseDown={keepFocus}
                          onClick={() => {
                            setShowQuickLinkMenu(false)
                            window.dispatchEvent(new CustomEvent('lecturenote:start-box-link-from-note'))
                          }}
                        >
                          <Crop size={13} style={{ color: 'var(--gn-blue)' }} />
                          <span>精準框選投影片區域連結</span>
                        </button>
                        <button
                          type="button"
                          className="gn-note-link-opt"
                          onMouseDown={keepFocus}
                          onClick={(e) => {
                            setShowQuickLinkMenu(false)
                            insertCurrentPdfBookmark(e)
                          }}
                        >
                          <ArrowUpRight size={13} style={{ color: 'var(--gn-blue)' }} />
                          <span>插入 p.{currentPage} ↗ 註解角標</span>
                        </button>

                        <div className="gn-insert-divider" />
                        <div className="gn-note-link-title">連結至其他筆記文件</div>
                        {otherNotebooks.length === 0 ? (
                          <div className="gn-note-link-empty">按左側 + 新建第二份筆記即可互連</div>
                        ) : (
                          otherNotebooks.map((n) => (
                            <button
                              key={n.id}
                              type="button"
                              className="gn-note-link-opt"
                              onMouseDown={keepFocus}
                              onClick={() => {
                                setShowQuickLinkMenu(false)
                                insertLinkToOtherNotebook(n.id, n.title)
                              }}
                            >
                              <BookText size={13} style={{ color: '#7c3aed' }} />
                              <span>{n.title}</span>
                            </button>
                          ))
                        )}

                        <div className="gn-insert-divider" />
                        <button
                          type="button"
                          className="gn-note-link-opt"
                          onMouseDown={keepFocus}
                          onClick={() => {
                            setShowQuickLinkMenu(false)
                            setNotePageSize('cheatsheet')
                            setNoteLayoutMode('paged')
                            dispatchDocFormat('insertTemplate', 'cheatsheet')
                          }}
                        >
                          <LayoutGrid size={13} style={{ color: 'var(--gn-blue)' }} />
                          <span>插入速查表模板並切換速查表排版</span>
                        </button>
                        <button
                          type="button"
                          className="gn-note-link-opt"
                          onMouseDown={keepFocus}
                          onClick={() => {
                            setShowQuickLinkMenu(false)
                            window.dispatchEvent(
                              new CustomEvent('knote:open-onboarding', { detail: { step: 3 } })
                            )
                          }}
                        >
                          <HelpCircle size={13} style={{ color: 'var(--text-secondary)' }} />
                          <span>雙向連結圖解教學…</span>
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  otherNotebooks.length > 0 && (
                    <div className="popover-wrap">
                      <button
                        type="button"
                        className={`gn-word-btn ${showLinkNotePopover ? 'active' : ''}`}
                        onMouseDown={keepFocus}
                        onClick={(e) => toggleLinkNotePopover(e.currentTarget)}
                      >
                        <Link2 size={12.5} />
                        <span>連筆記</span>
                      </button>
                      {showLinkNotePopover && linkNoteAnchor && (
                        <div
                          className="gn-note-link-popover gn-fixed-popover"
                          style={{ top: `${linkNoteAnchor.top}px`, left: `${linkNoteAnchor.left}px` }}
                        >
                          <div className="gn-note-link-title">連結到其他筆記文件</div>
                          {otherNotebooks.map((n) => (
                            <button
                              key={n.id}
                              type="button"
                              className="gn-note-link-opt"
                              onMouseDown={keepFocus}
                              onClick={() => insertLinkToOtherNotebook(n.id, n.title)}
                            >
                              <BookText size={13} />
                              <span>{n.title}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                )}

                <button
                  className="gn-word-btn gn-word-primary"
                  title="匯出 A4 Word (.docx)"
                  disabled={exportingWord}
                  onClick={handleExportWord}
                >
                  <FileDown size={13} />
                  <span>Word</span>
                </button>

                <button
                  className="gn-word-btn gn-word-icon"
                  title="全螢幕展開此筆記文件"
                  onClick={() => setStandaloneNotebookOpen(true)}
                >
                  <Maximize2 size={13} />
                </button>
              </>
            )}

            <button
              className="gn-word-btn gn-word-icon"
              title="收合筆記側欄 (G)"
              onClick={() => setGlobalNoteOpen(false)}
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Word-Grade Typography Ribbon for docked Note panel */}
      {!standalone && activeNotebook && (
        <div className="knote-note-fmt-bar">
          {renderWordTypographyBar(false)}
        </div>
      )}
      {!standalone && activeNotebook && renderTableContextBar()}

      {/* Horizontal Centimeter Ruler (Microsoft Word / Google Docs) */}
      {renderWordRuler()}

      {/* Main Word-Style Multi-Page OR Flow Note Desk */}
      <div
        ref={deskRef}
        className={`global-a4-desk layout-${noteLayoutMode} tex-${notePaperTexture} ${isCheatSheet ? `is-cheatsheet cols-${cheatSheetColumns}` : ''} ${forceLightPaper ? 'force-light-paper' : ''}`}
        style={{ ['--paper-pad-y' as string]: `${a4Metrics ? a4Metrics.padY : 26}px` }}
      >
        {activeNotebook ? (
          <div
            ref={scaleBoxRef}
            className="a4-scale-box"
            style={
              isFlow && Math.abs(paperScale - 1) <= 0.005
                ? { width: `${logicalWidth}px` }
                : {
                    width: `${Math.round(logicalWidth * paperScale)}px`,
                    height: `${Math.round(totalStackHeight * paperScale)}px`,
                    ['--paper-scale' as string]: String(paperScale)
                  }
            }
          >
            <div
              ref={stageRef}
              className={`global-a4-stage layout-${noteLayoutMode} tex-${notePaperTexture} ${isCheatSheet ? `is-cheatsheet cols-${cheatSheetColumns}` : ''} ${forceLightPaper ? 'force-light-paper' : ''}`}
              style={{
                width: `${logicalWidth}px`,
                minHeight: isFlow ? '680px' : `${totalStackHeight}px`,
                transform:
                  isFlow && Math.abs(paperScale - 1) <= 0.005
                    ? undefined
                    : `scale(${paperScale})`,
                transformOrigin: 'top left',
                ['--paper-pad-y' as string]: `${padY}px`,
                ['--paper-scale' as string]: String(paperScale)
              }}
              onMouseDown={handleStageMouseDown}
              onContextMenu={handleStageContextMenu}
            >
              {a4Metrics && (
                <div className="a4-bg-stack" aria-hidden="true">
                  {Array.from({ length: pageCount }, (_, idx) => (
                    <div
                      key={idx}
                      className={`a4-bg-sheet tex-${notePaperTexture}`}
                      style={{
                        height: `${a4Metrics.pageHeight}px`,
                        marginBottom: idx < pageCount - 1 ? `${A4_PAGE_GAP}px` : 0
                      }}
                    >
                      <span
                        className="a4-crop-mark is-tl"
                        style={{ top: `${padY}px`, left: `${padX}px` }}
                      />
                      <span
                        className="a4-crop-mark is-tr"
                        style={{ top: `${padY}px`, right: `${padX}px` }}
                      />
                      <span
                        className="a4-crop-mark is-bl"
                        style={{ bottom: `${padY}px`, left: `${padX}px` }}
                      />
                      <span
                        className="a4-crop-mark is-br"
                        style={{ bottom: `${padY}px`, right: `${padX}px` }}
                      />
                      <span className="a4-bg-footer">
                        {idx + 1} / {pageCount}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* Back-layer floating images (unselected ones sit softly behind text!) */}
              {activeNotebook.images.some(
                (im) => im.zLayer === 'back' && im.id !== selectedBackImgId
              ) && (
                <div className="floating-images-layer is-back">
                  {activeNotebook.images
                    .filter((im) => im.zLayer === 'back' && im.id !== selectedBackImgId)
                    .map((img) => (
                      <FloatingImageCard
                        key={img.id}
                        image={img}
                        containerWidth={logicalWidth}
                        containerHeight={totalStackHeight}
                        visualScale={paperScale}
                        maxRightRatio={1.0}
                        onJumpToSlide={(page, rects) =>
                          onJumpCrossPdf(img.sourcePdfPath, page, rects, img.sourceDocHash)
                        }
                        onConvertToInline={handleConvertFloatingToInline}
                      />
                    ))}
                </div>
              )}

              <div
                className={`a4-editor-overlay tex-${notePaperTexture} ${isCheatSheet ? `is-cheatsheet cols-${cheatSheetColumns}` : ''}`}
                style={{
                  paddingLeft: `${padX}px`,
                  paddingRight: `${padX}px`,
                  minHeight: `${totalStackHeight}px`
                }}
              >
                <A4NotebookEditor
                  notebookId={activeNotebook.id}
                  value={activeNotebook.content}
                  a4Metrics={a4Metrics}
                  isCheatSheet={isCheatSheet}
                  cheatSheetColumns={cheatSheetColumns}
                  onPageCountChange={setPageCount}
                  placeholder="開始寫筆記… 反白文字可一鍵連結投影片，或輸入 / 插入表格、公式與速查表"
                  onChange={(html) => updateNotebookContent(html)}
                  onFocusEditor={() => setActiveEditorTarget('global')}
                  onJumpCrossPdf={onJumpCrossPdf}
                  onOpenNotebook={(id) => onSwitchNotebook(id, standalone)}
                />
              </div>

              {/* Front-layer floating images + ANY currently selected back-layer image (temporarily elevated for drag/resize/layer change!) */}
              {(activeNotebook.images.some((im) => im.zLayer !== 'back' || im.id === selectedBackImgId) ||
                backImgHint) && (
                <div className="floating-images-layer is-front">
                  {activeNotebook.images
                    .filter((im) => im.zLayer !== 'back' || im.id === selectedBackImgId)
                    .map((img) => (
                      <FloatingImageCard
                        key={img.id}
                        image={img}
                        containerWidth={logicalWidth}
                        containerHeight={totalStackHeight}
                        visualScale={paperScale}
                        maxRightRatio={1.0}
                        forceSelected={img.id === selectedBackImgId}
                        onDeselect={() => {
                          if (img.id === selectedBackImgId) setSelectedBackImgId(null)
                        }}
                        onJumpToSlide={(page, rects) =>
                          onJumpCrossPdf(img.sourcePdfPath, page, rects, img.sourceDocHash)
                        }
                        onConvertToInline={handleConvertFloatingToInline}
                      />
                    ))}

                  {backImgHint && !selectedBackImgId && (
                    <button
                      className="floating-back-hint"
                      style={{ left: `${backImgHint.x}px`, top: `${backImgHint.y}px` }}
                      onMouseDown={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                      }}
                      onClick={(e) => {
                        e.stopPropagation()
                        setSelectedBackImgId(backImgHint.id)
                        setBackImgHint(null)
                      }}
                    >
                      選取底層圖片
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Friendly Inline Picker when user opens Notebook panel with zero tabs open yet */
          <div className="gn-nb-empty-picker">
            <div className="gn-nb-empty-hero">
              <BookText size={22} style={{ color: 'var(--gn-blue)' }} />
              <h3>選擇或新建筆記</h3>
              <p>一份筆記可自由連結多份 PDF，也可像分頁一樣同時開啟多份</p>
              <button
                type="button"
                className="gn-folder-save-btn knote-empty-quick-create"
                onClick={submitCreateNotebook}
              >
                <Plus size={13} />
                <span>立即為目前文件建立空白筆記</span>
              </button>
            </div>
            {renderNotebookPickerBody()}
          </div>
        )}
      </div>

      {renderWordStatusBar()}
      {renderZoomPresetPopover()}
    </aside>
  )
}
