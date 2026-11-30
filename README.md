# Botir Shop

Kichik e-commerce loyiha: **Node.js + Express + SQLite** (Node'ning o'zidagi `node:sqlite`, qo'shimcha DB o'rnatish shart emas).

## Ishga tushirish

```bash
npm install
npm run seed     # jadvallar, dummyjson.com dan ~40 ta mahsulot (rasmlari bilan) va admin
npm start        # http://localhost:3000
```

Node 22.5+ kerak. Admin: `admin@shop.local` / `admin123` (`ADMIN_EMAIL`, `ADMIN_PASSWORD` orqali o'zgartirish mumkin — seed'dan oldin).

## Ma'lumotlar bazasi (`data/shop.db`)

| Jadval | Vazifasi |
|---|---|
| `categories` | Kategoriyalar |
| `products` | Mahsulotlar (narx so'mda, ombordagi soni) |
| `users` | Foydalanuvchilar (parol scrypt bilan xeshlangan) |
| `sessions` | Kirish tokenlari |
| `cart_items` | Har bir foydalanuvchining savati |
| `orders` | Buyurtmalar (status: new, paid, shipped, delivered, cancelled) |
| `order_items` | Buyurtma qatorlari (nom va narx buyurtma paytidagi holatda saqlanadi) |

## API

Token `Authorization: Bearer <token>` sarlavhasida yuboriladi.

| Metod | Yo'l | Kim |
|---|---|---|
| POST | `/api/auth/register`, `/api/auth/login` | hamma |
| POST | `/api/auth/logout`, GET `/api/auth/me` | foydalanuvchi |
| GET | `/api/categories` | hamma |
| POST | `/api/categories` | admin |
| GET | `/api/products?q=&category=&sort=price_asc\|price_desc\|new` | hamma |
| GET | `/api/products/:id` | hamma |
| POST / PATCH / DELETE | `/api/products[/:id]` | admin |
| GET | `/api/cart` | foydalanuvchi |
| PUT | `/api/cart/:productId` `{quantity}` (0 = o'chirish) | foydalanuvchi |
| DELETE | `/api/cart` | foydalanuvchi |
| POST | `/api/orders` `{phone, address}` — savatdan buyurtma | foydalanuvchi |
| GET | `/api/orders`, `/api/orders/:id` (admin: `?all=1`) | foydalanuvchi |
| PATCH | `/api/orders/:id/status` `{status}` | admin |

Buyurtma berilganda ombordagi soni kamayadi, bekor qilinganda qaytadi — bularning hammasi bitta tranzaksiyada.
