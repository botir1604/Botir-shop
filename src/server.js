import express from 'express';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, transaction } from './db.js';
import {
  hashPassword, verifyPassword, createSession,
  loadUser, requireAuth, requireAdmin,
} from './auth.js';
import { createAiRouter } from './ai.js';

const app = express();
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

app.use(express.json());
app.use(express.static(join(root, 'public')));
app.use('/api', loadUser);
app.use('/api/ai', createAiRouter(db));

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (msg) => new HttpError(400, msg);
const toInt = (v) => (Number.isInteger(Number(v)) ? Number(v) : NaN);

// ---------- Auth ----------
app.post('/api/auth/register', (req, res) => {
  const { name, email, password } = req.body ?? {};
  if (!name?.trim() || !email?.includes('@') || !password || password.length < 6) {
    throw bad('Ism, to\'g\'ri email va kamida 6 belgili parol kerak');
  }
  const normEmail = email.trim().toLowerCase();
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(normEmail)) {
    throw new HttpError(409, 'Bu email allaqachon ro\'yxatdan o\'tgan');
  }
  const { lastInsertRowid } = db
    .prepare('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)')
    .run(name.trim(), normEmail, hashPassword(password));
  const id = Number(lastInsertRowid);
  res.status(201).json({ token: createSession(id), user: { id, name: name.trim(), email: normEmail, is_admin: 0 } });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body ?? {};
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(String(email ?? '').trim().toLowerCase());
  if (!user || !verifyPassword(String(password ?? ''), user.password_hash)) {
    throw new HttpError(401, 'Email yoki parol noto\'g\'ri');
  }
  const { password_hash, ...publicUser } = user;
  res.json({ token: createSession(user.id), user: publicUser });
});

app.post('/api/auth/logout', requireAuth, (req, res) => {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(req.token);
  res.status(204).end();
});

app.get('/api/auth/me', requireAuth, (req, res) => res.json(req.user));

const withImages = (p) => p && { ...p, images: JSON.parse(p.images || '[]') };

// ---------- Kategoriyalar ----------
app.get('/api/categories', (_req, res) => {
  res.json(db.prepare(`
    SELECT c.*, COUNT(p.id) AS product_count
    FROM categories c LEFT JOIN products p ON p.category_id = c.id
    GROUP BY c.id ORDER BY c.id`).all());
});

app.post('/api/categories', requireAdmin, (req, res) => {
  const { name, slug } = req.body ?? {};
  if (!name || !slug) throw bad('name va slug kerak');
  const r = db.prepare('INSERT INTO categories (name, slug) VALUES (?, ?)').run(name, slug);
  res.status(201).json({ id: Number(r.lastInsertRowid), name, slug });
});

// ---------- Mahsulotlar ----------
app.get('/api/products', (req, res) => {
  const { q, category, sort } = req.query;
  const where = [];
  const params = [];
  if (q) { where.push('(p.name LIKE ? OR p.description LIKE ?)'); params.push(`%${q}%`, `%${q}%`); }
  if (category) { where.push('c.slug = ?'); params.push(category); }
  const order = {
    price_asc: 'p.price ASC', price_desc: 'p.price DESC', new: 'p.id DESC',
    rating: 'p.rating DESC', discount: 'p.discount DESC',
  }[sort] ?? 'p.id ASC';
  const sql = `
    SELECT p.*, c.name AS category_name, c.slug AS category_slug
    FROM products p LEFT JOIN categories c ON c.id = p.category_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY ${order}`;
  res.json(db.prepare(sql).all(...params).map(withImages));
});

app.get('/api/products/:id', (req, res) => {
  const p = db.prepare(`
    SELECT p.*, c.name AS category_name, c.slug AS category_slug FROM products p
    LEFT JOIN categories c ON c.id = p.category_id WHERE p.id = ?`).get(toInt(req.params.id));
  if (!p) throw new HttpError(404, 'Mahsulot topilmadi');
  res.json(withImages(p));
});

function validateProduct(body, partial = false) {
  const fields = {};
  for (const key of ['name', 'description', 'image_url', 'brand']) {
    if (body[key] !== undefined) fields[key] = String(body[key]);
  }
  if (body.images !== undefined) {
    if (!Array.isArray(body.images)) throw bad('images massiv bo\'lishi kerak');
    fields.images = JSON.stringify(body.images.map(String));
  }
  if (body.rating !== undefined) {
    const r = Number(body.rating);
    if (!(r >= 0 && r <= 5)) throw bad('rating 0 dan 5 gacha bo\'lishi kerak');
    fields.rating = r;
  }
  if (body.discount !== undefined) {
    const d = toInt(body.discount);
    if (!(d >= 0 && d <= 90)) throw bad('discount 0 dan 90 gacha butun son bo\'lishi kerak');
    fields.discount = d;
  }
  for (const key of ['price', 'stock', 'category_id']) {
    if (body[key] !== undefined) {
      const n = body[key] === null ? null : toInt(body[key]);
      if (Number.isNaN(n) || (n !== null && n < 0)) throw bad(`${key} manfiy bo'lmagan butun son bo'lishi kerak`);
      fields[key] = n;
    }
  }
  if (!partial && (!fields.name || fields.price === undefined)) throw bad('name va price majburiy');
  return fields;
}

app.post('/api/products', requireAdmin, (req, res) => {
  const f = validateProduct(req.body ?? {});
  const cols = Object.keys(f);
  const r = db.prepare(`INSERT INTO products (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`)
    .run(...Object.values(f));
  res.status(201).json(withImages(db.prepare('SELECT * FROM products WHERE id = ?').get(r.lastInsertRowid)));
});

app.patch('/api/products/:id', requireAdmin, (req, res) => {
  const f = validateProduct(req.body ?? {}, true);
  const cols = Object.keys(f);
  if (!cols.length) throw bad('O\'zgartirish uchun maydon yo\'q');
  const r = db.prepare(`UPDATE products SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`)
    .run(...Object.values(f), toInt(req.params.id));
  if (!r.changes) throw new HttpError(404, 'Mahsulot topilmadi');
  res.json(withImages(db.prepare('SELECT * FROM products WHERE id = ?').get(toInt(req.params.id))));
});

app.delete('/api/products/:id', requireAdmin, (req, res) => {
  const r = db.prepare('DELETE FROM products WHERE id = ?').run(toInt(req.params.id));
  if (!r.changes) throw new HttpError(404, 'Mahsulot topilmadi');
  res.status(204).end();
});

// ---------- Savat ----------
function getCart(userId) {
  const items = db.prepare(`
    SELECT ci.product_id, ci.quantity, p.name, p.brand, p.price, p.discount, p.stock, p.image_url,
           ci.quantity * p.price AS subtotal
    FROM cart_items ci JOIN products p ON p.id = ci.product_id
    WHERE ci.user_id = ? ORDER BY p.name`).all(userId);
  return { items, total: items.reduce((s, i) => s + i.subtotal, 0) };
}

app.get('/api/cart', requireAuth, (req, res) => res.json(getCart(req.user.id)));

app.put('/api/cart/:productId', requireAuth, (req, res) => {
  const productId = toInt(req.params.productId);
  const quantity = toInt(req.body?.quantity);
  if (!(quantity >= 0)) throw bad('quantity 0 yoki undan katta butun son bo\'lishi kerak');
  const product = db.prepare('SELECT stock FROM products WHERE id = ?').get(productId);
  if (!product) throw new HttpError(404, 'Mahsulot topilmadi');
  if (quantity === 0) {
    db.prepare('DELETE FROM cart_items WHERE user_id = ? AND product_id = ?').run(req.user.id, productId);
  } else {
    if (quantity > product.stock) throw bad(`Omborda faqat ${product.stock} dona bor`);
    db.prepare(`
      INSERT INTO cart_items (user_id, product_id, quantity) VALUES (?, ?, ?)
      ON CONFLICT (user_id, product_id) DO UPDATE SET quantity = excluded.quantity`)
      .run(req.user.id, productId, quantity);
  }
  res.json(getCart(req.user.id));
});

app.delete('/api/cart', requireAuth, (req, res) => {
  db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(req.user.id);
  res.status(204).end();
});

// ---------- Buyurtmalar ----------
app.post('/api/orders', requireAuth, (req, res) => {
  const { phone, address } = req.body ?? {};
  if (!phone?.trim() || !address?.trim()) throw bad('Telefon va manzil kerak');

  const orderId = transaction(() => {
    const { items, total } = getCart(req.user.id);
    if (!items.length) throw bad('Savat bo\'sh');
    for (const i of items) {
      if (i.quantity > i.stock) throw bad(`"${i.name}" dan omborda faqat ${i.stock} dona bor`);
    }
    const r = db.prepare('INSERT INTO orders (user_id, total, phone, address) VALUES (?, ?, ?, ?)')
      .run(req.user.id, total, phone.trim(), address.trim());
    const id = Number(r.lastInsertRowid);
    const addItem = db.prepare('INSERT INTO order_items (order_id, product_id, name, price, quantity) VALUES (?, ?, ?, ?, ?)');
    const decStock = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?');
    for (const i of items) {
      addItem.run(id, i.product_id, i.name, i.price, i.quantity);
      decStock.run(i.quantity, i.product_id);
    }
    db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(req.user.id);
    return id;
  });
  res.status(201).json(getOrder(orderId));
});

function getOrder(id) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (order) order.items = db.prepare(`
    SELECT oi.*, p.image_url FROM order_items oi
    LEFT JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ?`).all(id);
  return order;
}

app.get('/api/orders', requireAuth, (req, res) => {
  const sql = req.user.is_admin && req.query.all === '1'
    ? 'SELECT id FROM orders ORDER BY id DESC'
    : 'SELECT id FROM orders WHERE user_id = ? ORDER BY id DESC';
  const ids = req.user.is_admin && req.query.all === '1'
    ? db.prepare(sql).all() : db.prepare(sql).all(req.user.id);
  res.json(ids.map((r) => getOrder(r.id)));
});

app.get('/api/orders/:id', requireAuth, (req, res) => {
  const order = getOrder(toInt(req.params.id));
  if (!order || (order.user_id !== req.user.id && !req.user.is_admin)) {
    throw new HttpError(404, 'Buyurtma topilmadi');
  }
  res.json(order);
});

app.patch('/api/orders/:id/status', requireAdmin, (req, res) => {
  const allowed = ['new', 'paid', 'shipped', 'delivered', 'cancelled'];
  const { status } = req.body ?? {};
  if (!allowed.includes(status)) throw bad(`status quyidagilardan biri: ${allowed.join(', ')}`);
  const id = toInt(req.params.id);
  transaction(() => {
    const order = getOrder(id);
    if (!order) throw new HttpError(404, 'Buyurtma topilmadi');
    if (status === 'cancelled' && order.status !== 'cancelled') {
      const inc = db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?');
      for (const i of order.items) if (i.product_id) inc.run(i.quantity, i.product_id);
    }
    db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, id);
  });
  res.json(getOrder(id));
});

// ---------- Xatolar ----------
app.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint topilmadi' }));
app.use((err, _req, res, _next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Noto\'g\'ri JSON' });
  if (String(err.message).includes('UNIQUE')) return res.status(409).json({ error: 'Bunday yozuv allaqachon mavjud' });
  console.error(err);
  res.status(500).json({ error: 'Server xatosi' });
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => console.log(`Server: http://localhost:${port}`));
