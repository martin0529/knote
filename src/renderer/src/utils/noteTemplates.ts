export type NoteTemplateKind = 'blank' | 'cheatsheet'

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * Generates a high-density, exam-ready Cheat Sheet (考試速查表) TipTap HTML skeleton
 * designed for 6-8.5px typography and 2-3 column A4 layouts.
 */
export function buildCheatSheetTemplateHtml(title?: string): string {
  const cleanTitle = (title || '').trim() || '考試核心速查表 (Cheat Sheet)'
  return [
    `<h1>${escapeHtml(cleanTitle)}</h1>`,
    `<p><span style="color: #64748b">建議字級：6–8 pt（可在上方「版面設定」切換 1 / 2 / 3 欄，並直接匯出窄邊距分欄 Word 列印大抄）</span></p>`,
    `<h2>一、核心概念與定義</h2>`,
    `<ul>`,
    `<li><p><strong>概念 A：</strong>一句話精準定義 ＋ 與相似名詞之關鍵差異</p></li>`,
    `<li><p><strong>概念 B：</strong>適用前提條件（When to apply）／不適用邊界案例</p></li>`,
    `</ul>`,
    `<h2>二、必背公式與變數說明</h2>`,
    `<table><thead><tr><th>公式名稱</th><th>數學表示式 / 推導關鍵</th><th>符號與常見陷阱</th></tr></thead>`,
    `<tbody>`,
    `<tr><td><p>基準公式 1</p></td><td><p><span data-type="inline-math" data-latex="E = mc^2" class="gn-inline-math">E = mc^2</span></p></td><td><p>單位換算／條件假設</p></td></tr>`,
    `<tr><td><p>基準公式 2</p></td><td><p><span data-type="inline-math" data-latex="\\hat{\\beta} = (X^TX)^{-1}X^Ty" class="gn-inline-math">\\hat{\\beta} = (X^TX)^{-1}X^Ty</span></p></td><td><p>矩陣可逆前提與共線性</p></td></tr>`,
    `</tbody></table>`,
    `<h2>三、方法比較 / 題型對照</h2>`,
    `<table><thead><tr><th>題型／情境</th><th>首選模型 / 步驟</th><th>複雜度或限制</th></tr></thead>`,
    `<tbody>`,
    `<tr><td><p>類型一（常考）</p></td><td><p>先檢驗條件再代入主定理</p></td><td><p>注意正負號與邊界値</p></td></tr>`,
    `<tr><td><p>類型二（變形）</p></td><td><p>變數代換或轉為對偶問題</p></td><td><p>容易遺漏常數項修正</p></td></tr>`,
    `</tbody></table>`,
    `<h2>四、標準解題步驟 CheckList</h2>`,
    `<ol>`,
    `<li><p>判讀題幹給定條件與目標未知數，標記單位或維度。</p></li>`,
    `<li><p>列出主控制方程式並化簡邊界條件。</p></li>`,
    `<li><p>代入數值前先做極限值／數量級驗算。</p></li>`,
    `</ol>`,
    `<h2>五、易錯提醒與圖表速記區</h2>`,
    `<p><mark data-color="#fef08a" style="background-color: #fef08a">考前重點警告：</mark> 將投影片中的關鍵流程圖或模型架構「摘錄」後拖曳至此處並設為左右繞圖，可在不佔整頁空間下同步保留原頁跳轉連結。</p>`
  ].join('')
}
