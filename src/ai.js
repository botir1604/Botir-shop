import { Router } from 'express';

export function createAiRouter(db) {
  const router = Router();
  const API_KEY = process.env.GEMINI_API_KEY;
  const MODEL = 'gemini-3.5-flash-lite';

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
        agreedPriceUzs: safePrice,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // 2. AI Smart Bundle Builder (Byudjet va vaziyat bo'yicha to'plam)
  router.post('/bundle', async (req, res) => {
    try {
      const { prompt: userRequest, budgetUzs } = req.body || {};
      const allProducts = db
        .prepare(`
          SELECT p.id, p.name, p.brand, p.price, p.rating, c.name AS category
          FROM products p
          LEFT JOIN categories c ON c.id = p.category_id
          WHERE p.stock > 0
        `)
        .all();

      const budget = Number(budgetUzs) || 1000000;

      if (!API_KEY) {
        const picked = allProducts.filter((p) => p.price <= budget).slice(0, 3);
        return res.json({
          title: 'Maxsus tanlangan to‘plam',
          explanation: 'Byudjetingizga mos eng ommabop mahsulotlar tanlandi.',
          productIds: picked.map((p) => p.id),
          bundleDiscountPercent: 7,
        });
      }

      const sys = `Sen "Botir Shop" ning shaxsiy xarid maslahatchisisan.
Xaridor vaziyat va byudjet aytadi. Sening vazifang — quyidagi mavjud mahsulotlar ro‘yxatidan jami narxi byudjetga (${budget} UZS) yaqin yoki undan oshmaydigan 2 tadan 4 tagacha eng mos mahsulot ID larini tanlash.

Mavjud mahsulotlar:
${JSON.stringify(allProducts)}

Faqat quyidagi JSON formatda javob qaytar:
{
  "title": "To‘plam uchun qisqa chiroyli nom",
  "explanation": "Nega aynan shu mahsulotlar tanlangani haqida 2 gaplik o‘zbekcha tavsiya",
  "productIds": [1, 5, 12],
  "bundleDiscountPercent": 8
}`;

      const aiRes = await askGemini(
        sys,
        `Xaridor so‘rovi: "${userRequest}". Maksimal byudjet: ${budget} UZS.`,
        true
      );
      const validIds = (aiRes.productIds || [])
        .map(Number)
        .filter((id) => allProducts.some((p) => p.id === id));

      res.json({
        title: aiRes.title || 'AI Tavsiya To‘plami',
        explanation: aiRes.explanation || 'Sizning so‘rovingiz asosida eng yaxshi mahsulotlar jamlandi.',
        productIds: validIds,
        bundleDiscountPercent: Math.min(15, Math.max(5, Number(aiRes.bundleDiscountPercent) || 7)),
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  // 3. AI Chatbot (Do'kon yordamchisi)
  router.post('/chat', async (req, res) => {
    try {
      const { message, history = [] } = req.body || {};
      if (!message?.trim()) {
        return res.status(400).json({ error: 'Xabar bo‘sh bo‘lmasligi kerak' });
      }

      const catalog = db
        .prepare(`
          SELECT p.id, p.name, p.brand, p.price, p.discount, p.stock, c.name AS category
          FROM products p
          LEFT JOIN categories c ON c.id = p.category_id
          WHERE p.stock > 0
          LIMIT 30
        `)
        .all();

      if (!API_KEY) {
        return res.json({
          reply: `Salom! Men Botir Shop yordamchisiman. Siz "${message.trim()}" haqida so‘radingiz. Katalogimizda ${catalog.length} dan ortiq mahsulot bor — kerakli mahsulotni tanlab, AI Haggle orqali narxini kelishishingiz yoki AI Bundle orqali to‘plam yig‘ishingiz mumkin!`,
        });
      }

      const sys = `Sen "Botir Shop" onlayn do‘konining yordamchi chatbotisan.
Do‘kondagi mavjud mahsulotlar:
${JSON.stringify(catalog)}

Qoidalar:
1. Xaridorga samimiy, aniq va foydali javob ber (o‘zbek tilida, qisqa va tushunarli).
2. Mahsulot tavsiya qilsang, nomini va narxini (UZS) aniq ayt.
3. Agar xaridor narx tushirishni xohlasa, mahsulotni ochib "AI Haggle" dan foydalanishni ayt; agar sovg‘a yoki to‘plam kerak bo‘lsa, "AI Bundle" tugmasini tavsiya et.
4. Faqat JSON formatda javob qaytar:
{"reply": "chatbot javobi"}`;

      const prompt = `Oldingi suhbat: ${JSON.stringify(history.slice(-6))}
Xaridor savoli: "${message.trim()}"`;

      const aiRes = await askGemini(sys, prompt, true);
      res.json({ reply: aiRes.reply || 'Sizga qanday yordam bera olaman?' });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
}
