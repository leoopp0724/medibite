// =============================================================
// 藥食守門員 MediBite｜Vercel 後端中轉站  api/analyze.js
// -------------------------------------------------------------
// 功能：接收前端「已塗抹個資」的圖片（或純文字品項），轉送給 Google Gemini
//       做「資料抽取」，只回傳標準化 JSON。紅黃綠燈判斷「不在這裡做」，
//       而是在前端 TFDA_RULES 規則庫以程式碼確定性比對（AI 不決定安不安全）。
// 安全：API Key 只放在 Vercel 環境變數 GEMINI_API_KEY，前端永遠看不到。
// 注意：gemini-4-hydrogen 等新模型不支援 temperature / top_p / top_k，
//       因此 generationConfig 中不傳取樣參數；改指定 thinkingLevel: 'LOW'
//       大幅縮短 OCR 思考延遲並避免 504 逾時。
// =============================================================

// 依速度與穩定度排序的模型清單（可用環境變數 MODELS 覆寫，逗號分隔）
const DEFAULT_MODELS = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen'];
const API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';

// 允許前端切換的模型白名單（避免被拿去呼叫其他模型）
const ALLOWED = new Set(['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite']);

// ---------- 抽取任務的系統提示（含西藥、中藥處方、食物、成分表與保健食品） ----------
const PROMPTS = {
  meds: `你是藥袋、處方箋與保健食品資料抽取與分析器，同時支援「西藥藥袋」、「中藥／科學中藥／水藥藥包」與「保健食品（魚油／納豆／紅麴／維他命／鈣片／益生菌等瓶罐包裝）」。
圖片中黑色塗抹區塊是使用者遮蔽的個資，請忽略，不要猜測或輸出任何姓名、身分證字號、病歷號。
你必須自行判斷每項藥品／中藥／保健食品的「藥理／中藥／保健分類」（同時輸出 category 代碼與簡明中文分類名稱 categoryLabel），並根據該品項常見藥理性質「主動分析吃此藥／保健品的重要注意事項」寫入 note。
請只輸出 JSON，格式如下：
{"meds":[{"name":"品名/方劑與劑量","generic":"英文學名或tcm/supplement","category":"分類代碼","categoryLabel":"AI判斷之中文藥理/中藥/保健分類（如：降血壓藥（CCB）、活血化瘀中藥、心血管保健品）","timing":["早飯後"],"dose":"顆數/包數與服法","note":"AI分析的服藥注意事項（如：餐後整顆吞服勿磨粉、與茶或牛奶隔2小時、留意頭暈、勿搭葡萄柚、與抗凝血劑或西藥間隔2小時）","confidence":"high|medium|low"}]}
category 只能是下列代碼之一：
CCB(鈣離子阻斷劑降血壓藥)、STATIN(降血脂史他汀)、WARFARIN(抗凝血劑Warfarin)、IRON(鐵劑)、TETRA(四環黴素類抗生素)、BISPHOS(骨鬆雙磷酸鹽)、DIABETES(降血糖藥)、K_SPARING(保鉀利尿劑/ACEI/ARB等心血管藥)、URATE(降尿酸/痛風藥)、TCM_BLOOD(活血化瘀類中藥：丹參/當歸/川芎/紅花/桃仁/三七/銀杏/血府逐瘀湯等)、TCM_TONIC(補氣溫補或人參/黃耆/甘草/麻黃/四物/十全大補湯等中藥)、TCM_GENERAL(其他科學中藥/複方/水藥如加味逍遙散/小柴胡湯/葛根湯)、SUPP_FISH_OIL(保健食品｜魚油/納豆/紅麴/銀杏/大蒜精)、SUPP_MINERAL(保健食品｜鈣片/鐵/鎂/鋅/綜合維他命)、SUPP_HERB(保健食品｜人參/薑黃/Q10/蔓越莓/益生菌/葉黃素等其他保健品)、OTHER(其他或無法判斷之西藥/胃藥/止痛藥，請於 categoryLabel 寫出具體藥理分類)。
timing 只能從 ["早飯前","早飯後","午飯後","晚飯後","睡前","其他時段"] 中選，可多選（一日三包/次飯後請選 ["早飯後","午飯後","晚飯後"]）。
字跡模糊、反光或推測得來的欄位，confidence 請標 medium 或 low。完全看不到任何藥品或保健食品才回 {"meds":[]}。`,

  food: `你是食物、包裝成分表、外文菜單與「保健食品（膠囊／錠劑／粉包／機能飲／維他命）」資料抽取器，只負責讀出並翻譯成分與名稱，不做任何安全判斷。
外文（日、韓、英等）請翻成繁體中文並保留主要原文關鍵字。
遇到「保健食品／維他命／營養補充品」時，請務必從產品正面名稱、成分表、營養標示中盡力辨識有效活性成分與常見副原料（例如：魚油/EPA/DHA、紅麴/Monacolin K、納豆激酶、銀杏萃取、輔酶Q10、薑黃、葡萄糖胺、葉黃素、人參/西洋參、大蒜精、維生素C/D/E/K、鈣/鎂/鐵/鋅、益生菌、蜂膠、膠原蛋白、雞精/蜆精、糖分與鈉含量等）。
遇到單一食材、餐點或包裝僅有正面品名時，也請推論並列入「可能包含的常見成分或隱藏食材」（例如：柚子胡椒含日本柚子皮、火鍋/痛風鍋含海鮮與高湯底、麻油雞含酒精與麻油、能量飲含咖啡因與糖）。
請只輸出 JSON，格式如下：
{"items":[{"name":"繁體中文名稱","original":"原文或包裝標示原文","ingredients":["成分1","成分2"],"hidden":["可能隱藏或有效保健成分1"],"allergens":["常見過敏原（如蝦、蟹、花生、堅果、奶、蛋、小麥麩質、大豆、芝麻、魚類、酒精等）"],"nutrition":"若圖片有營養標示，簡述熱量、糖、鈉、鉀或保健品有效劑量；沒有則空字串"}]}
不要輸出任何「安全」「可以吃」「不建議」等判斷字眼。請盡量辨識圖片中的所有食物或保健品文字，只有完全不是食物或完全無法辨識時才回 {"items":[]}。`
};

// ---------- 極簡防濫用：每個 IP 每分鐘最多 18 次 ----------
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter(t => now - t < 60_000);
  arr.push(now);
  hits.set(ip, arr);
  return arr.length > 18;
}

// ---------- 呼叫 Gemini（單一模型，含低延遲 Thinking 設定與自動相容重試） ----------
async function invokeGeminiModel(model, key, task, parts, useLowThinking) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 22_000);
  const generationConfig = { responseMimeType: 'application/json' };
  if (useLowThinking && /^gemini-(4|3\.[68])/.test(model)) {
    generationConfig.thinkingConfig = { thinkingLevel: 'LOW' };
  }
  try {
    const r = await fetch(`${API_BASE}${model}:generateContent`, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: PROMPTS[task] }] },
        contents: [{ role: 'user', parts }],
        generationConfig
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
    return (ansParts.length ? ansParts : rawParts).map(p => p.text || '').join('');
  } finally {
    clearTimeout(timer);
  }
}

async function callGemini(model, key, task, mime, b64, textQuery) {
  const parts = [];
  if (b64) parts.push({ inlineData: { mimeType: mime, data: b64 } });
  const promptText = textQuery
    ? (task === 'meds'
      ? `請辨識並判斷這筆西藥、中藥或保健食品的分類（category＋categoryLabel）、建議時段與詳細服藥注意事項（note）：${textQuery}`
      : `請解析這段食物、菜單或保健食品名稱／成分文字：${textQuery}`)
    : (task === 'meds'
      ? '請仔細辨識這張藥袋、中藥包或保健食品照片中的所有品項，判斷分類（category＋categoryLabel）並分析吃這些藥物的注意事項（note）。'
      : '請仔細辨識這張圖片中的食物、包裝成分表、營養標示或保健食品有效成分與過敏原。');
  parts.push({ text: promptText });

  try {
    return await invokeGeminiModel(model, key, task, parts, true);
  } catch (e) {
    if (e.status === 400 && /thinking/i.test(e.message || '')) {
      return await invokeGeminiModel(model, key, task, parts, false);
    }
    throw e;
  }
}

// ---------- 從模型文字中安全取出 JSON（相容陣列與多變鍵名） ----------
function normalizeEnvelope(parsed, task) {
  if (Array.isArray(parsed)) return task === 'meds' ? { meds: parsed } : { items: parsed };
  if (parsed && typeof parsed === 'object') {
    if (task === 'meds' && !parsed.meds) {
      const alt = parsed.medicines || parsed.drugs || parsed.list || parsed.data;
      if (Array.isArray(alt)) return { meds: alt };
    }
    if (task === 'food' && !parsed.items) {
      const alt = parsed.foods || parsed.ingredients || parsed.products || parsed.supplements || parsed.list || parsed.data;
      if (Array.isArray(alt)) return { items: alt };
    }
  }
  return parsed;
}

function extractJSON(text, task) {
  const trimmed = String(text || '').trim();
  try { return normalizeEnvelope(JSON.parse(trimmed), task); } catch {}
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenced) {
    try { return normalizeEnvelope(JSON.parse(fenced[1].trim()), task); } catch {}
  }
  const s = trimmed.indexOf('{'), e = trimmed.lastIndexOf('}');
  if (s >= 0 && e > s) {
    try { return normalizeEnvelope(JSON.parse(trimmed.slice(s, e + 1)), task); } catch {}
  }
  const as = trimmed.indexOf('['), ae = trimmed.lastIndexOf(']');
  if (as >= 0 && ae > as) {
    return normalizeEnvelope(JSON.parse(trimmed.slice(as, ae + 1)), task);
  }
  throw new Error('AI 回傳格式不完整');
}

// ---------- Vercel 函式進入點 ----------
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  // GET：給前端「自動判斷模式」與「雲端語音偵測」用的健康檢查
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
  const { task, image, text, model } = body;
  if (!PROMPTS[task]) return res.status(400).json({ error: 'task 只能是 meds 或 food' });

  let mime = '', b64 = '';
  const cleanText = typeof text === 'string' ? text.trim().slice(0, 600) : '';
  if (image) {
    const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(image || '');
    if (!m) return res.status(400).json({ error: '圖片格式不正確' });
    if (m[2].length > 5_500_000) return res.status(413).json({ error: '圖片太大，請縮小後再試' });
    mime = m[1]; b64 = m[2];
  } else if (!cleanText) {
    return res.status(400).json({ error: '請提供圖片或成分文字' });
  }

  // 模型順序：優先使用快速穩定的模型，若前端有特別指定且不在預設最前面則置頂嘗試
  const envList = (process.env.MODELS || '').split(',').map(s => s.trim()).filter(Boolean);
  let order = envList.length ? envList : DEFAULT_MODELS;
  if (model && ALLOWED.has(model)) order = [model, ...order.filter(x => x !== model)];

  let lastErr;
  for (const mdl of order) {
    try {
      const raw = await callGemini(mdl, key, task, mime, b64, cleanText);
      const json = extractJSON(raw, task);
      return res.status(200).json({ ok: true, model: mdl, data: json });
    } catch (e) {
      lastErr = e;
      if (e.status === 400 && !/thinking/i.test(e.message || '')) break;
    }
  }
  const status = lastErr?.status === 429 ? 429 : 502;
  const msg = lastErr?.status === 429
    ? '今天的免費 AI 額度用完了，請改用「模擬展示模式」或直接用文字輸入比對'
    : 'AI 服務暫時忙碌，請稍後再試或改用「文字輸入／範例測試」（' + (lastErr?.message || '未知錯誤') + '）';
  return res.status(status).json({ error: msg });
};
