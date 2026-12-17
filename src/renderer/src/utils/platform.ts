export function isMacPlatform(platform?: string): boolean {
  if (platform) return platform === 'darwin'
  if (typeof navigator !== 'undefined') {
    return /mac/i.test(navigator.platform || navigator.userAgent || '')
  }
  return false
}

export function getModKeyLabel(platform?: string): '⌘' | 'Ctrl' {
  return isMacPlatform(platform) ? '⌘' : 'Ctrl'
}

export function formatShortcut(combo: string, platform?: string): string {
  if (!isMacPlatform(platform)) return combo
  return combo.replace(/\bCtrl\+/gi, '⌘')
}
