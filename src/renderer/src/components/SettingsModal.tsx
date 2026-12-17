import React, { useEffect, useState } from 'react'
import {
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  FolderOpen,
  FolderSync,
  GitBranch,
  HardDriveDownload,
  Keyboard,
  Loader2,
  Moon,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  X
} from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import type { UpdateConfig, UpdateSourceMode, UpdateStatus, VaultInfo } from '@shared/types'
import {
  useNoteStore,
  type AccentTheme,
  type ArcFrameTint
} from '../store/useNoteStore'
import {
  DEFAULT_SHORTCUTS,
  SHORTCUT_DEFINITIONS,
  eventToShortcutString,
  formatShortcutBinding,
  type ShortcutActionId
} from '../utils/shortcuts'
import { runThemeTransition } from '../utils/themeTransition'

export type SettingsTab = 'general' | 'shortcuts' | 'vault' | 'update'

interface SettingsModalProps {
  open: boolean
  initialTab: SettingsTab
  appVersion: string
  vaultInfo: VaultInfo | null
  updateStatus: UpdateStatus
  onClose: () => void
  onUpdateStatusChange: (next: UpdateStatus) => void
  onChooseVaultFolder: () => void
  onOpenVaultInExplorer: () => void
  onNotify: (msg: string) => void
}

const ACCENT_OPTIONS: { id: AccentTheme; label: string; hex: string }[] = [
  { id: 'indigo', label: '群青靛藍', hex: '#4F5BD5' },
  { id: 'terracotta', label: '瑞士朱紅', hex: '#C84B31' },
  { id: 'sage', label: '松煙綠', hex: '#1F7A5C' },
  { id: 'graphite', label: '純粹石墨', hex: '#13161E' }
]

const FRAME_TINT_OPTIONS: { id: ArcFrameTint; label: string; hex: string }[] = [
  { id: 'slate', label: '霧藍', hex: '#DDE3EE' },
  { id: 'sage', label: '鼠尾草', hex: '#DDE8E1' },
  { id: 'sand', label: '暖岩', hex: '#EAE3D9' },
  { id: 'lavender', label: '暮紫', hex: '#E5E0EC' }
]

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return ''
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  initialTab,
  appVersion,
  vaultInfo,
  updateStatus,
  onClose,
  onUpdateStatusChange,
  onChooseVaultFolder,
  onOpenVaultInExplorer,
  onNotify
}) => {
  const {
    theme,
    accentTheme,
    arcFrameTint,
    showStatusHud,
    showZoomHud,
    showSelectionQuickbar,
    shortcuts,
    setTheme,
    setAccentTheme,
    setArcFrameTint,
    setShowStatusHud,
    setShowZoomHud,
    setShowSelectionQuickbar,
    setShortcut,
    resetShortcuts
  } = useNoteStore(
    useShallow((s) => ({
      theme: s.theme,
      accentTheme: s.accentTheme,
      arcFrameTint: s.arcFrameTint,
      showStatusHud: s.showStatusHud,
      showZoomHud: s.showZoomHud,
      showSelectionQuickbar: s.showSelectionQuickbar,
      shortcuts: s.shortcuts,
      setTheme: s.setTheme,
      setAccentTheme: s.setAccentTheme,
      setArcFrameTint: s.setArcFrameTint,
      setShowStatusHud: s.setShowStatusHud,
      setShowZoomHud: s.setShowZoomHud,
      setShowSelectionQuickbar: s.setShowSelectionQuickbar,
      setShortcut: s.setShortcut,
      resetShortcuts: s.resetShortcuts
    }))
  )

  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab)
  const [recordingAction, setRecordingAction] = useState<ShortcutActionId | null>(null)
  const [shortcutConflict, setShortcutConflict] = useState<string | null>(null)
  const [updateConfig, setUpdateConfig] = useState<UpdateConfig | null>(null)
  const [repoInput, setRepoInput] = useState('')
  const [busyUpdate, setBusyUpdate] = useState(false)

  useEffect(() => {
    if (!open) return
    setActiveTab(initialTab)
    setRecordingAction(null)
    setShortcutConflict(null)
    window.api
      .getUpdateConfig()
      .then((cfg) => {
        setUpdateConfig(cfg)
        setRepoInput(cfg.githubRepo)
      })
      .catch(() => undefined)
  }, [open, initialTab])

  // Escape closes modal unless currently recording a shortcut
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (recordingAction) {
        e.preventDefault()
        e.stopPropagation()
        if (e.key === 'Escape') {
          setRecordingAction(null)
          setShortcutConflict(null)
          return
        }
        const binding = eventToShortcutString(e)
        if (!binding) return

        // Check conflict with another action
        const clash = SHORTCUT_DEFINITIONS.find(
          (def) =>
            def.id !== recordingAction &&
            (shortcuts[def.id] || '').toLowerCase() === binding.toLowerCase()
        )
        if (clash) {
          setShortcutConflict(`「${formatShortcutBinding(binding, vaultInfo?.platform)}」已被「${clash.label}」使用，請換一組按鍵`)
          return
        }
        setShortcut(recordingAction, binding)
        setRecordingAction(null)
        setShortcutConflict(null)
        onNotify(`已更新快捷鍵為 ${formatShortcutBinding(binding, vaultInfo?.platform)}`)
        return
      }

      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, recordingAction, shortcuts, setShortcut, vaultInfo?.platform, onClose, onNotify])

  if (!open) return null

  const saveConfigPatch = async (patch: Partial<UpdateConfig>) => {
    const next = await window.api.saveUpdateConfig(patch)
    setUpdateConfig(next)
    setRepoInput(next.githubRepo)
    return next
  }

  const handleCheckUpdate = async () => {
    setBusyUpdate(true)
    const startedAt = Date.now()
    try {
      if (updateConfig && repoInput.trim() !== updateConfig.githubRepo) {
        await saveConfigPatch({ githubRepo: repoInput })
      }
      const next = await window.api.checkForUpdates()
      const remaining = Math.max(0, 380 - (Date.now() - startedAt))
      if (remaining > 0) {
        await new Promise((r) => window.setTimeout(r, remaining))
      }
      onUpdateStatusChange(next)
      if (next.state === 'ready' || next.state === 'available') {
        onNotify(`發現新版本 v${next.latestVersion}，可立即靜默升級！`)
      } else if (next.state === 'up-to-date') {
        onNotify(`已檢查：目前已是最新版本（v${next.currentVersion}）`)
      } else if (next.state === 'error') {
        onNotify(`檢查更新失敗：${next.error || '未知錯誤'}`)
      }
    } catch (err) {
      onNotify(`檢查更新失敗：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setBusyUpdate(false)
    }
  }

  const handleDownloadUpdate = async () => {
    setBusyUpdate(true)
    try {
      const next = await window.api.downloadUpdate()
      onUpdateStatusChange(next)
    } finally {
      setBusyUpdate(false)
    }
  }

  const handleInstallUpdate = async () => {
    const res = await window.api.installUpdate()
    if (!res.ok) {
      onNotify(`啟動更新失敗：${res.error || '未知錯誤'}`)
    } else {
      onNotify('正在背景靜默更新，幾秒後將自動重開 Knote（完整保留資料庫）…')
    }
  }

  const handleInstallFromFile = async () => {
    const res = await window.api.installUpdateFromFile()
    if (res.canceled) return
    if (!res.ok) {
      onNotify(`啟動更新失敗：${res.error || '未知錯誤'}`)
    } else {
      onNotify('正在背景靜默更新，幾秒後將自動重開 Knote（完整保留資料庫）…')
    }
  }

  const handleChooseUpdateFolder = async () => {
    const res = await window.api.chooseUpdateFolder()
    if (res.canceled || !res.folderPath) return
    const cfg = await window.api.getUpdateConfig()
    setUpdateConfig(cfg)
    onNotify('已更新本機／雲端更新資料夾位置')
  }

  const updateAvailable = updateStatus.state === 'available' || updateStatus.state === 'ready'
  const isChecking = updateStatus.state === 'checking' || busyUpdate
  const isDownloading = updateStatus.state === 'downloading'
  const isAvailable = updateStatus.state === 'available'
  const isReady = updateStatus.state === 'ready'

  const modeOptions: { id: UpdateSourceMode; label: string }[] = [
    { id: 'both', label: '雙軌自動' },
    { id: 'github', label: 'GitHub Releases' },
    { id: 'folder', label: '本機／雲端資料夾' }
  ]

  const globalDefs = SHORTCUT_DEFINITIONS.filter((d) => d.group === 'global')
  const workspaceDefs = SHORTCUT_DEFINITIONS.filter((d) => d.group === 'workspace')

  const hasCustomShortcuts = SHORTCUT_DEFINITIONS.some(
    (d) => shortcuts[d.id] !== DEFAULT_SHORTCUTS[d.id]
  )

  return (
    <div
      className="gn-vault-backdrop knote-settings-backdrop"
      onClick={() => {
        if (!recordingAction) onClose()
      }}
    >
      <div className="knote-settings-modal" onClick={(e) => e.stopPropagation()}>
        {/* Left Navigation Rail */}
        <aside className="knote-settings-nav">
          <div className="knote-settings-brand">
            <span>偏好設定</span>
            <span className="knote-settings-ver mono">v{appVersion}</span>
          </div>

          <button
            type="button"
            className={`knote-settings-tab ${activeTab === 'general' ? 'active' : ''}`}
            onClick={() => {
              setRecordingAction(null)
              setActiveTab('general')
            }}
          >
            <SlidersHorizontal size={14} strokeWidth={1.85} />
            <span>一般與外觀</span>
          </button>

          <button
            type="button"
            className={`knote-settings-tab ${activeTab === 'shortcuts' ? 'active' : ''}`}
            onClick={() => {
              setRecordingAction(null)
              setActiveTab('shortcuts')
            }}
          >
            <Keyboard size={14} strokeWidth={1.85} />
            <span>快捷鍵</span>
          </button>

          <button
            type="button"
            className={`knote-settings-tab ${activeTab === 'vault' ? 'active' : ''}`}
            onClick={() => {
              setRecordingAction(null)
              setActiveTab('vault')
            }}
          >
            <Database size={14} strokeWidth={1.85} />
            <span>資料庫與同步</span>
          </button>

          <button
            type="button"
            className={`knote-settings-tab ${activeTab === 'update' ? 'active' : ''}`}
            onClick={() => {
              setRecordingAction(null)
              setActiveTab('update')
            }}
          >
            <RefreshCw size={14} strokeWidth={1.85} />
            <span>軟體更新</span>
            {updateAvailable && <span className="knote-settings-tab-dot" />}
          </button>
        </aside>

        {/* Right Content Stage */}
        <section className="knote-settings-body">
          <header className="knote-settings-head">
            <h3>
              {activeTab === 'general'
                ? '一般與外觀'
                : activeTab === 'shortcuts'
                  ? '自訂快捷鍵'
                  : activeTab === 'vault'
                    ? '筆記資料庫 (Vault) 與同步'
                    : '軟體更新與版本'}
            </h3>
            <button
              type="button"
              className="gn-vault-close"
              aria-label="關閉設定"
              onClick={onClose}
            >
              <X size={16} />
            </button>
          </header>

          <div className="knote-settings-scroll">
            {/* TAB 1: GENERAL & APPEARANCE + FLOATING HUD TOGGLES */}
            {activeTab === 'general' && (
              <div className="knote-settings-stack">
                <div className="knote-settings-section">
                  <div className="knote-settings-sec-title">主題模式</div>
                  <div className="knote-theme-cards">
                    <button
                      type="button"
                      className={`knote-theme-card ${theme === 'light' ? 'active' : ''}`}
                      onClick={(e) => {
                        if (theme !== 'light') runThemeTransition(() => setTheme('light'), e)
                      }}
                    >
                      <Sun size={16} />
                      <div>
                        <strong>淺色紙感</strong>
                        <span>日間閱讀與清晰書寫</span>
                      </div>
                    </button>
                    <button
                      type="button"
                      className={`knote-theme-card ${theme === 'dark' ? 'active' : ''}`}
                      onClick={(e) => {
                        if (theme !== 'dark') runThemeTransition(() => setTheme('dark'), e)
                      }}
                    >
                      <Moon size={16} />
                      <div>
                        <strong>深色夜間</strong>
                        <span>低眩光專注閱讀環境</span>
                      </div>
                    </button>
                  </div>
                </div>

                <div className="knote-settings-section">
                  <div className="knote-settings-sec-title">強調色與空間外框</div>
                  <div className="knote-settings-row">
                    <div className="knote-settings-row-info">
                      <strong>介面強調色</strong>
                      <span>控制按鈕、勾選狀態與選取提示的主色調</span>
                    </div>
                    <div className="knote-accent-dots">
                      {ACCENT_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          className={`knote-accent-dot ${accentTheme === opt.id ? 'active' : ''}`}
                          style={{ background: opt.hex }}
                          title={opt.label}
                          onClick={() => setAccentTheme(opt.id)}
                        />
                      ))}
                    </div>
                  </div>

                  {theme === 'light' && (
                    <div className="knote-settings-row">
                      <div className="knote-settings-row-info">
                        <strong>空間外框色調</strong>
                        <span>淺色模式下的側邊欄與視窗邊框底色</span>
                      </div>
                      <div className="arc-tint-dots">
                        {FRAME_TINT_OPTIONS.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            className={`arc-tint-dot ${arcFrameTint === t.id ? 'active' : ''}`}
                            style={{ background: t.hex }}
                            title={t.label}
                            onClick={() => setArcFrameTint(t.id)}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="knote-settings-section">
                  <div className="knote-settings-sec-title">閱讀器互動與浮動元素</div>

                  <label className="knote-settings-row is-toggle-row">
                    <div className="knote-settings-row-info">
                      <strong>選字浮動快捷欄（複製／螢光）</strong>
                      <span>
                        拖選 PDF 文字後自動彈出氣泡；關閉時仍可使用右鍵選單複製／螢光標記，或按 Ctrl+C／H
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      className="knote-switch-input"
                      checked={showSelectionQuickbar}
                      onChange={(e) => setShowSelectionQuickbar(e.target.checked)}
                    />
                    <span
                      className={`knote-switch ${showSelectionQuickbar ? 'on' : ''}`}
                      aria-hidden="true"
                    />
                  </label>

                  <label className="knote-settings-row is-toggle-row">
                    <div className="knote-settings-row-info">
                      <strong>頁碼與自動儲存氣泡</strong>
                      <span>於 PDF 左上角浮動顯示目前頁碼（如 1 / 33）與儲存狀態</span>
                    </div>
                    <input
                      type="checkbox"
                      className="knote-switch-input"
                      checked={showStatusHud}
                      onChange={(e) => setShowStatusHud(e.target.checked)}
                    />
                    <span className={`knote-switch ${showStatusHud ? 'on' : ''}`} aria-hidden="true" />
                  </label>

                  <label className="knote-settings-row is-toggle-row">
                    <div className="knote-settings-row-info">
                      <strong>縮放比例控制氣泡</strong>
                      <span>於 PDF 右上角浮動顯示適合寬度與縮小／放大控制按鈕</span>
                    </div>
                    <input
                      type="checkbox"
                      className="knote-switch-input"
                      checked={showZoomHud}
                      onChange={(e) => setShowZoomHud(e.target.checked)}
                    />
                    <span className={`knote-switch ${showZoomHud ? 'on' : ''}`} aria-hidden="true" />
                  </label>
                </div>
              </div>
            )}

            {/* TAB 2: INTERACTIVE SHORTCUT EDITOR */}
            {activeTab === 'shortcuts' && (
              <div className="knote-settings-stack">
                <div className="knote-shortcut-toolbar">
                  <span className="knote-shortcut-hint">
                    點擊任意快捷鍵按鈕後，直接按下新的按鍵組合即可修改（按 Esc 取消）。
                  </span>
                  <button
                    type="button"
                    className="knote-shortcut-reset"
                    disabled={!hasCustomShortcuts}
                    onClick={() => {
                      resetShortcuts()
                      setRecordingAction(null)
                      setShortcutConflict(null)
                      onNotify('已恢復所有預設快捷鍵')
                    }}
                  >
                    <RotateCcw size={12.5} />
                    <span>恢復預設</span>
                  </button>
                </div>

                {shortcutConflict && (
                  <div className="knote-shortcut-conflict">{shortcutConflict}</div>
                )}

                <div className="knote-settings-section">
                  <div className="knote-settings-sec-title">全域導覽</div>
                  {globalDefs.map((def) => {
                    const isRec = recordingAction === def.id
                    return (
                      <div key={def.id} className="knote-shortcut-edit-row">
                        <span className="knote-shortcut-label">{def.label}</span>
                        <button
                          type="button"
                          className={`knote-shortcut-cap ${isRec ? 'is-recording' : ''}`}
                          onClick={() => {
                            setShortcutConflict(null)
                            setRecordingAction(isRec ? null : def.id)
                          }}
                        >
                          {isRec
                            ? '請按下新按鍵…'
                            : formatShortcutBinding(shortcuts[def.id], vaultInfo?.platform)}
                        </button>
                      </div>
                    )
                  })}
                </div>

                <div className="knote-settings-section">
                  <div className="knote-settings-sec-title">PDF 閱讀與批註工具</div>
                  {workspaceDefs.map((def) => {
                    const isRec = recordingAction === def.id
                    return (
                      <div key={def.id} className="knote-shortcut-edit-row">
                        <span className="knote-shortcut-label">{def.label}</span>
                        <button
                          type="button"
                          className={`knote-shortcut-cap ${isRec ? 'is-recording' : ''}`}
                          onClick={() => {
                            setShortcutConflict(null)
                            setRecordingAction(isRec ? null : def.id)
                          }}
                        >
                          {isRec
                            ? '請按下新按鍵…'
                            : formatShortcutBinding(shortcuts[def.id], vaultInfo?.platform)}
                        </button>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {/* TAB 3: VAULT & SYNC */}
            {activeTab === 'vault' && (
              <div className="knote-settings-stack">
                <div className="gn-vault-path-box">
                  <span className="gn-vault-label">目前資料庫資料夾</span>
                  <div className="gn-vault-path-code" title={vaultInfo?.vaultPath}>
                    {vaultInfo?.vaultPath ?? '載入中…'}
                  </div>
                </div>

                <div className="gn-vault-stats">
                  <div className="gn-vault-stat">
                    <strong>{vaultInfo?.pdfCount ?? 0}</strong>
                    <span>已託管 PDF</span>
                  </div>
                  <div className="gn-vault-stat">
                    <strong>{vaultInfo?.notebookCount ?? 0}</strong>
                    <span>筆記本</span>
                  </div>
                  <div className="gn-vault-stat">
                    <strong>{vaultInfo?.assetCount ?? 0}</strong>
                    <span>外掛圖片檔</span>
                  </div>
                </div>

                <div className="gn-vault-tip">
                  <ShieldCheck size={16} style={{ color: '#16a34a', flexShrink: 0, marginTop: 1 }} />
                  <div>
                    匯入文件時會自動備份一份進資料庫（即使清空「下載」資料夾也不會斷鏈），並保留最近 5 版歷史快照。把資料庫設在{' '}
                    <strong>OneDrive / iCloud Drive / Google Drive</strong> 即可跨電腦自動同步。
                  </div>
                </div>

                <div className="gn-vault-actions">
                  <button
                    type="button"
                    className="gn-vault-btn secondary"
                    onClick={onOpenVaultInExplorer}
                  >
                    <ExternalLink size={14} />
                    <span>在檔案總管開啟</span>
                  </button>
                  <button
                    type="button"
                    className="gn-vault-btn primary"
                    onClick={() => {
                      onChooseVaultFolder()
                    }}
                  >
                    <FolderSync size={14} />
                    <span>更改／同步資料夾…</span>
                  </button>
                </div>
              </div>
            )}

            {/* TAB 4: SOFTWARE UPDATES */}
            {activeTab === 'update' && (
              <div className="knote-settings-stack">
                <div className={`knote-update-card is-${updateStatus.state}`}>
                  <div className="knote-update-card-top">
                    {isChecking ? (
                      <>
                        <Loader2 size={16} className="knote-spin" />
                        <strong>正在檢查新版本…</strong>
                      </>
                    ) : isDownloading ? (
                      <>
                        <Download size={16} style={{ color: 'var(--gn-blue)' }} />
                        <strong>
                          正在下載 Knote v{updateStatus.latestVersion}（{updateStatus.percent ?? 0}%）
                        </strong>
                        {updateStatus.transferredBytes ? (
                          <span className="knote-update-bytes mono">
                            {formatBytes(updateStatus.transferredBytes)}
                            {updateStatus.totalBytes ? ` / ${formatBytes(updateStatus.totalBytes)}` : ''}
                          </span>
                        ) : null}
                      </>
                    ) : isReady ? (
                      <>
                        <CheckCircle2 size={16} style={{ color: '#16a34a' }} />
                        <strong>
                          新版本 v{updateStatus.latestVersion} 已準備就緒（
                          {updateStatus.source === 'folder' ? '本機／雲端資料夾' : 'GitHub 下載完成'}）
                        </strong>
                      </>
                    ) : isAvailable ? (
                      <>
                        <Sparkles size={16} style={{ color: 'var(--gn-blue)' }} />
                        <strong>發現新版本 v{updateStatus.latestVersion}（GitHub Releases）</strong>
                      </>
                    ) : updateStatus.state === 'up-to-date' ? (
                      <>
                        <CheckCircle2 size={16} style={{ color: '#16a34a' }} />
                        <strong>目前已是最新版本（v{updateStatus.currentVersion}）</strong>
                      </>
                    ) : updateStatus.state === 'error' ? (
                      <>
                        <RefreshCw size={15} style={{ color: 'var(--danger)' }} />
                        <strong>{updateStatus.error || '檢查更新失敗'}</strong>
                      </>
                    ) : (
                      <>
                        <ShieldCheck size={16} style={{ color: 'var(--gn-blue)' }} />
                        <strong>點擊下方「立即檢查更新」，升級過程會靜默完成並保留所有筆記</strong>
                      </>
                    )}
                  </div>

                  {isDownloading && (
                    <div className="knote-update-progress">
                      <div
                        className="knote-update-progress-fill"
                        style={{ width: `${Math.max(4, updateStatus.percent ?? 0)}%` }}
                      />
                    </div>
                  )}

                  {updateStatus.releaseNotes && (isAvailable || isReady) && (
                    <div className="knote-update-notes">{updateStatus.releaseNotes}</div>
                  )}

                  {updateStatus.state === 'up-to-date' && updateStatus.error && (
                    <div className="knote-update-subwarn">GitHub 提示：{updateStatus.error}</div>
                  )}

                  {updateStatus.checkedAt && !isChecking && (
                    <div className="knote-update-checked-at">
                      最後檢查：{new Date(updateStatus.checkedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })}
                    </div>
                  )}
                </div>

                {updateConfig && (
                  <div className="knote-update-settings">
                    <div className="knote-update-field">
                      <span className="gn-vault-label">更新來源模式</span>
                      <div className="knote-update-seg">
                        {modeOptions.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            className={updateConfig.mode === opt.id ? 'active' : ''}
                            onClick={() => saveConfigPatch({ mode: opt.id })}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {(updateConfig.mode === 'both' || updateConfig.mode === 'github') && (
                      <div className="knote-update-field">
                        <span className="gn-vault-label">
                          <GitBranch size={12} /> GitHub Releases 儲存庫（選填）
                        </span>
                        <input
                          type="text"
                          className="knote-update-input"
                          placeholder="例如：yourname/knote 或 https://github.com/yourname/knote"
                          value={repoInput}
                          onChange={(e) => setRepoInput(e.target.value)}
                          onBlur={() => {
                            if (repoInput.trim() !== updateConfig.githubRepo) {
                              saveConfigPatch({ githubRepo: repoInput })
                            }
                          }}
                        />
                      </div>
                    )}

                    {(updateConfig.mode === 'both' || updateConfig.mode === 'folder') && (
                      <div className="knote-update-field">
                        <span className="gn-vault-label">本機／雲端更新資料夾</span>
                        <div className="knote-update-folder-row">
                          <div className="gn-vault-path-code" title={updateConfig.localFolder}>
                            {updateConfig.localFolder}
                          </div>
                          <button
                            type="button"
                            className="gn-vault-btn secondary sm"
                            title="更改資料夾"
                            onClick={handleChooseUpdateFolder}
                          >
                            <FolderOpen size={13} />
                          </button>
                          <button
                            type="button"
                            className="gn-vault-btn secondary sm"
                            title="在檔案總管開啟"
                            onClick={() => window.api.openUpdateFolder()}
                          >
                            <ExternalLink size={13} />
                          </button>
                        </div>
                      </div>
                    )}

                    <label className="knote-update-check-row">
                      <input
                        type="checkbox"
                        checked={updateConfig.autoCheckOnStart}
                        onChange={(e) => saveConfigPatch({ autoCheckOnStart: e.target.checked })}
                      />
                      <span>啟動 Knote 時自動在背景檢查新版本</span>
                    </label>
                  </div>
                )}

                <div className="knote-update-actions">
                  <button
                    type="button"
                    className="gn-vault-btn secondary"
                    disabled={isDownloading}
                    onClick={handleInstallFromFile}
                  >
                    <HardDriveDownload size={14} />
                    <span>手動匯入安裝檔…</span>
                  </button>

                  <div className="knote-update-actions-right">
                    <button
                      type="button"
                      className="gn-vault-btn secondary"
                      disabled={isChecking || isDownloading}
                      onClick={handleCheckUpdate}
                    >
                      <RefreshCw size={14} className={isChecking ? 'knote-spin' : ''} />
                      <span>{isChecking ? '檢查中…' : '檢查更新'}</span>
                    </button>

                    {isAvailable && (
                      <button
                        type="button"
                        className="gn-vault-btn primary"
                        disabled={isChecking || isDownloading}
                        onClick={handleDownloadUpdate}
                      >
                        <Download size={14} />
                        <span>下載 v{updateStatus.latestVersion}</span>
                      </button>
                    )}

                    {isReady && (
                      <button
                        type="button"
                        className="gn-vault-btn primary"
                        onClick={handleInstallUpdate}
                      >
                        <Sparkles size={14} />
                        <span>靜默更新並重啟</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
