import React, { useEffect } from 'react'
import { AlertTriangle, X } from 'lucide-react'

interface ConfirmDialogProps {
  open: boolean
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  onConfirm: () => void
  onCancel: () => void
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  message,
  confirmLabel = '確定刪除',
  cancelLabel = '取消',
  danger = true,
  onConfirm,
  onCancel
}) => {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onCancel()
      } else if (e.key === 'Enter') {
        e.preventDefault()
        e.stopPropagation()
        onConfirm()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, onConfirm, onCancel])

  if (!open) return null

  return (
    <div
      className="gn-vault-backdrop gn-confirm-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="knote-confirm-title"
      onClick={onCancel}
    >
      <div className="gn-vault-modal gn-confirm-modal" onClick={(e) => e.stopPropagation()}>
        <div className="gn-vault-modal-head">
          <div className="gn-vault-modal-title">
            <AlertTriangle
              size={17}
              style={{ color: danger ? 'var(--danger)' : 'var(--gn-blue)', flexShrink: 0 }}
            />
            <h3 id="knote-confirm-title">{title}</h3>
          </div>
          <button
            type="button"
            className="gn-vault-close"
            aria-label="關閉"
            onClick={onCancel}
          >
            <X size={16} />
          </button>
        </div>

        <p className="gn-confirm-message">{message}</p>

        <div className="gn-vault-actions">
          <button type="button" className="gn-vault-btn secondary" onClick={onCancel}>
            <span>{cancelLabel}</span>
          </button>
          <button
            type="button"
            className={`gn-vault-btn ${danger ? 'danger' : 'primary'}`}
            onClick={onConfirm}
          >
            <span>{confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
