// =============================================================
// 藥食守門員 MediBite｜Vercel 後端中轉站  api/analyze.js
// -------------------------------------------------------------
// 功能：接收前端「已塗抹個資」的圖片，轉送給 Google Gemini 做「資料抽取」，
//       只回傳標準化 JSON。紅黃綠燈判斷「不在這裡做」，而是在前端
//       TFDA_RULES 規則庫以程式碼確定性比對（AI 不決定安不安全）。
// 安全：API Key 只放在 Vercel 環境變數 GEMINI_API_KEY，前端永遠看不到。
// 注意：gemini-4-hydrogen 不支援 temperature / top_p / top_k，
//       因此 generationConfig 中「完全不傳」任何取樣參數。
// =============================================================

// 主模型與備援模型（可用環境變數 MODELS 覆寫，逗號分隔）
const DEFAULT_MODELS = ['gemini-4-hydrogen', 'gemini-3.8-flash'];
const API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';

// 允許前端切換的模型白名單（避免被拿去呼叫其他模型）
const ALLOWED = new Set(['gemini-4-hydrogen', 'gemini-3.8-flash']);

// ---------- 抽取任務的系統提示（與前端「本機 Key 模式」相同） ----------
const PROMPTS = {
  meds: `你是藥袋資料抽取器，只負責「讀出」藥袋上的文字並結構化，不做任何醫療判斷或安全建議。
圖片中黑色塗抹區塊是使用者遮蔽的個資，請忽略，不要猜測或輸出任何姓名、身分證字號、病歷號。
請只輸出 JSON，格式如下：
{"meds":[{"name":"中文商品名＋英文學名與劑量","generic":"英文學名(小寫)","category":"分類代碼","timing":["早飯後"],"dose":"顆數與外觀特徵","confidence":"high|medium|low"}]}
category 只能是下列代碼之一：
CCB(鈣離子阻斷劑降血壓藥)、STATIN(降血脂史他汀)、WARFARIN(抗凝血劑Warfarin)、IRON(鐵劑)、TETRA(四環黴素類抗生素)、BISPHOS(骨鬆雙磷酸鹽)、DIABETES(降血糖藥)、K_SPARING(保鉀利尿劑/ACEI/ARB等可能升高血鉀的心血管藥)、URATE(降尿酸/痛風藥)、OTHER(其他或無法判斷)。
timing 只能從 ["早飯前","早飯後","午飯後","晚飯後","睡前"] 中選，可多選。
字跡模糊、反光或推測得來的欄位，confidence 請標 medium 或 low。看不到藥品就回 {"meds":[]}。`,

  food: `你是食品成分與菜單抽取器，只負責「讀出並翻譯」圖片中的成分或菜名，不做任何安全判斷。
外文（日、韓、英等）請翻成繁體中文。對每一項料理或商品，列出成分，以及「可能隱藏的食材」（例如：柚子胡椒含日本柚子皮、痛風鍋通常含海鮮與濃湯底、納豆含高量維生素K、照燒醬含糖與醬油）。
請只輸出 JSON，格式如下：
{"items":[{"name":"繁體中文名稱","original":"原文","ingredients":["成分1"],"hidden":["可能隱藏食材1"],"allergens":["過敏原"],"nutrition":"若圖片有營養標示，簡述糖與鈉；沒有則空字串"}]}
不要輸出任何「安全」「可以吃」「不建議」等判斷字眼。看不到食物資訊就回 {"items":[]}。`
};

// ---------- 極簡防濫用：每個 IP 每分鐘最多 10 次（同一個執行個體內） ----------
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter(t => now - t < 60_000);
  arr.push(now);
  hits.set(ip, arr);
  return arr.length > 10;
}

// ---------- 呼叫 Gemini（單一模型，含逾時） ----------
async function callGemini(model, key, task, mime, b64) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 50_000);
  try {
    const r = await fetch(`${API_BASE}${model}:generateContent`, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: PROMPTS[task] }] },
        contents: [{
          role: 'user',
          parts: [
            { inlineData: { mimeType: mime, data: b64 } },
            { text: task === 'meds' ? '請抽取這張藥袋的藥品資料。' : '請抽取這張圖片中的食品成分或菜單。' }
          ]
        }],
        // ⚠️ 刻意不傳 temperature / topP / topK（gemini-4-hydrogen 不支援）
        generationConfig: { responseMimeType: 'application/json' }
      })
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const err = new Error(data?.error?.message || `HTTP ${r.status}`);
      err.status = r.status;
      throw err;
    }
    const rawParts = data?.candidates?.[0]?.content?.parts || [];
    const ansParts = rawParts.filter(p => !p.thought);
    const text = (ansParts.length ? ansParts : rawParts)
      .map(p => p.text || '').join('');
    return text;
  } finally {
    clearTimeout(timer);
  }
}

// ---------- 從模型文字中安全取出最外層 JSON ----------
function extractJSON(text) {
  const trimmed = String(text || '').trim();
  try { return JSON.parse(trimmed); } catch {}
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenced) {
    try { return JSON.parse(fenced[1].trim()); } catch {}
  }
  const s = trimmed.indexOf('{'), e = trimmed.lastIndexOf('}');
  if (s < 0 || e <= s) throw new Error('AI 回傳格式不完整');
  return JSON.parse(trimmed.slice(s, e + 1));
}

// ---------- Vercel 函式進入點 ----------
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  // GET：給前端「自動判斷模式」用的健康檢查
  if (req.method === 'GET') {
    return res.status(200).json({ ok: true, service: 'MediBite', hasKey: !!process.env.GEMINI_API_KEY, tts: true });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: '只接受 POST' });

  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(500).json({ error: '伺服器尚未設定 GEMINI_API_KEY' });

  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  if (rateLimited(ip)) return res.status(429).json({ error: '使用太頻繁了，請 1 分鐘後再試' });

  let body = req.body || {};
  if (typeof body === 'string') {
    try { body = JSON.parse(body || '{}'); }
    catch { return res.status(400).json({ error: '請求 JSON 格式不正確' }); }
  }
  const { task, image, model } = body;
  if (!PROMPTS[task]) return res.status(400).json({ error: 'task 只能是 meds 或 food' });

  // 圖片格式檢查：只收 data:image/...;base64,...，大小上限約 4MB
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(image || '');
  if (!m) return res.status(400).json({ error: '圖片格式不正確' });
  if (m[2].length > 5_500_000) return res.status(413).json({ error: '圖片太大，請縮小後再試' });

  // 模型順序：前端指定的放第一個，其餘當備援
  const envList = (process.env.MODELS || '').split(',').map(s => s.trim()).filter(Boolean);
  let order = envList.length ? envList : DEFAULT_MODELS;
  if (model && ALLOWED.has(model)) order = [model, ...order.filter(x => x !== model)];

  let lastErr;
  for (const mdl of order) {
    try {
      const text = await callGemini(mdl, key, task, m[1], m[2]);
      const json = extractJSON(text);
      return res.status(200).json({ ok: true, model: mdl, data: json });
    } catch (e) {
      lastErr = e;
      // 400 多半是請求本身有問題，換模型也沒用；其餘（404/429/5xx/逾時）換備援
      if (e.status === 400) break;
    }
  }
  const status = lastErr?.status === 429 ? 429 : 502;
  const msg = lastErr?.status === 429
    ? '今天的免費 AI 額度用完了，請改用「模擬展示模式」或明天再試'
    : 'AI 服務暫時忙碌，請稍後再試（' + (lastErr?.message || '未知錯誤') + '）';
  return res.status(status).json({ error: msg });
};
