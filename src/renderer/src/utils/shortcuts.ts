import { formatShortcut } from './platform'

export type ShortcutActionId =
  | 'commandPalette'
  | 'toggleSidebar'
  | 'importDocs'
  | 'newNotebook'
  | 'openSettings'
  | 'searchInDoc'
  | 'exportPdf'
  | 'toolSelect'
  | 'toolHighlight'
  | 'toolType'
  | 'toolPen'
  | 'toolArrow'
  | 'toolRect'
  | 'toolEraser'
  | 'toolCrop'
  | 'toolLink'
  | 'toolTape'
  | 'toggleMargin'
  | 'toggleGlobalNote'
  | 'toggleOutline'

export interface ShortcutMeta {
  id: ShortcutActionId
  group: 'global' | 'workspace'
  label: string
  defaultBinding: string
}

export const SHORTCUT_DEFINITIONS: ShortcutMeta[] = [
  { id: 'commandPalette', group: 'global', label: '快速搜尋／指令面板', defaultBinding: 'Ctrl+K' },
  { id: 'toggleSidebar', group: 'global', label: '展開／收合左側空間欄', defaultBinding: 'Ctrl+\\' },
  { id: 'importDocs', group: 'global', label: '匯入文件（PDF / Word / MD）', defaultBinding: 'Ctrl+O' },
  { id: 'newNotebook', group: 'global', label: '新增筆記本', defaultBinding: 'Ctrl+N' },
  { id: 'openSettings', group: 'global', label: '開啟偏好設定', defaultBinding: 'Ctrl+,' },
  { id: 'searchInDoc', group: 'workspace', label: 'PDF 文件內搜尋', defaultBinding: 'Ctrl+F' },
  { id: 'exportPdf', group: 'workspace', label: '匯出目前 PDF', defaultBinding: 'Ctrl+E' },
  { id: 'toolSelect', group: 'workspace', label: '選取／閱讀模式', defaultBinding: 'V' },
  { id: 'toolHighlight', group: 'workspace', label: '螢光筆工具', defaultBinding: 'H' },
  { id: 'toolType', group: 'workspace', label: '文字標記工具', defaultBinding: 'T' },
  { id: 'toolPen', group: 'workspace', label: '手繪畫筆工具', defaultBinding: 'P' },
  { id: 'toolArrow', group: 'workspace', label: '箭頭標註工具', defaultBinding: 'A' },
  { id: 'toolRect', group: 'workspace', label: '方框標註工具', defaultBinding: 'R' },
  { id: 'toolEraser', group: 'workspace', label: '橡皮擦工具', defaultBinding: 'E' },
  { id: 'toolCrop', group: 'workspace', label: '框選摘錄截圖', defaultBinding: 'C' },
  { id: 'toolLink', group: 'workspace', label: '跨文件雙向連結', defaultBinding: 'L' },
  { id: 'toolTape', group: 'workspace', label: '遮罩複習工具', defaultBinding: 'K' },
  { id: 'toggleMargin', group: 'workspace', label: '切換每頁右側留白', defaultBinding: 'M' },
  { id: 'toggleGlobalNote', group: 'workspace', label: '切換右側跨文件筆記', defaultBinding: 'G' },
  { id: 'toggleOutline', group: 'workspace', label: '切換註解大綱面板', defaultBinding: 'B' }
]

export type ShortcutMap = Record<ShortcutActionId, string>

export const DEFAULT_SHORTCUTS: ShortcutMap = SHORTCUT_DEFINITIONS.reduce((acc, item) => {
  acc[item.id] = item.defaultBinding
  return acc
}, {} as ShortcutMap)

const STORAGE_KEY = 'knote_shortcuts_v1'

export function loadSavedShortcuts(): ShortcutMap {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_SHORTCUTS }
    const parsed = JSON.parse(raw) as Partial<Record<ShortcutActionId, string>>
    const merged: ShortcutMap = { ...DEFAULT_SHORTCUTS }
    for (const def of SHORTCUT_DEFINITIONS) {
      const val = parsed[def.id]
      if (typeof val === 'string' && val.trim().length > 0) {
        merged[def.id] = val.trim()
      }
    }
    return merged
  } catch {
    return { ...DEFAULT_SHORTCUTS }
  }
}

export function saveShortcuts(map: ShortcutMap): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map))
  } catch {
    // ignore storage errors
  }
}

function normalizeKeyToken(rawKey: string): string {
  if (!rawKey) return ''
  if (rawKey === ' ') return 'Space'
  if (rawKey.length === 1) return rawKey.toUpperCase()
  const lower = rawKey.toLowerCase()
  if (lower === 'arrowup') return 'ArrowUp'
  if (lower === 'arrowdown') return 'ArrowDown'
  if (lower === 'arrowleft') return 'ArrowLeft'
  if (lower === 'arrowright') return 'ArrowRight'
  if (lower === 'escape') return 'Escape'
  return rawKey
}

/**
 * Converts a KeyboardEvent into a canonical shortcut binding string such as "Ctrl+Shift+K" or "H".
 * Returns null if only modifier keys were pressed.
 */
export function eventToShortcutString(e: KeyboardEvent): string | null {
  const raw = e.key
  if (
    raw === 'Control' ||
    raw === 'Shift' ||
    raw === 'Alt' ||
    raw === 'Meta' ||
    raw === 'Dead' ||
    raw === 'Process'
  ) {
    return null
  }
  const parts: string[] = []
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl')
  if (e.altKey) parts.push('Alt')
  if (e.shiftKey) {
    // Keep Shift when combined with modifiers or special keys; for simple shifted punctuation ignore duplicate
    if (parts.length > 0 || raw.length > 1) {
      parts.push('Shift')
    }
  }
  parts.push(normalizeKeyToken(raw))
  return parts.join('+')
}

export function matchesShortcut(e: KeyboardEvent, binding: string | undefined): boolean {
  if (!binding) return false
  const parts = binding.split('+').map((p) => p.trim()).filter(Boolean)
  if (parts.length === 0) return false

  let needCtrl = false
  let needAlt = false
  let needShift = false
  let mainKey = ''

  for (const p of parts) {
    const low = p.toLowerCase()
    if (low === 'ctrl' || low === 'cmd' || low === 'meta') needCtrl = true
    else if (low === 'alt' || low === 'option') needAlt = true
    else if (low === 'shift') needShift = true
    else mainKey = normalizeKeyToken(p)
  }

  const hasCtrl = e.ctrlKey || e.metaKey
  if (hasCtrl !== needCtrl) return false
  if (e.altKey !== needAlt) return false
  if (needShift !== e.shiftKey) {
    // Allow unshifted character keys unless Shift was explicitly bound
    if (needShift || (mainKey.length === 1 && /[A-Z]/.test(mainKey))) {
      return false
    }
  }

  const pressed = normalizeKeyToken(e.key)
  return pressed.toLowerCase() === mainKey.toLowerCase()
}

export function formatShortcutBinding(
  binding: string,
  platform?: 'win32' | 'darwin' | 'linux'
): string {
  return formatShortcut(binding, platform)
}
