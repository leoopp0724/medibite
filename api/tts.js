// =============================================================
// 藥食守門員 MediBite｜Vercel 語音合成中轉站  api/tts.js
// -------------------------------------------------------------
// 功能：回傳繁體中文（zh-TW）MP3 語音串流，讓前端可透過 Web Audio
//       AudioContext + AudioSession('playback') 播放，徹底解決
//       iPhone Safari / iOS 26 / LINE 內建瀏覽器及靜音鍵下無聲問題。
// 隱私：明確設為 Cache-Control: no-store，不於共用 CDN 快取個人用藥提醒。
// =============================================================

const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter(t => now - t < 60_000);
  arr.push(now);
  hits.set(ip, arr);
  return arr.length > 45;
}

function splitChunks(text, maxLen = 160) {
  const clean = String(text || '')
    .replace(/[<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 800);
  if (!clean) return [];
  const parts = clean.split(/(?<=[。！？；，、\n])/);
  const out = [];
  let cur = '';
  for (const p of parts) {
    if ((cur + p).length <= maxLen) {
      cur += p;
    } else {
      if (cur.trim()) out.push(cur.trim());
      if (p.length <= maxLen) {
        cur = p;
      } else {
        for (let i = 0; i < p.length; i += maxLen) {
          const piece = p.slice(i, i + maxLen).trim();
          if (piece) out.push(piece);
        }
        cur = '';
      }
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

async function fetchTtsChunk(chunk) {
  const q = encodeURIComponent(chunk);
  const urls = [
    `https://translate.googleapis.com/translate_tts?ie=UTF-8&tl=zh-TW&client=gtx&q=${q}`,
    `https://translate.google.com/translate_tts?ie=UTF-8&tl=zh-TW&client=tw-ob&q=${q}`
  ];
  let lastErr = null;
  for (const url of urls) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    try {
      const r = await fetch(url, {
        signal: ctrl.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
          'Accept': 'audio/mpeg,audio/*;q=0.9,*/*;q=0.8'
        }
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const ctype = (r.headers.get('content-type') || '').toLowerCase();
      const buf = Buffer.from(await r.arrayBuffer());
      if (!ctype.includes('audio') && buf.length < 256) throw new Error('非有效音訊內容');
      if (buf.length < 128) throw new Error('音訊內容過短');
      return buf;
    } catch (e) {
      lastErr = e;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr || new Error('語音合成失敗');
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method === 'GET' && req.query?.ping === '1') {
    return res.status(200).json({ ok: true, service: 'MediBite TTS' });
  }
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  if (rateLimited(ip)) {
    return res.status(429).json({ error: '語音請求過於頻繁，請稍候再試' });
  }

  let text = '';
  if (req.method === 'GET') {
    text = String(req.query?.text || '');
  } else {
    let body = req.body || {};
    if (typeof body === 'string') {
      try { body = JSON.parse(body || '{}'); } catch { body = {}; }
    }
    text = String(body.text || '');
  }

  const chunks = splitChunks(text);
  if (!chunks.length) {
    return res.status(400).json({ error: '缺少朗讀文字' });
  }

  try {
    const bufs = await Promise.all(chunks.map(fetchTtsChunk));
    const audio = Buffer.concat(bufs);
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Content-Length', String(audio.length));
    return res.status(200).send(audio);
  } catch (e) {
    return res.status(502).json({ error: e?.message || '雲端語音暫時無法連線' });
  }
};
