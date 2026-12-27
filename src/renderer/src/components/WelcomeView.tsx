import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  BookText,
  Check,
  CheckSquare,
  ChevronRight,
  Download,
  FilePlus2,
  FileText,
  Folder,
  FolderPlus,
  LayoutGrid,
  List as ListIcon,
  Minus,
  PanelRight,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  X
} from 'lucide-react'
import type {
  CourseFolder,
  NotebookSummary,
  RecentFileEntry,
  StorageMode,
  VaultInfo
} from '@shared/types'
import { useNoteStore } from '../store/useNoteStore'
import type { NoteTemplateKind } from '../utils/noteTemplates'
import { formatShortcutBinding } from '../utils/shortcuts'
import { INTERNAL_FILE_MIME, INTERNAL_NOTEBOOK_MIME } from './ArcSidebar'
import { useGlidingIndicator } from '../utils/useGlidingIndicator'
import { WindowControls } from './WindowControls'
import { NotebookCoverThumb, PdfCoverThumb } from './LibraryCardThumb'

interface WelcomeViewProps {
  recentFiles: RecentFileEntry[]
  folders: CourseFolder[]
  notebooks: NotebookSummary[]
  vaultInfo: VaultInfo | null
  storageMode: StorageMode
  createIntent?: { kind: 'folder' | 'notebook'; parentId?: string | null; nonce: number } | null
  onClearCreateIntent?: () => void
  onOpenDialog: (targetFolderId?: string | null) => void
  onOpenRecent: (filePath: string) => void
  onRemoveRecent: (filePath: string) => void
  onUpdateRecentMeta: (
    filePath: string,
    patch: { folderId?: string | null; starred?: boolean }
  ) => void
  onCreateNotebook: (title: string, folderId?: string | null, template?: NoteTemplateKind) => void
  onOpenNotebook: (id: string, standalone?: boolean) => void
  onUpdateNotebookMeta: (
    id: string,
    patch: { title?: string; folderId?: string | null; starred?: boolean }
  ) => void
  onDeleteNotebook: (id: string) => void
  onCreateFolder: (name: string, color: string, parentId?: string | null) => void
  onRenameFolder: (id: string, name: string) => void
  onRenamePdf: (filePath: string, newName: string) => void
  onChangeStorageMode: (mode: StorageMode) => void
  onDropPdfFiles: (files: File[], targetFolderId?: string | null) => void
  onBatchExport: (pdfPaths: string[], notebookIds: string[]) => Promise<void> | void
  onBatchMoveToFolder: (
    pdfPaths: string[],
    notebookIds: string[],
    folderId: string | null
  ) => Promise<void> | void
  onBatchDelete: (pdfPaths: string[], notebookIds: string[], onDone?: () => void) => void
  batchExporting?: boolean
}

const FOLDER_COLORS = ['#4F5BD5', '#C84B31', '#1F7A5C', '#D97706', '#7C3AED', '#52525B']

function formatDate(ts: number): string {
  try {
    return new Date(ts).toLocaleDateString('zh-HK', {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    })
  } catch {
    return ''
  }
}

export const WelcomeView: React.FC<WelcomeViewProps> = ({
  recentFiles,
  folders,
  notebooks,
  vaultInfo,
  createIntent,
  onClearCreateIntent,
  onOpenDialog,
  onOpenRecent,
  onRemoveRecent,
  onUpdateRecentMeta,
  onCreateNotebook,
  onOpenNotebook,
  onUpdateNotebookMeta,
  onDeleteNotebook,
  onCreateFolder,
  onRenameFolder,
  onRenamePdf,
  onDropPdfFiles,
  onBatchExport,
  onBatchMoveToFolder,
  onBatchDelete,
  batchExporting = false
}) => {
  const { libraryNav, setLibraryNav, libraryViewMode, setLibraryViewMode, shortcuts } = useNoteStore()
  const hasOpenPdfTabs = useNoteStore((s) => s.tabs.length > 0)
  const viewMode = libraryViewMode
  const setViewMode = setLibraryViewMode
  const [typeFilter, setTypeFilter] = useState<'all' | 'pdf' | 'notebook'>('all')
  const [query, setQuery] = useState('')
  const [dragging, setDragging] = useState(false)
  const [dropFolderId, setDropFolderId] = useState<string | null>(null)
  const [showNewMenu, setShowNewMenu] = useState(false)
  const [selectionMode, setSelectionMode] = useState(false)
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set())
  const lastClickedKeyRef = useRef<string | null>(null)

  const filterSegRef = useRef<HTMLDivElement | null>(null)
  const viewSegRef = useRef<HTMLDivElement | null>(null)
  const { activePill: filterPill } = useGlidingIndicator(filterSegRef, 'button.active', [typeFilter])
  const { activePill: viewPill } = useGlidingIndicator(viewSegRef, 'button.active', [viewMode])

  // Inline creators & inline rename
  const [creatorParentId, setCreatorParentId] = useState<string | null | undefined>(undefined)
  const [newFolderName, setNewFolderName] = useState('')
  const [newFolderColor, setNewFolderColor] = useState(FOLDER_COLORS[0])
  const [creatingNotebook, setCreatingNotebook] = useState(false)
  const [newNotebookTitle, setNewNotebookTitle] = useState('')
  const [newNotebookTemplate, setNewNotebookTemplate] = useState<NoteTemplateKind>('blank')
  const [editingItem, setEditingItem] = useState<{
    kind: 'folder' | 'pdf' | 'notebook'
    id: string
    original: string
    value: string
  } | null>(null)

  const startInlineRename = (
    kind: 'folder' | 'pdf' | 'notebook',
    id: string,
    currentLabel: string
  ) => {
    setEditingItem({ kind, id, original: currentLabel, value: currentLabel })
  }

  const commitInlineRename = () => {
    if (!editingItem) return
    const { kind, id, original, value } = editingItem
    const clean = value.trim()
    setEditingItem(null)
    if (!clean || clean === original) return
    if (kind === 'folder') {
      onRenameFolder(id, clean)
    } else if (kind === 'pdf') {
      onRenamePdf(id, clean)
    } else if (kind === 'notebook') {
      onUpdateNotebookMeta(id, { title: clean })
    }
  }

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

  const flatFolderOptions = useMemo(() => {
    const out: { id: string; pathLabel: string }[] = []
    const walk = (parentId: string | null, prefix: string) => {
      const kids = childrenByParent.get(parentId) ?? []
      for (const f of kids) {
        const label = prefix ? `${prefix} / ${f.name}` : f.name
        out.push({ id: f.id, pathLabel: label })
        walk(f.id, label)
      }
    }
    walk(null, '')
    return out
  }, [childrenByParent])

  const activeFolder = useMemo(
    () => (libraryNav !== 'all' && libraryNav !== 'starred' ? folderById.get(libraryNav) ?? null : null),
    [folderById, libraryNav]
  )

  useEffect(() => {
    if (!createIntent) return
    if (createIntent.kind === 'folder') {
      setCreatingNotebook(false)
      setCreatorParentId(createIntent.parentId ?? activeFolder?.id ?? null)
      setNewFolderName('')
    } else if (createIntent.kind === 'notebook') {
      setCreatorParentId(undefined)
      setNewNotebookTemplate('blank')
      setNewNotebookTitle(activeFolder ? `${activeFolder.name} 筆記` : '')
      setCreatingNotebook(true)
    }
    onClearCreateIntent?.()
  }, [createIntent, activeFolder, onClearCreateIntent])

  const breadcrumbs = useMemo(() => {
    const chain: CourseFolder[] = []
    let cur = activeFolder
    const guard = new Set<string>()
    while (cur && !guard.has(cur.id)) {
      guard.add(cur.id)
      chain.unshift(cur)
      cur = cur.parentId ? folderById.get(cur.parentId) ?? null : null
    }
    return chain
  }, [activeFolder, folderById])

  const visibleChildFolders = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (libraryNav === 'starred' || typeFilter !== 'all') return []
    const targetParent = activeFolder ? activeFolder.id : null
    const kids = childrenByParent.get(targetParent) ?? []
    if (!q) return kids
    return kids.filter((f) => f.name.toLowerCase().includes(q))
  }, [libraryNav, activeFolder, childrenByParent, query, typeFilter])

  const visibleNotebooks = useMemo(() => {
    if (typeFilter === 'pdf') return []
    const q = query.trim().toLowerCase()
    const filtered = notebooks.filter((nb) => {
      if (libraryNav === 'starred' && !nb.starred) return false
      if (activeFolder && (nb.folderId ?? null) !== activeFolder.id) return false
      if (q && !nb.title.toLowerCase().includes(q)) return false
      return true
    })
    return [...filtered].sort((a, b) => {
      if (Boolean(b.starred) !== Boolean(a.starred)) return b.starred ? 1 : -1
      return b.updatedAt - a.updatedAt
    })
  }, [notebooks, libraryNav, activeFolder, query, typeFilter])

  const visibleFiles = useMemo(() => {
    if (typeFilter === 'notebook') return []
    const q = query.trim().toLowerCase()
    const filtered = recentFiles.filter((item) => {
      if (libraryNav === 'starred' && !item.starred) return false
      if (activeFolder && (item.folderId ?? null) !== activeFolder.id) return false
      if (q && !item.fileName.toLowerCase().includes(q)) return false
      return true
    })
    return [...filtered].sort((a, b) => {
      if (Boolean(b.starred) !== Boolean(a.starred)) return b.starred ? 1 : -1
      return b.lastOpenedAt - a.lastOpenedAt
    })
  }, [recentFiles, libraryNav, activeFolder, query, typeFilter])

  const openFolderCreator = (parentId: string | null) => {
    setShowNewMenu(false)
    setCreatingNotebook(false)
    setCreatorParentId(parentId)
    setNewFolderName('')
  }

  const submitNewFolder = () => {
    if (!newFolderName.trim()) {
      setCreatorParentId(undefined)
      return
    }
    onCreateFolder(newFolderName.trim(), newFolderColor, creatorParentId ?? null)
    setNewFolderName('')
    setCreatorParentId(undefined)
  }

  const submitNewNotebook = () => {
    const fallback =
      newNotebookTemplate === 'cheatsheet'
        ? activeFolder
          ? `${activeFolder.name} 速查表`
          : '考試速查表'
        : activeFolder
          ? `${activeFolder.name} 筆記`
          : '未命名筆記'
    const title = newNotebookTitle.trim() || fallback
    const tpl = newNotebookTemplate
    setCreatingNotebook(false)
    setNewNotebookTitle('')
    setNewNotebookTemplate('blank')
    onCreateNotebook(title, activeFolder?.id ?? null, tpl)
  }

  const isInternalDrag = (e: React.DragEvent) =>
    e.dataTransfer.types.includes(INTERNAL_FILE_MIME) ||
    e.dataTransfer.types.includes(INTERNAL_NOTEBOOK_MIME)

  const handleShellDrop = (e: React.DragEvent) => {
    if (isInternalDrag(e)) return
    e.preventDefault()
    setDragging(false)
    const files = Array.from(e.dataTransfer.files).filter((f) =>
      /\.(pdf|docx|md|markdown|txt)$/i.test(f.name)
    )
    if (files.length > 0) onDropPdfFiles(files, activeFolder?.id ?? null)
  }

  const handleFolderDrop = (e: React.DragEvent, targetFolderId: string) => {
    if (!isInternalDrag(e)) return
    e.preventDefault()
    e.stopPropagation()
    setDropFolderId(null)
    const droppedPath = e.dataTransfer.getData(INTERNAL_FILE_MIME)
    if (droppedPath) {
      onUpdateRecentMeta(droppedPath, { folderId: targetFolderId })
      return
    }
    const droppedNbId = e.dataTransfer.getData(INTERNAL_NOTEBOOK_MIME)
    if (droppedNbId) {
      onUpdateNotebookMeta(droppedNbId, { folderId: targetFolderId })
    }
  }

  const creatorParentName = creatorParentId ? folderById.get(creatorParentId)?.name : null
  const totalDocs = visibleNotebooks.length + visibleFiles.length

  const visibleDocKeys = useMemo(
    () => [
      ...visibleNotebooks.map((nb) => `nb:${nb.id}`),
      ...visibleFiles.map((f) => `pdf:${f.filePath}`)
    ],
    [visibleNotebooks, visibleFiles]
  )

  // Prune selection if items were removed externally
  useEffect(() => {
    const validSet = new Set<string>([
      ...notebooks.map((nb) => `nb:${nb.id}`),
      ...recentFiles.map((f) => `pdf:${f.filePath}`)
    ])
    setSelectedKeys((prev) => {
      let changed = false
      const next = new Set<string>()
      for (const k of prev) {
        if (validSet.has(k)) next.add(k)
        else changed = true
      }
      return changed ? next : prev
    })
  }, [notebooks, recentFiles])

  // Escape exits selection mode when not typing in an input
  useEffect(() => {
    if (!selectionMode) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return
      e.preventDefault()
      setSelectionMode(false)
      setSelectedKeys(new Set())
      lastClickedKeyRef.current = null
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectionMode])

  const exitSelectionMode = () => {
    setSelectionMode(false)
    setSelectedKeys(new Set())
    lastClickedKeyRef.current = null
  }

  const toggleSelectKey = (key: string, shiftKey = false) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev)
      if (shiftKey && lastClickedKeyRef.current) {
        const startIdx = visibleDocKeys.indexOf(lastClickedKeyRef.current)
        const endIdx = visibleDocKeys.indexOf(key)
        if (startIdx >= 0 && endIdx >= 0) {
          const lo = Math.min(startIdx, endIdx)
          const hi = Math.max(startIdx, endIdx)
          for (let i = lo; i <= hi; i += 1) {
            next.add(visibleDocKeys[i])
          }
          return next
        }
      }
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
    lastClickedKeyRef.current = key
  }

  const selectedPdfPaths = useMemo(
    () =>
      Array.from(selectedKeys)
        .filter((k) => k.startsWith('pdf:'))
        .map((k) => k.slice(4)),
    [selectedKeys]
  )

  const selectedNotebookIds = useMemo(
    () =>
      Array.from(selectedKeys)
        .filter((k) => k.startsWith('nb:'))
        .map((k) => k.slice(3)),
    [selectedKeys]
  )

  const selectedCount = selectedPdfPaths.length + selectedNotebookIds.length
  const allVisibleSelected =
    visibleDocKeys.length > 0 && visibleDocKeys.every((k) => selectedKeys.has(k))
  const someVisibleSelected =
    !allVisibleSelected && visibleDocKeys.some((k) => selectedKeys.has(k))

  const handleToggleAllVisible = () => {
    setSelectedKeys((prev) => {
      const next = new Set(prev)
      if (allVisibleSelected) {
        for (const k of visibleDocKeys) next.delete(k)
      } else {
        for (const k of visibleDocKeys) next.add(k)
      }
      return next
    })
  }

  const isCompletelyEmpty =
    libraryNav === 'all' &&
    typeFilter === 'all' &&
    !query.trim() &&
    recentFiles.length === 0 &&
    notebooks.length === 0 &&
    folders.length === 0

  return (
    <div
      className="arc-library-view"
      onClick={() => setShowNewMenu(false)}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          setDragging(true)
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false)
      }}
      onDrop={handleShellDrop}
    >
      {/* Slim Linear Top Bar (Window Drag Strip + Adapted Window Controls) */}
      <header className="arc-lib-topbar">
        <div className="arc-lib-crumb-bar">
          <span className="arc-space-kicker">SPACE</span>
          <ChevronRight size={12} className="arc-crumb-sep" />
          <button
            className={`arc-crumb-link ${!activeFolder && libraryNav === 'all' ? 'current' : ''}`}
            onClick={() => setLibraryNav('all')}
          >
            全部檔案
          </button>
          {libraryNav === 'starred' && (
            <>
              <ChevronRight size={12} className="arc-crumb-sep" />
              <span className="arc-crumb-link current">已標記</span>
            </>
          )}
          {breadcrumbs.map((crumb, idx) => (
            <React.Fragment key={crumb.id}>
              <ChevronRight size={12} className="arc-crumb-sep" />
              <button
                className={`arc-crumb-link ${idx === breadcrumbs.length - 1 ? 'current' : ''}`}
                onClick={() => setLibraryNav(crumb.id)}
              >
                {crumb.name}
              </button>
            </React.Fragment>
          ))}
        </div>
        <WindowControls platform={vaultInfo?.platform} />
      </header>

      {/* Main Scrollable Linear Stage */}
      <main className="arc-lib-body">
        <div className="arc-lib-head-row">
          <div className="arc-lib-title-block">
            {activeFolder && editingItem?.kind === 'folder' && editingItem.id === `head:${activeFolder.id}` ? (
              <input
                type="text"
                className="arc-lib-head-rename"
                autoFocus
                value={editingItem.value}
                onChange={(e) =>
                  setEditingItem((prev) => (prev ? { ...prev, value: e.target.value } : null))
                }
                onFocus={(e) => e.currentTarget.select()}
                onBlur={() => {
                  const clean = editingItem.value.trim()
                  setEditingItem(null)
                  if (clean && clean !== activeFolder.name) {
                    onRenameFolder(activeFolder.id, clean)
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    const clean = editingItem.value.trim()
                    setEditingItem(null)
                    if (clean && clean !== activeFolder.name) {
                      onRenameFolder(activeFolder.id, clean)
                    }
                  } else if (e.key === 'Escape') {
                    e.preventDefault()
                    setEditingItem(null)
                  }
                }}
              />
            ) : (
              <div className="arc-lib-h1-wrap">
                <h1
                  title={activeFolder ? '雙擊重新命名資料夾' : undefined}
                  onDoubleClick={() => {
                    if (activeFolder) {
                      startInlineRename('folder', `head:${activeFolder.id}`, activeFolder.name)
                    }
                  }}
                >
                  {libraryNav === 'all'
                    ? '所有文件與筆記'
                    : libraryNav === 'starred'
                      ? '已標記項目'
                      : activeFolder?.name ?? '空間資料夾'}
                </h1>
                {activeFolder && (
                  <button
                    type="button"
                    className="arc-title-edit-btn"
                    title="重新命名資料夾"
                    onClick={() =>
                      startInlineRename('folder', `head:${activeFolder.id}`, activeFolder.name)
                    }
                  >
                    <Pencil size={12.5} strokeWidth={1.8} />
                  </button>
                )}
              </div>
            )}
            <span className="arc-lib-count mono">
              {totalDocs} 份文件{visibleChildFolders.length > 0 ? ` · ${visibleChildFolders.length} 資料夾` : ''}
            </span>
          </div>

          <div className="arc-lib-controls">
            <div ref={filterSegRef} className="gn-filter-seg has-glide">
              <span
                className={`knote-seg-glide is-ink ${filterPill.visible ? 'visible' : ''}`}
                aria-hidden="true"
                style={{
                  width: `${filterPill.w}px`,
                  height: `${filterPill.h}px`,
                  transform: `translate3d(${filterPill.x}px, ${filterPill.y}px, 0)`
                }}
              />
              <button
                className={typeFilter === 'all' ? 'active' : ''}
                onClick={() => setTypeFilter('all')}
              >
                全部
              </button>
              <button
                className={typeFilter === 'pdf' ? 'active' : ''}
                onClick={() => setTypeFilter('pdf')}
              >
                PDF
              </button>
              <button
                className={typeFilter === 'notebook' ? 'active' : ''}
                onClick={() => setTypeFilter('notebook')}
              >
                筆記
              </button>
            </div>

            <div ref={viewSegRef} className="arc-view-seg has-glide" title="切換清單或卡片檢視">
              <span
                className={`knote-seg-glide is-surface ${viewPill.visible ? 'visible' : ''}`}
                aria-hidden="true"
                style={{
                  width: `${viewPill.w}px`,
                  height: `${viewPill.h}px`,
                  transform: `translate3d(${viewPill.x}px, ${viewPill.y}px, 0)`
                }}
              />
              <button
                className={viewMode === 'list' ? 'active' : ''}
                aria-label="清單檢視"
                onClick={() => setViewMode('list')}
              >
                <ListIcon size={13} />
              </button>
              <button
                className={viewMode === 'grid' ? 'active' : ''}
                aria-label="格狀檢視"
                onClick={() => setViewMode('grid')}
              >
                <LayoutGrid size={13} />
              </button>
            </div>

            <button
              type="button"
              className={`arc-batch-toggle-btn ${selectionMode ? 'active' : ''}`}
              title="批量選取檔案以匯出、移動或刪除（亦可按住 Ctrl 點擊項目）"
              onClick={() => {
                if (selectionMode) {
                  exitSelectionMode()
                } else {
                  setSelectionMode(true)
                }
              }}
            >
              <CheckSquare size={13} strokeWidth={1.9} />
              <span>{selectionMode ? '完成' : '多選'}</span>
            </button>

            <div className="gn-search-pill arc-search-pill">
              <Search size={13.5} />
              <input
                type="text"
                placeholder="篩選…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>

            <div className="bento-add-wrap" onClick={(e) => e.stopPropagation()}>
              <button
                className={`bento-add-btn ${showNewMenu ? 'is-open' : ''}`}
                onClick={() => setShowNewMenu((v) => !v)}
              >
                <Plus size={14} strokeWidth={2.2} className="bento-add-plus" />
                <span>新增</span>
              </button>

              {showNewMenu && (
                <div className="gn-new-menu">
                  <button
                    className="gn-new-menu-item"
                    onClick={() => {
                      setShowNewMenu(false)
                      onOpenDialog(activeFolder?.id ?? null)
                    }}
                  >
                    <FileText size={15} strokeWidth={1.65} className="gn-new-menu-svg" />
                    <span className="gn-new-menu-label">匯入文件</span>
                    <span className="gn-new-menu-kbd">
                      {formatShortcutBinding(shortcuts.importDocs, vaultInfo?.platform)}
                    </span>
                  </button>

                  <button
                    className="gn-new-menu-item"
                    onClick={() => {
                      setShowNewMenu(false)
                      setCreatorParentId(undefined)
                      setNewNotebookTemplate('blank')
                      setNewNotebookTitle(activeFolder ? `${activeFolder.name} 筆記` : '')
                      setCreatingNotebook(true)
                    }}
                  >
                    <FilePlus2 size={15} strokeWidth={1.65} className="gn-new-menu-svg" />
                    <span className="gn-new-menu-label">新增筆記</span>
                    <span className="gn-new-menu-kbd">
                      {formatShortcutBinding(shortcuts.newNotebook, vaultInfo?.platform)}
                    </span>
                  </button>

                  <button
                    className="gn-new-menu-item"
                    onClick={() => {
                      setShowNewMenu(false)
                      setCreatorParentId(undefined)
                      setNewNotebookTemplate('cheatsheet')
                      setNewNotebookTitle(activeFolder ? `${activeFolder.name} 速查表` : '考試速查表')
                      setCreatingNotebook(true)
                    }}
                  >
                    <LayoutGrid size={15} strokeWidth={1.65} className="gn-new-menu-svg" style={{ color: 'var(--gn-blue)' }} />
                    <span className="gn-new-menu-label">新增速查表 (Cheat Sheet)</span>
                  </button>

                  <div className="gn-new-menu-sep" />

                  <button
                    className="gn-new-menu-item"
                    onClick={() => openFolderCreator(activeFolder?.id ?? null)}
                  >
                    <FolderPlus size={15} strokeWidth={1.65} className="gn-new-menu-svg" />
                    <span className="gn-new-menu-label">
                      {activeFolder ? '新增子資料夾' : '新增資料夾'}
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Inline New Folder Creator */}
        {creatorParentId !== undefined && (
          <div className="gn-nb-create-bar" onClick={(e) => e.stopPropagation()}>
            <FolderPlus size={16} style={{ color: newFolderColor }} />
            <input
              type="text"
              autoFocus
              placeholder={
                creatorParentName
                  ? `在「${creatorParentName}」建立子資料夾…`
                  : '輸入新空間資料夾名稱…'
              }
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submitNewFolder()
                if (e.key === 'Escape') setCreatorParentId(undefined)
              }}
            />
            <div className="gn-folder-color-row">
              {FOLDER_COLORS.map((c) => (
                <button
                  key={c}
                  className={`gn-word-dot ${newFolderColor === c ? 'active' : ''}`}
                  style={{ background: c }}
                  onClick={() => setNewFolderColor(c)}
                />
              ))}
            </div>
            <button className="gn-folder-save-btn" onClick={submitNewFolder}>
              建立
            </button>
            <button
              className="gn-folder-cancel-btn"
              onClick={() => setCreatorParentId(undefined)}
            >
              取消
            </button>
          </div>
        )}

        {/* Inline New Notebook Creator */}
        {creatingNotebook && (
          <div className="gn-nb-create-bar" onClick={(e) => e.stopPropagation()}>
            <BookText size={16} style={{ color: 'var(--gn-blue)' }} />
            <div className="knote-tpl-pills">
              <button
                type="button"
                className={newNotebookTemplate === 'blank' ? 'active' : ''}
                onClick={() => setNewNotebookTemplate('blank')}
              >
                空白筆記
              </button>
              <button
                type="button"
                className={newNotebookTemplate === 'cheatsheet' ? 'active' : ''}
                onClick={() => setNewNotebookTemplate('cheatsheet')}
              >
                速查表模板
              </button>
            </div>
            <input
              type="text"
              autoFocus
              placeholder={
                newNotebookTemplate === 'cheatsheet'
                  ? '輸入速查表名稱（預設：考試速查表）'
                  : activeFolder
                    ? `輸入筆記名稱（預設：${activeFolder.name} 筆記）`
                    : '輸入筆記名稱…'
              }
              value={newNotebookTitle}
              onChange={(e) => setNewNotebookTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submitNewNotebook()
                if (e.key === 'Escape') setCreatingNotebook(false)
              }}
            />
            <button className="gn-folder-save-btn" onClick={submitNewNotebook}>
              建立並開啟
            </button>
            <button
              className="gn-folder-cancel-btn"
              onClick={() => setCreatingNotebook(false)}
            >
              取消
            </button>
          </div>
        )}

        {/* Sticky Batch Action Bar */}
        {(selectionMode || selectedCount > 0) && !isCompletelyEmpty && (
          <div className="arc-batch-bar" onClick={(e) => e.stopPropagation()}>
            <div className="arc-batch-bar-left">
              <button
                type="button"
                className="arc-batch-select-all"
                onClick={handleToggleAllVisible}
                disabled={visibleDocKeys.length === 0}
              >
                <span
                  className={`arc-select-check ${
                    allVisibleSelected ? 'checked' : someVisibleSelected ? 'indeterminate' : ''
                  }`}
                >
                  {allVisibleSelected ? (
                    <Check size={11} strokeWidth={2.8} />
                  ) : someVisibleSelected ? (
                    <Minus size={11} strokeWidth={2.8} />
                  ) : null}
                </span>
                <span>{allVisibleSelected ? '取消全選' : '全選'}</span>
              </button>
              <span className="arc-batch-summary">
                {selectedCount > 0 ? (
                  <>
                    已選 <strong>{selectedCount}</strong> 項
                    {selectedPdfPaths.length > 0 && selectedNotebookIds.length > 0 && (
                      <span className="arc-batch-breakdown">
                        （{selectedPdfPaths.length} PDF · {selectedNotebookIds.length} 筆記）
                      </span>
                    )}
                  </>
                ) : (
                  '點選下方檔案以勾選（支援 Shift 連選）'
                )}
              </span>
            </div>

            <div className="arc-batch-bar-right">
              {flatFolderOptions.length > 0 && (
                <select
                  className="arc-batch-move-select"
                  value=""
                  disabled={selectedCount === 0 || batchExporting}
                  title="將已選檔案移至資料夾"
                  onChange={(e) => {
                    const val = e.target.value
                    if (!val) return
                    const targetFolderId = val === '__NONE__' ? null : val
                    onBatchMoveToFolder(selectedPdfPaths, selectedNotebookIds, targetFolderId)
                  }}
                >
                  <option value="" disabled>
                    移至資料夾…
                  </option>
                  <option value="__NONE__">未分類</option>
                  {flatFolderOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.pathLabel}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                className="arc-batch-btn danger"
                disabled={selectedCount === 0 || batchExporting}
                onClick={() =>
                  onBatchDelete(selectedPdfPaths, selectedNotebookIds, () => {
                    exitSelectionMode()
                  })
                }
              >
                <Trash2 size={13} strokeWidth={1.9} />
                <span>刪除</span>
              </button>

              <button
                type="button"
                className="arc-batch-btn primary"
                disabled={selectedCount === 0 || batchExporting}
                onClick={() => onBatchExport(selectedPdfPaths, selectedNotebookIds)}
              >
                <Download size={13} strokeWidth={2} />
                <span>
                  {batchExporting
                    ? '匯出中…'
                    : selectedCount > 0
                      ? `批量匯出 (${selectedCount})`
                      : '批量匯出'}
                </span>
              </button>

              <button
                type="button"
                className="arc-batch-close"
                title="結束多選 (Esc)"
                aria-label="結束多選"
                onClick={exitSelectionMode}
              >
                <X size={13.5} />
              </button>
            </div>
          </div>
        )}

        {/* Brand New Empty State */}
        {isCompletelyEmpty ? (
          <div className="arc-empty-hero">
            <div className="arc-empty-title">把 PDF、Word 或文字檔拖放進來，開始整理筆記</div>
            <div className="arc-empty-sub">
              支援一次批量匯入多份文件；按{' '}
              <kbd>{formatShortcutBinding(shortcuts.commandPalette, vaultInfo?.platform)}</kbd> 隨時快速搜尋與跳轉任何檔案與筆記。
            </div>
            <div className="knote-home-steps" aria-label="三步驟快速上手">
              <div className="knote-home-step">
                <span className="knote-home-step-num">1</span>
                <div>
                  <strong>匯入 PDF / Word</strong>
                  <p>拖放或批量匯入教材與文件，自動安全保存於本機 Vault</p>
                </div>
              </div>
              <div className="knote-home-step">
                <span className="knote-home-step-num">2</span>
                <div>
                  <strong>開啟並排 A4 筆記</strong>
                  <p>點右上角「筆記」，自動建立 Word 規格 A4 或多欄速查表</p>
                </div>
              </div>
              <div className="knote-home-step">
                <span className="knote-home-step-num">3</span>
                <div>
                  <strong>一鍵雙向連結</strong>
                  <p>反白筆記點「連第 N 頁」、投影片右鍵「寫註解」插入 <code>p.N ↗</code> 角標，或摘錄圖表自動回連原頁</p>
                </div>
              </div>
            </div>
            <div className="arc-empty-actions">
              <button className="bento-pill-btn primary" onClick={() => onOpenDialog(null)}>
                <FileText size={13} />
                <span>匯入文件</span>
              </button>
              <button
                className="bento-pill-btn"
                onClick={() => {
                  setCreatorParentId(undefined)
                  setNewNotebookTitle('')
                  setCreatingNotebook(true)
                }}
              >
                <FilePlus2 size={13} />
                <span>新增筆記</span>
              </button>
              <button
                className="bento-pill-btn"
                onClick={() =>
                  window.dispatchEvent(
                    new CustomEvent('knote:open-onboarding', { detail: { step: 0 } })
                  )
                }
              >
                <BookText size={13} />
                <span>查看圖解教學</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Compact Space Folder Chips Strip */}
            {visibleChildFolders.length > 0 && (
              <section className="arc-folder-strip" aria-label="資料夾">
                {visibleChildFolders.map((folder) => {
                  const descIds = getDescendantIds(folder.id)
                  const itemCount =
                    recentFiles.filter((f) => f.folderId && descIds.has(f.folderId)).length +
                    notebooks.filter((n) => n.folderId && descIds.has(n.folderId)).length
                  return (
                    <div
                      key={folder.id}
                      className={`arc-folder-pill ${dropFolderId === folder.id ? 'drop-target' : ''}`}
                      onClick={() => setLibraryNav(folder.id)}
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
                      <Folder size={14} style={{ color: folder.color, flexShrink: 0 }} />
                      {editingItem?.kind === 'folder' && editingItem.id === folder.id ? (
                        <input
                          type="text"
                          className="arc-inline-rename pill"
                          autoFocus
                          value={editingItem.value}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            setEditingItem((prev) =>
                              prev ? { ...prev, value: e.target.value } : null
                            )
                          }
                          onFocus={(e) => e.currentTarget.select()}
                          onBlur={commitInlineRename}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault()
                              commitInlineRename()
                            } else if (e.key === 'Escape') {
                              e.preventDefault()
                              setEditingItem(null)
                            }
                          }}
                        />
                      ) : (
                        <>
                          <span
                            className="arc-folder-pill-name"
                            title={`${folder.name}（雙擊重新命名）`}
                            onDoubleClick={(e) => {
                              e.stopPropagation()
                              startInlineRename('folder', folder.id, folder.name)
                            }}
                          >
                            {folder.name}
                          </span>
                          <span className="arc-folder-pill-cnt mono">{itemCount}</span>
                          <button
                            className="arc-folder-pill-add"
                            title={`重新命名「${folder.name}」`}
                            onClick={(e) => {
                              e.stopPropagation()
                              startInlineRename('folder', folder.id, folder.name)
                            }}
                          >
                            <Pencil size={10.5} />
                          </button>
                          <button
                            className="arc-folder-pill-add"
                            title={`在「${folder.name}」新增子資料夾`}
                            onClick={(e) => {
                              e.stopPropagation()
                              openFolderCreator(folder.id)
                            }}
                          >
                            <Plus size={11} />
                          </button>
                        </>
                      )}
                    </div>
                  )
                })}
              </section>
            )}

            {/* Linear Scannable List View (Default!) */}
            {viewMode === 'list' ? (
              totalDocs > 0 ? (
                <div className="arc-list-table">
                  {visibleNotebooks.map((nb) => {
                    const nbFolder = nb.folderId ? folderById.get(nb.folderId) : undefined
                    const itemKey = `nb:${nb.id}`
                    const isSelected = selectedKeys.has(itemKey)
                    return (
                      <div
                        key={`nb-${nb.id}`}
                        className={`arc-list-row ${isSelected ? 'is-selected' : ''} ${selectionMode ? 'in-select-mode' : ''}`}
                        draggable={!selectionMode}
                        onDragStart={(e) => {
                          if (selectionMode) return
                          e.dataTransfer.setData(INTERNAL_NOTEBOOK_MIME, nb.id)
                          e.dataTransfer.effectAllowed = 'move'
                        }}
                        onClick={(e) => {
                          if (selectionMode || e.ctrlKey || e.metaKey) {
                            e.preventDefault()
                            if (!selectionMode) setSelectionMode(true)
                            toggleSelectKey(itemKey, e.shiftKey)
                            return
                          }
                          onOpenNotebook(nb.id, true)
                        }}
                      >
                        {selectionMode && (
                          <span
                            className={`arc-select-check ${isSelected ? 'checked' : ''}`}
                            aria-hidden="true"
                          >
                            {isSelected && <Check size={11} strokeWidth={2.8} />}
                          </span>
                        )}
                        <span className="arc-row-badge is-note">NOTE</span>
                        {editingItem?.kind === 'notebook' && editingItem.id === nb.id ? (
                          <input
                            type="text"
                            className="arc-inline-rename row"
                            autoFocus
                            value={editingItem.value}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              setEditingItem((prev) =>
                                prev ? { ...prev, value: e.target.value } : null
                              )
                            }
                            onFocus={(e) => e.currentTarget.select()}
                            onBlur={commitInlineRename}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault()
                                commitInlineRename()
                              } else if (e.key === 'Escape') {
                                e.preventDefault()
                                setEditingItem(null)
                              }
                            }}
                          />
                        ) : (
                          <span className="arc-row-title" title={nb.title}>
                            {nb.title}
                          </span>
                        )}
                        {nbFolder && (
                          <span className="arc-row-folder">
                            <span
                              className="bento-folder-dot"
                              style={{ background: nbFolder.color }}
                            />
                            <span>{nbFolder.name}</span>
                          </span>
                        )}
                        <span className="arc-row-meta mono">{nb.linkCount} 處跨檔連結</span>
                        <span className="arc-row-date mono">{formatDate(nb.updatedAt)}</span>
                        {!selectionMode && (
                          <div className={`arc-row-actions ${nb.starred ? 'has-starred' : ''}`}>
                            {flatFolderOptions.length > 0 && (
                              <select
                                className="bento-card-folder-select"
                                value={nb.folderId ?? ''}
                                title="移動至資料夾"
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => {
                                  e.stopPropagation()
                                  onUpdateNotebookMeta(nb.id, {
                                    folderId: e.target.value || null
                                  })
                                }}
                              >
                                <option value="">未分類</option>
                                {flatFolderOptions.map((opt) => (
                                  <option key={opt.id} value={opt.id}>
                                    {opt.pathLabel}
                                  </option>
                                ))}
                              </select>
                            )}
                            {hasOpenPdfTabs && (
                              <button
                                type="button"
                                className="bento-icon-act"
                                title="與目前 PDF 並排開啟"
                                aria-label="與目前 PDF 並排開啟"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  onOpenNotebook(nb.id, false)
                                }}
                              >
                                <PanelRight size={12.5} />
                              </button>
                            )}
                            <button
                              className="bento-icon-act"
                              title="匯出 Word (.docx)"
                              disabled={batchExporting}
                              onClick={(e) => {
                                e.stopPropagation()
                                onBatchExport([], [nb.id])
                              }}
                            >
                              <Download size={12.5} />
                            </button>
                            <button
                              className="bento-icon-act"
                              title="重新命名筆記"
                              onClick={(e) => {
                                e.stopPropagation()
                                startInlineRename('notebook', nb.id, nb.title)
                              }}
                            >
                              <Pencil size={12.5} />
                            </button>
                            <button
                              className={`bento-icon-act ${nb.starred ? 'starred' : ''}`}
                              title={nb.starred ? '取消星號' : '標記星號'}
                              onClick={(e) => {
                                e.stopPropagation()
                                onUpdateNotebookMeta(nb.id, { starred: !nb.starred })
                              }}
                            >
                              <Star size={13} fill={nb.starred ? 'currentColor' : 'none'} />
                            </button>
                            <button
                              className="bento-icon-act danger"
                              title="刪除筆記"
                              onClick={(e) => {
                                e.stopPropagation()
                                onDeleteNotebook(nb.id)
                              }}
                            >
                              <X size={13} />
                            </button>
                          </div>
                        )}
                      </div>
                    )
                  })}

                  {visibleFiles.map((item) => {
                    const displayTitle = item.fileName.replace(/\.pdf$/i, '')
                    const itemFolder = item.folderId ? folderById.get(item.folderId) : undefined
                    const itemKey = `pdf:${item.filePath}`
                    const isSelected = selectedKeys.has(itemKey)
                    return (
                      <div
                        key={item.filePath}
                        className={`arc-list-row ${isSelected ? 'is-selected' : ''} ${selectionMode ? 'in-select-mode' : ''}`}
                        draggable={!selectionMode}
                        onDragStart={(e) => {
                          if (selectionMode) return
                          e.dataTransfer.setData(INTERNAL_FILE_MIME, item.filePath)
                          e.dataTransfer.effectAllowed = 'move'
                        }}
                        onClick={(e) => {
                          if (selectionMode || e.ctrlKey || e.metaKey) {
                            e.preventDefault()
                            if (!selectionMode) setSelectionMode(true)
                            toggleSelectKey(itemKey, e.shiftKey)
                            return
                          }
                          onOpenRecent(item.filePath)
                        }}
                      >
                        {selectionMode && (
                          <span
                            className={`arc-select-check ${isSelected ? 'checked' : ''}`}
                            aria-hidden="true"
                          >
                            {isSelected && <Check size={11} strokeWidth={2.8} />}
                          </span>
                        )}
                        <span className="arc-row-badge">PDF</span>
                        {editingItem?.kind === 'pdf' && editingItem.id === item.filePath ? (
                          <input
                            type="text"
                            className="arc-inline-rename row"
                            autoFocus
                            value={editingItem.value}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              setEditingItem((prev) =>
                                prev ? { ...prev, value: e.target.value } : null
                              )
                            }
                            onFocus={(e) => e.currentTarget.select()}
                            onBlur={commitInlineRename}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault()
                                commitInlineRename()
                              } else if (e.key === 'Escape') {
                                e.preventDefault()
                                setEditingItem(null)
                              }
                            }}
                          />
                        ) : (
                          <span className="arc-row-title" title={item.filePath}>
                            {displayTitle}
                          </span>
                        )}
                        {itemFolder && (
                          <span className="arc-row-folder">
                            <span
                              className="bento-folder-dot"
                              style={{ background: itemFolder.color }}
                            />
                            <span>{itemFolder.name}</span>
                          </span>
                        )}
                        <span className="arc-row-meta mono">
                          {item.highlightCount} 高亮 · {item.noteCount} 標記
                        </span>
                        <span className="arc-row-date mono">{formatDate(item.lastOpenedAt)}</span>
                        {!selectionMode && (
                          <div className={`arc-row-actions ${item.starred ? 'has-starred' : ''}`}>
                            {flatFolderOptions.length > 0 && (
                              <select
                                className="bento-card-folder-select"
                                value={item.folderId ?? ''}
                                title="移動至資料夾"
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => {
                                  e.stopPropagation()
                                  onUpdateRecentMeta(item.filePath, {
                                    folderId: e.target.value || null
                                  })
                                }}
                              >
                                <option value="">未分類</option>
                                {flatFolderOptions.map((opt) => (
                                  <option key={opt.id} value={opt.id}>
                                    {opt.pathLabel}
                                  </option>
                                ))}
                              </select>
                            )}
                            <button
                              className="bento-icon-act"
                              title="匯出已批註 PDF"
                              disabled={batchExporting}
                              onClick={(e) => {
                                e.stopPropagation()
                                onBatchExport([item.filePath], [])
                              }}
                            >
                              <Download size={12.5} />
                            </button>
                            <button
                              className="bento-icon-act"
                              title="重新命名檔案"
                              onClick={(e) => {
                                e.stopPropagation()
                                startInlineRename('pdf', item.filePath, displayTitle)
                              }}
                            >
                              <Pencil size={12.5} />
                            </button>
                            <button
                              className={`bento-icon-act ${item.starred ? 'starred' : ''}`}
                              title={item.starred ? '取消星號' : '標記星號'}
                              onClick={(e) => {
                                e.stopPropagation()
                                onUpdateRecentMeta(item.filePath, { starred: !item.starred })
                              }}
                            >
                              <Star size={13} fill={item.starred ? 'currentColor' : 'none'} />
                            </button>
                            <button
                              className="bento-icon-act danger"
                              title="從檔案庫移除"
                              onClick={(e) => {
                                e.stopPropagation()
                                onRemoveRecent(item.filePath)
                              }}
                            >
                              <X size={13} />
                            </button>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              ) : (
                <div className="arc-empty-hero compact">
                  <div className="arc-empty-title">
                    {query.trim()
                      ? `找不到符合「${query.trim()}」的項目`
                      : activeFolder
                        ? `「${activeFolder.name}」目前尚無文件`
                        : '此分類目前沒有文件'}
                  </div>
                  <div className="arc-empty-sub">拖放 PDF 至視窗，或點擊右上角「+ 新增」。</div>
                </div>
              )
            ) : (
              /* Tactile Document Folio Card Grid View */
              <div className="bento-file-grid">
                {visibleNotebooks.map((nb) => {
                  const nbFolder = nb.folderId ? folderById.get(nb.folderId) : undefined
                  const spineColor = nbFolder?.color ?? 'var(--gn-blue)'
                  const itemKey = `nb:${nb.id}`
                  const isSelected = selectedKeys.has(itemKey)
                  return (
                    <div
                      key={`g-nb-${nb.id}`}
                      className={`bento-card is-note-card ${isSelected ? 'is-selected' : ''}`}
                      draggable={!selectionMode}
                      onDragStart={(e) => {
                        if (selectionMode) return
                        e.dataTransfer.setData(INTERNAL_NOTEBOOK_MIME, nb.id)
                        e.dataTransfer.effectAllowed = 'move'
                      }}
                      onClick={(e) => {
                        if (selectionMode || e.ctrlKey || e.metaKey) {
                          e.preventDefault()
                          if (!selectionMode) setSelectionMode(true)
                          toggleSelectKey(itemKey, e.shiftKey)
                          return
                        }
                        onOpenNotebook(nb.id, true)
                      }}
                    >
                      <div className="bento-card-cover">
                        <div className="bento-cover-bar">
                          <div className="bento-cover-left">
                            {selectionMode && (
                              <span
                                className={`arc-select-check ${isSelected ? 'checked' : ''}`}
                                aria-hidden="true"
                              >
                                {isSelected && <Check size={11} strokeWidth={2.8} />}
                              </span>
                            )}
                            <span className="bento-type-tag is-note">NOTE</span>
                          </div>
                          {!selectionMode && (
                            <div className={`bento-card-actions ${nb.starred ? 'has-starred' : ''}`}>
                              {hasOpenPdfTabs && (
                                <button
                                  type="button"
                                  className="bento-icon-act"
                                  title="與目前 PDF 並排開啟"
                                  aria-label="與目前 PDF 並排開啟"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    onOpenNotebook(nb.id, false)
                                  }}
                                >
                                  <PanelRight size={12} />
                                </button>
                              )}
                              <button
                                className="bento-icon-act"
                                title="匯出 Word (.docx)"
                                disabled={batchExporting}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  onBatchExport([], [nb.id])
                                }}
                              >
                                <Download size={12} />
                              </button>
                              <button
                                className="bento-icon-act"
                                title="重新命名筆記"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  startInlineRename('notebook', nb.id, nb.title)
                                }}
                              >
                                <Pencil size={12} />
                              </button>
                              <button
                                className={`bento-icon-act ${nb.starred ? 'starred' : ''}`}
                                title={nb.starred ? '取消星號' : '標記星號'}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  onUpdateNotebookMeta(nb.id, { starred: !nb.starred })
                                }}
                              >
                                <Star size={12.5} fill={nb.starred ? 'currentColor' : 'none'} />
                              </button>
                              <button
                                className="bento-icon-act danger"
                                title="刪除筆記"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  onDeleteNotebook(nb.id)
                                }}
                              >
                                <X size={12.5} />
                              </button>
                            </div>
                          )}
                        </div>

                        <NotebookCoverThumb
                          notebookId={nb.id}
                          title={nb.title}
                          updatedAt={nb.updatedAt}
                          spineColor={spineColor}
                        />
                      </div>

                      <div className="bento-card-info">
                        {editingItem?.kind === 'notebook' && editingItem.id === nb.id ? (
                          <input
                            type="text"
                            className="arc-inline-rename card"
                            autoFocus
                            value={editingItem.value}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              setEditingItem((prev) =>
                                prev ? { ...prev, value: e.target.value } : null
                              )
                            }
                            onFocus={(e) => e.currentTarget.select()}
                            onBlur={commitInlineRename}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault()
                                commitInlineRename()
                              } else if (e.key === 'Escape') {
                                e.preventDefault()
                                setEditingItem(null)
                              }
                            }}
                          />
                        ) : (
                          <div className="bento-card-title" title={nb.title}>
                            {nb.title}
                          </div>
                        )}
                        <div className="bento-card-sub">
                          {nbFolder ? (
                            <span className="bento-folder-chip">
                              <span
                                className="bento-folder-dot"
                                style={{ background: nbFolder.color }}
                              />
                              <span>{nbFolder.name}</span>
                            </span>
                          ) : (
                            <span className="bento-sub-stat">{nb.linkCount} 處跨檔連結</span>
                          )}
                          <span className="bento-card-date">{formatDate(nb.updatedAt)}</span>
                        </div>
                      </div>
                    </div>
                  )
                })}

                {visibleFiles.map((item) => {
                  const displayTitle = item.fileName.replace(/\.pdf$/i, '')
                  const itemFolder = item.folderId ? folderById.get(item.folderId) : undefined
                  const bandColor = itemFolder?.color ?? '#334155'
                  const itemKey = `pdf:${item.filePath}`
                  const isSelected = selectedKeys.has(itemKey)
                  return (
                    <div
                      key={`g-pdf-${item.filePath}`}
                      className={`bento-card is-pdf-card ${isSelected ? 'is-selected' : ''}`}
                      draggable={!selectionMode}
                      onDragStart={(e) => {
                        if (selectionMode) return
                        e.dataTransfer.setData(INTERNAL_FILE_MIME, item.filePath)
                        e.dataTransfer.effectAllowed = 'move'
                      }}
                      onClick={(e) => {
                        if (selectionMode || e.ctrlKey || e.metaKey) {
                          e.preventDefault()
                          if (!selectionMode) setSelectionMode(true)
                          toggleSelectKey(itemKey, e.shiftKey)
                          return
                        }
                        onOpenRecent(item.filePath)
                      }}
                    >
                      <div className="bento-card-cover">
                        <div className="bento-cover-bar">
                          <div className="bento-cover-left">
                            {selectionMode && (
                              <span
                                className={`arc-select-check ${isSelected ? 'checked' : ''}`}
                                aria-hidden="true"
                              >
                                {isSelected && <Check size={11} strokeWidth={2.8} />}
                              </span>
                            )}
                            <span className="bento-type-tag">PDF</span>
                          </div>
                          {!selectionMode && (
                            <div className={`bento-card-actions ${item.starred ? 'has-starred' : ''}`}>
                              <button
                                className="bento-icon-act"
                                title="匯出已批註 PDF"
                                disabled={batchExporting}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  onBatchExport([item.filePath], [])
                                }}
                              >
                                <Download size={12} />
                              </button>
                              <button
                                className="bento-icon-act"
                                title="重新命名檔案"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  startInlineRename('pdf', item.filePath, displayTitle)
                                }}
                              >
                                <Pencil size={12} />
                              </button>
                              <button
                                className={`bento-icon-act ${item.starred ? 'starred' : ''}`}
                                title={item.starred ? '取消星號' : '標記星號'}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  onUpdateRecentMeta(item.filePath, { starred: !item.starred })
                                }}
                              >
                                <Star size={12.5} fill={item.starred ? 'currentColor' : 'none'} />
                              </button>
                              <button
                                className="bento-icon-act danger"
                                title="從檔案庫移除"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  onRemoveRecent(item.filePath)
                                }}
                              >
                                <X size={12.5} />
                              </button>
                            </div>
                          )}
                        </div>

                        <PdfCoverThumb
                          docHash={item.docHash}
                          filePath={item.filePath}
                          bandColor={bandColor}
                        />
                      </div>

                      <div className="bento-card-info">
                        {editingItem?.kind === 'pdf' && editingItem.id === item.filePath ? (
                          <input
                            type="text"
                            className="arc-inline-rename card"
                            autoFocus
                            value={editingItem.value}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              setEditingItem((prev) =>
                                prev ? { ...prev, value: e.target.value } : null
                              )
                            }
                            onFocus={(e) => e.currentTarget.select()}
                            onBlur={commitInlineRename}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault()
                                commitInlineRename()
                              } else if (e.key === 'Escape') {
                                e.preventDefault()
                                setEditingItem(null)
                              }
                            }}
                          />
                        ) : (
                          <div className="bento-card-title" title={displayTitle}>
                            {displayTitle}
                          </div>
                        )}
                        <div className="bento-card-sub">
                          {itemFolder ? (
                            <span className="bento-folder-chip">
                              <span
                                className="bento-folder-dot"
                                style={{ background: itemFolder.color }}
                              />
                              <span>{itemFolder.name}</span>
                            </span>
                          ) : (
                            <span className="bento-sub-stat">
                              {item.highlightCount} 高亮 · {item.noteCount} 標記
                            </span>
                          )}
                          <span className="bento-card-date">{formatDate(item.lastOpenedAt)}</span>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </>
        )}
      </main>

      {dragging && (
        <div className="drag-overlay">
          <div className="drag-overlay-box">
            {activeFolder
              ? `放開以批量匯入文件至「${activeFolder.name}」`
              : '放開以批量匯入文件（PDF / Word / Markdown / TXT）'}
          </div>
        </div>
      )}
    </div>
  )
}
