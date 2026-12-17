import React, { useEffect, useState } from 'react'
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FolderOpen,
  GitBranch,
  HardDriveDownload,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X
} from 'lucide-react'
import type { UpdateConfig, UpdateSourceMode, UpdateStatus } from '@shared/types'

interface UpdateModalProps {
  open: boolean
  appVersion: string
  status: UpdateStatus
  onClose: () => void
  onStatusChange: (next: UpdateStatus) => void
  onNotify: (msg: string) => void
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return ''
  const mb = bytes / (1024 * 1024)
  return `${mb.toFixed(1)} MB`
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  open,
  appVersion,
  status,
  onClose,
  onStatusChange,
  onNotify
}) => {
  const [config, setConfig] = useState<UpdateConfig | null>(null)
  const [repoInput, setRepoInput] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    window.api
      .getUpdateConfig()
      .then((cfg) => {
        setConfig(cfg)
        setRepoInput(cfg.githubRepo)
      })
      .catch(() => undefined)

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  const saveConfigPatch = async (patch: Partial<UpdateConfig>) => {
    const next = await window.api.saveUpdateConfig(patch)
    setConfig(next)
    setRepoInput(next.githubRepo)
    return next
  }

  const handleCheck = async () => {
    setBusy(true)
    try {
      if (config && repoInput.trim() !== config.githubRepo) {
        await saveConfigPatch({ githubRepo: repoInput })
      }
      const next = await window.api.checkForUpdates()
      onStatusChange(next)
    } finally {
      setBusy(false)
    }
  }

  const handleDownload = async () => {
    setBusy(true)
    try {
      const next = await window.api.downloadUpdate()
      onStatusChange(next)
    } finally {
      setBusy(false)
    }
  }

  const handleInstall = async () => {
    const res = await window.api.installUpdate()
    if (!res.ok) {
      onNotify(`啟動更新失敗：${res.error || '未知錯誤'}`)
    } else {
      onNotify('正在背景靜默更新，幾秒後將自動重開 Knote（無安裝精靈、完整保留資料）…')
    }
  }

  const handleInstallFromFile = async () => {
    const res = await window.api.installUpdateFromFile()
    if (res.canceled) return
    if (!res.ok) {
      onNotify(`啟動更新失敗：${res.error || '未知錯誤'}`)
    } else {
      onNotify('正在背景靜默更新，幾秒後將自動重開 Knote（無安裝精靈、完整保留資料）…')
    }
  }

  const handleChooseFolder = async () => {
    const res = await window.api.chooseUpdateFolder()
    if (res.canceled || !res.folderPath) return
    const cfg = await window.api.getUpdateConfig()
    setConfig(cfg)
    onNotify('已更新本機／雲端更新資料夾位置')
  }

  const isChecking = status.state === 'checking' || busy
  const isDownloading = status.state === 'downloading'
  const isAvailable = status.state === 'available'
  const isReady = status.state === 'ready'

  const modeOptions: { id: UpdateSourceMode; label: string }[] = [
    { id: 'both', label: '雙軌自動' },
    { id: 'github', label: 'GitHub Releases' },
    { id: 'folder', label: '本機／雲端資料夾' }
  ]

  return (
    <div className="gn-vault-backdrop" onClick={onClose}>
      <div className="gn-vault-modal knote-update-modal" onClick={(e) => e.stopPropagation()}>
        <div className="gn-vault-modal-head">
          <div className="gn-vault-modal-title">
            <Sparkles size={17} style={{ color: 'var(--gn-blue)' }} />
            <h3>軟體更新與版本管理</h3>
            <span className="knote-ver-pill mono">v{status.currentVersion || appVersion}</span>
          </div>
          <button className="gn-vault-close" aria-label="關閉" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {/* Live Update Status Card */}
        <div className={`knote-update-card is-${status.state}`}>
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
                  正在下載 Knote v{status.latestVersion}（{status.percent ?? 0}%）
                </strong>
                {status.transferredBytes ? (
                  <span className="knote-update-bytes mono">
                    {formatBytes(status.transferredBytes)}
                    {status.totalBytes ? ` / ${formatBytes(status.totalBytes)}` : ''}
                  </span>
                ) : null}
              </>
            ) : isReady ? (
              <>
                <CheckCircle2 size={16} style={{ color: '#16a34a' }} />
                <strong>
                  新版本 v{status.latestVersion} 已準備就緒（
                  {status.source === 'folder' ? '本機／雲端資料夾' : 'GitHub 下載完成'}）
                </strong>
              </>
            ) : isAvailable ? (
              <>
                <Sparkles size={16} style={{ color: 'var(--gn-blue)' }} />
                <strong>發現新版本 v{status.latestVersion}（GitHub Releases）</strong>
              </>
            ) : status.state === 'up-to-date' ? (
              <>
                <CheckCircle2 size={16} style={{ color: '#16a34a' }} />
                <strong>目前已是最新版本（v{status.currentVersion}）</strong>
              </>
            ) : status.state === 'error' ? (
              <>
                <RefreshCw size={15} style={{ color: 'var(--danger)' }} />
                <strong>{status.error || '檢查更新失敗'}</strong>
              </>
            ) : (
              <>
                <ShieldCheck size={16} style={{ color: 'var(--gn-blue)' }} />
                <strong>點擊下方「立即檢查更新」，升級過程會完整保留你的筆記資料庫</strong>
              </>
            )}
          </div>

          {isDownloading && (
            <div className="knote-update-progress">
              <div
                className="knote-update-progress-fill"
                style={{ width: `${Math.max(4, status.percent ?? 0)}%` }}
              />
            </div>
          )}

          {status.releaseNotes && (isAvailable || isReady) && (
            <div className="knote-update-notes">{status.releaseNotes}</div>
          )}

          {status.state === 'up-to-date' && status.error && (
            <div className="knote-update-subwarn">GitHub 提示：{status.error}</div>
          )}
        </div>

        {/* Dual-Track Source Config */}
        {config && (
          <div className="knote-update-settings">
            <div className="knote-update-field">
              <span className="gn-vault-label">更新來源模式</span>
              <div className="knote-update-seg">
                {modeOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={config.mode === opt.id ? 'active' : ''}
                    onClick={() => saveConfigPatch({ mode: opt.id })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {(config.mode === 'both' || config.mode === 'github') && (
              <div className="knote-update-field">
                <span className="gn-vault-label">
                  <GitBranch size={12} /> GitHub Releases 儲存庫（選填，可貼完整網址）
                </span>
                <input
                  type="text"
                  className="knote-update-input"
                  placeholder="例如：yourname/knote 或 https://github.com/yourname/knote"
                  value={repoInput}
                  onChange={(e) => setRepoInput(e.target.value)}
                  onBlur={() => {
                    if (repoInput.trim() !== config.githubRepo) {
                      saveConfigPatch({ githubRepo: repoInput })
                    }
                  }}
                />
              </div>
            )}

            {(config.mode === 'both' || config.mode === 'folder') && (
              <div className="knote-update-field">
                <span className="gn-vault-label">
                  <FolderOpen size={12} /> 本機／雲端更新資料夾（放入新版 setup.exe 即自動偵測）
                </span>
                <div className="knote-update-folder-row">
                  <div className="gn-vault-path-code" title={config.localFolder}>
                    {config.localFolder}
                  </div>
                  <button
                    type="button"
                    className="knote-update-mini-btn"
                    title="開啟更新資料夾"
                    onClick={() => window.api.openUpdateFolder()}
                  >
                    <ExternalLink size={13} />
                  </button>
                  <button
                    type="button"
                    className="knote-update-mini-btn"
                    onClick={handleChooseFolder}
                  >
                    更改…
                  </button>
                </div>
              </div>
            )}

            <label className="knote-update-toggle">
              <input
                type="checkbox"
                checked={config.autoCheckOnStart}
                onChange={(e) => saveConfigPatch({ autoCheckOnStart: e.target.checked })}
              />
              <span>啟動 Knote 時在背景自動檢查新版本</span>
            </label>
          </div>
        )}

        {/* Footer Actions */}
        <div className="gn-vault-actions knote-update-actions">
          <button
            type="button"
            className="gn-vault-btn secondary"
            onClick={handleInstallFromFile}
          >
            <HardDriveDownload size={14} />
            <span>手動選安裝檔…</span>
          </button>

          <button
            type="button"
            className={`gn-vault-btn ${isAvailable || isReady ? 'secondary' : 'primary'}`}
            disabled={isChecking || isDownloading}
            onClick={handleCheck}
          >
            <RefreshCw size={14} className={isChecking ? 'knote-spin' : ''} />
            <span>{isChecking ? '檢查中…' : '立即檢查更新'}</span>
          </button>

          {isAvailable && (
            <button
              type="button"
              className="gn-vault-btn primary"
              disabled={isDownloading}
              onClick={handleDownload}
            >
              <Download size={14} />
              <span>下載 v{status.latestVersion}</span>
            </button>
          )}

          {isReady && (
            <button type="button" className="gn-vault-btn primary" onClick={handleInstall}>
              <Sparkles size={14} />
              <span>靜默更新並重啟 v{status.latestVersion}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
