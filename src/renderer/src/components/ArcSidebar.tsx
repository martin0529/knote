import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpen,
  BookText,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Layers,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  Pencil,
  Plus,
  Search,
  Settings,
  Star,
  Sun,
  Trash2,
  Upload,
  X
} from 'lucide-react'
import type {
  CourseFolder,
  NotebookSummary,
  RecentFileEntry,
  VaultInfo
} from '@shared/types'
import { useShallow } from 'zustand/react/shallow'
import { useNoteStore, type ArcFrameTint } from '../store/useNoteStore'
import { formatShortcutBinding } from '../utils/shortcuts'
import { runThemeTransition } from '../utils/themeTransition'

export const INTERNAL_FILE_MIME = 'application/x-lecturenote-recent-file'
export const INTERNAL_NOTEBOOK_MIME = 'application/x-lecturenote-notebook'
const TAB_REORDER_MIME = 'application/x-knote-tab-reorder'

function makeTabShortBadge(fileName: string): string {
  const clean = fileName.replace(/\.pdf$/i, '').trim()
  const matchers: [RegExp, string][] = [
    [/(?:class|cls)[_\s-]*([0-9]{1,2})/i, 'C'],
    [/(?:lecture|lec)[_\s-]*([0-9]{1,2})/i, 'L'],
    [/(?:chapter|ch)[_\s-]*([0-9]{1,2})/i, 'Ch'],
    [/(?:week|wk)[_\s-]*([0-9]{1,2})/i, 'W'],
    [/(?:quiz(?:zes)?)[_\s-]*([0-9]{1,2})/i, 'Q']
  ]
  for (const [re, prefix] of matchers) {
    const m = clean.match(re)
    if (m?.[1]) return `${prefix}${m[1]}`
  }
  return clean.slice(0, 2).toUpperCase() || 'PD'
}

const FRAME_TINTS: { id: ArcFrameTint; label: string; hex: string }[] = [
  { id: 'slate', label: '霧藍框', hex: '#DDE3EE' },
  { id: 'sage', label: '鼠尾草框', hex: '#DDE8E1' },
  { id: 'sand', label: '暖岩框', hex: '#EAE3D9' },
  { id: 'lavender', label: '暮紫框', hex: '#E5E0EC' }
]

interface ArcSidebarProps {
  recentFiles: RecentFileEntry[]
  folders: CourseFolder[]
  notebooks: NotebookSummary[]
  vaultInfo: VaultInfo | null
  onOpenDialog: (targetFolderId?: string | null) => void
  onOpenRecent: (filePath: string) => void
  onOpenNotebook: (id: string, standalone?: boolean) => void
  onRequestCreateNotebook: (folderId?: string | null) => void
  onRequestCreateFolder: (parentId?: string | null) => void
  onRenameFolder: (id: string, name: string) => void
  onRenamePdf: (filePath: string, newName: string) => void
  onDeleteFolder: (id: string) => void
  onMoveFileToFolder: (filePath: string, folderId: string) => void
  onMoveNotebookToFolder: (notebookId: string, folderId: string) => void
  onOpenSettings: (tab?: 'general' | 'shortcuts' | 'vault' | 'update') => void
  onOpenOnboarding: () => void
  updateAvailable?: boolean
}

export const ArcSidebar: React.FC<ArcSidebarProps> = ({
  recentFiles,
  folders,
  notebooks,
  vaultInfo,
  onOpenDialog,
  onOpenRecent,
  onOpenNotebook,
  onRequestCreateNotebook,
  onRequestCreateFolder,
  onRenameFolder,
  onRenamePdf,
  onDeleteFolder,
  onMoveFileToFolder,
  onMoveNotebookToFolder,
  onOpenSettings,
  onOpenOnboarding,
  updateAvailable = false
}) => {
  const {
    tabs,
    activeTabId,
    viewingLibrary,
    standaloneNotebookOpen,
    activeNotebook,
    libraryNav,
    theme,
    arcFrameTint,
    arcRailCollapsed,
    shortcuts,
    switchTab,
    closeTab,
    closeOtherTabs,
    reorderTabs,
    showLibrary,
    setLibraryNav,
    toggleTheme,
    setArcFrameTint,
    toggleArcRail,
    setCommandPaletteOpen
  } = useNoteStore(
    useShallow((s) => ({
      tabs: s.tabs,
      activeTabId: s.activeTabId,
      viewingLibrary: s.viewingLibrary,
      standaloneNotebookOpen: s.standaloneNotebookOpen,
      activeNotebook: s.activeNotebook,
      libraryNav: s.libraryNav,
      theme: s.theme,
      arcFrameTint: s.arcFrameTint,
      arcRailCollapsed: s.arcRailCollapsed,
      shortcuts: s.shortcuts,
      switchTab: s.switchTab,
      closeTab: s.closeTab,
      closeOtherTabs: s.closeOtherTabs,
      reorderTabs: s.reorderTabs,
      showLibrary: s.showLibrary,
      setLibraryNav: s.setLibraryNav,
      toggleTheme: s.toggleTheme,
      setArcFrameTint: s.setArcFrameTint,
      toggleArcRail: s.toggleArcRail,
      setCommandPaletteOpen: s.setCommandPaletteOpen
    }))
  )

  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({})
  const [dropFolderId, setDropFolderId] = useState<string | null>(null)
  const [tabPickerAnchor, setTabPickerAnchor] = useState<{ top: number; left: number } | null>(null)
  const [tabPickerQuery, setTabPickerQuery] = useState('')
  const [tabPickerFolderFilter, setTabPickerFolderFilter] = useState<string>('grouped')
  const [pickerExpandedFolders, setPickerExpandedFolders] = useState<Record<string, boolean>>({})
  const [filterScrollCanLeft, setFilterScrollCanLeft] = useState(false)
  const [filterScrollCanRight, setFilterScrollCanRight] = useState(false)
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null)
  const [editingFolderValue, setEditingFolderValue] = useState('')
  const [editingTabPath, setEditingTabPath] = useState<string | null>(null)
  const [editingTabValue, setEditingTabValue] = useState('')
  const [tabsCollapsed, setTabsCollapsed] = useState(false)
  const [draggingTabId, setDraggingTabId] = useState<string | null>(null)
  const [dropTabTarget, setDropTabTarget] = useState<{ id: string; pos: 'before' | 'after' } | null>(null)
  const tabPickerRef = useRef<HTMLDivElement | null>(null)
  const pickerFiltersRef = useRef<HTMLDivElement | null>(null)

  const folderById = useMemo(() => {
    const map = new Map<string, CourseFolder>()
    for (const f of folders) map.set(f.id, f)
    return map
  }, [folders])

  const childrenByParent = useMemo(() => {
    const map = new Map<string | null, CourseFolder[]>()
    for (const f of folders) {
      const pid = f.parentId && folderById.has(f.parentId) ? f.parentId : null
      const arr = map.get(pid) ?? []
      arr.push(f)
      map.set(pid, arr)
    }
    return map
  }, [folders, folderById])

  const getDescendantIds = useMemo(() => {
    return (folderId: string): Set<string> => {
      const ids = new Set<string>([folderId])
      const stack = [folderId]
      while (stack.length > 0) {
        const cur = stack.pop()!
        const kids = childrenByParent.get(cur) ?? []
        for (const k of kids) {
          if (!ids.has(k.id)) {
            ids.add(k.id)
            stack.push(k.id)
          }
        }
      }
      return ids
    }
  }, [childrenByParent])

  const flatFolders = useMemo(() => {
    const out: { id: string; name: string; pathLabel: string; color: string }[] = []
    const walk = (parentId: string | null, prefix: string) => {
      const kids = childrenByParent.get(parentId) ?? []
      for (const f of kids) {
        const pathLabel = prefix ? `${prefix} / ${f.name}` : f.name
        out.push({ id: f.id, name: f.name, pathLabel, color: f.color })
        walk(f.id, pathLabel)
      }
    }
    walk(null, '')
    return out
  }, [childrenByParent])

  useEffect(() => {
    if (!tabPickerAnchor) return
    const onPointer = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null
      if (target && (tabPickerRef.current?.contains(target) || target.closest('.arc-open-tab-trigger'))) {
        return
      }
      setTabPickerAnchor(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTabPickerAnchor(null)
    }
    window.addEventListener('pointerdown', onPointer, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onPointer, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [tabPickerAnchor])

  const updatePickerFilterScroll = () => {
    const el = pickerFiltersRef.current
    if (!el) return
    setFilterScrollCanLeft(el.scrollLeft > 2)
    setFilterScrollCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2)
  }

  useEffect(() => {
    if (!tabPickerAnchor) return
    const raf = window.requestAnimationFrame(updatePickerFilterScroll)
    const el = pickerFiltersRef.current
    if (!el) return () => window.cancelAnimationFrame(raf)
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth) return
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault()
        el.scrollLeft += e.deltaY
        updatePickerFilterScroll()
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      window.cancelAnimationFrame(raf)
      el.removeEventListener('wheel', onWheel)
    }
  }, [tabPickerAnchor, flatFolders.length])

  const openTabPickerFromEl = (el: HTMLElement) => {
    if (tabPickerAnchor) {
      setTabPickerAnchor(null)
      return
    }
    const r = el.getBoundingClientRect()
    const maxTop = Math.max(16, window.innerHeight - 436)
    setTabPickerQuery('')
    setTabPickerFolderFilter(folders.length > 0 ? 'grouped' : 'all')
    setPickerExpandedFolders({})
    setTabPickerAnchor({
      top: Math.min(maxTop, Math.max(16, r.top - 12)),
      left: Math.min(window.innerWidth - 348, r.right + 10)
    })
  }

  const openTabPathSet = useMemo(
    () => new Set(tabs.map((t) => t.filePath.toLowerCase())),
    [tabs]
  )

  const filteredPickerPdfs = useMemo(() => {
    const q = tabPickerQuery.trim().toLowerCase()
    const sorted = [...recentFiles].sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)
    return q
      ? sorted.filter((f) => {
          const fname = f.fileName.toLowerCase()
          const fFolder = f.folderId ? folderById.get(f.folderId)?.name.toLowerCase() ?? '' : ''
          return fname.includes(q) || fFolder.includes(q)
        })
      : sorted
  }, [recentFiles, tabPickerQuery, folderById])

  const filteredPickerNotes = useMemo(() => {
    const q = tabPickerQuery.trim().toLowerCase()
    const sorted = [...notebooks].sort((a, b) => b.updatedAt - a.updatedAt)
    return q
      ? sorted.filter((n) => {
          const title = n.title.toLowerCase()
          const nFolder = n.folderId ? folderById.get(n.folderId)?.name.toLowerCase() ?? '' : ''
          return title.includes(q) || nFolder.includes(q)
        })
      : sorted
  }, [notebooks, tabPickerQuery, folderById])

  const hasUnfiledInPicker = useMemo(() => {
    const unfiledPdf = recentFiles.some((f) => !f.folderId || !folderById.has(f.folderId))
    const unfiledNb = notebooks.some((n) => !n.folderId || !folderById.has(n.folderId))
    return unfiledPdf || unfiledNb
  }, [recentFiles, notebooks, folderById])

  const renderPickerPdfRow = (item: RecentFileEntry, showFolderHint = false) => {
    const isOpen = openTabPathSet.has(item.filePath.toLowerCase())
    const f = item.folderId ? folderById.get(item.folderId) : undefined
    return (
      <button
        key={item.filePath}
        type="button"
        className="arc-tab-picker-row"
        onClick={() => {
          setTabPickerAnchor(null)
          const existing = tabs.find(
            (t) => t.filePath.toLowerCase() === item.filePath.toLowerCase()
          )
          if (existing) switchTab(existing.id)
          else onOpenRecent(item.filePath)
        }}
      >
        <FileText size={13} className="arc-tab-picker-row-ico" />
        <span className="arc-tab-picker-row-name">
          {item.fileName.replace(/\.pdf$/i, '')}
        </span>
        {showFolderHint && f && (
          <span className="arc-tab-picker-fbadge" title={f.name}>
            <span className="arc-tab-picker-dot" style={{ background: f.color }} />
            <span>{f.name}</span>
          </span>
        )}
        {isOpen && <span className="arc-tab-picker-tag">已開</span>}
      </button>
    )
  }

  const renderPickerNoteRow = (nb: NotebookSummary, showFolderHint = false) => {
    const f = nb.folderId ? folderById.get(nb.folderId) : undefined
    const hasOpenPdf = tabs.length > 0
    return (
      <div
        key={nb.id}
        role="button"
        tabIndex={0}
        className="arc-tab-picker-row"
        onClick={() => {
          setTabPickerAnchor(null)
          onOpenNotebook(nb.id, true)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            setTabPickerAnchor(null)
            onOpenNotebook(nb.id, true)
          }
        }}
      >
        <BookText size={13} className="arc-tab-picker-row-ico is-note" />
        <span className="arc-tab-picker-row-name">{nb.title}</span>
        {showFolderHint && f && (
          <span className="arc-tab-picker-fbadge" title={f.name}>
            <span className="arc-tab-picker-dot" style={{ background: f.color }} />
            <span>{f.name}</span>
          </span>
        )}
        <span className="arc-tab-picker-meta mono">{nb.linkCount} 連</span>
        {hasOpenPdf && (
          <button
            type="button"
            className="knote-open-split-mini"
            title="在右側並排開啟此筆記"
            aria-label={`在右側並排開啟「${nb.title}」`}
            onClick={(e) => {
              e.stopPropagation()
              setTabPickerAnchor(null)
              onOpenNotebook(nb.id, false)
            }}
          >
            <PanelRight size={12.5} />
          </button>
        )}
      </div>
    )
  }

  const pickerGroupedSections = useMemo(() => {
    if (tabPickerFolderFilter !== 'grouped' || flatFolders.length === 0) return null
    const sections: {
      id: string
      label: string
      color?: string
      pdfs: RecentFileEntry[]
      notes: NotebookSummary[]
    }[] = []

    for (const f of flatFolders) {
      const pdfs = filteredPickerPdfs.filter((p) => p.folderId === f.id)
      const notes = filteredPickerNotes.filter((n) => n.folderId === f.id)
      if (pdfs.length > 0 || notes.length > 0) {
        sections.push({ id: f.id, label: f.pathLabel, color: f.color, pdfs, notes })
      }
    }

    const unfiledPdfs = filteredPickerPdfs.filter(
      (p) => !p.folderId || !folderById.has(p.folderId)
    )
    const unfiledNotes = filteredPickerNotes.filter(
      (n) => !n.folderId || !folderById.has(n.folderId)
    )
    if (unfiledPdfs.length > 0 || unfiledNotes.length > 0) {
      sections.push({
        id: '__unfiled__',
        label: '未分類',
        pdfs: unfiledPdfs,
        notes: unfiledNotes
      })
    }
    return sections
  }, [tabPickerFolderFilter, flatFolders, filteredPickerPdfs, filteredPickerNotes, folderById])

  const activeScopedPickerPdfs = useMemo(() => {
    if (tabPickerFolderFilter === 'all' || tabPickerFolderFilter === 'grouped') {
      return filteredPickerPdfs
    }
    if (tabPickerFolderFilter === '__unfiled__') {
      return filteredPickerPdfs.filter((p) => !p.folderId || !folderById.has(p.folderId))
    }
    const desc = getDescendantIds(tabPickerFolderFilter)
    return filteredPickerPdfs.filter((p) => p.folderId && desc.has(p.folderId))
  }, [tabPickerFolderFilter, filteredPickerPdfs, folderById, getDescendantIds])

  const activeScopedPickerNotes = useMemo(() => {
    if (tabPickerFolderFilter === 'all' || tabPickerFolderFilter === 'grouped') {
      return filteredPickerNotes
    }
    if (tabPickerFolderFilter === '__unfiled__') {
      return filteredPickerNotes.filter((n) => !n.folderId || !folderById.has(n.folderId))
    }
    const desc = getDescendantIds(tabPickerFolderFilter)
    return filteredPickerNotes.filter((n) => n.folderId && desc.has(n.folderId))
  }, [tabPickerFolderFilter, filteredPickerNotes, folderById, getDescendantIds])

  const tabPickerPopover = tabPickerAnchor ? (
    <div
      ref={tabPickerRef}
      className="arc-tab-picker-popover"
      style={{ top: `${tabPickerAnchor.top}px`, left: `${tabPickerAnchor.left}px` }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="arc-tab-picker-head">
        <Search size={13} className="arc-tab-picker-ico" />
        <input
          type="text"
          autoFocus
          placeholder="搜尋已有文件或筆記…"
          value={tabPickerQuery}
          onChange={(e) => setTabPickerQuery(e.target.value)}
        />
        <button
          type="button"
          className="arc-tab-picker-x"
          title="關閉 (Esc)"
          onClick={() => setTabPickerAnchor(null)}
        >
          <X size={12} />
        </button>
      </div>

      {flatFolders.length > 0 && (
        <div className="arc-tab-picker-filters-wrap">
          {filterScrollCanLeft && (
            <button
              type="button"
              className="arc-picker-scroll-btn left"
              aria-label="向左捲動標籤"
              onClick={() => {
                pickerFiltersRef.current?.scrollBy({ left: -120, behavior: 'smooth' })
              }}
            >
              <ChevronLeft size={12} />
            </button>
          )}
          <div
            ref={pickerFiltersRef}
            className="arc-tab-picker-filters"
            role="tablist"
            aria-label="按資料夾篩選"
            onScroll={updatePickerFilterScroll}
          >
            <button
              type="button"
              className={`arc-tab-picker-chip ${tabPickerFolderFilter === 'grouped' ? 'active' : ''}`}
              onClick={() => setTabPickerFolderFilter('grouped')}
            >
              按資料夾
            </button>
            <button
              type="button"
              className={`arc-tab-picker-chip ${tabPickerFolderFilter === 'all' ? 'active' : ''}`}
              onClick={() => setTabPickerFolderFilter('all')}
            >
              全部
            </button>
            {flatFolders.map((f) => (
              <button
                key={f.id}
                type="button"
                className={`arc-tab-picker-chip ${tabPickerFolderFilter === f.id ? 'active' : ''}`}
                title={f.pathLabel}
                onClick={() => setTabPickerFolderFilter(f.id)}
              >
                <span className="arc-tab-picker-dot" style={{ background: f.color }} />
                <span>{f.name}</span>
              </button>
            ))}
            {hasUnfiledInPicker && (
              <button
                type="button"
                className={`arc-tab-picker-chip ${tabPickerFolderFilter === '__unfiled__' ? 'active' : ''}`}
                onClick={() => setTabPickerFolderFilter('__unfiled__')}
              >
                未分類
              </button>
            )}
          </div>
          {filterScrollCanRight && (
            <button
              type="button"
              className="arc-picker-scroll-btn right"
              aria-label="向右捲動標籤"
              onClick={() => {
                pickerFiltersRef.current?.scrollBy({ left: 120, behavior: 'smooth' })
              }}
            >
              <ChevronRight size={12} />
            </button>
          )}
        </div>
      )}

      <div className="arc-tab-picker-list">
        {pickerGroupedSections ? (
          pickerGroupedSections.length > 0 ? (
            pickerGroupedSections.map((sec) => {
              const isSearching = tabPickerQuery.trim().length > 0
              const isExpanded = isSearching || Boolean(pickerExpandedFolders[sec.id])
              const total = sec.pdfs.length + sec.notes.length
              return (
                <div key={sec.id} className="arc-tab-picker-group">
                  <button
                    type="button"
                    className={`arc-tab-picker-folder-head is-toggle ${isExpanded ? 'is-open' : ''}`}
                    onClick={() =>
                      setPickerExpandedFolders((prev) => ({
                        ...prev,
                        [sec.id]: !prev[sec.id]
                      }))
                    }
                  >
                    <ChevronRight
                      size={12}
                      className={`arc-picker-folder-chev ${isExpanded ? 'is-open' : ''}`}
                    />
                    {isExpanded ? (
                      <FolderOpen
                        size={13}
                        style={{ color: sec.color ?? 'var(--text-muted)', flexShrink: 0 }}
                      />
                    ) : (
                      <Folder
                        size={13}
                        style={{ color: sec.color ?? 'var(--text-muted)', flexShrink: 0 }}
                      />
                    )}
                    <span className="arc-tab-picker-folder-label" title={sec.label}>
                      {sec.label}
                    </span>
                    <span className="arc-tab-picker-folder-cnt mono">{total}</span>
                  </button>
                  {isExpanded && (
                    <div className="arc-tab-picker-folder-body">
                      {sec.pdfs.map((item) => renderPickerPdfRow(item, false))}
                      {sec.notes.map((nb) => renderPickerNoteRow(nb, false))}
                    </div>
                  )}
                </div>
              )
            })
          ) : (
            <div className="arc-tab-picker-empty">
              {tabPickerQuery.trim() ? '找不到符合的文件或筆記' : '檔案庫尚未有文件或筆記'}
            </div>
          )
        ) : (
          <>
            {activeScopedPickerPdfs.length > 0 && (
              <>
                <div className="arc-tab-picker-sec">PDF 文件</div>
                {activeScopedPickerPdfs.map((item) =>
                  renderPickerPdfRow(item, tabPickerFolderFilter === 'all')
                )}
              </>
            )}

            {activeScopedPickerNotes.length > 0 && (
              <>
                <div className="arc-tab-picker-sec">筆記本</div>
                {activeScopedPickerNotes.map((nb) =>
                  renderPickerNoteRow(nb, tabPickerFolderFilter === 'all')
                )}
              </>
            )}

            {activeScopedPickerPdfs.length === 0 && activeScopedPickerNotes.length === 0 && (
              <div className="arc-tab-picker-empty">
                {tabPickerQuery.trim()
                  ? '找不到符合的文件或筆記'
                  : '此資料夾尚無 PDF 或筆記'}
              </div>
            )}
          </>
        )}
      </div>

      <div className="arc-tab-picker-foot">
        <button
          type="button"
          className="arc-tab-picker-act"
          onClick={() => {
            setTabPickerAnchor(null)
            onOpenDialog(
              tabPickerFolderFilter !== 'grouped' &&
                tabPickerFolderFilter !== 'all' &&
                tabPickerFolderFilter !== '__unfiled__'
                ? tabPickerFolderFilter
                : null
            )
          }}
        >
          <Upload size={12} />
          <span>匯入文件…</span>
        </button>
        <button
          type="button"
          className="arc-tab-picker-act"
          onClick={() => {
            const targetFolder =
              tabPickerFolderFilter !== 'grouped' &&
              tabPickerFolderFilter !== 'all' &&
              tabPickerFolderFilter !== '__unfiled__'
                ? tabPickerFolderFilter
                : null
            setTabPickerAnchor(null)
            goLibrarySpace(targetFolder ?? 'all')
            onRequestCreateNotebook(targetFolder)
          }}
        >
          <FilePlus2 size={12} />
          <span>新建筆記</span>
        </button>
      </div>
    </div>
  ) : null

  const startFolderRename = (folder: CourseFolder) => {
    setEditingFolderId(folder.id)
    setEditingFolderValue(folder.name)
  }

  const commitFolderRename = (folder: CourseFolder) => {
    const clean = editingFolderValue.trim()
    setEditingFolderId(null)
    if (clean && clean !== folder.name) {
      onRenameFolder(folder.id, clean)
    }
  }

  const startTabRename = (tabFilePath: string, tabFileName: string) => {
    setEditingTabPath(tabFilePath)
    setEditingTabValue(tabFileName.replace(/\.pdf$/i, ''))
  }

  const commitTabRename = (tabFilePath: string, currentFileName: string) => {
    const clean = editingTabValue.trim()
    const currentClean = currentFileName.replace(/\.pdf$/i, '')
    setEditingTabPath(null)
    if (clean && clean !== currentClean) {
      onRenamePdf(tabFilePath, clean)
    }
  }

  const latestNotebook = useMemo(() => {
    if (notebooks.length === 0) return null
    return [...notebooks].sort((a, b) => b.updatedAt - a.updatedAt)[0]
  }, [notebooks])

  const starredCount = useMemo(
    () => recentFiles.filter((f) => f.starred).length + notebooks.filter((n) => n.starred).length,
    [recentFiles, notebooks]
  )

  const inLibrary = viewingLibrary && !standaloneNotebookOpen
  const inWorkspace = !viewingLibrary && !standaloneNotebookOpen && tabs.length > 0

  const getTabDragProps = (tabId: string, enabled = true) => ({
    draggable: enabled,
    onDragStart: (e: React.DragEvent) => {
      if (!enabled) return
      e.stopPropagation()
      setDraggingTabId(tabId)
      e.dataTransfer.setData(TAB_REORDER_MIME, tabId)
      e.dataTransfer.effectAllowed = 'move'
    },
    onDragOver: (e: React.DragEvent<HTMLElement>) => {
      if (!e.dataTransfer.types.includes(TAB_REORDER_MIME)) return
      if (draggingTabId === tabId) return
      e.preventDefault()
      e.stopPropagation()
      const rect = e.currentTarget.getBoundingClientRect()
      const pos: 'before' | 'after' = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
      setDropTabTarget((cur) => (cur && cur.id === tabId && cur.pos === pos ? cur : { id: tabId, pos }))
    },
    onDragLeave: (e: React.DragEvent<HTMLElement>) => {
      const related = e.relatedTarget as Node | null
      if (related && e.currentTarget.contains(related)) return
      setDropTabTarget((cur) => (cur?.id === tabId ? null : cur))
    },
    onDrop: (e: React.DragEvent<HTMLElement>) => {
      if (!e.dataTransfer.types.includes(TAB_REORDER_MIME)) return
      e.preventDefault()
      e.stopPropagation()
      const fromId = e.dataTransfer.getData(TAB_REORDER_MIME) || draggingTabId
      const rect = e.currentTarget.getBoundingClientRect()
      const pos: 'before' | 'after' = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
      if (fromId && fromId !== tabId) {
        reorderTabs(fromId, tabId, pos)
      }
      setDraggingTabId(null)
      setDropTabTarget(null)
    },
    onDragEnd: () => {
      setDraggingTabId(null)
      setDropTabTarget(null)
    }
  })

  const isInternalDrag = (e: React.DragEvent) =>
    e.dataTransfer.types.includes(INTERNAL_FILE_MIME) ||
    e.dataTransfer.types.includes(INTERNAL_NOTEBOOK_MIME)

  const handleFolderDrop = (e: React.DragEvent, targetFolderId: string) => {
    if (!isInternalDrag(e)) return
    e.preventDefault()
    e.stopPropagation()
    setDropFolderId(null)
    const droppedPath = e.dataTransfer.getData(INTERNAL_FILE_MIME)
    if (droppedPath) {
      onMoveFileToFolder(droppedPath, targetFolderId)
      return
    }
    const droppedNbId = e.dataTransfer.getData(INTERNAL_NOTEBOOK_MIME)
    if (droppedNbId) {
      onMoveNotebookToFolder(droppedNbId, targetFolderId)
    }
  }

  const goLibrarySpace = (navId: 'all' | 'starred' | string) => {
    setLibraryNav(navId)
    showLibrary()
    if (navId !== 'all' && navId !== 'starred') {
      const nextExp: Record<string, boolean> = { [navId]: true }
      let cur = folderById.get(navId)
      while (cur?.parentId) {
        nextExp[cur.parentId] = true
        cur = folderById.get(cur.parentId)
      }
      setExpandedIds((prev) => ({ ...prev, ...nextExp }))
    }
  }

  const renderFolderTree = (parentId: string | null, depth = 0): React.ReactNode => {
    const list = childrenByParent.get(parentId) ?? []
    return list.map((folder) => {
      const subFolders = childrenByParent.get(folder.id) ?? []
      const hasChildren = subFolders.length > 0
      const isExpanded = Boolean(expandedIds[folder.id])
      const descIds = getDescendantIds(folder.id)
      const totalItems =
        recentFiles.filter((f) => f.folderId && descIds.has(f.folderId)).length +
        notebooks.filter((n) => n.folderId && descIds.has(n.folderId)).length
      const isSelected = inLibrary && libraryNav === folder.id

      return (
        <div key={folder.id}>
          <div
            className={`arc-nav-row arc-folder-row ${isSelected ? 'active' : ''} ${dropFolderId === folder.id ? 'drop-target' : ''}`}
            style={{ paddingLeft: `${8 + depth * 13}px` }}
            onClick={() => goLibrarySpace(folder.id)}
            onDragOver={(e) => {
              if (isInternalDrag(e)) {
                e.preventDefault()
                e.stopPropagation()
                setDropFolderId(folder.id)
              }
            }}
            onDragLeave={() => setDropFolderId((cur) => (cur === folder.id ? null : cur))}
            onDrop={(e) => handleFolderDrop(e, folder.id)}
          >
            {hasChildren ? (
              <button
                type="button"
                className="arc-chev"
                aria-label={isExpanded ? `收合 ${folder.name} 子資料夾` : `展開 ${folder.name} 子資料夾`}
                onClick={(e) => {
                  e.stopPropagation()
                  setExpandedIds((prev) => ({ ...prev, [folder.id]: !prev[folder.id] }))
                }}
              >
                {isExpanded ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
              </button>
            ) : (
              <span className="arc-chev empty" aria-hidden="true" />
            )}

            {isSelected ? (
              <FolderOpen size={14} style={{ color: folder.color, flexShrink: 0 }} />
            ) : (
              <Folder size={14} style={{ color: folder.color, flexShrink: 0 }} />
            )}

            {editingFolderId === folder.id ? (
              <input
                type="text"
                className="arc-inline-rename"
                autoFocus
                value={editingFolderValue}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setEditingFolderValue(e.target.value)}
                onFocus={(e) => e.currentTarget.select()}
                onBlur={() => commitFolderRename(folder)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    commitFolderRename(folder)
                  } else if (e.key === 'Escape') {
                    e.preventDefault()
                    setEditingFolderId(null)
                  }
                }}
              />
            ) : (
              <>
                <span
                  className="arc-row-text"
                  title={`${folder.name}（雙擊重新命名）`}
                  onDoubleClick={(e) => {
                    e.stopPropagation()
                    startFolderRename(folder)
                  }}
                >
                  {folder.name}
                </span>
                <span className="arc-row-cnt">{totalItems}</span>

                <button
                  className="arc-row-mini"
                  title={`重新命名「${folder.name}」`}
                  onClick={(e) => {
                    e.stopPropagation()
                    startFolderRename(folder)
                  }}
                >
                  <Pencil size={10.5} />
                </button>

                <button
                  className="arc-row-mini"
                  title={`在「${folder.name}」新增子資料夾`}
                  onClick={(e) => {
                    e.stopPropagation()
                    goLibrarySpace(folder.id)
                    onRequestCreateFolder(folder.id)
                  }}
                >
                  <Plus size={11} />
                </button>

                <button
                  className="arc-row-mini danger"
                  title="刪除資料夾（保留檔案）"
                  onClick={(e) => {
                    e.stopPropagation()
                    if (descIds.has(libraryNav)) setLibraryNav(folder.parentId ?? 'all')
                    onDeleteFolder(folder.id)
                  }}
                >
                  <Trash2 size={11} />
                </button>
              </>
            )}
          </div>
          {hasChildren && isExpanded && renderFolderTree(folder.id, depth + 1)}
        </div>
      )
    })
  }

  /* =====================================================================
     COLLAPSED COMPACT 52px ICON RAIL (Maximizes reading canvas to 96%!)
     ===================================================================== */
  if (arcRailCollapsed) {
    return (
      <aside className="arc-rail is-collapsed" aria-label="側邊導覽列">
        <div className="arc-rail-top-drag">
          <button
            className="arc-icon-btn"
            title={`展開左側空間欄 (${formatShortcutBinding(shortcuts.toggleSidebar, vaultInfo?.platform)})`}
            onClick={toggleArcRail}
          >
            <PanelLeftOpen size={15} strokeWidth={1.8} />
          </button>
        </div>

        <div className="arc-collapsed-stack">
          <div className="arc-collapsed-top">
            <button
              className="arc-icon-btn"
              title={`快速搜尋或指令 (${formatShortcutBinding(shortcuts.commandPalette, vaultInfo?.platform)})`}
              onClick={() => setCommandPaletteOpen(true)}
            >
              <Search size={15} strokeWidth={1.8} />
            </button>

            <button
              className={`arc-icon-btn ${inLibrary && libraryNav === 'all' ? 'active' : ''}`}
              title="全部檔案庫"
              onClick={() => goLibrarySpace('all')}
            >
              <Layers size={15} strokeWidth={1.8} />
            </button>

            <button
              className={`arc-icon-btn ${standaloneNotebookOpen ? 'active' : ''}`}
              title={activeNotebook ? `筆記：${activeNotebook.title}` : '開啟筆記本'}
              onClick={() => {
                if (activeNotebook) {
                  onOpenNotebook(activeNotebook.id, true)
                } else if (latestNotebook) {
                  onOpenNotebook(latestNotebook.id, true)
                } else {
                  goLibrarySpace('all')
                  onRequestCreateNotebook(null)
                }
              }}
            >
              <BookText size={15} strokeWidth={1.8} />
            </button>

            <div className="arc-rail-sep" />
          </div>

          <div className="arc-collapsed-tabs">
            {tabs.map((tab) => {
              const isAct = inWorkspace && tab.id === activeTabId
              const badge = makeTabShortBadge(tab.fileName)
              const dropCls =
                dropTabTarget?.id === tab.id
                  ? dropTabTarget.pos === 'before'
                    ? 'is-drop-before'
                    : 'is-drop-after'
                  : ''
              return (
                <button
                  key={tab.id}
                  {...getTabDragProps(tab.id, true)}
                  className={`arc-icon-btn arc-tab-badge ${isAct ? 'active' : ''} ${draggingTabId === tab.id ? 'is-dragging' : ''} ${dropCls}`}
                  title={`${tab.fileName.replace(/\.pdf$/i, '')}（可拖曳調整排序）`}
                  onClick={() => switchTab(tab.id)}
                >
                  <span>{badge}</span>
                </button>
              )
            })}
          </div>

          <div className="arc-collapsed-bottom">
            <div className="arc-rail-sep" />
            <button
              className="arc-icon-btn arc-open-tab-trigger"
              title="選擇開啟已有 PDF 或筆記分頁"
              onClick={(e) => openTabPickerFromEl(e.currentTarget)}
            >
              <Plus size={15} strokeWidth={1.8} />
            </button>
            <button
              className="arc-icon-btn"
              title="展開左側欄並檢視空間資料夾"
              onClick={() => {
                toggleArcRail()
                goLibrarySpace('all')
              }}
            >
              <Folder size={15} strokeWidth={1.8} />
            </button>
          </div>
        </div>

        <div className="arc-collapsed-foot">
          <button
            className="arc-icon-btn knote-update-btn-wrap"
            title={
              updateAvailable
                ? '偏好設定（發現新版本可更新）'
                : `偏好設定 (${formatShortcutBinding(shortcuts.openSettings, vaultInfo?.platform)})`
            }
            onClick={() => onOpenSettings(updateAvailable ? 'update' : 'general')}
          >
            <Settings size={14} strokeWidth={1.8} />
            {updateAvailable && <span className="knote-update-dot" />}
          </button>
          <button
            className="arc-icon-btn"
            title={theme === 'light' ? '切換深色模式' : '切換淺色模式'}
            onClick={(e) => runThemeTransition(toggleTheme, e)}
          >
            {theme === 'light' ? <Moon size={14} strokeWidth={1.8} /> : <Sun size={14} strokeWidth={1.8} />}
          </button>
        </div>
        {tabPickerPopover}
      </aside>
    )
  }

  /* =====================================================================
     EXPANDED ARC VERTICAL SPATIAL RAIL (224px)
     ===================================================================== */
  return (
    <aside className="arc-rail" aria-label="側邊導覽列">
      <div className="arc-rail-header">
        <div className="arc-brand" onClick={() => goLibrarySpace('all')}>
          <div className="arc-brand-badge" aria-hidden="true">
            <span className="knote-mark" />
          </div>
          <span className="arc-brand-title">Knote</span>
        </div>

        <button
          className="arc-icon-btn sm"
          title={`收合左側欄 (${formatShortcutBinding(shortcuts.toggleSidebar, vaultInfo?.platform)})`}
          onClick={toggleArcRail}
        >
          <PanelLeftClose size={14} strokeWidth={1.8} />
        </button>
      </div>

      {/* Raycast / Linear ⌘K Trigger Pill */}
      <button
        className="arc-cmdk-trigger"
        onClick={() => setCommandPaletteOpen(true)}
        title={`開啟快速指令面板 (${formatShortcutBinding(shortcuts.commandPalette, vaultInfo?.platform)})`}
      >
        <Search size={13} strokeWidth={1.8} />
        <span>搜尋或指令…</span>
        <kbd>{formatShortcutBinding(shortcuts.commandPalette, vaultInfo?.platform)}</kbd>
      </button>

      {/* Arc Pinned Favorites 2-Tile Grid */}
      <div className="arc-fav-grid">
        <button
          className={`arc-fav-tile ${inLibrary && libraryNav === 'all' ? 'active' : ''}`}
          onClick={() => goLibrarySpace('all')}
        >
          <div className="arc-fav-top">
            <Layers size={13} strokeWidth={1.8} />
            <span className="arc-fav-cnt">{recentFiles.length + notebooks.length}</span>
          </div>
          <div className="arc-fav-label">檔案庫</div>
        </button>

        <button
          className={`arc-fav-tile ${standaloneNotebookOpen ? 'active' : ''}`}
          onClick={() => {
            if (activeNotebook) {
              onOpenNotebook(activeNotebook.id, true)
            } else if (latestNotebook) {
              onOpenNotebook(latestNotebook.id, true)
            } else {
              goLibrarySpace('all')
              onRequestCreateNotebook(null)
            }
          }}
        >
          <div className="arc-fav-top">
            <BookText size={13} strokeWidth={1.8} />
            <span className="arc-fav-cnt">{notebooks.length}</span>
          </div>
          <div className="arc-fav-label">
            {activeNotebook?.title || latestNotebook?.title || '新增筆記'}
          </div>
        </button>
      </div>

      {/* Bounded Split Body: Independent Scrollable Open Tabs + Lower Quick Views & Folders */}
      <div className="arc-rail-body">
        {/* Zone A: Open Tabs (Capped Height + Independent Scroll + Collapsible + Reorderable) */}
        <div className="arc-tabs-section">
          <div className="arc-sec-head">
            <button
              type="button"
              className="arc-sec-toggle"
              title={tabsCollapsed ? '展開開啟中的分頁' : '收合開啟中的分頁，保留更多資料夾空間'}
              onClick={() => setTabsCollapsed((v) => !v)}
            >
              {tabsCollapsed ? <ChevronRight size={11} /> : <ChevronDown size={11} />}
              <span>開啟中的分頁</span>
              {tabs.length > 0 && <span className="arc-sec-cnt">{tabs.length}</span>}
            </button>

            <div className="arc-sec-actions">
              {tabs.length >= 2 && (
                <button
                  type="button"
                  className="arc-sec-add arc-close-others-btn"
                  title="關閉其他分頁，只保留目前分頁"
                  aria-label="關閉其他分頁"
                  onClick={() => closeOtherTabs()}
                >
                  <X size={11} strokeWidth={2.1} />
                </button>
              )}
              <button
                type="button"
                className="arc-sec-add arc-open-tab-trigger"
                title="選擇開啟已有 PDF 或筆記"
                onClick={(e) => openTabPickerFromEl(e.currentTarget)}
              >
                <Plus size={12} strokeWidth={2} />
              </button>
            </div>
          </div>

          {!tabsCollapsed && (
            <>
              {tabs.length > 0 && (
                <div className="arc-tab-scroll-box">
                  <div className="arc-tab-stack">
                    {tabs.map((tab) => {
                      const isAct = inWorkspace && tab.id === activeTabId
                      const isEditing = editingTabPath === tab.filePath
                      const dropCls =
                        dropTabTarget?.id === tab.id
                          ? dropTabTarget.pos === 'before'
                            ? 'is-drop-before'
                            : 'is-drop-after'
                          : ''
                      return (
                        <div
                          key={tab.id}
                          {...getTabDragProps(tab.id, !isEditing)}
                          className={`arc-vtab ${isAct ? 'active' : ''} ${draggingTabId === tab.id ? 'is-dragging' : ''} ${dropCls}`}
                          title={`${tab.fileName.replace(/\.pdf$/i, '')}（可上下拖曳排序 · 雙擊重新命名）`}
                          onClick={() => {
                            if (!isEditing) switchTab(tab.id)
                          }}
                        >
                          <span className={`arc-vtab-dot ${isAct ? 'on' : ''}`} />
                          {isEditing ? (
                            <input
                              type="text"
                              className="arc-inline-rename"
                              autoFocus
                              value={editingTabValue}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => setEditingTabValue(e.target.value)}
                              onFocus={(e) => e.currentTarget.select()}
                              onBlur={() => commitTabRename(tab.filePath, tab.fileName)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault()
                                  commitTabRename(tab.filePath, tab.fileName)
                                } else if (e.key === 'Escape') {
                                  e.preventDefault()
                                  setEditingTabPath(null)
                                }
                              }}
                            />
                          ) : (
                            <>
                              <span
                                className="arc-vtab-name"
                                onDoubleClick={(e) => {
                                  e.stopPropagation()
                                  startTabRename(tab.filePath, tab.fileName)
                                }}
                              >
                                {tab.fileName.replace(/\.pdf$/i, '')}
                              </span>
                              <button
                                className="arc-vtab-edit"
                                title="重新命名檔案"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  startTabRename(tab.filePath, tab.fileName)
                                }}
                              >
                                <Pencil size={10.5} />
                              </button>
                              <button
                                className="arc-vtab-close"
                                title="關閉分頁"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  closeTab(tab.id)
                                }}
                              >
                                <X size={11} />
                              </button>
                            </>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              <button
                className={`arc-new-tab-btn arc-open-tab-trigger ${tabPickerAnchor ? 'active' : ''}`}
                onClick={(e) => openTabPickerFromEl(e.currentTarget)}
              >
                <Plus size={12} strokeWidth={2} />
                <span>開啟分頁（PDF / 筆記）</span>
              </button>
            </>
          )}
        </div>

        {/* Zone B: Always-Accessible Quick Views & Nested Folders Tree */}
        <div className="arc-lower-scroll">
          <div className="arc-sec-head">
            <span>快速檢視</span>
          </div>
          <div className="arc-nav-group">
            <button
              className={`arc-nav-row ${inLibrary && libraryNav === 'starred' ? 'active' : ''}`}
              onClick={() => goLibrarySpace('starred')}
            >
              <Star size={13.5} strokeWidth={1.75} />
              <span className="arc-row-text">已標記</span>
              <span className="arc-row-cnt">{starredCount}</span>
            </button>

            <button className="arc-nav-row" onClick={onOpenOnboarding}>
              <BookOpen size={13.5} strokeWidth={1.75} />
              <span className="arc-row-text">如何開始</span>
            </button>
          </div>

          <div className="arc-sec-head" style={{ marginTop: 12 }}>
            <span>空間資料夾</span>
            <button
              className="arc-sec-add"
              title="新增資料夾"
              onClick={() => {
                goLibrarySpace('all')
                onRequestCreateFolder(null)
              }}
            >
              <FolderPlus size={12} strokeWidth={1.9} />
            </button>
          </div>

          <div className="arc-nav-group">
            {renderFolderTree(null, 0)}
            {folders.length === 0 && (
              <div className="arc-empty-hint">點上方 + 建立分類資料夾</div>
            )}
          </div>
        </div>
      </div>

      {/* Arc Rail Footer: Spatial Frame Tint + Vault + Theme */}
      <div className="arc-rail-footer">
        {theme === 'light' && (
          <div className="arc-tint-bar" title="切換外框空間色調">
            <span>空間框色</span>
            <div className="arc-tint-dots">
              {FRAME_TINTS.map((t) => (
                <button
                  key={t.id}
                  className={`arc-tint-dot ${arcFrameTint === t.id ? 'active' : ''}`}
                  style={{ background: t.hex }}
                  title={t.label}
                  onClick={() => setArcFrameTint(t.id)}
                />
              ))}
            </div>
          </div>
        )}

        <div className="arc-foot-row">
          <button
            className="arc-vault-pill knote-update-btn-wrap"
            title={
              updateAvailable
                ? '偏好設定（有新版本可更新）'
                : `偏好設定 (${formatShortcutBinding(shortcuts.openSettings, vaultInfo?.platform)})`
            }
            onClick={() => onOpenSettings(updateAvailable ? 'update' : 'general')}
          >
            <Settings size={13.5} strokeWidth={1.8} style={{ flexShrink: 0 }} />
            <span className="arc-vault-name">偏好設定</span>
            {updateAvailable && <span className="knote-settings-update-pill">有更新</span>}
          </button>

          <button
            className="arc-icon-btn sm"
            title={theme === 'light' ? '切換深色模式' : '切換淺色模式'}
            onClick={(e) => runThemeTransition(toggleTheme, e)}
          >
            {theme === 'light' ? <Moon size={13.5} strokeWidth={1.8} /> : <Sun size={13.5} strokeWidth={1.8} />}
          </button>
        </div>
      </div>
      {tabPickerPopover}
    </aside>
  )
}
