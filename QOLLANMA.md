# Botir Shop — ishga tushirish qo'llanmasi

## 1. Kerakli dastur

Faqat **Node.js 22.5 yoki undan yangi versiyasi** kerak. Alohida ma'lumotlar bazasi o'rnatish shart emas: SQLite Node'ning ichida bor.

Versiyani tekshirish:

```bash
node -v
```

Agar `v22.5` dan past bo'lsa yoki `command not found` chiqsa, https://nodejs.org saytidan **LTS** versiyasini yuklab o'rnating.

## 2. Arxivni ochish

`botir-shop.zip` faylini istalgan papkaga oching va terminalda shu papkaga o'ting:

```bash
cd botir-shop
```

## 3. Paketlarni o'rnatish

```bash
npm install
```

## 4. Ma'lumotlar bazasini to'ldirish

```bash
npm run seed
```

Bu buyruq `data/shop.db` faylini yaratadi. Unga kategoriyalarni, dummyjson.com saytidan ~40 ta mahsulotni (rasmlari bilan) va admin foydalanuvchini yozadi.
Buning uchun **internet kerak**. Internet bo'lmasa, rasmsiz 3 ta zaxira mahsulot qo'shiladi.

## 5. Serverni ishga tushirish

```bash
npm start
```

Brauzerda oching: **http://localhost:3000**

Serverni to'xtatish uchun terminalda `Ctrl + C` bosing.

Kod yozayotganda `npm run dev` ishlatgan qulay: fayl o'zgarsa, server o'zi qayta ishga tushadi.

## Kirish ma'lumotlari

| Kim | Email | Parol |
|---|---|---|
| Admin | `admin@shop.local` | `admin123` |
| Oddiy foydalanuvchi | saytda "Ro'yxatdan o'tish" orqali yaratiladi | |

Admin parolini o'zgartirish uchun **seed'dan oldin** quyidagicha bering (macOS/Linux):

```bash
ADMIN_EMAIL=men@mail.uz ADMIN_PASSWORD=kuchliParol npm run seed
```

## Sozlamalar

| O'zgaruvchi | Vazifasi | Standart qiymat |
|---|---|---|
| `PORT` | Server porti | `3000` |
| `DB_PATH` | Baza fayli joylashuvi | `data/shop.db` |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Seed yaratadigan admin | `admin@shop.local` / `admin123` |

Masalan, boshqa portda ishga tushirish: `PORT=8080 npm start`

Windows'da (PowerShell): `$env:PORT=8080; npm start`

## Bazani boshidan yaratish

```bash
rm -rf data
npm run seed
```

(Windows'da `data` papkasini qo'lda o'chiring.)

## Tez-tez uchraydigan muammolar

- **`No such built-in module: node:sqlite`**: Node versiyasi eski. Node 22.5+ o'rnating.
- **`EADDRINUSE: address already in use :::3000`**: 3000-port band. Boshqa port bering: `PORT=3001 npm start`.
- **Rasmlar chiqmayapti**: rasmlar `cdn.dummyjson.com` saytidan yuklanadi, internetni tekshiring.
- **`ExperimentalWarning: SQLite`**: bu shunchaki ogohlantirish, ishlashga ta'sir qilmaydi.

## Loyiha tuzilishi

```
src/db.js      — baza sxemasi va migratsiya
src/auth.js    — parol xeshlash, tokenlar
src/server.js  — REST API (Express)
src/seed.js    — boshlang'ich ma'lumotlar
public/        — frontend (HTML, CSS, JS)
```

API endpointlar ro'yxati `README.md` faylida.
