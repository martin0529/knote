import React from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'

interface ErrorBoundaryState {
  hasError: boolean
  errorMessage: string
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props)
    this.state = { hasError: false, errorMessage: '' }
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || '介面發生未預期的渲染錯誤'
    }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Knote ErrorBoundary caught error:', error, info)
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children
    }

    return (
      <div className="knote-error-screen">
        <div className="knote-error-card">
          <div className="knote-error-ico">
            <AlertTriangle size={22} strokeWidth={1.9} />
          </div>
          <h2>介面暫時發生異常</h2>
          <p>
            你的本機資料庫與筆記檔案已安全保存，重新載入介面即可恢復工作。
          </p>
          {this.state.errorMessage && (
            <code className="knote-error-detail">{this.state.errorMessage}</code>
          )}
          <button
            type="button"
            className="gn-vault-btn primary"
            onClick={() => window.location.reload()}
          >
            <RefreshCw size={14} />
            <span>重新載入 Knote</span>
          </button>
        </div>
      </div>
    )
  }
}
