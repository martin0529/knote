# Knote

Local-first PDF 閱讀、標註與跨文件 Word 等級筆記工作室（Electron + React + TypeScript + TipTap）。

- **下載最新版本**：[GitHub Releases](https://github.com/martin0529/knote/releases/latest)
- **完整更新日誌**：[CHANGELOG.md](./CHANGELOG.md)

## 核心功能

- **本機 Vault 資料庫與雲端資料夾同步**：所有匯入的 PDF、標註 JSON、圖片資源（`ln-asset://`）與獨立筆記本集中管理於 Vault，支援將 Vault 遷移至 OneDrive 等同步資料夾實現跨裝置使用。
- **高畫質 PDF 閱讀與向量標註**：支援多頁籤開啟、全文檢索、螢光標記、手寫畫筆／箭頭／圖形、考試挖空膠帶（Tape），以及 `3x–4.2x` 高畫質向量重繪局部截圖。
- **1:1 Word 等級 A4 與速查表排版**：支援標準 A4（2.54cm 邊距）、窄邊距、橫向 A4 與「速查表 (Cheat Sheet)」多欄極小字體（`5pt–72pt`）排版、圖文繞排與公式（KaTeX），並可直接匯出標準 `.docx` 與含標註 `_annotated.pdf`。
- **跨文件雙向連結與生命週期同步**：支援在筆記與不同 PDF 投影片／其他筆記間建立雙向跳轉連結（一鍵直連目前頁碼或精準幾何框選區域），支援直接在投影片或筆記內取消連結並自動清理孤兒標記。
- **雙軌自動更新器**：同時支援 GitHub Releases（預設指向 `martin0529/knote`）與本機／雲端更新資料夾。

## 本機開發與打包指令

```bash
# 安裝相依套件
npm install

# 啟動開發模式
npm run dev

# 執行型別檢查與核心模組驗證（export / vault / updater）
npm run verify

# 編譯 Electron 主程式與前端
npm run build

# 打包 Windows 安裝檔（NSIS）
npm run dist:win
```
