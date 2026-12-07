# 藥食守門員 MediBite

長輩藥袋整理建檔 × 食品成分／外文菜單藥食交互作用提醒。

> 本系統僅供藥袋資料整理與已知藥食風險提醒，無法取代醫師診斷與藥師諮詢；切勿自行停藥。

## 檔案結構

```
index.html          前端（含 TFDA_RULES 規則庫、遮罩畫筆、人工核對、大字藥表、飲食掃雷）
api/analyze.js      Vercel 後端中轉站（API Key 藏在環境變數）
vercel.json         Vercel 設定（函式逾時 60 秒、安全標頭）
assets/             logo、首頁插圖、三張範例圖
```

## 三種 AI 模式（右上角「開發測試設定」）

| 模式 | 什麼時候用 |
|---|---|
| 自動判斷（預設） | 有 Vercel 後端就用雲端，否則用本機 Key，都沒有就用模擬 |
| 雲端後端 | 正式上線，Key 在 Vercel 環境變數，原始碼看不到 |
| 本機暫存 Key | 自己測試用，Key 只存在自己的瀏覽器 |
| 模擬展示 | 免 Key、免網路，上台 Demo 保底 |

模型：主模型 `gemini-4-hydrogen`，失敗自動改用 `gemini-3.8-flash`。請求不傳 temperature／topP／topK。

## 部署 5 步驟

1. 到 https://aistudio.google.com 取得 Gemini API Key（免費層，不要綁信用卡）。
2. 到 GitHub 建立新的 repository（例如 `medibite`），按「uploading an existing file」，把整個資料夾的內容（index.html、api、assets、vercel.json）拖進去，按 Commit。
3. 到 https://vercel.com 用 GitHub 帳號登入 → Add New → Project → 選剛剛的 repository → Import。Framework Preset 選「Other」。
4. 在同一頁展開 Environment Variables，新增 Name：`GEMINI_API_KEY`，Value：貼上你的 Key → 按 Deploy。
5. 部署完成後打開網址，右上角顯示「雲端 AI」就代表成功。之後改了 Key 或環境變數，要到 Deployments → 最新一筆 → Redeploy 才會生效。
