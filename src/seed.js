// Mahsulotlarni https://dummyjson.com (fake API) dan oladi: rasmlar, brend, reyting, chegirma.
// Internet bo'lmasa, kichik zaxira ro'yxat rasmsiz qo'shiladi.
import { db, transaction } from './db.js';
import { hashPassword } from './auth.js';

const USD_TO_UZS = 12_800;
const PER_CATEGORY = 6;

// dummyjson slug → o'zbekcha nom
const CATEGORIES = {
  smartphones: 'Telefonlar',
  laptops: 'Noutbuklar',
  tablets: 'Planshetlar',
  'mobile-accessories': 'Aksessuarlar',
  'mens-watches': 'Soatlar',
  sunglasses: "Ko'zoynaklar",
  fragrances: 'Atirlar',
  'womens-bags': 'Sumkalar',
};

const toUzs = (usd) => Math.round((usd * USD_TO_UZS) / 1000) * 1000;

async function fetchFromApi() {
  const result = [];
  for (const slug of Object.keys(CATEGORIES)) {
    const url = `https://dummyjson.com/products/category/${slug}?limit=${PER_CATEGORY}` +
      '&select=title,description,price,discountPercentage,rating,stock,brand,images,thumbnail';
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`${url} → ${res.status}`);
    const { products } = await res.json();
    for (const p of products) {
      const discount = Math.round(p.discountPercentage ?? 0);
      result.push({
        slug,
        name: p.title,
        description: p.description,
        price: toUzs(p.price * (1 - discount / 100)),  // sotuv narxi (chegirmadan keyin)
        discount,
        rating: Math.round((p.rating ?? 0) * 10) / 10,
        stock: p.stock ?? 10,
        brand: p.brand ?? '',
        image_url: p.thumbnail ?? p.images?.[0] ?? '',
        images: p.images ?? [],
      });
    }
  }
  return result;
}

const FALLBACK = [
  ['smartphones', 'Smartfon A15', '6.5" ekran, 128 GB xotira', 2_450_000],
  ['laptops', 'Noutbuk Air 14', '14" ekran, 16 GB RAM, 512 GB SSD', 9_800_000],
  ['mobile-accessories', 'Simsiz quloqchin', 'Bluetooth 5.3', 650_000],
].map(([slug, name, description, price]) => ({
  slug, name, description, price, discount: 0, rating: 0, stock: 10, brand: '', image_url: '', images: [],
}));

let products;
try {
  products = await fetchFromApi();
  console.log(`dummyjson.com dan ${products.length} ta mahsulot olindi.`);
} catch (err) {
  console.warn(`API'ga ulanib bo'lmadi (${err.message}). Zaxira ro'yxat ishlatiladi.`);
  products = FALLBACK;
}

transaction(() => {
  const insertCat = db.prepare('INSERT OR IGNORE INTO categories (name, slug) VALUES (?, ?)');
  for (const [slug, name] of Object.entries(CATEGORIES)) insertCat.run(name, slug);

  const catId = db.prepare('SELECT id FROM categories WHERE slug = ?');
  const exists = db.prepare('SELECT 1 FROM products WHERE name = ?');
  const insertProd = db.prepare(`
    INSERT INTO products (category_id, name, description, price, discount, rating, stock, brand, image_url, images)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  for (const p of products) {
    if (exists.get(p.name)) continue;
    insertProd.run(catId.get(p.slug).id, p.name, p.description, p.price, p.discount,
      p.rating, p.stock, p.brand, p.image_url, JSON.stringify(p.images));
  }

  const adminEmail = process.env.ADMIN_EMAIL || 'admin@shop.local';
  const adminPass = process.env.ADMIN_PASSWORD || 'admin123';
  db.prepare(
    'INSERT OR IGNORE INTO users (name, email, password_hash, is_admin) VALUES (?, ?, ?, 1)'
  ).run('Admin', adminEmail, hashPassword(adminPass));
});

console.log("Seed tayyor.");
