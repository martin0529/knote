import React, { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { useNoteStore } from '../store/useNoteStore'

interface NotesSidebarProps {
  onJumpToPage: (page: number, itemId: string) => void
}

const ACCENT_COLOR: Record<string, string> = {
  transparent: '#0a7cff',
  white: '#b8b6ae',
  yellow: '#e5be3b',
  blue: '#5a9cf8',
  green: '#4cb976',
  pink: '#e57eb0',
  link: '#0a7cff',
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

export const NotesSidebar: React.FC<NotesSidebarProps> = ({ onJumpToPage }) => {
  const { notes, highlights, pageDocs, links } = useNoteStore()
  const [query, setQuery] = useState('')

  const groupedByPage = useMemo(() => {
    const q = query.trim().toLowerCase()
    const map = new Map<
      number,
      Array<{
        kind: 'note' | 'highlight' | 'doc' | 'link'
        id: string
        color: string
        text: string
        yOrder: number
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
        yOrder: -0.1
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
        yOrder: n.yRatio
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
        yOrder: h.rects[0]?.yRatio ?? 0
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
        yOrder: l.targetYRatio
      })
      map.set(l.page, list)
    }

    return Array.from(map.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([page, items]) => ({
        page,
        items: items.sort((a, b) => a.yOrder - b.yOrder)
      }))
  }, [notes, highlights, pageDocs, links, query])

  const docCount = Object.values(pageDocs).filter((t) => htmlToPlainText(t).length > 0).length
  const totalCount =
    notes.filter((n) => n.content.trim()).length + highlights.length + docCount + links.length

  const kindLabel = (kind: 'note' | 'highlight' | 'doc' | 'link') => {
    if (kind === 'doc') return '留白文件'
    if (kind === 'highlight') return '螢光筆'
    if (kind === 'link') return '箭頭連結'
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
            placeholder="篩選筆記、高亮或連結…"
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
                雙擊頁面打字，或切到螢光筆直接劃重點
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
                  onClick={() => onJumpToPage(group.page, item.id)}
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
