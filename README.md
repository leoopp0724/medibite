# 藥食守門員 MediBite（含家人照護模式）

專為長輩與照護家庭設計的用藥整理、飲食交互作用掃雷與家人遠端守望網頁系統（無印暖心醫護風）。

> **醫療定位聲明**：本系統僅供藥袋資料整理與已知藥食風險提醒，無法取代醫師診斷與藥師諮詢；切勿自行停藥。

---

## 核心特色與四道安全防線

1. **防線 1｜個資先塗黑才送出**：藥袋照片先在本機 Canvas 塗黑姓名、身分證字號與病歷號，再送給 AI 讀取文字。
2. **防線 2｜AI 結果強制人工逐筆核對**：每筆藥品皆須人眼核對並打勾才可存檔；支援為自己建檔或幫已綁定長輩建檔。
3. **防線 3｜AI 只讀字，不判安全**：食品與菜單照片僅請 AI 抽取成分與翻譯，不允許 AI 輸出醫療安全建議。
4. **防線 4｜TFDA 規則庫確定性比對**：紅／黃／綠燈號完全由程式比對衛福部食藥署公開規則決定。
5. **家人照護模式（長輩簡單版 × 照顧者儀表板）**：
   - **長輩簡單版**：字體 `>= 24px`、按鈕高度 `>= 72px`、高對比、首頁僅 4 個主按鈕（現在要吃的藥、拍照問問能不能吃、緊急醫療卡、家人連結），無設定齒輪與英文術語，每頁均附「唸給我聽」（`zh-TW`，語速 `0.85`）。
   - **防誤觸切換保護**：長輩版切回一般模式須連續**長按 3 秒**並輸入照顧者設定的 **4 位數密碼（PIN）**。
   - **照顧者即時監測**：透過 Firestore `onSnapshot` 即時更新打卡狀態（已吃＝綠、時間未到／待打卡＝灰、**超過時段 60 分鐘未打卡＝紅並置頂**）、飲食掃雷文字分享與緊急醫療卡。
   - **隱私零妥協**：未綁定前僅存本機 `localStorage`；綁定後僅同步文字類用藥與打卡紀錄，**藥袋原圖與食物照片一律不上傳雲端**。「一鍵清空所有個人資料」會同步刪除雲端長輩資料與所有綁定。

---

## 快速體驗：「示範家庭」（免登入、免網路、上台 Demo 專用）

1. **首頁一鍵開啟**：首次開啟網頁即可直接點選第三顆大按鈕 **「🏠 一鍵開啟示範家庭（免登入雙端同步看）」**，或在任意時候於網址加上 `?demo=1`（例如 `https://medibite.vercel.app/?demo=1`，若加 `&time=10:30` 更可直接預設於逾時紅燈置頂情境！）。
2. 亦可於右上角 **「開發測試設定」** 或 **「我照顧的家人」** 分頁點選 **「一鍵載入示範家庭（左右分割）」**。
3. 系統即會自動載入：
   - **長輩端（左欄／可切換全螢幕）**：「王奶奶」（脈優錠早飯後、可邁丁錠晚飯後，切回密碼 `1234`）。
   - **照顧者端（右欄）**：「王小明（兒子）」儀表板，含「王奶奶」與對照長輩「李伯伯」。
4. 可直接在畫面上方示範控制列切換 **「左右分割同步看／只看長輩端／只看照顧者端」** 以及 **「模擬時間」**（如切到「上午 10:30」驗證逾時超過 60 分鐘自動轉紅並置頂，再在左側按下「我吃了」看右側瞬間轉綠），亦支援同瀏覽器開兩個分頁即時連動！

---

## Vercel + Gemini AI 部署步驟

1. 將本儲存庫匯入 [Vercel](https://vercel.com/)（純靜態根目錄 + `api/analyze.js` Serverless Function）。
2. 在 Vercel 專案設定 **Environment Variables**：
   - `GEMINI_API_KEY`：填入你的 Google Gemini API Key。
3. 後端 `api/analyze.js` 預設使用主模型 `gemini-4-hydrogen`、備援 `gemini-3.8-flash`，且不傳送額外採樣參數。
4. （選用）`vercel.json` 已設定 `maxDuration: 60` 與基本安全性標頭。

---

## Firebase（Spark 免費方案）建立與設定步驟

若要啟用跨手機的真實家人即時同步功能，請依照下列步驟建立免費 Firebase 專案：

### 步驟 1｜建立 Firebase 專案
1. 前往 [Firebase Console](https://console.firebase.google.com/)，點選「Add project / 新增專案」（例如命名為 `medibite-family`）。
2. 維持 **Spark 免費方案（No-cost）**即可，不需綁定信用卡，亦不需 Firebase Storage（因為照片一律不上傳）。

### 步驟 2｜啟用 Authentication 登入方式
1. 左側選單進入 **Build → Authentication → Get started**。
2. 在 **Sign-in method** 分頁中啟用以下兩項登入提供者：
   - **Google**：啟用並填入支援信箱，供照顧者用 Google 帳號登入。
   - **Anonymous（匿名登入）**：啟用，讓長輩端免記帳密即可安全持有獨立識別碼並產生連結碼。
3. 若部署於 Vercel 自訂網域或 `medibite.vercel.app`，記得在 **Authentication → Settings → Authorized domains** 確認該網域已加入白名單。

### 步驟 3｜建立 Cloud Firestore 並發布 `firestore.rules`
1. 左側選單進入 **Build → Firestore Database → Create database**。
2. 位置建議選鄰近台灣的區域（例如 `asia-east1 (Taiwan)` 或 `asia-northeast1`），初期可先以預設規則建立。
3. 建立完成後切換到頂端的 **Rules（規則）** 分頁。
4. 打開本專案的 [`firestore.rules`](./firestore.rules)，將內容**完整複製貼上**並點選 **Publish（發布）**。
   - 此規則會強制檢查：
     - 禁止列舉 `linkCodes` 與 `elders`。
     - 6 位數連結碼 10 分鐘（含寬限上限 15 分鐘）後無法再兌換、只能使用一次（`used == false`）。
     - 照顧者送出連結碼後僅進入 `pendingCaregiverUid` 待確認狀態，在長輩按「同意」寫入 `caregivers[]` 前**完全無權讀寫**長輩資料。
     - 嚴禁寫入任何照片欄位（`photo`、`image`、`imageBase64`、`bagImage`、`foodImage` 等）。

### 步驟 4｜填入 `firebase-config.js`
1. 回到 Firebase Console 左上角齒輪 → **Project settings（專案設定）** → 下滑至「Your apps（您的應用程式）」，點選 `</>` 新增 **Web App**。
2. 複製產生的 `firebaseConfig` 物件內容，貼入本專案的 [`firebase-config.js`](./firebase-config.js) 中：
   ```js
   window.MEDIBITE_FIREBASE_CONFIG = {
     apiKey: "AIza...",
     authDomain: "your-project.firebaseapp.com",
     projectId: "your-project",
     storageBucket: "your-project.firebasestorage.app",
     messagingSenderId: "1234567890",
     appId: "1:1234567890:web:abcdef"
   };
   ```
3. 推送更新至 GitHub（`git push`）觸發 Vercel 重新部署即完成！（或測試時也可在網頁右上角「開發測試設定 → Firebase 設定 JSON 覆寫」暫時貼入 JSON 測試。）

---

## Firestore 資料結構一覽

- `users/{uid}`：`role`、`displayName`、`eldersICareFor[]`、`updatedAt`
- `elders/{elderId}`：`displayName`、`meds[]`、`emergencyCard`、`caregivers[]`、`caregiverProfiles`、`pinHash`、`conds[]`、`updatedAt`
  - `elders/{elderId}/checkins/{YYYY-MM-DD}`：`morning`、`noon`、`evening`、`bed`（打卡時間字串如 `"08:30"`）
  - `elders/{elderId}/shares/{shareId}`：`level`（`green|amber|red`）、`foodName`、`ruleTitle`、`summary`、`medNames[]`、`createdAt`（**不含照片**）
- `linkCodes/{6位數代碼}`：`elderId`、`elderName`、`expiresAt`、`used`、`pendingCaregiverUid`、`pendingCaregiverName`、`pinHash`、`rejected`
