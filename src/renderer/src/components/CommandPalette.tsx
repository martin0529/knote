import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  BookText,
  Database,
  Download,
  FilePlus2,
  FileText,
  Folder,
  FolderPlus,
  Layers,
  Moon,
  PanelLeft,
  PanelRight,
  RefreshCw,
  Search,
  Settings,
  Sun,
  X
} from 'lucide-react'
import type { CourseFolder, NotebookSummary, RecentFileEntry } from '@shared/types'
import { useNoteStore } from '../store/useNoteStore'
import { formatShortcutBinding } from '../utils/shortcuts'
import { runThemeTransition } from '../utils/themeTransition'

interface CommandItem {
  id: string
  group: string
  label: string
  hint?: string
  shortcut?: string
  icon: React.ReactNode
  secondaryAction?: {
    title: string
    icon: React.ReactNode
    run: () => void
  }
  run: () => void
}

interface CommandPaletteProps {
  recentFiles: RecentFileEntry[]
  folders: CourseFolder[]
  notebooks: NotebookSummary[]
  platform?: 'win32' | 'darwin' | 'linux'
  onOpenDialog: () => void
  onOpenRecent: (filePath: string) => void
  onOpenNotebook: (id: string, standalone?: boolean) => void
  onRequestCreateNotebook: () => void
  onRequestCreateFolder: () => void
  onExportPdf: () => void
  onOpenSettings: (tab?: 'general' | 'shortcuts' | 'vault' | 'update') => void
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  recentFiles,
  folders,
  notebooks,
  platform,
  onOpenDialog,
  onOpenRecent,
  onOpenNotebook,
  onRequestCreateNotebook,
  onRequestCreateFolder,
  onExportPdf,
  onOpenSettings
}) => {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    tabs,
    isLoaded,
    viewingLibrary,
    standaloneNotebookOpen,
    theme,
    shortcuts,
    switchTab,
    showLibrary,
    setLibraryNav,
    toggleGlobalNote,
    toggleArcRail,
    toggleTheme
  } = useNoteStore()

  const [query, setQuery] = useState('')
  const [selectedIdx, setSelectedIdx] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const close = () => {
    setCommandPaletteOpen(false)
    setQuery('')
    setSelectedIdx(0)
  }

  useEffect(() => {
    if (!commandPaletteOpen) return
    setQuery('')
    setSelectedIdx(0)
    requestAnimationFrame(() => inputRef.current?.focus())

    const onWinKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        close()
      }
    }
    window.addEventListener('keydown', onWinKey, true)
    return () => window.removeEventListener('keydown', onWinKey, true)
  }, [commandPaletteOpen])

  const allItems = useMemo<CommandItem[]>(() => {
    const items: CommandItem[] = []
    const inWorkspace = isLoaded && !viewingLibrary && !standaloneNotebookOpen

    // Quick Commands
    items.push({
      id: 'cmd-open-pdf',
      group: '快速動作',
      label: '匯入文件（PDF / Word / Markdown / TXT）',
      shortcut: formatShortcutBinding(shortcuts.importDocs, platform),
      icon: <FileText size={14} />,
      run: () => {
        close()
        onOpenDialog()
      }
    })
    items.push({
      id: 'cmd-new-note',
      group: '快速動作',
      label: '新增跨文件筆記本',
      shortcut: formatShortcutBinding(shortcuts.newNotebook, platform),
      icon: <FilePlus2 size={14} />,
      run: () => {
        close()
        showLibrary()
        onRequestCreateNotebook()
      }
    })
    items.push({
      id: 'cmd-new-folder',
      group: '快速動作',
      label: '新增空間資料夾',
      icon: <FolderPlus size={14} />,
      run: () => {
        close()
        showLibrary()
        onRequestCreateFolder()
      }
    })
    if (inWorkspace) {
      items.push({
        id: 'cmd-toggle-note',
        group: '快速動作',
        label: '切換右側並排筆記',
        shortcut: formatShortcutBinding(shortcuts.toggleGlobalNote, platform),
        icon: <PanelRight size={14} />,
        run: () => {
          close()
          toggleGlobalNote()
        }
      })
      items.push({
        id: 'cmd-export-pdf',
        group: '快速動作',
        label: '匯出目前標註後的 PDF',
        shortcut: formatShortcutBinding(shortcuts.exportPdf, platform),
        icon: <Download size={14} />,
        run: () => {
          close()
          onExportPdf()
        }
      })
    }
    items.push({
      id: 'cmd-toggle-rail',
      group: '快速動作',
      label: '折疊或展開左側空間欄',
      shortcut: formatShortcutBinding(shortcuts.toggleSidebar, platform),
      icon: <PanelLeft size={14} />,
      run: () => {
        close()
        toggleArcRail()
      }
    })
    items.push({
      id: 'cmd-theme',
      group: '快速動作',
      label: theme === 'light' ? '切換為深色模式' : '切換為淺色模式',
      icon: theme === 'light' ? <Moon size={14} /> : <Sun size={14} />,
      run: () => {
        close()
        runThemeTransition(toggleTheme)
      }
    })
    items.push({
      id: 'cmd-library',
      group: '快速動作',
      label: '前往全部檔案庫',
      icon: <Layers size={14} />,
      run: () => {
        close()
        setLibraryNav('all')
        showLibrary()
      }
    })
    items.push({
      id: 'cmd-settings',
      group: '快速動作',
      label: '開啟偏好設定與快捷鍵',
      shortcut: formatShortcutBinding(shortcuts.openSettings, platform),
      icon: <Settings size={14} />,
      run: () => {
        close()
        onOpenSettings('general')
      }
    })
    items.push({
      id: 'cmd-vault',
      group: '快速動作',
      label: '管理本機資料庫 (Vault) 與同步資料夾',
      icon: <Database size={14} />,
      run: () => {
        close()
        onOpenSettings('vault')
      }
    })
    items.push({
      id: 'cmd-update',
      group: '快速動作',
      label: '檢查 Knote 軟體更新',
      icon: <RefreshCw size={14} />,
      run: () => {
        close()
        onOpenSettings('update')
      }
    })

    // Open PDF Tabs
    for (const tab of tabs) {
      items.push({
        id: `tab-${tab.id}`,
        group: '開啟中的分頁',
        label: tab.fileName.replace(/\.pdf$/i, ''),
        hint: `P.${tab.currentPage}`,
        icon: <FileText size={14} style={{ color: 'var(--gn-blue)' }} />,
        run: () => {
          close()
          switchTab(tab.id)
        }
      })
    }

    // Notebooks
    for (const nb of notebooks) {
      items.push({
        id: `nb-${nb.id}`,
        group: '筆記本',
        label: nb.title,
        hint: `${nb.linkCount} 連結`,
        icon: <BookText size={14} style={{ color: 'var(--gn-blue)' }} />,
        secondaryAction:
          tabs.length > 0
            ? {
                title: `在右側並排開啟「${nb.title}」`,
                icon: <PanelRight size={12.5} />,
                run: () => {
                  close()
                  onOpenNotebook(nb.id, false)
                }
              }
            : undefined,
        run: () => {
          close()
          onOpenNotebook(nb.id, true)
        }
      })
    }

    // Recent PDFs
    const openPaths = new Set(tabs.map((t) => t.filePath.toLowerCase()))
    for (const f of recentFiles) {
      if (openPaths.has(f.filePath.toLowerCase())) continue
      items.push({
        id: `pdf-${f.filePath}`,
        group: 'PDF 文件',
        label: f.fileName.replace(/\.pdf$/i, ''),
        hint: `${f.highlightCount} 高亮`,
        icon: <FileText size={14} />,
        run: () => {
          close()
          onOpenRecent(f.filePath)
        }
      })
    }

    // Folders
    for (const fld of folders) {
      items.push({
        id: `fld-${fld.id}`,
        group: '空間資料夾',
        label: fld.name,
        icon: <Folder size={14} style={{ color: fld.color }} />,
        run: () => {
          close()
          setLibraryNav(fld.id)
          showLibrary()
        }
      })
    }

    return items
  }, [
    isLoaded,
    viewingLibrary,
    standaloneNotebookOpen,
    theme,
    tabs,
    notebooks,
    recentFiles,
    folders,
    platform,
    shortcuts
  ])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return allItems.slice(0, 24)
    return allItems.filter(
      (it) =>
        it.label.toLowerCase().includes(q) ||
        it.group.toLowerCase().includes(q) ||
        (it.hint && it.hint.toLowerCase().includes(q))
    )
  }, [allItems, query])

  useEffect(() => {
    if (selectedIdx >= filtered.length) {
      setSelectedIdx(Math.max(0, filtered.length - 1))
    }
  }, [filtered.length, selectedIdx])

  if (!commandPaletteOpen) return null

  return (
    <div className="arc-cmdk-backdrop" onClick={close}>
      <div className="arc-cmdk-modal" onClick={(e) => e.stopPropagation()}>
        <div className="arc-cmdk-input-row">
          <Search size={15} strokeWidth={1.8} className="arc-cmdk-ico" />
          <input
            ref={inputRef}
            type="text"
            className="arc-cmdk-input"
            placeholder="輸入指令、切換 PDF、開啟筆記本或資料夾…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setSelectedIdx(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                close()
              } else if (e.key === 'ArrowDown') {
                e.preventDefault()
                setSelectedIdx((i) => Math.min(filtered.length - 1, i + 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setSelectedIdx((i) => Math.max(0, i - 1))
              } else if (e.key === 'Enter' && filtered[selectedIdx]) {
                e.preventDefault()
                filtered[selectedIdx].run()
              }
            }}
          />
          <button
            type="button"
            className="arc-cmdk-close"
            title="關閉 (Esc)"
            aria-label="關閉指令面板"
            onClick={close}
          >
            <X size={14} strokeWidth={2} />
          </button>
        </div>

        <div className="arc-cmdk-results">
          {filtered.length === 0 ? (
            <div className="arc-cmdk-empty">找不到符合「{query}」的檔案或指令</div>
          ) : (
            filtered.map((item, idx) => {
              const prevGroup = idx > 0 ? filtered[idx - 1].group : null
              const showHeader = item.group !== prevGroup
              return (
                <React.Fragment key={item.id}>
                  {showHeader && <div className="arc-cmdk-group">{item.group}</div>}
                  <div
                    role="button"
                    tabIndex={0}
                    className={`arc-cmdk-row ${idx === selectedIdx ? 'selected' : ''}`}
                    onMouseEnter={() => setSelectedIdx(idx)}
                    onClick={item.run}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        item.run()
                      }
                    }}
                  >
                    <span className="arc-cmdk-row-ico">{item.icon}</span>
                    <span className="arc-cmdk-row-label">{item.label}</span>
                    {item.hint && <span className="arc-cmdk-row-hint">{item.hint}</span>}
                    {item.secondaryAction && (
                      <button
                        type="button"
                        className="cmdk-split-btn"
                        title={item.secondaryAction.title}
                        aria-label={item.secondaryAction.title}
                        onClick={(e) => {
                          e.stopPropagation()
                          item.secondaryAction?.run()
                        }}
                      >
                        {item.secondaryAction.icon}
                      </button>
                    )}
                    {item.shortcut && <kbd className="arc-cmdk-kbd">{item.shortcut}</kbd>}
                  </div>
                </React.Fragment>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}
