import fs from 'fs'
import os from 'os'
import path from 'path'
import { spawn } from 'child_process'
import { app, BrowserWindow, dialog, net, shell } from 'electron'
import type { UpdateConfig, UpdateSourceMode, UpdateStatus } from '../shared/types'

export interface FolderUpdateCandidate {
  version: string
  installerPath: string
  fileName: string
  releaseNotes?: string
  publishedAt?: string
}

export function normalizeGithubRepo(raw: string): string {
  const trimmed = (raw || '').trim()
  if (!trimmed) return ''
  const urlMatch = trimmed.match(/github\.com[/:]([^/\s]+)\/([^/\s#?]+?)(?:\.git)?\/?$/i)
  if (urlMatch) {
    return `${urlMatch[1]}/${urlMatch[2]}`
  }
  const slugMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/)
  return slugMatch ? `${slugMatch[1]}/${slugMatch[2]}` : ''
}

export function parseSemver(version: string): [number, number, number] | null {
  const clean = (version || '').trim().replace(/^v/i, '')
  const m = clean.match(/^(\d+)\.(\d+)\.(\d+)/)
  if (!m) return null
  return [Number(m[1]), Number(m[2]), Number(m[3])]
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a)
  const pb = parseSemver(b)
  if (!pa || !pb) return 0
  for (let i = 0; i < 3; i++) {
    if (pa[i] > pb[i]) return 1
    if (pa[i] < pb[i]) return -1
  }
  return 0
}

function isMatchingInstallerFile(fileName: string, platform: NodeJS.Platform): boolean {
  const lower = fileName.toLowerCase()
  if (platform === 'win32') return lower.endsWith('.exe')
  if (platform === 'darwin') return lower.endsWith('.dmg') || lower.endsWith('.zip')
  return lower.endsWith('.appimage')
}

function extractVersionFromFilename(fileName: string): string | null {
  const m = fileName.match(/(\d+\.\d+\.\d+)/)
  return m ? m[1] : null
}

/**
 * Pure scanner for a local or cloud-synced update folder (e.g. Documents/Knote Updates or OneDrive).
 * Supports both versioned installers (`knote-1.9.0-setup.exe`) and an optional `latest.json` manifest.
 */
export function scanFolderForUpdate(
  folderPath: string,
  currentVersion: string,
  platform: NodeJS.Platform = process.platform
): FolderUpdateCandidate | null {
  if (!folderPath || !fs.existsSync(folderPath)) return null
  let entries: string[] = []
  try {
    entries = fs.readdirSync(folderPath)
  } catch {
    return null
  }

  let best: FolderUpdateCandidate | null = null

  // Optional manifest: latest.json -> { version, file, notes, publishedAt }
  const manifestPath = path.join(folderPath, 'latest.json')
  if (fs.existsSync(manifestPath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
        version?: string
        file?: string
        notes?: string
        publishedAt?: string
      }
      if (raw.version && raw.file && compareSemver(raw.version, currentVersion) > 0) {
        const candidatePath = path.join(folderPath, path.basename(raw.file))
        if (fs.existsSync(candidatePath) && isMatchingInstallerFile(raw.file, platform)) {
          best = {
            version: raw.version.replace(/^v/i, ''),
            installerPath: candidatePath,
            fileName: path.basename(raw.file),
            releaseNotes: raw.notes,
            publishedAt: raw.publishedAt
          }
        }
      }
    } catch {
      // Ignore malformed manifest and fall back to filename scan
    }
  }

  for (const name of entries) {
    if (!isMatchingInstallerFile(name, platform)) continue
    if (!/knote|lecturenote/i.test(name)) continue
    const ver = extractVersionFromFilename(name)
    if (!ver) continue
    if (compareSemver(ver, currentVersion) <= 0) continue
    if (!best || compareSemver(ver, best.version) > 0) {
      const fullPath = path.join(folderPath, name)
      let publishedAt: string | undefined
      try {
        publishedAt = fs.statSync(fullPath).mtime.toISOString()
      } catch {
        // ignore
      }
      best = {
        version: ver,
        installerPath: fullPath,
        fileName: name,
        publishedAt
      }
    }
  }

  return best
}

// =========================================================================
// Electron Main-Process Dual-Track Updater Service
// =========================================================================

let currentStatus: UpdateStatus = {
  state: 'idle',
  currentVersion: '1.8.0'
}

function getConfigPath(): string {
  return path.join(app.getPath('userData'), 'updater-config.json')
}

export const DEFAULT_GITHUB_REPO = 'martin0529/knote'

export function getDefaultUpdateFolder(): string {
  try {
    return path.join(app.getPath('documents'), 'Knote Updates')
  } catch {
    return path.join(os.homedir(), 'Documents', 'Knote Updates')
  }
}

export function loadUpdateConfig(): UpdateConfig {
  const defaults: UpdateConfig = {
    mode: 'both',
    githubRepo: DEFAULT_GITHUB_REPO,
    localFolder: getDefaultUpdateFolder(),
    autoCheckOnStart: true
  }
  try {
    const p = getConfigPath()
    if (!fs.existsSync(p)) return defaults
    const parsed = JSON.parse(fs.readFileSync(p, 'utf8')) as Partial<UpdateConfig>
    const validModes: UpdateSourceMode[] = ['both', 'github', 'folder']
    return {
      mode: parsed.mode && validModes.includes(parsed.mode) ? parsed.mode : defaults.mode,
      githubRepo:
        typeof parsed.githubRepo === 'string' && parsed.githubRepo.trim()
          ? normalizeGithubRepo(parsed.githubRepo)
          : defaults.githubRepo,
      localFolder:
        typeof parsed.localFolder === 'string' && parsed.localFolder.trim()
          ? parsed.localFolder.trim()
          : defaults.localFolder,
      autoCheckOnStart:
        typeof parsed.autoCheckOnStart === 'boolean' ? parsed.autoCheckOnStart : true
    }
  } catch {
    return defaults
  }
}

export function saveUpdateConfig(patch: Partial<UpdateConfig>): UpdateConfig {
  const cur = loadUpdateConfig()
  const validModes: UpdateSourceMode[] = ['both', 'github', 'folder']
  const next: UpdateConfig = {
    mode: patch.mode && validModes.includes(patch.mode) ? patch.mode : cur.mode,
    githubRepo:
      typeof patch.githubRepo === 'string'
        ? normalizeGithubRepo(patch.githubRepo)
        : cur.githubRepo,
    localFolder:
      typeof patch.localFolder === 'string' && patch.localFolder.trim()
        ? patch.localFolder.trim()
        : cur.localFolder,
    autoCheckOnStart:
      typeof patch.autoCheckOnStart === 'boolean' ? patch.autoCheckOnStart : cur.autoCheckOnStart
  }
  try {
    const p = getConfigPath()
    fs.mkdirSync(path.dirname(p), { recursive: true })
    fs.writeFileSync(p, JSON.stringify(next, null, 2), 'utf8')
  } catch {
    // ignore
  }
  return next
}

function broadcastStatus(next: UpdateStatus): UpdateStatus {
  currentStatus = next
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send('update:status', next)
    }
  }
  return next
}

export function getKnoteVersion(): string {
  if (app.isPackaged) return app.getVersion()
  try {
    const pkgPath = path.join(__dirname, '../../package.json')
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: string }
      if (pkg.version) return pkg.version
    }
  } catch {
    // fallback
  }
  return app.getVersion()
}

export function getUpdateStatus(): UpdateStatus {
  const ver = getKnoteVersion()
  if (currentStatus.currentVersion !== ver) {
    currentStatus = { ...currentStatus, currentVersion: ver }
  }
  return currentStatus
}

interface GithubReleaseAsset {
  name: string
  browser_download_url: string
  size?: number
}

interface GithubReleasePayload {
  tag_name?: string
  body?: string
  published_at?: string
  assets?: GithubReleaseAsset[]
}

async function checkGithubRelease(
  repo: string,
  currentVersion: string
): Promise<{
  version: string
  downloadUrl: string
  fileName: string
  releaseNotes?: string
  publishedAt?: string
} | null> {
  const cleanRepo = normalizeGithubRepo(repo)
  if (!cleanRepo) return null

  const res = await net.fetch(`https://api.github.com/repos/${cleanRepo}/releases/latest`, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': `Knote/${currentVersion}`
    }
  })

  if (res.status === 404) {
    throw new Error(`找不到 GitHub 儲存庫或尚未發佈 Release（${cleanRepo}）`)
  }
  if (!res.ok) {
    throw new Error(`GitHub 檢查失敗（HTTP ${res.status}）`)
  }

  const data = (await res.json()) as GithubReleasePayload
  const latestVer = (data.tag_name || '').replace(/^v/i, '')
  if (!latestVer || compareSemver(latestVer, currentVersion) <= 0) {
    return null
  }

  const assets = Array.isArray(data.assets) ? data.assets : []
  const matched =
    assets.find(
      (a) =>
        isMatchingInstallerFile(a.name, process.platform) && /setup|knote/i.test(a.name)
    ) ?? assets.find((a) => isMatchingInstallerFile(a.name, process.platform))

  if (!matched) {
    throw new Error(`發現新版本 v${latestVer}，但該 Release 未附上本平台安裝檔`)
  }

  return {
    version: latestVer,
    downloadUrl: matched.browser_download_url,
    fileName: matched.name,
    releaseNotes: data.body || undefined,
    publishedAt: data.published_at || undefined
  }
}

export async function checkForUpdates(): Promise<UpdateStatus> {
  const currentVersion = getKnoteVersion()
  const cfg = loadUpdateConfig()

  broadcastStatus({
    state: 'checking',
    currentVersion,
    checkedAt: Date.now()
  })

  let folderHit: FolderUpdateCandidate | null = null
  let githubHit: Awaited<ReturnType<typeof checkGithubRelease>> = null
  let githubErr: string | null = null

  if (cfg.mode === 'both' || cfg.mode === 'folder') {
    folderHit = scanFolderForUpdate(cfg.localFolder, currentVersion, process.platform)
  }

  if ((cfg.mode === 'both' || cfg.mode === 'github') && cfg.githubRepo) {
    try {
      githubHit = await checkGithubRelease(cfg.githubRepo, currentVersion)
    } catch (err) {
      githubErr = err instanceof Error ? err.message : String(err)
    }
  } else if (cfg.mode === 'github' && !cfg.githubRepo) {
    return broadcastStatus({
      state: 'error',
      currentVersion,
      checkedAt: Date.now(),
      error: '請先填入 GitHub 儲存庫名稱（例如 username/knote）'
    })
  }

  // Pick the highest version across enabled sources
  if (
    folderHit &&
    (!githubHit || compareSemver(folderHit.version, githubHit.version) >= 0)
  ) {
    return broadcastStatus({
      state: 'ready',
      currentVersion,
      latestVersion: folderHit.version,
      source: 'folder',
      installerPath: folderHit.installerPath,
      fileName: folderHit.fileName,
      releaseNotes:
        folderHit.releaseNotes ||
        `已在本機／雲端更新資料夾偵測到新版安裝檔（${folderHit.fileName}），可直接一鍵安裝升級，筆記資料庫將完整保留。`,
      publishedAt: folderHit.publishedAt,
      checkedAt: Date.now()
    })
  }

  if (githubHit) {
    return broadcastStatus({
      state: 'available',
      currentVersion,
      latestVersion: githubHit.version,
      source: 'github',
      downloadUrl: githubHit.downloadUrl,
      fileName: githubHit.fileName,
      releaseNotes: githubHit.releaseNotes,
      publishedAt: githubHit.publishedAt,
      checkedAt: Date.now()
    })
  }

  if (githubErr && cfg.mode === 'github') {
    return broadcastStatus({
      state: 'error',
      currentVersion,
      checkedAt: Date.now(),
      error: githubErr
    })
  }

  return broadcastStatus({
    state: 'up-to-date',
    currentVersion,
    checkedAt: Date.now(),
    error: githubErr || undefined
  })
}

export async function downloadUpdate(): Promise<UpdateStatus> {
  const status = getUpdateStatus()
  if (status.state === 'ready' && status.installerPath && fs.existsSync(status.installerPath)) {
    return status
  }
  if (!status.downloadUrl || !status.fileName) {
    return broadcastStatus({
      ...status,
      state: 'error',
      error: '目前沒有可下載的更新連結，請先重新檢查更新。'
    })
  }

  try {
    const updatesTempDir = path.join(app.getPath('temp'), 'knote-updates')
    fs.mkdirSync(updatesTempDir, { recursive: true })
    const destPath = path.join(updatesTempDir, path.basename(status.fileName))

    broadcastStatus({
      ...status,
      state: 'downloading',
      percent: 0,
      transferredBytes: 0,
      totalBytes: 0
    })

    const res = await net.fetch(status.downloadUrl, {
      headers: { 'User-Agent': `Knote/${getKnoteVersion()}` }
    })
    if (!res.ok || !res.body) {
      throw new Error(`下載更新失敗（HTTP ${res.status}）`)
    }

    const totalBytes = Number(res.headers.get('content-length') || 0)
    const fileStream = fs.createWriteStream(destPath)
    const reader = res.body.getReader()
    let transferredBytes = 0
    let lastEmit = 0

    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (value) {
        fileStream.write(Buffer.from(value))
        transferredBytes += value.byteLength
        const now = Date.now()
        if (now - lastEmit > 120) {
          lastEmit = now
          const percent =
            totalBytes > 0 ? Math.min(99, Math.round((transferredBytes / totalBytes) * 100)) : 0
          broadcastStatus({
            ...status,
            state: 'downloading',
            percent,
            transferredBytes,
            totalBytes
          })
        }
      }
    }

    await new Promise<void>((resolve, reject) => {
      fileStream.end(() => resolve())
      fileStream.on('error', reject)
    })

    return broadcastStatus({
      ...status,
      state: 'ready',
      installerPath: destPath,
      percent: 100,
      transferredBytes,
      totalBytes: totalBytes || transferredBytes
    })
  } catch (err) {
    return broadcastStatus({
      ...status,
      state: 'error',
      error: err instanceof Error ? err.message : String(err)
    })
  }
}

let justUpdatedPending = process.argv.includes('--updated')

export function consumeJustUpdated(): boolean {
  const val = justUpdatedPending
  justUpdatedPending = false
  return val
}

export async function launchInstallerAndQuit(
  installerPath: string
): Promise<{ ok: boolean; error?: string }> {
  if (!installerPath || !fs.existsSync(installerPath)) {
    return { ok: false, error: '找不到安裝檔案，請重新下載或檢查更新資料夾。' }
  }
  try {
    if (process.platform === 'win32') {
      // Native electron-builder NSIS silent in-place update + automatic relaunch:
      // /S = silent (no wizard), --updated = preserve path/data & wait cleanly for app exit,
      // --force-run = automatically relaunch Knote immediately after updating binaries!
      const child = spawn(installerPath, ['--updated', '--force-run', '/S'], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true
      })
      child.unref()
    } else {
      await shell.openPath(installerPath)
    }
    setTimeout(() => {
      app.quit()
    }, 150)
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

export async function installUpdate(): Promise<{ ok: boolean; error?: string }> {
  const status = getUpdateStatus()
  if (!status.installerPath) {
    return { ok: false, error: '尚未準備好更新安裝檔。' }
  }
  return launchInstallerAndQuit(status.installerPath)
}

export async function installUpdateFromFile(): Promise<{
  canceled?: boolean
  ok?: boolean
  error?: string
}> {
  const filters =
    process.platform === 'win32'
      ? [{ name: 'Knote 安裝檔 (*.exe)', extensions: ['exe'] }]
      : process.platform === 'darwin'
        ? [{ name: 'Knote 安裝檔 (*.dmg, *.zip)', extensions: ['dmg', 'zip'] }]
        : [{ name: 'Knote AppImage', extensions: ['AppImage'] }]

  const result = await dialog.showOpenDialog({
    title: '選擇新版 Knote 安裝檔進行升級',
    properties: ['openFile'],
    filters
  })
  if (result.canceled || result.filePaths.length === 0) {
    return { canceled: true }
  }
  return launchInstallerAndQuit(result.filePaths[0])
}
