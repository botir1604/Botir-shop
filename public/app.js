const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

// Valyuta sozlamalari (barcha narxlar bazada UZS da deb hisoblanadi)
const CURRENCIES = {
  UZS: { label: 'UZS', rateFromUzs: 1, decimals: 0, prefix: '', suffix: ' UZS', locale: 'en-US' },
  INR: { label: '₹ INR', rateFromUzs: 1 / 129.5, decimals: 0, prefix: '₹', suffix: '', locale: 'en-IN' },
  USD: { label: '$ USD', rateFromUzs: 1 / 12060, decimals: 2, prefix: '$', suffix: '', locale: 'en-US' },
};

const savedCurr = localStorage.getItem('currency');
let currency = CURRENCIES[savedCurr] ? savedCurr : 'UZS';

function formatMoney(uzsAmount) {
  const num = Number(uzsAmount) || 0;
  const cfg = CURRENCIES[currency] || CURRENCIES.UZS;
  const converted = num * cfg.rateFromUzs;
  const factor = 10 ** cfg.decimals;
  const rounded = Math.round(converted * factor) / factor;

  const formattedNum = cfg.decimals > 0
    ? rounded.toLocaleString(cfg.locale, { minimumFractionDigits: cfg.decimals, maximumFractionDigits: cfg.decimals }).replace(/,/g, ' ')
    : Math.round(rounded).toLocaleString(cfg.locale).replace(/,/g, ' ');

  return `${cfg.prefix}${formattedNum}${cfg.suffix}`;
}

const fmt = (n) => formatMoney(n);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = (name) => `<svg class="icon"><use href="#i-${name}"/></svg>`; const oldPrice = (p) => (p.discount > 0 && p.discount < 100 ? Math.round(p.price / (1 - p.discount / 100) / 1000) * 1000 : 0); const STATUS = { new: 'New', paid: 'Paid', shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled' }; const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']; const fmtDate = (s) => { const d = new Date(s.includes('T') ? s : s.replace(' ', 'T') + 'Z'); return `${MONTHS[d.getMonth()]} ${d.getDate()},${d.getFullYear()}`;
};

const CAT_MAP = {
  Hammasi: 'All',
  Telefonlar: 'Phones',
  Noutbuklar: 'Laptops',
  Planshetlar: 'Tablets',
  Aksessuarlar: 'Accessories',
  Soatlar: 'Watches',
  "Ko'zoynaklar": 'Eyewear',
  'Ko‘zoynaklar': 'Eyewear',
  Atirlar: 'Perfumes',
  Sumkalar: 'Bags',
};
const trCat = (name) => CAT_MAP[name] || name;

let token = localStorage.getItem('token');
let user = null;
try { user = JSON.parse(localStorage.getItem('user') || 'null'); } catch { user = null; }
let cart = { items: [], total: 0 };
let products = [];
let category = '';
let isInitialLoad = true;

// ---------- Wishlist (Saralanganlar) ----------
let wishlist = new Set();
try {
  const saved = JSON.parse(localStorage.getItem('wishlist') || '[]');
  if (Array.isArray(saved)) wishlist = new Set(saved.map(Number));
} catch {
  wishlist = new Set();
}

function saveWishlist() {
  localStorage.setItem('wishlist', JSON.stringify([...wishlist]));
}

function heartSvg(active) {
  return `<svg viewBox="0 0 24 24" class="heart-icon" aria-hidden="true">
    <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"
      fill="${active ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"/>
  </svg>`;
}

function updateSavedNavBtn() {
  const btn = $('#header-saved-btn');
  if (!btn) return;
  const active = category === '__saved__';
  btn.classList.toggle('active', active);
  const countEl = $('#saved-nav-count');
  if (countEl) countEl.textContent = wishlist.size;
}

function ensureHeaderSavedBtn() {
  if ($('#header-saved-btn')) return updateSavedNavBtn();
  const cartBtn = $('#cart-btn');
  const target = cartBtn?.parentElement || $('header .actions') || $('header');
  if (!target) return;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'header-saved-btn';
  btn.className = 'ghost header-saved-btn';
  btn.title = 'Saved items';
  btn.innerHTML = `${heartSvg(false)}<span>Saved</span><b id="saved-nav-count">${wishlist.size}</b>`;  if (cartBtn && cartBtn.parentElement === target) { target.insertBefore(btn, cartBtn); } else { target.appendChild(btn); } updateSavedNavBtn(); }  function toggleSavedFilter() { category = category === '__saved__' ? '' : '__saved__'; $$('.chip').forEach((c) => c.classList.toggle('active', c.dataset.cat === category)); updateSavedNavBtn(); if ($('#view-shop')?.hidden) { show('shop'); } else { loadProducts().catch(fail); } }  function toggleWishlist(id) { const numId = Number(id); const added = !wishlist.has(numId); if (added) wishlist.add(numId); else wishlist.delete(numId); saveWishlist();  $$(`[data-wish="${numId}"]`).forEach((btn) => {
    btn.classList.toggle('active', added);
    btn.setAttribute('aria-pressed', String(added));
    btn.title = added ? 'Remove from saved' : 'Save to wishlist';
    btn.innerHTML = heartSvg(added);
  });

  updateSavedNavBtn();
  toast(added ? 'Added to saved items' : 'Removed from saved');

  if (category === '__saved__') {
    loadProducts().catch(fail);
  }
}

// ---------- Currency Switcher ----------
function ensureCurrencySwitcher() {
  if ($('#currency-switch')) return updateCurrencyButtons();
  const target = $('#cart-btn')?.parentElement || $('header .actions') || $('header');
  if (!target) return;

  const wrap = document.createElement('div');
  wrap.id = 'currency-switch';
  wrap.className = 'currency-switch';
  wrap.innerHTML = Object.entries(CURRENCIES)
    .map(([code, cfg]) => `<button type="button" class="curr-btn" data-curr="${code}">${esc(cfg.label)}</button>`)
    .join('');
  target.prepend(wrap);
  updateCurrencyButtons();
}

function updateCurrencyButtons() {
  $$('#currency-switch .curr-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.curr === currency);
  });
}

function rerenderPrices() {
  updateCurrencyButtons();
  if (products.length) {
    const grid = $('#products');
    if (grid && !$('#view-shop')?.hidden) {
      grid.innerHTML = products.length ? products.map(cardHtml).join('') : grid.innerHTML;
    }
  }
  if (!$('#view-cart')?.hidden && token) {
    renderCart(false);
  }
  if (!$('#view-orders')?.hidden && token) {
    loadOrders();
  }
}

function setCurrency(next) {
  if (!CURRENCIES[next]) return;
  currency = next;
  localStorage.setItem('currency', currency);
  rerenderPrices();
  const labels = { UZS: 'Uzbek Som (UZS)', INR: 'Indian Rupee (₹ INR)', USD: 'US Dollar ($ USD)' };
  toast(`Currency: ${labels[currency] \vert{}\vert{} currency}`); }  // ---------- API ---------- async function api(path, { method = 'GET', body } = {}) { const res = await fetch('/api' + path, { method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token) setSession(null);
  if (!res.ok) throw new Error(data.error || 'Something went wrong');
  return data;
}

function toast(msg, error = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = error ? 'error' : '';
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), 2600);
}
const fail = (err) => toast(err.message, true);

function setSession(t, u = null) {
  token = t; user = u;
  if (t) { localStorage.setItem('token', t); localStorage.setItem('user', JSON.stringify(u)); }
  else { localStorage.removeItem('token'); localStorage.removeItem('user'); }
  document.body.classList.toggle('logged-in', !!t);
  $('#user-name').textContent = u?.name ?? '';
  refreshCart();
}

let afterLogin = null;
function show(view) {
  if ((view === 'cart' || view === 'orders') && !token) { afterLogin = view; view = 'login'; }
  $$('main > section').forEach((s) => (s.hidden = s.id !== 'view-' + view));
  window.scrollTo({ top: 0 });
  ({ shop: loadProducts, cart: renderCart, orders: loadOrders })[view]?.();
}

// ---------- Store ----------
async function loadCategories() {
  const cats = await api('/categories');
  const total = cats.reduce((s, c) => s + c.product_count, 0);
  $('#chips').innerHTML = [{ slug: '', name: 'All', product_count: total }, ...cats]
    .map((c) => `<button class="chip ${c.slug === category ? 'active' : ''}" data-cat="${esc(c.slug)}">
      ${esc(trCat(c.name))} <small>${c.product_count}</small></button>`).join('');
  updateSavedNavBtn();
}

async function loadHero() {
  const top = (await api('/products?sort=discount')).slice(0, 3);
  $('#hero-pics').innerHTML = top.map((p) => `
    <div class="hero-pic" data-open="${p.id}">
      <span class="badge">−${p.discount}%</span>
      <img src="${esc(p.image_url)}" alt="${esc(p.name)}">
    </div>`).join('');
}

function cardHtml(p) {
  const old = oldPrice(p);
  const low = p.stock > 0 && p.stock <= 5;
  const saved = wishlist.has(Number(p.id));
  return `
  <article class="card" data-open="${p.id}">
    <div class="card-img">
      ${p.discount > 0 ? `<span class="badge">−${p.discount}%</span>` : ''}
      <button type="button" class="wish-btn ${saved ? 'active' : ''}" data-wish="${p.id}"
        aria-label="Save item" aria-pressed="${saved}" title="${saved ? 'Remove from saved' : 'Save to wishlist'}">
        ${heartSvg(saved)}
      </button>
      ${p.image_url ? `<img src="${esc(p.image_url)}" alt="${esc(p.name)}" loading="lazy">` : ''}
    </div>
    <div class="card-body
