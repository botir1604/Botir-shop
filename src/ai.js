import { Router } from 'express';

export function createAiRouter(db) {
  const router = Router();
  const API_KEY = process.env.GEMINI_API_KEY;
  const MODEL = 'gemini-3.5-flash-lite';

  async function askGemini(systemInstruction, userPrompt, jsonMode = true) {
    if (!API_KEY) {
      throw new Error('GEMINI_API_KEY is not configured on the server');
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
      throw new Error(data.error?.message || 'Gemini API error');
    }
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    return jsonMode ? JSON.parse(text) : text;
  }

  // 1. AI Haggle (Price Negotiation)
  router.post('/haggle', async (req, res) => {
    try {
      const { productId, message, offeredPriceUzs, history = [] } = req.body || {};
      const product = db
        .prepare('SELECT id, name, brand, price, discount, stock FROM products WHERE id = ?')
        .get(Number(productId));
      if (!product) return res.status(404).json({ error: 'Product not found' });

      const minPrice = Math.round((product.price * 0.86) / 1000) * 1000;

      if (!API_KEY) {
        const offer = Number(offeredPriceUzs) || product.price;
        const accepted = offer >= minPrice;
        const counter = accepted
          ? offer
          : Math.round(((product.price + minPrice) / 2) / 1000) * 1000;
        return res.json({
          reply: accepted
            ? `Deal! "${product.name}" is now ${counter.toLocaleString()} UZS for you. Add it to your cart within 10 minutes!`
            : `I cannot go that low, but I can offer ${counter.toLocaleString()} UZS as my best counter-offer!`,
          accepted,
          agreedPriceUzs: counter,
        });
      }

      const sys = `You are a friendly, sharp sales negotiator for "OptiCart".
Product: ${product.name} (${product.brand || ''})
Current price: ${product.price} UZS
Stock available: ${product.stock}
Your strict minimum floor price (FLOOR_PRICE): ${minPrice} UZS. NEVER accept or agree below ${minPrice} UZS!

Rules:
1. Reply in the SAME language the customer uses in their message or conversation history (e.g. English if English, Uzbek if Uzbek). Keep it concise and engaging (2-3 sentences).
2. If the customer's offer >= ${minPrice}, set "accepted": true and "agreedPriceUzs" to that agreed price.
3. If the offer < ${minPrice} or no price was given, set "accepted": false and "agreedPriceUzs" to an attractive counter-offer between ${minPrice} and ${product.price} (rounded to nearest 1000).
4. Return ONLY valid JSON:
{"reply": "seller reply", "accepted": true/false, "agreedPriceUzs": 450000}`;

      const prompt = `Conversation history: ${JSON.stringify(history.slice(-4))}
Customer message: "${message || ''}"
Customer offered price (UZS): ${offeredPriceUzs || 'not specified'}`;

      const aiRes = await askGemini(sys, prompt, true);
      const safePrice = Math.max(
        minPrice,
        Math.min(product.price, Math.round((Number(aiRes.agreedPriceUzs) || product.price) / 1000) * 1000)
      );

      res.json({
        reply: aiRes.reply || 'Let us make a deal!',
        accepted: Boolean(aiRes.accepted) && safePrice >= minPrice,
        agreedPriceUzs: safePrice,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // 2. AI Smart Bundle Builder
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
          title: 'OptiCart Curated Bundle',
          explanation: 'Selected top products matching your budget.',
          productIds: picked.map((p) => p.id),
          bundleDiscountPercent: 7,
        });
      }

      const sys = `You are a personal shopping advisor for "OptiCart".
Pick 2 to 4 matching product IDs from the available store catalog whose total stays close to or within the customer's budget (${budget} UZS).

Available products:
${JSON.stringify(allProducts)}

Rules:
1. Write "title" and "explanation" in the SAME language as the customer's request.
2. Return ONLY valid JSON:
{
  "title": "Short bundle title",
  "explanation": "2-sentence explanation of why these items fit",
  "productIds": [1, 5, 12],
  "bundleDiscountPercent": 8
}`;

      const aiRes = await askGemini(
        sys,
        `Customer request: "${userRequest}". Max budget: ${budget} UZS.`,
        true
      );
      const validIds = (aiRes.productIds || [])
        .map(Number)
        .filter((id) => allProducts.some((p) => p.id === id));

      res.json({
        title: aiRes.title || 'OptiCart Smart Bundle',
        explanation: aiRes.explanation || 'Best matching items selected for your request.',
        productIds: validIds,
        bundleDiscountPercent: Math.min(15, Math.max(5, Number(aiRes.bundleDiscountPercent) || 7)),
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // 3. AI Chatbot (OptiCart Shopping Assistant)
  router.post('/chat', async (req, res) => {
    try {
      const { message, history = [] } = req.body || {};
      if (!message?.trim()) {
        return res.status(400).json({ error: 'Message cannot be empty' });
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
          reply: `Hi! I am the OptiCart assistant. We have ${catalog.length}+ products in stock. Open any product for AI Haggle or click AI Bundle for smart recommendations.`,
        });
      }

      const sys = `You are the helpful shopping assistant for "OptiCart".
Available store products:
${JSON.stringify(catalog)}

Rules:
1. Always reply in the SAME language the customer uses in their latest message (e.g. if they write in English, reply in English; if in Uzbek, reply in Uzbek).
2. Keep answers concise, friendly, and helpful. Mention exact product names and prices in UZS when recommending items.
3. If the customer wants a discount, suggest opening the product to use "AI Haggle"; if they need a gift or setup, suggest "AI Bundle".
4. Return ONLY valid JSON in this exact format:
{"reply": "assistant response"}`;

      const prompt = `Recent conversation: ${JSON.stringify(history.slice(-6))}
Customer message: "${message.trim()}"`;

      const aiRes = await askGemini(sys, prompt, true);
      res.json({ reply: aiRes.reply || 'How can I help you?' });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
}
