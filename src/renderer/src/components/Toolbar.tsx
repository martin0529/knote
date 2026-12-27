import React, { useEffect, useState } from 'react'
import {
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  HelpCircle,
  LayoutGrid,
  Moon,
  PanelRight,
  Pencil,
  Redo2,
  Search,
  Sidebar,
  SlidersHorizontal,
  Sun,
  Undo2
} from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { useNoteStore, type AccentTheme } from '../store/useNoteStore'
import { formatShortcut } from '../utils/platform'
import { formatShortcutBinding } from '../utils/shortcuts'
import { runThemeTransition } from '../utils/themeTransition'
import { WindowControls } from './WindowControls'

interface ToolbarProps {
  folderName?: string | null
  platform?: 'win32' | 'darwin' | 'linux'
  onExportPdf: () => void
  onRenamePdf?: (newName: string) => void
  onOpenShortcutSettings?: () => void
  onOpenOnboarding?: () => void
  exporting: boolean
}

const ACCENT_DOTS: { id: AccentTheme; label: string; hex: string }[] = [
  { id: 'indigo', label: '群青靛藍', hex: '#4F5BD5' },
  { id: 'terracotta', label: '瑞士朱紅', hex: '#C84B31' },
  { id: 'sage', label: '松煙綠', hex: '#1F7A5C' },
  { id: 'graphite', label: '純粹石墨', hex: '#13161E' }
]

export const Toolbar: React.FC<ToolbarProps> = ({
  folderName,
  platform,
  onExportPdf,
  onRenamePdf,
  onOpenShortcutSettings,
  onOpenOnboarding,
  exporting
}) => {
  const {
    fileName,
    marginEnabled,
    globalNoteOpen,
    showLinkHighlights,
    leftSidebarOpen,
    sidebarOpen,
    searchOpen,
    theme,
    accentTheme,
    shortcuts,
    past,
    future,
    showLibrary,
    toggleMargin,
    toggleGlobalNote,
    toggleLinkHighlights,
    toggleLeftSidebar,
    toggleSidebar,
    setSearchOpen,
    setCommandPaletteOpen,
    toggleTheme,
    setAccentTheme,
    undo,
    redo
  } = useNoteStore(
    useShallow((s) => ({
      fileName: s.fileName,
      marginEnabled: s.marginEnabled,
      globalNoteOpen: s.globalNoteOpen,
      showLinkHighlights: s.showLinkHighlights,
      leftSidebarOpen: s.leftSidebarOpen,
      sidebarOpen: s.sidebarOpen,
      searchOpen: s.searchOpen,
      theme: s.theme,
      accentTheme: s.accentTheme,
      shortcuts: s.shortcuts,
      past: s.past,
      future: s.future,
      showLibrary: s.showLibrary,
      toggleMargin: s.toggleMargin,
      toggleGlobalNote: s.toggleGlobalNote,
      toggleLinkHighlights: s.toggleLinkHighlights,
      toggleLeftSidebar: s.toggleLeftSidebar,
      toggleSidebar: s.toggleSidebar,
      setSearchOpen: s.setSearchOpen,
      setCommandPaletteOpen: s.setCommandPaletteOpen,
      toggleTheme: s.toggleTheme,
      setAccentTheme: s.setAccentTheme,
      undo: s.undo,
      redo: s.redo
    }))
  )

  const [showViewMenu, setShowViewMenu] = useState(false)
  const [showShortcuts, setShowShortcuts] = useState(false)
  const [editingTitle, setEditingTitle] = useState(false)
  const [draftTitle, setDraftTitle] = useState('')

  useEffect(() => {
    if (!showViewMenu && !showShortcuts) return
    const onOutside = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null
      if (t && t.closest('.popover-wrap')) return
      setShowViewMenu(false)
      setShowShortcuts(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowViewMenu(false)
        setShowShortcuts(false)
      }
    }
    window.addEventListener('pointerdown', onOutside, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onOutside, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [showViewMenu, showShortcuts])

  const displayName = (fileName || '未命名文件').replace(/\.pdf$/i, '')

  useEffect(() => {
    setEditingTitle(false)
  }, [fileName])

  const beginTitleRename = () => {
    if (!onRenamePdf) return
    setDraftTitle(displayName)
    setEditingTitle(true)
  }

  const commitTitleRename = () => {
    const clean = draftTitle.trim()
    setEditingTitle(false)
    if (clean && clean !== displayName) {
      onRenamePdf?.(clean)
    }
  }

  return (
    <div className="gn-doc-header arc-doc-header">
      <header className="gn-navy-bar arc-linear-bar">
        <div className="gn-bar-group arc-crumb-group">
          <button
            className={`gn-navy-btn ${leftSidebarOpen ? 'active' : ''}`}
            title="縮圖與目錄"
            onClick={toggleLeftSidebar}
          >
            <LayoutGrid size={14} strokeWidth={1.75} />
          </button>

          <div className="arc-doc-breadcrumb">
            <button className="arc-crumb-link" onClick={showLibrary}>
              {folderName || '檔案庫'}
            </button>
            <ChevronRight size={12} className="arc-crumb-sep" />
            <span className="knote-tab-dot" />
            {editingTitle ? (
              <input
                type="text"
                className="toolbar-title-rename"
                autoFocus
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                onFocus={(e) => e.currentTarget.select()}
                onBlur={commitTitleRename}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    commitTitleRename()
                  } else if (e.key === 'Escape') {
                    e.preventDefault()
                    setEditingTitle(false)
                  }
                }}
              />
            ) : (
              <div className="arc-doc-title-wrap">
                <span
                  className="arc-doc-title"
                  title={onRenamePdf ? `${displayName}（雙擊重新命名）` : fileName || ''}
                  onDoubleClick={beginTitleRename}
                >
                  {displayName}
                </span>
                {onRenamePdf && (
                  <button
                    type="button"
                    className="arc-title-edit-btn"
                    title="重新命名檔案"
                    onClick={beginTitleRename}
                  >
                    <Pencil size={11} strokeWidth={1.8} />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="gn-bar-group">
          <button
            className="gn-navy-btn arc-mini-cmdk"
            title={`快速指令 (${formatShortcutBinding(shortcuts.commandPalette, platform)})`}
            onClick={() => setCommandPaletteOpen(true)}
          >
            <span>{formatShortcutBinding(shortcuts.commandPalette, platform)}</span>
          </button>

          <button
            className={`gn-navy-btn ${searchOpen ? 'active' : ''}`}
            title={`文件內搜尋 (${formatShortcutBinding(shortcuts.searchInDoc, platform)})`}
            onClick={() => setSearchOpen(!searchOpen)}
          >
            <Search size={14} strokeWidth={1.75} />
          </button>

          <button
            className="gn-navy-btn"
            title={`復原 (${formatShortcut('Ctrl+Z')})`}
            disabled={past.length === 0}
            onClick={undo}
          >
            <Undo2 size={14} strokeWidth={1.75} />
          </button>
          <button
            className="gn-navy-btn"
            title={`重做 (${formatShortcut('Ctrl+Y')})`}
            disabled={future.length === 0}
            onClick={redo}
          >
            <Redo2 size={14} strokeWidth={1.75} />
          </button>

          <div className="popover-wrap">
            <button
              className={`gn-navy-btn ${showViewMenu ? 'active' : ''}`}
              title="顯示與外觀"
              onClick={() => {
                setShowShortcuts(false)
                setShowViewMenu((v) => !v)
              }}
            >
              <SlidersHorizontal size={14} strokeWidth={1.75} />
            </button>
            {showViewMenu && (
              <div className="gn-view-popover">
                <button
                  className={`gn-view-opt ${marginEnabled ? 'is-on' : ''}`}
                  onClick={toggleMargin}
                >
                  <PanelRight size={13} />
                  <span>右側延伸畫布（手繪／便利貼） ({formatShortcutBinding(shortcuts.toggleMargin, platform)})</span>
                  <span className="gn-view-pill">{marginEnabled ? '開' : '關'}</span>
                </button>
                <button
                  className={`gn-view-opt ${sidebarOpen ? 'is-on' : ''}`}
                  onClick={toggleSidebar}
                >
                  <Sidebar size={13} />
                  <span>註解大綱 ({formatShortcutBinding(shortcuts.toggleOutline, platform)})</span>
                  <span className="gn-view-pill">{sidebarOpen ? '開' : '關'}</span>
                </button>
                <button
                  className={`gn-view-opt ${showLinkHighlights ? 'is-on' : ''}`}
                  onClick={toggleLinkHighlights}
                >
                  {showLinkHighlights ? <Eye size={13} /> : <EyeOff size={13} />}
                  <span>連結標記</span>
                  <span className="gn-view-pill">{showLinkHighlights ? '顯' : '隱'}</span>
                </button>
                <div className="gn-insert-divider" />
                <div className="knote-view-accent-row">
                  <span>強調色</span>
                  <div className="knote-accent-dots">
                    {ACCENT_DOTS.map((d) => (
                      <button
                        key={d.id}
                        className={`knote-accent-dot ${accentTheme === d.id ? 'active' : ''}`}
                        style={{ background: d.hex }}
                        title={d.label}
                        onClick={() => setAccentTheme(d.id)}
                      />
                    ))}
                  </div>
                </div>
                <button
                  className="gn-view-opt"
                  onClick={(e) => runThemeTransition(toggleTheme, e)}
                >
                  {theme === 'light' ? <Moon size={13} /> : <Sun size={13} />}
                  <span>{theme === 'light' ? '切換深色模式' : '切換淺色模式'}</span>
                </button>
              </div>
            )}
          </div>

          <div className="popover-wrap">
            <button
              className={`gn-navy-btn ${showShortcuts ? 'active' : ''}`}
              aria-label="快捷鍵與教學"
              title="快捷鍵與如何開始"
              onClick={() => {
                setShowViewMenu(false)
                setShowShortcuts((v) => !v)
              }}
            >
              <HelpCircle size={14} strokeWidth={1.75} />
            </button>
            {showShortcuts && (
              <div className="shortcuts-popover">
                <h4>快捷鍵</h4>
                <div className="shortcut-row">
                  <span>全域指令面板</span>
                  <span className="kbd">{formatShortcutBinding(shortcuts.commandPalette, platform)}</span>
                </div>
                <div className="shortcut-row">
                  <span>折疊左側空間欄</span>
                  <span className="kbd">{formatShortcutBinding(shortcuts.toggleSidebar, platform)}</span>
                </div>
                <div className="shortcut-row">
                  <span>文件內搜尋</span>
                  <span className="kbd">{formatShortcutBinding(shortcuts.searchInDoc, platform)}</span>
                </div>
                <div className="shortcut-row">
                  <span>選取 / 雙擊打字</span>
                  <span className="kbd">{formatShortcutBinding(shortcuts.toolSelect, platform)}</span>
                </div>
                <div className="shortcut-row">
                  <span>螢光 / 文字 / 摘錄</span>
                  <span>
                    <span className="kbd">{formatShortcutBinding(shortcuts.toolHighlight, platform)}</span>{' '}
                    <span className="kbd">{formatShortcutBinding(shortcuts.toolType, platform)}</span>{' '}
                    <span className="kbd">{formatShortcutBinding(shortcuts.toolCrop, platform)}</span>
                  </span>
                </div>
                <div className="shortcut-row">
                  <span>畫筆 / 箭頭 / 方框 / 橡皮擦</span>
                  <span>
                    <span className="kbd">{formatShortcutBinding(shortcuts.toolPen, platform)}</span>{' '}
                    <span className="kbd">{formatShortcutBinding(shortcuts.toolArrow, platform)}</span>{' '}
                    <span className="kbd">{formatShortcutBinding(shortcuts.toolRect, platform)}</span>{' '}
                    <span className="kbd">{formatShortcutBinding(shortcuts.toolEraser, platform)}</span>
                  </span>
                </div>
                <div className="shortcut-row">
                  <span>雙向連結 / 筆記 / 留白</span>
                  <span>
                    <span className="kbd">{formatShortcutBinding(shortcuts.toolLink, platform)}</span>{' '}
                    <span className="kbd">{formatShortcutBinding(shortcuts.toggleGlobalNote, platform)}</span>{' '}
                    <span className="kbd">{formatShortcutBinding(shortcuts.toggleMargin, platform)}</span>
                  </span>
                </div>
                <div className="shortcut-row">
                  <span>上一步 / 下一步導覽</span>
                  <span>
                    <span className="kbd">滑鼠側鍵</span> <span className="kbd">Alt+←/→</span>
                  </span>
                </div>
                <div className="shortcut-row">
                  <span>匯出 PDF</span>
                  <span className="kbd">{formatShortcutBinding(shortcuts.exportPdf, platform)}</span>
                </div>
                {onOpenShortcutSettings && (
                  <button
                    type="button"
                    className="shortcut-edit-link"
                    onClick={() => {
                      setShowShortcuts(false)
                      onOpenShortcutSettings()
                    }}
                  >
                    自訂快捷鍵設定…
                  </button>
                )}
                {onOpenOnboarding && (
                  <>
                    <button
                      type="button"
                      className="shortcut-edit-link"
                      onClick={() => {
                        setShowShortcuts(false)
                        window.dispatchEvent(
                          new CustomEvent('knote:open-onboarding', { detail: { step: 3 } })
                        )
                      }}
                    >
                      雙向連結 3 招圖解教學…
                    </button>
                    <button
                      type="button"
                      className="shortcut-edit-link"
                      onClick={() => {
                        setShowShortcuts(false)
                        onOpenOnboarding()
                      }}
                    >
                      打開「如何開始」手把手教學…
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          <button
            className={`knote-note-toggle ${globalNoteOpen ? 'active' : ''}`}
            title={`開啟並排筆記 (${formatShortcutBinding(shortcuts.toggleGlobalNote, platform)})`}
            onClick={toggleGlobalNote}
          >
            <PanelRight size={13} strokeWidth={1.75} />
            <span>筆記</span>
          </button>

          <button
            className="gn-navy-btn knote-export-btn"
            title={`匯出 PDF (${formatShortcutBinding(shortcuts.exportPdf, platform)})`}
            disabled={exporting}
            onClick={onExportPdf}
          >
            <Download size={13} strokeWidth={1.75} />
            <span>{exporting ? '匯出中…' : '匯出'}</span>
          </button>

          <WindowControls platform={platform} />
        </div>
      </header>
    </div>
  )
}
