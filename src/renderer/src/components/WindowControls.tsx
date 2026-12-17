import React, { useEffect, useState } from 'react'
import { Copy, Minus, Square, X } from 'lucide-react'
import { isMacPlatform } from '../utils/platform'

interface WindowControlsProps {
  platform?: 'win32' | 'darwin' | 'linux'
}

export const WindowControls: React.FC<WindowControlsProps> = ({ platform }) => {
  const isMac = isMacPlatform(platform)
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    if (isMac) return
    window.api
      .windowIsMaximized()
      .then((v) => setMaximized(Boolean(v)))
      .catch(() => undefined)
    const unsub = window.api.onWindowMaximizedChange((v) => setMaximized(Boolean(v)))
    return unsub
  }, [isMac])

  if (isMac) return null

  return (
    <div className="arc-win-controls" aria-label="視窗控制">
      <button
        type="button"
        className="arc-win-btn"
        title="最小化"
        aria-label="最小化"
        onClick={() => window.api.windowMinimize()}
      >
        <Minus size={13} strokeWidth={1.85} />
      </button>
      <button
        type="button"
        className="arc-win-btn"
        title={maximized ? '還原視窗' : '最大化'}
        aria-label={maximized ? '還原視窗' : '最大化'}
        onClick={() => window.api.windowToggleMaximize().then(setMaximized)}
      >
        {maximized ? <Copy size={11.5} strokeWidth={1.85} /> : <Square size={11} strokeWidth={1.85} />}
      </button>
      <button
        type="button"
        className="arc-win-btn is-close"
        title="關閉視窗"
        aria-label="關閉視窗"
        onClick={() => window.api.windowClose()}
      >
        <X size={13.5} strokeWidth={1.9} />
      </button>
    </div>
  )
}
