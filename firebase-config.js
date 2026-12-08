/**
 * 藥食守門員 MediBite — Firebase 前端設定檔（Spark 免費方案）
 *
 * 【使用說明】
 * 1. 前往 Firebase Console (https://console.firebase.google.com/) 建立專案（選 Spark 免費方案）。
 * 2. 開啟 Authentication → Sign-in method，啟用「Google」與「匿名（Anonymous）」登入。
 * 3. 建立 Cloud Firestore 資料庫，並將本專案的 firestore.rules 發布至規則頁籤。
 * 4. 在「專案設定 → 您的應用程式」新增網頁應用程式，將 firebaseConfig 貼到下方。
 *
 * 【安全提醒】
 * Firebase 前端 API Key 本質上是公開的專案識別碼，系統真正的存取權限與防線
 * 完全仰賴 firestore.rules（僅已同意綁定的照顧者可讀取長輩資料、代碼限時單次且禁止列舉）。
 * 此外，藥袋原圖與食物照片一律只留在本機處理，永遠不上傳至 Firebase。
 *
 * 若尚未填入設定，系統將維持離線本機儲存，並可於「開發測試設定」一鍵啟用「示範家庭」Demo 模式。
 */
window.MEDIBITE_FIREBASE_CONFIG = {
  apiKey: "",
  authDomain: "",
  projectId: "",
  storageBucket: "",
  messagingSenderId: "",
  appId: ""
};
