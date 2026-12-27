import React, { useEffect, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookText,
  ChevronDown,
  Crop,
  Database,
  FileDown,
  FileText,
  FolderPlus,
  FolderSync,
  Highlighter,
  MousePointer2,
  PanelRight,
  SlidersHorizontal,
  Sparkles,
  Sticker,
  X
} from 'lucide-react'
import type { VaultInfo } from '@shared/types'

interface OnboardingModalProps {
  vaultInfo: VaultInfo | null
  initialStep?: number
  onChooseVaultFolder: () => void
  onImportDocs: () => void
  onClose: () => void
}

interface GuideStepMeta {
  id: number
  tabLabel: string
  title: string
  subtitle: string
}

const GUIDE_STEPS: GuideStepMeta[] = [
  {
    id: 1,
    tabLabel: '1. 匯入與空間',
    title: '匯入文件並建立課程空間',
    subtitle: '把 PDF、Word 或 Markdown 放進來，用資料夾井井有條地收納。'
  },
  {
    id: 2,
    tabLabel: '2. 畫重點與摘錄',
    title: '在投影片上直接畫重點與高畫質摘錄',
    subtitle: '瀏覽時選字即高亮，遇到重要圖表直接高畫質框選截圖。'
  },
  {
    id: 3,
    tabLabel: '3. 並排筆記排版',
    title: '開啟右側並排筆記，像 Word 一樣自由排版',
    subtitle: '一份筆記對應整門課多份 PDF，支援精確 pt 字級、速查表與圖片繞圖。'
  },
  {
    id: 4,
    tabLabel: '4. 一鍵雙向連結',
    title: '雙向連結一點就通（只需記住 3 個動作）',
    subtitle: '不再被一堆按鈕搞混——隨手寫、隨手選，一點就能從筆記跳回簡報原頁。'
  },
  {
    id: 5,
    tabLabel: '5. 複習與匯出',
    title: '考前主動回憶遮罩與 1:1 匯出',
    subtitle: '遮起來自我測驗，最後一鍵匯出為標準 A4 Word (.docx) 或 PDF。'
  }
]

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  vaultInfo,
  initialStep = 0,
  onChooseVaultFolder,
  onImportDocs,
  onClose
}) => {
  const total = GUIDE_STEPS.length
  const [stepIdx, setStepIdx] = useState(() =>
    Math.max(0, Math.min(total - 1, initialStep ?? 0))
  )
  const step = GUIDE_STEPS[stepIdx]

  useEffect(() => {
    setStepIdx(Math.max(0, Math.min(total - 1, initialStep ?? 0)))
  }, [initialStep, total])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        setStepIdx((i) => Math.min(total - 1, i + 1))
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        setStepIdx((i) => Math.max(0, i - 1))
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, total])

  return (
    <div className="gn-vault-backdrop" onClick={onClose}>
      <div
        className="gn-onboard-modal"
        role="dialog"
        aria-modal="true"
        aria-label="如何開始使用 Knote"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="gn-vault-close gn-onboard-x"
          aria-label="關閉"
          title="關閉 (Esc)"
          onClick={onClose}
        >
          <X size={16} />
        </button>

        {/* Header */}
        <div className="gn-onboard-header">
          <div className="gn-onboard-brand">
            <div className="gn-onboard-badge">
              <span className="knote-mark lg" />
            </div>
            <div>
              <div className="gn-onboard-kicker">
                <span>如何開始</span>
                <span className="gn-onboard-pill">步驟 {stepIdx + 1} / {total}</span>
              </div>
              <h2>{step.title}</h2>
              <p>{step.subtitle}</p>
            </div>
          </div>
        </div>

        {/* Clickable 5-Step Tabs */}
        <div className="gn-onboard-stepper" role="tablist" aria-label="教學步驟">
          {GUIDE_STEPS.map((item, idx) => {
            const stateClass = idx === stepIdx ? 'active' : idx < stepIdx ? 'done' : ''
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={idx === stepIdx}
                className={`gn-step-tab ${stateClass}`}
                onClick={() => setStepIdx(idx)}
              >
                {item.tabLabel}
              </button>
            )
          })}
        </div>

        {/* Scrollable Step Body */}
        <div className="gn-onboard-body" key={step.id}>
          {stepIdx === 0 && (
            <div className="gn-guide-grid">
              <div className="gn-guide-steps-col">
                <div className="gn-guide-item">
                  <span className="gn-guide-num">1</span>
                  <div>
                    <strong>匯入或建立文件</strong>
                    <p>直接把電腦上的 PDF、Word (.docx) 或 Markdown 拖進主畫面，或點右上角「+ 新增」開啟純淨筆記。</p>
                  </div>
                </div>
                <div className="gn-guide-item">
                  <span className="gn-guide-num">2</span>
                  <div>
                    <strong>用空間資料夾整理</strong>
                    <p>在左側「空間資料夾」點 <code>+</code> 建立科目與子資料夾（支援批次選取匯出、卡片與清單檢視切換）。</p>
                  </div>
                </div>
                <div className="gn-guide-item">
                  <span className="gn-guide-num">3</span>
                  <div>
                    <strong>本機獨立資料庫託管</strong>
                    <p>所有檔案與筆記皆複製並安全保存在專屬 Vault，就算移動原本桌面檔案也不會斷鏈。</p>
                  </div>
                </div>
              </div>

              <div className="gn-guide-preview">
                <div className="gn-preview-label">檔案庫與資料夾預覽</div>
                <div className="gn-mock-lib">
                  <div className="gn-mock-folder-row">
                    <FolderPlus size={13} />
                    <span>MGT2324 策略管理</span>
                    <span className="gn-mock-chip">4 份文件</span>
                  </div>
                  <div className="gn-mock-cards">
                    <div className="gn-mock-card">
                      <span className="gn-mock-tag">PDF</span>
                      <div className="gn-mock-thumb" />
                      <small>Class 02 價值創造</small>
                    </div>
                    <div className="gn-mock-card is-nb">
                      <span className="gn-mock-tag nb">筆記</span>
                      <div className="gn-mock-lines">
                        <i />
                        <i />
                        <i />
                      </div>
                      <small>期中總複習筆記</small>
                    </div>
                  </div>
                </div>

                <div className="gn-onboard-vault">
                  <div className="gn-onboard-vault-left">
                    <Database size={14} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
                    <div className="gn-onboard-vault-info">
                      <span className="gn-onboard-vault-title">Vault 儲存位置</span>
                      <code className="gn-onboard-vault-path">
                        {vaultInfo?.vaultPath ?? 'Documents/Knote'}
                      </code>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="gn-vault-btn secondary gn-vault-mini-btn"
                    onClick={onChooseVaultFolder}
                  >
                    <FolderSync size={12.5} />
                    <span>變更…</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {stepIdx === 1 && (
            <div className="gn-guide-grid">
              <div className="gn-guide-steps-col">
                <div className="gn-guide-item">
                  <span className="gn-guide-num">1</span>
                  <div>
                    <strong>選取與雙擊打字 <kbd>V</kbd></strong>
                    <p>預設工具即可平滑瀏覽、反白複製文字；在空白處雙擊就能直接在投影片上打字做標記。</p>
                  </div>
                </div>
                <div className="gn-guide-item">
                  <span className="gn-guide-num">2</span>
                  <div>
                    <strong>螢光筆與手繪工具 <kbd>H</kbd> <kbd>P</kbd></strong>
                    <p>拖選文字立刻柔和上色，不遮擋字跡；底部浮動工具列可自由拖曳吸附上、下、左、右四邊，也能一鍵收合。</p>
                  </div>
                </div>
                <div className="gn-guide-item">
                  <span className="gn-guide-num">3</span>
                  <div>
                    <strong>高畫質框選「摘錄」 <kbd>C</kbd></strong>
                    <p>遇到關鍵圖表或模型，切到 <code>摘錄</code> 拖出選框，即可點「放入筆記」、直接拖過去或複製高解析圖片。</p>
                  </div>
                </div>
              </div>

              <div className="gn-guide-preview">
                <div className="gn-preview-label">投影片框選摘錄示範</div>
                <div className="gn-mock-slide">
                  <div className="gn-mock-slide-title">Value Creation Framework</div>
                  <div className="gn-mock-hl">WTP - Opportunity Cost = Value Added</div>
                  <div className="gn-mock-crop-box">
                    <span>高畫質摘錄框</span>
                  </div>
                  <div className="gn-mock-crop-bar">
                    <span className="is-primary">放入筆記</span>
                    <span>複製</span>
                    <span>貼在頁面</span>
                  </div>
                </div>
                <div className="gn-mock-dock-pill">
                  <span><MousePointer2 size={11} /> 選取</span>
                  <span><Highlighter size={11} /> 螢光</span>
                  <span>文字</span>
                  <span>繪圖</span>
                  <span className="is-active"><Crop size={11} /> 摘錄</span>
                  <span>遮罩</span>
                </div>
              </div>
            </div>
          )}

          {stepIdx === 2 && (
            <div className="gn-guide-grid">
              <div className="gn-guide-steps-col">
                <div className="gn-guide-item">
                  <span className="gn-guide-num">1</span>
                  <div>
                    <strong>一鍵開啟並排筆記</strong>
                    <p>在閱讀 PDF 時點右上角「<strong>筆記</strong>」按鈕（或按快捷鍵 <code>Ctrl+G</code>），右側立即展開 Word 等級 A4 筆記。</p>
                  </div>
                </div>
                <div className="gn-guide-item">
                  <span className="gn-guide-num">2</span>
                  <div>
                    <strong>Word 規格排版與速查表</strong>
                    <p>頂部排版列可直接調精確 <code>pt</code> 字級（最小 5pt）、字體顏色、底紋，按「版面」切換標準 A4、多欄速查表或流式長頁。</p>
                  </div>
                </div>
                <div className="gn-guide-item">
                  <span className="gn-guide-num">3</span>
                  <div>
                    <strong>輸入 <code>/</code> 指令與圖片繞圖</strong>
                    <p>在筆記打一個 <code>/</code> 快速插入表格、公式或速查表模板；點擊圖片上方「<strong>版面</strong>」即可設定左右繞圖或自由拖擺。</p>
                  </div>
                </div>
              </div>

              <div className="gn-guide-preview">
                <div className="gn-preview-label">並排 A4 筆記示範</div>
                <div className="gn-mock-split">
                  <div className="gn-mock-split-pdf">
                    <PanelRight size={13} />
                    <span>左側投影片</span>
                  </div>
                  <div className="gn-mock-split-a4">
                    <div className="gn-mock-a4-ribbon">
                      <span>11 pt ▾</span>
                      <span><b>B</b> <i>I</i></span>
                      <span><SlidersHorizontal size={10} /> 版面</span>
                    </div>
                    <div className="gn-mock-a4-sheet">
                      <div className="gn-mock-a4-h1">第 2 講重點整理</div>
                      <div className="gn-mock-a4-wraprow">
                        <div className="gn-mock-a4-lines">
                          <i />
                          <i />
                          <i />
                        </div>
                        <div className="gn-mock-a4-img">圖表（右繞）</div>
                      </div>
                      <div className="gn-mock-slash-pill">輸入 / 插入表格、公式、速查表…</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {stepIdx === 3 && (
            <div className="gn-guide-grid">
              <div className="gn-guide-steps-col">
                <div className="gn-guide-item is-highlight">
                  <span className="gn-guide-num">1</span>
                  <div>
                    <strong>筆記文字 → 連到投影片</strong>
                    <p>
                      反白筆記文字 → 點浮動條{' '}
                      <code>↗ 連第 N 頁</code>（清爽底線＋極簡 <code>p.N</code> 角標）；不選字點標題列{' '}
                      <code>連 p.N</code> 則直接插入 Zotero 風格 <code>p.N ↗</code> 註解角標。
                    </p>
                  </div>
                </div>
                <div className="gn-guide-item">
                  <span className="gn-guide-num">2</span>
                  <div>
                    <strong>投影片文字 → 寫註解或綁定已有文字</strong>
                    <p>
                      在投影片反白文字按滑鼠右鍵：選「<strong>寫註解</strong>」插入 <code>p.N ↗</code> 角標直接開寫（不複製原文）；選「<strong>連結到筆記已有文字</strong>」再反白右側筆記完成綁定。
                    </p>
                  </div>
                </div>
                <div className="gn-guide-item">
                  <span className="gn-guide-num">3</span>
                  <div>
                    <strong>框選圖表自動連結 · 隨時取消</strong>
                    <p>
                      用 <code>摘錄</code> 截圖「放入筆記」自動記住原頁；懸停藍色連結框點右上角{' '}
                      <code>×</code> 或按右鍵選「取消連結」，即可移除標記並保留你的註解文字。
                    </p>
                  </div>
                </div>
              </div>

              <div className="gn-guide-preview">
                <div className="gn-preview-label">統一角標與底線預覽</div>
                <div className="gn-mock-link-scene">
                  <div className="gn-mock-bubble">
                    <span className="gn-mock-bubble-split">
                      <b><ArrowUpRight size={11} /> 連第 2 頁</b>
                      <i><ChevronDown size={10} /></i>
                    </span>
                    <span>挖空</span>
                    <span>B</span>
                  </div>
                  <div className="gn-mock-selected-text">
                    核心結論：<mark>顧客願付價格大於機會成本</mark>
                  </div>
                  <div className="gn-mock-link-arrow">
                    <Sparkles size={12} />
                    <span>滑鼠懸停連結才顯示完整檔名，讓筆記保持乾淨俐落</span>
                  </div>
                  <div className="gn-mock-link-chip">
                    <BookText size={11} />
                    <span>p.2 ↗</span>
                    <span className="gn-mock-chip-badge">註解角標</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {stepIdx === 4 && (
            <div className="gn-guide-grid">
              <div className="gn-guide-steps-col">
                <div className="gn-guide-item">
                  <span className="gn-guide-num">1</span>
                  <div>
                    <strong>主動回憶「遮罩」複習 <kbd>M</kbd></strong>
                    <p>在投影片貼上複習膠帶，或在筆記選字點「挖空」，點擊即掀開核對答案，最適合考前衝刺。</p>
                  </div>
                </div>
                <div className="gn-guide-item">
                  <span className="gn-guide-num">2</span>
                  <div>
                    <strong>1:1 Word 與 PDF 匯出</strong>
                    <p>支援單份匯出或檔案庫「多選」批次匯出，完整保留 A4 邊距、多欄速查表、圖片繞圖與公式排版。</p>
                  </div>
                </div>
                <div className="gn-guide-item">
                  <span className="gn-guide-num">3</span>
                  <div>
                    <strong>自訂快捷鍵與檢查更新</strong>
                    <p>點左下角「設定」可調整全套快捷鍵、工具列偏好與自動檢查版本更新；隨時也可從左側「如何開始」重新打開本教學。</p>
                  </div>
                </div>
              </div>

              <div className="gn-guide-preview">
                <div className="gn-preview-label">考前複習與匯出</div>
                <div className="gn-mock-export-box">
                  <div className="gn-mock-cloze-row">
                    <span>記憶關鍵詞：</span>
                    <span className="gn-mock-tape"><Sticker size={11} /> 點擊掀開答案</span>
                  </div>
                  <div className="gn-mock-export-btns">
                    <div className="gn-mock-exp-pill">
                      <FileText size={13} />
                      <span>匯出標準 Word (.docx)</span>
                    </div>
                    <div className="gn-mock-exp-pill">
                      <FileDown size={13} />
                      <span>匯出含註解 PDF</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Controls */}
        <div className="gn-onboard-footer">
          <button type="button" className="gn-onboard-skip" onClick={onClose}>
            跳過教學，進入檔案庫
          </button>

          <div className="gn-onboard-nav">
            <button
              type="button"
              className="gn-vault-btn secondary"
              disabled={stepIdx === 0}
              onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
            >
              <ArrowLeft size={13} />
              <span>上一步</span>
            </button>

            {stepIdx < total - 1 ? (
              <>
                {stepIdx === 0 && (
                  <button type="button" className="gn-vault-btn secondary" onClick={onImportDocs}>
                    <FileText size={13} />
                    <span>立即匯入文件</span>
                  </button>
                )}
                <button
                  type="button"
                  className="gn-vault-btn primary"
                  onClick={() => setStepIdx((i) => Math.min(total - 1, i + 1))}
                >
                  <span>下一步</span>
                  <ArrowRight size={13} />
                </button>
              </>
            ) : (
              <>
                <button type="button" className="gn-vault-btn secondary" onClick={onImportDocs}>
                  <FileText size={13} />
                  <span>立即匯入文件</span>
                </button>
                <button type="button" className="gn-vault-btn primary" onClick={onClose}>
                  <span>完成並開始使用</span>
                  <ArrowRight size={13} />
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
