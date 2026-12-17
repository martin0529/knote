import { app, type BrowserWindow, type BrowserWindowConstructorOptions } from 'electron'
import fs from 'fs'
import path from 'path'

export type AppPlatform = 'win32' | 'darwin' | 'linux'

export interface PlatformInfo {
  platform: AppPlatform
  isMac: boolean
  isWin: boolean
  modKey: string
}

export function getPlatformInfo(): PlatformInfo {
  const raw = process.platform
  const platform: AppPlatform =
    raw === 'darwin' ? 'darwin' : raw === 'win32' ? 'win32' : 'linux'
  return {
    platform,
    isMac: platform === 'darwin',
    isWin: platform === 'win32',
    modKey: platform === 'darwin' ? '⌘' : 'Ctrl'
  }
}

export function getDefaultVaultPath(): string {
  try {
    const docsDir = app.getPath('documents')
    const legacyVault = path.join(docsDir, 'LectureNote')
    if (fs.existsSync(legacyVault)) {
      return legacyVault
    }
    return path.join(docsDir, 'Knote')
  } catch {
    return path.join(app.getPath('userData'), 'Vault')
  }
}

export function getWindowChromeOptions(): Partial<BrowserWindowConstructorOptions> {
  const { isWin, isMac } = getPlatformInfo()
  if (isWin) {
    return {
      frame: false,
      titleBarStyle: 'hidden'
    }
  }
  if (isMac) {
    return {
      titleBarStyle: 'hiddenInset',
      trafficLightPosition: { x: 14, y: 12 }
    }
  }
  return {
    frame: true
  }
}

export function applyTitleBarTheme(
  _win: BrowserWindow | null,
  _variant: 'library-light' | 'library-dark' | 'doc-light' | 'doc-dark'
): void {
  // Custom adapted <WindowControls /> renders inside the Arc × Linear chrome on Windows,
  // avoiding misaligned native Windows titleBarOverlay rectangles over rounded corners.
}

export interface FontCandidate {
  filePath: string
  supportsUnicode: boolean
}

export function getSystemExportFontCandidates(): FontCandidate[] {
  const candidates: FontCandidate[] = []

  if (process.platform === 'win32') {
    const fontsDir = process.env.WINDIR
      ? path.join(process.env.WINDIR, 'Fonts')
      : 'C:\\Windows\\Fonts'
    const winFonts = [
      { file: 'simhei.ttf', unicode: true },
      { file: 'kaiu.ttf', unicode: true },
      { file: 'STXIHEI.TTF', unicode: true },
      { file: 'simfang.ttf', unicode: true },
      { file: 'simkai.ttf', unicode: true },
      { file: 'arial.ttf', unicode: false }
    ]
    for (const item of winFonts) {
      const fullPath = path.join(fontsDir, item.file)
      if (fs.existsSync(fullPath)) {
        candidates.push({ filePath: fullPath, supportsUnicode: item.unicode })
      }
    }
    return candidates
  }

  if (process.platform === 'darwin') {
    const macFonts = [
      { file: '/Library/Fonts/Arial Unicode.ttf', unicode: true },
      { file: '/System/Library/Fonts/Supplemental/Arial Unicode.ttf', unicode: true },
      { file: '/System/Library/Fonts/Supplemental/STHeiti Light.ttc', unicode: true },
      { file: '/System/Library/Fonts/Supplemental/Arial.ttf', unicode: false }
    ]
    for (const item of macFonts) {
      if (!item.file.toLowerCase().endsWith('.ttc') && fs.existsSync(item.file)) {
        candidates.push({ filePath: item.file, supportsUnicode: item.unicode })
      }
    }
    return candidates
  }

  const linuxFonts = [
    { file: '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttf', unicode: true },
    { file: '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.otf', unicode: true },
    { file: '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', unicode: false }
  ]
  for (const item of linuxFonts) {
    if (fs.existsSync(item.file)) {
      candidates.push({ filePath: item.file, supportsUnicode: item.unicode })
    }
  }
  return candidates
}
