import { Router } from 'express';

export function createAiRouter(db) {
  const router = Router();
  const API_KEY = process.env.GEMINI_API_KEY;
  const MODEL = 'gemini-2.5-flash';

  async function askGemini(systemInstruction, userPrompt, jsonMode = true) {
    if (!API_KEY) {
      throw new Error('GEMINI_API_KEY serverda sozlanmagan');
    }
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${API_KEY}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.7,
          ...(jsonMode && { responseMimeType: 'application/json' }),
        },
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error?.message || 'Gemini API xatoligi');
    }
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    return jsonMode ? JSON.parse(text) : text;
  }

  // 1. AI Savdolashish (Haggle / Make an Offer)
  router.post('/haggle', async (req, res) => {
    try {
      const { productId, message, offeredPriceUzs, history = [] } = req.body || {};
      const product = db
        .prepare('SELECT id, name, brand, price, discount, stock FROM products WHERE id = ?')
        .get(Number(productId));
      if (!product) return res.status(404).json({ error: 'Mahsulot topilmadi' });

      // Minimal sotish chegarasi (asosiy narxning 86% idan pastga tushmaydi)
      const minPrice = Math.round((product.price * 0.86) / 1000) * 1000;

      // Agar API key hali ulanmagan bo'lsa, aqlli zaxira mantiq ishlaydi
      if (!API_KEY) {
        const offer = Number(offeredPriceUzs) || product.price;
        const accepted = offer >= minPrice;
        const counter = accepted
          ? offer
          : Math.round(((product.price + minPrice) / 2) / 1000) * 1000;
        return res.json({
          reply: accepted
            ? `Kelishdik! "${product.name}" siz uchun ${counter.toLocaleString()} UZS ga tushirildi. 10 daqiqa ichida savatga qo‘shing!`
            : `Bu narxga bera olmayman, lekin siz uchun eng oxirgi narx — ${counter.toLocaleString()} UZS qilib bera olaman!`,
          accepted,
          agreedPriceUzs: counter,
        });
      }

      const sys = `Sen "Botir Shop" onlayn do‘konining samimiy, aqlli va savdoga usta sotuvchisisan.
Mahsulot: ${product.name} (${product.brand || ''})
Hozirgi narx: ${product.price} UZS
Ombordagi qoldiq: ${product.stock} ta
Sening eng past minimal narxing (FLOOR_PRICE): ${minPrice} UZS. HECH QACHON ${minPrice} UZS dan arzon narxga rozi bo‘lma!

Qoidalar:
1. Xaridorning gapi va taklif qilgan narxiga qarab o‘zbek tilida qisqa, jonli va ishontiruvchi javob yoz (2-3 gap).
2. Agar xaridor taklif qilgan narx >= ${minPrice} bo‘lsa, "accepted": true qil va "agreedPriceUzs" ga o‘sha kelishilgan narxni yoz.
3. Agar taklif < ${minPrice} bo‘lsa yoki narx aytmagan bo‘lsa, "accepted": false qil va "agreedPriceUzs" ga ${minPrice} va ${product.price} oralig‘idagi jozibali qarshi taklif yoz (1000 ga yaxlitlangan).
4. Faqat quyidagi JSON formatda javob qaytar:
{"reply": "sotuvchi javobi", "accepted": true/false, "agreedPriceUzs": 450000}`;

      const prompt = `Oldingi suhbat: ${JSON.stringify(history.slice(-4))}
Xaridor xabari: "${message || ''}"
Xaridor taklif qilgan narx (UZS): ${offeredPriceUzs || 'aniq aytilmadi'}`;

      const aiRes = await askGemini(sys, prompt, true);
      const safePrice = Math.max(
        minPrice,
        Math.min(product.price, Math.round((Number(aiRes.agreedPriceUzs) || product.price) / 1000) * 1000)
      );

      res.json({
        reply: aiRes.reply || 'Keling, kelishamiz!',
        accepted: Boolean(aiRes.accepted) && safePrice >= minPrice,
