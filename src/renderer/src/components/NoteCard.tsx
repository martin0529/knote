import React, { useEffect, useRef, useState } from 'react'
import 'katex/dist/katex.min.css'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import { ArrowUpRight, GripVertical, Trash2 } from 'lucide-react'
import type { NoteColor, NoteFontSize, TextNote } from '@shared/types'
import { useShallow } from 'zustand/react/shallow'
import { useNoteStore } from '../store/useNoteStore'

interface NoteCardProps {
  note: TextNote
  pageWidth: number
  pageHeight: number
  maxRightRatio: number
}

const COLORS: { id: NoteColor; label: string; cls: string }[] = [
  { id: 'transparent', label: '透明無框', cls: 'swatch-transparent' },
  { id: 'white', label: '純白', cls: 'swatch-white' },
  { id: 'yellow', label: '淡黃', cls: 'swatch-yellow' },
  { id: 'blue', label: '天空藍', cls: 'swatch-blue' },
  { id: 'green', label: '薄荷綠', cls: 'swatch-green' },
  { id: 'pink', label: '櫻花粉', cls: 'swatch-pink' }
]

const SIZES: { id: NoteFontSize; label: string }[] = [
  { id: 'sm', label: 'S' },
  { id: 'md', label: 'M' },
  { id: 'lg', label: 'L' }
]

export const NoteCard: React.FC<NoteCardProps> = ({
  note,
  pageWidth,
  pageHeight,
  maxRightRatio
}) => {
  const {
    mode,
    selectedNoteId,
    editingNoteId,
    highlightedPulseId,
    linkingFromNoteId,
    pendingLinkTarget,
    selectNote,
    setEditingNote,
    setLinkingFromNoteId,
    addLink,
    setMode,
    updateNote,
    moveNote,
    resizeNote,
    deleteNote
  } = useNoteStore(
    useShallow((s) => ({
      mode: s.mode,
      selectedNoteId: s.selectedNoteId,
      editingNoteId: s.editingNoteId,
      highlightedPulseId: s.highlightedPulseId,
      linkingFromNoteId: s.linkingFromNoteId,
      pendingLinkTarget: s.pendingLinkTarget,
      selectNote: s.selectNote,
      setEditingNote: s.setEditingNote,
      setLinkingFromNoteId: s.setLinkingFromNoteId,
      addLink: s.addLink,
      setMode: s.setMode,
      updateNote: s.updateNote,
      moveNote: s.moveNote,
      resizeNote: s.resizeNote,
      deleteNote: s.deleteNote
    }))
  )

  const isSelected = selectedNoteId === note.id
  const isEditing = editingNoteId === note.id
  const isPulsed = highlightedPulseId === note.id
  const isLinkingSource = linkingFromNoteId === note.id

  const [draft, setDraft] = useState(note.content)
  const [dragPos, setDragPos] = useState<{ xRatio: number; yRatio: number } | null>(null)
  const [resizeWidth, setResizeWidth] = useState<number | null>(null)

  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const cardRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    setDraft(note.content)
  }, [note.content])

  useEffect(() => {
    if (isEditing && textareaRef.current) {
      const el = textareaRef.current
      el.focus()
      el.setSelectionRange(el.value.length, el.value.length)
      el.style.height = 'auto'
      el.style.height = `${Math.max(el.scrollHeight, 26)}px`
    }
  }, [isEditing])

  const autoResizeTextarea = () => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.max(el.scrollHeight, 26)}px`
  }

  const commitEdit = () => {
    const trimmed = draft.trim()
    if (trimmed.length === 0) {
      deleteNote(note.id)
      return
    }
    if (draft !== note.content) {
      updateNote(note.id, { content: draft }, true)
    }
    setEditingNote(null)
  }

  const wrapSelection = (before: string, after: string, placeholder: string) => {
    const el = textareaRef.current
    if (!el) return
    const start = el.selectionStart
    const end = el.selectionEnd
    const selected = draft.slice(start, end)
    const inner = selected || placeholder
    const next = draft.slice(0, start) + before + inner + after + draft.slice(end)
    setDraft(next)
    updateNote(note.id, { content: next }, false)
    requestAnimationFrame(() => {
      if (!textareaRef.current) return
      textareaRef.current.focus()
      const selStart = start + before.length
      textareaRef.current.setSelectionRange(selStart, selStart + inner.length)
      autoResizeTextarea()
    })
  }

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      commitEdit()
      return
    }
    if (e.key === 'Tab') {
      e.preventDefault()
      const el = e.currentTarget
      const start = el.selectionStart
      const end = el.selectionEnd
      const next = draft.slice(0, start) + '  ' + draft.slice(end)
      setDraft(next)
      updateNote(note.id, { content: next }, false)
      requestAnimationFrame(() => {
        if (!textareaRef.current) return
        textareaRef.current.setSelectionRange(start + 2, start + 2)
      })
      return
    }
    if (e.ctrlKey || e.metaKey) {
      const k = e.key.toLowerCase()
      if (k === 'b') {
        e.preventDefault()
        wrapSelection('**', '**', '重點')
      } else if (k === 'i') {
        e.preventDefault()
        wrapSelection('*', '*', '斜體')
      } else if (k === 'm') {
        e.preventDefault()
        wrapSelection('$', '$', 'x^2')
      }
    }
  }

  const startDrag = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    // If completing an arrow link in link mode, let onClick handle it instead of dragging
    if (mode === 'link' && pendingLinkTarget && pendingLinkTarget.page === note.page) {
      return
    }
    e.stopPropagation()
    selectNote(note.id)

    const startX = e.clientX
    const startY = e.clientY
    const origX = note.xRatio
    const origY = note.yRatio
    let moved = false
    let latestX = origX
    let latestY = origY

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX
      const dy = ev.clientY - startY
      if (!moved && Math.hypot(dx, dy) < 4) return
      moved = true
      latestX = Math.max(0.005, Math.min(maxRightRatio - 0.08, origX + dx / pageWidth))
      latestY = Math.max(0.005, Math.min(0.95, origY + dy / pageHeight))
      setDragPos({ xRatio: latestX, yRatio: latestY })
    }

    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      if (moved) {
        moveNote(note.id, latestX, latestY)
        setDragPos(null)
      }
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const startResize = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()

    const startX = e.clientX
    const origW = note.widthRatio
    let latestW = origW

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX
      latestW = Math.max(0.12, Math.min(0.88, origW + dx / pageWidth))
      setResizeWidth(latestW)
    }

    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      resizeNote(note.id, latestW)
      setResizeWidth(null)
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const handleCardClick = (e: React.MouseEvent) => {
    e.stopPropagation()
    // If user selected target slide text in arrow link mode, clicking this note attaches the arrow!
    if (mode === 'link' && pendingLinkTarget && pendingLinkTarget.page === note.page) {
      addLink({
        page: note.page,
        sourceNoteId: note.id,
        sourceXRatio: note.xRatio,
        sourceYRatio: note.yRatio + 0.03,
        targetXRatio: pendingLinkTarget.xRatio,
        targetYRatio: pendingLinkTarget.yRatio,
        targetText: pendingLinkTarget.text,
        targetRects: pendingLinkTarget.rects
      })
      setMode('select')
      return
    }
    selectNote(note.id)
  }

  const effectiveX = dragPos ? dragPos.xRatio : note.xRatio
  const effectiveY = dragPos ? dragPos.yRatio : note.yRatio
  const effectiveW = resizeWidth !== null ? resizeWidth : note.widthRatio

  return (
    <div
      ref={cardRef}
      data-note-id={note.id}
      className={`note-card color-${note.color} ${isSelected || isLinkingSource ? 'selected' : ''} ${isEditing ? 'editing' : ''} ${isPulsed ? 'pulsed' : ''}`}
      style={{
        left: `${effectiveX * pageWidth}px`,
        top: `${effectiveY * pageHeight}px`,
        width: `${effectiveW * pageWidth}px`
      }}
      onClick={handleCardClick}
      onDoubleClick={(e) => {
        e.stopPropagation()
        setEditingNote(note.id)
      }}
    >
      {(isSelected || isEditing) && (
        <div
          className="note-mini-bar"
          onMouseDown={(e) => {
            e.preventDefault()
            e.stopPropagation()
          }}
        >
          <span className="note-drag-handle" title="拖動移動位置" onPointerDown={startDrag}>
            <GripVertical size={13} />
          </span>

          {COLORS.map((c) => (
            <button
              key={c.id}
              className={`swatch-btn ${c.cls} ${note.color === c.id ? 'active' : ''}`}
              title={c.label}
              onClick={() => updateNote(note.id, { color: c.id }, true)}
            />
          ))}

          <span style={{ width: 1, height: 12, background: 'var(--border)', margin: '0 2px' }} />

          {SIZES.map((s) => (
            <button
              key={s.id}
              className={`note-size-btn ${note.fontSize === s.id ? 'active' : ''}`}
              onClick={() => updateNote(note.id, { fontSize: s.id }, true)}
            >
              {s.label}
            </button>
          ))}

          <span style={{ width: 1, height: 12, background: 'var(--border)', margin: '0 2px' }} />

          <button
            className={`note-size-btn ${isLinkingSource ? 'active' : ''}`}
            title="拉箭頭連結 Slide 上的文字"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}
            onClick={() => setLinkingFromNoteId(isLinkingSource ? null : note.id)}
          >
            <ArrowUpRight size={13} />
            連結
          </button>

          <button
            className="note-del-btn"
            title="刪除筆記"
            onClick={() => deleteNote(note.id)}
          >
            <Trash2 size={13} />
          </button>
        </div>
      )}

      <div className={`note-body size-${note.fontSize}`}>
        {isEditing ? (
          <textarea
            ref={textareaRef}
            className="note-textarea"
            rows={1}
            placeholder="輸入文字（支援 Markdown / $LaTeX$，按 Esc 完成）"
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value)
              updateNote(note.id, { content: e.target.value }, false)
              autoResizeTextarea()
            }}
            onKeyDown={handleTextareaKeyDown}
            onBlur={commitEdit}
          />
        ) : (
          <div className="note-markdown" onPointerDown={startDrag}>
            <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]}>
              {note.content || '*雙擊輸入文字*'}
            </ReactMarkdown>
          </div>
        )}
      </div>

      <div className="note-resize-handle" title="拖動調整寬度" onPointerDown={startResize} />
    </div>
  )
}
