import React, { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import type { HighlightRect } from '@shared/types'
import { useNoteStore } from '../store/useNoteStore'

interface NotesSidebarProps {
  onJumpToPage: (page: number, itemId: string) => void
  onJumpToSlide?: (page: number, rects?: HighlightRect[], pulseId?: string) => void
  onOpenBacklinkNotebook?: (notebookId: string, linkId: string) => void
}

const ACCENT_COLOR: Record<string, string> = {
  transparent: '#0a7cff',
  white: '#b8b6ae',
  yellow: '#e5be3b',
  blue: '#5a9cf8',
  green: '#4cb976',
  pink: '#e57eb0',
  link: '#0a7cff',
  xlink: '#4f46e5',
  tape: '#3e8a70',
  image: '#0284c7',
  doc: '#1b2e4b'
}

function htmlToPlainText(raw: string): string {
  if (!raw) return ''
  return raw
    .replace(/<span[^>]*data-latex="([^"]*)"[^>]*>[\s\S]*?<\/span>/gi, ' $1 ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(div|p|li|h1|h2|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export const NotesSidebar: React.FC<NotesSidebarProps> = ({
  onJumpToPage,
  onJumpToSlide,
  onOpenBacklinkNotebook
}) => {
  const {
    notes,
    highlights,
    pageDocs,
    links,
    globalLinks,
    currentPdfBacklinks,
    tapes,
    slideImages
  } = useNoteStore()
  const [query, setQuery] = useState('')

  const groupedByPage = useMemo(() => {
    const q = query.trim().toLowerCase()
    const map = new Map<
      number,
      Array<{
        kind: 'note' | 'highlight' | 'doc' | 'link' | 'xlink' | 'glink' | 'tape' | 'image'
        id: string
        color: string
        text: string
        yOrder: number
        onSelect: () => void
      }>
    >()

    for (const [pageKey, content] of Object.entries(pageDocs)) {
      const page = Number(pageKey)
      const plain = htmlToPlainText(content)
      if (!plain) continue
      if (q && !plain.toLowerCase().includes(q)) continue
      const list = map.get(page) ?? []
      list.push({
        kind: 'doc',
        id: `doc_${page}`,
        color: 'doc',
        text: plain,
        yOrder: -0.1,
        onSelect: () => onJumpToPage(page, `doc_${page}`)
      })
      map.set(page, list)
    }

    for (const bl of currentPdfBacklinks) {
      const page = bl.link.page || 1
      const body = bl.link.sourceText || bl.link.targetText || `第 ${page} 頁註解`
      const label = `「${bl.notebookTitle}」${body}`
      if (q && !label.toLowerCase().includes(q)) continue
      const list = map.get(page) ?? []
      list.push({
        kind: 'xlink',
        id: `xlink_${bl.notebookId}_${bl.link.id}`,
        color: 'xlink',
        text: label,
        yOrder: bl.link.targetRects?.[0]?.yRatio ?? 0.01,
        onSelect: () => {
          if (onJumpToSlide) onJumpToSlide(page, bl.link.targetRects, bl.link.id)
          else onJumpToPage(page, bl.link.id)
          onOpenBacklinkNotebook?.(bl.notebookId, bl.link.id)
        }
      })
      map.set(page, list)
    }

    for (const gl of globalLinks) {
      const page = gl.page || 1
      const label = gl.sourceText || gl.targetText || `第 ${page} 頁筆記連結`
      if (q && !label.toLowerCase().includes(q)) continue
      const list = map.get(page) ?? []
      list.push({
        kind: 'glink',
        id: `glink_${gl.id}`,
        color: 'xlink',
        text: label,
        yOrder: gl.targetRects?.[0]?.yRatio ?? 0.02,
        onSelect: () => {
          if (onJumpToSlide) onJumpToSlide(page, gl.targetRects, gl.id)
          else onJumpToPage(page, gl.id)
          window.dispatchEvent(
            new CustomEvent('lecturenote:jump-to-note-anchor', {
              detail: { scope: 'global', globalLinkId: gl.id }
            })
          )
        }
      })
      map.set(page, list)
    }

    for (const n of notes) {
      if (!n.content.trim()) continue
      if (q && !n.content.toLowerCase().includes(q)) continue
      const list = map.get(n.page) ?? []
      list.push({
        kind: 'note',
        id: n.id,
        color: n.color,
        text: n.content,
        yOrder: n.yRatio,
        onSelect: () => onJumpToPage(n.page, n.id)
      })
      map.set(n.page, list)
    }

    for (const h of highlights) {
      if (q && !h.text.toLowerCase().includes(q)) continue
      const list = map.get(h.page) ?? []
      list.push({
        kind: 'highlight',
        id: h.id,
        color: h.color,
        text: h.text || '（高亮文字）',
        yOrder: h.rects[0]?.yRatio ?? 0,
        onSelect: () => onJumpToPage(h.page, h.id)
      })
      map.set(h.page, list)
    }

    for (const l of links) {
      const label = l.targetText ? `↪ ${l.targetText}` : '↪ 連結至 Slide 指定位置'
      if (q && !label.toLowerCase().includes(q)) continue
      const list = map.get(l.page) ?? []
      list.push({
        kind: 'link',
        id: l.id,
        color: 'link',
        text: label,
        yOrder: l.targetYRatio,
        onSelect: () => onJumpToPage(l.page, l.id)
      })
      map.set(l.page, list)
    }

    for (const t of tapes) {
      const label = `第 ${t.page} 頁遮罩膠帶`
      if (q && !label.toLowerCase().includes(q) && !'遮罩'.includes(q)) continue
      const list = map.get(t.page) ?? []
      list.push({
        kind: 'tape',
        id: `tape_${t.id}`,
        color: 'tape',
        text: label,
        yOrder: t.rect.yRatio,
        onSelect: () => {
          if (onJumpToSlide) onJumpToSlide(t.page, [t.rect], t.id)
          else onJumpToPage(t.page, t.id)
        }
      })
      map.set(t.page, list)
    }

    for (const im of slideImages) {
      const page = im.page || 1
      const label = `第 ${page} 頁摘錄貼圖`
      if (q && !label.toLowerCase().includes(q) && !'貼圖'.includes(q)) continue
      const list = map.get(page) ?? []
      list.push({
        kind: 'image',
        id: `img_${im.id}`,
        color: 'image',
        text: label,
        yOrder: im.yRatio,
        onSelect: () => onJumpToPage(page, im.id)
      })
      map.set(page, list)
    }

    return Array.from(map.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([page, items]) => ({
        page,
        items: items.sort((a, b) => a.yOrder - b.yOrder)
      }))
  }, [
    notes,
    highlights,
    pageDocs,
    links,
    globalLinks,
    currentPdfBacklinks,
    tapes,
    slideImages,
    query,
    onJumpToPage,
    onJumpToSlide,
    onOpenBacklinkNotebook
  ])

  const docCount = Object.values(pageDocs).filter((t) => htmlToPlainText(t).length > 0).length
  const totalCount =
    notes.filter((n) => n.content.trim()).length +
    highlights.length +
    docCount +
    links.length +
    globalLinks.length +
    currentPdfBacklinks.length +
    tapes.length +
    slideImages.length

  const kindLabel = (
    kind: 'note' | 'highlight' | 'doc' | 'link' | 'xlink' | 'glink' | 'tape' | 'image'
  ) => {
    if (kind === 'doc') return '舊版留白'
    if (kind === 'highlight') return '螢光筆'
    if (kind === 'xlink' || kind === 'glink') return '筆記連結'
    if (kind === 'link') return '箭頭連結'
    if (kind === 'tape') return '複習遮罩'
    if (kind === 'image') return '頁面貼圖'
    return '文字筆記'
  }

  return (
    <aside className="notes-sidebar">
      <div className="sidebar-header">
        <div className="sidebar-title-row">
          <span>大綱與註解</span>
          <span style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 500 }}>
            {totalCount} 項
          </span>
        </div>
        <div className="sidebar-search-wrap">
          <Search size={13} className="sidebar-search-icon" />
          <input
            className="sidebar-search"
            type="text"
            placeholder="篩選筆記、連結、高亮或遮罩…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      <div className="sidebar-list">
        {groupedByPage.length === 0 ? (
          <div className="sidebar-empty">
            {totalCount === 0 ? (
              <>
                尚無註解
                <br />
                雙擊頁面打字、劃螢光筆，或建立筆記雙向連結
              </>
            ) : (
              '找不到符合條件的註解'
            )}
          </div>
        ) : (
          groupedByPage.map((group) => (
            <div key={group.page} className="sidebar-page-group">
              <h4>第 {group.page} 頁</h4>
              {group.items.map((item) => (
                <div
                  key={item.id}
                  className="sidebar-row"
                  onClick={item.onSelect}
                >
                  <span
                    className="sidebar-row-accent"
                    style={{ background: ACCENT_COLOR[item.color] ?? '#94a3b8' }}
                  />
                  <div className="sidebar-row-meta">{kindLabel(item.kind)}</div>
                  <div className="sidebar-row-text">{item.text}</div>
                </div>
              ))}
            </div>
          ))
        )}
      </div>
    </aside>
  )
}
