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
const icon = (name) => `<svg class="icon"><use href="#i-${name}"/></svg>`;
const oldPrice = (p) => (p.discount > 0 && p.discount < 100 ? Math.round(p.price / (1 - p.discount / 100) / 1000) * 1000 : 0);
const STATUS = { new: 'New', paid: 'Paid', shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtDate = (s) => {
  const d = new Date(s.includes('T') ? s : s.replace(' ', 'T') + 'Z');
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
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
  btn.innerHTML = `${heartSvg(false)}<span>Saved</span><b id="saved-nav-count">${wishlist.size}</b>`;

  if (cartBtn && cartBtn.parentElement === target) {
    target.insertBefore(btn, cartBtn);
  } else {
    target.appendChild(btn);
  }
  updateSavedNavBtn();
}

function toggleSavedFilter() {
  category = category === '__saved__' ? '' : '__saved__';
  $$('.chip').forEach((c) => c.classList.toggle('active', c.dataset.cat === category));
  updateSavedNavBtn();
  if ($('#view-shop')?.hidden) {
    show('shop');
  } else {
    loadProducts().catch(fail);
  }
}

function toggleWishlist(id) {
  const numId = Number(id);
  const added = !wishlist.has(numId);
  if (added) wishlist.add(numId);
  else wishlist.delete(numId);
  saveWishlist();

  $$(`[data-wish="${numId}"]`).forEach((btn) => {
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
  toast(`Currency: ${labels[currency] || currency}`);
}

// ---------- API ----------
async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch('/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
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
    <div class="card-body">
      <span class="brand">${esc(p.brand || trCat(p.category_name))}</span>
      <h3>${esc(p.name)}</h3>
      ${p.rating ? `<span class="rating">${icon('star')}${p.rating.toFixed(1)}</span>` : ''}
      <div class="prices">
        <span class="price">${fmt(p.price)}</span>
        ${old ? `<span class="old">${fmt(old)}</span>` : ''}
      </div>
      <div class="card-foot">
        <span class="stock-note ${low ? 'low' : ''}">${p.stock === 0 ? 'Out of stock' : low ? `Only ${p.stock} left` : 'In stock'}</span>
        <button class="primary add-btn" data-add="${p.id}" ${p.stock ? '' : 'disabled'}>${icon('cart')}<span>Add</span></button>
      </div>
    </div>
  </article>`;
}

async function loadProducts() {
  const grid = $('#products');
  if (!products.length) grid.innerHTML = '<div class="skeleton card-sk"></div>'.repeat(8);
  const isSavedTab = category === '__saved__';
  const params = new URLSearchParams({
    q: $('#search').value.trim(),
    category: isSavedTab ? '' : category,
    sort: $('#sort').value,
  });
  let list = await api('/products?' + params);
  if (isSavedTab) {
    list = list.filter((p) => wishlist.has(Number(p.id)));
  }
  products = list;
  $('#result-count').textContent = `${products.length} ${products.length === 1 ? 'product' : 'products'}`;
  grid.innerHTML = products.length ? products.map(cardHtml).join('') : `
    <div class="empty" style="grid-column:1/-1">${icon('search')}
      <p>${isSavedTab ? 'You have no saved items yet. Tap the heart icon on any product!' : 'Nothing found. Try searching with another keyword.'}</p>
      <button data-reset>${isSavedTab ? 'Browse all products' : 'Clear filters'}</button></div>`;

  if (isInitialLoad && products.length) {
    isInitialLoad = false;
    $$('.card', grid).forEach((card, idx) => {
      card.classList.add('card-enter');
      card.style.setProperty('--stagger', `${Math.min(idx, 8) * 35}ms`);
    });
  }
}

// ---------- Product modal ----------
async function openProduct(id) {
  const p = await api(`/products/${id}`);
  const imgs = p.images?.length ? p.images : [p.image_url].filter(Boolean);
  const old = oldPrice(p);
  const saved = wishlist.has(Number(p.id));
  let qty = 1;
  $('#product-detail').innerHTML = `
    <div class="detail">
      <div class="gallery">
        <div class="gallery-main"><img id="main-img" src="${esc(imgs[0] ?? '')}" alt="${esc(p.name)}"></div>
        ${imgs.length > 1 ? `<div class="thumbs">${imgs.map((src, i) => `
          <button class="${i ? '' : 'active'}" data-img="${esc(src)}"><img src="${esc(src)}" alt=""></button>`).join('')}</div>` : ''}
      </div>
      <div class="info">
        <span class="brand">${esc([p.brand, trCat(p.category_name)].filter(Boolean).join(' · '))}</span>
        <h2>${esc(p.name)}</h2>
        ${p.rating ? `<span class="rating">${icon('star')}${p.rating.toFixed(1)} / 5</span>` : ''}
        <div class="prices">
          <span class="price">${fmt(p.price)}</span>
          ${old ? `<span class="old">${fmt(old)}</span><span class="save">Save ${fmt(old - p.price)}</span>` : ''}
        </div>
        <p class="desc">${esc(p.description)}</p>
        <div class="perks">
          <div>${icon('truck')}Free city delivery, 1–2 days</div>
          <div>${icon('box')}${p.stock ? `${p.stock} in stock` : 'Out of stock'}</div>
        </div>
        <div class="buy-row">
          <div class="stepper"><button data-step="-1" aria-label="Decrease">−</button><span id="qty">1</span><button data-step="1" aria-label="Increase">+</button></div>
          <button type="button" class="wish-modal-btn ${saved ? 'active' : ''}" data-wish="${p.id}" aria-pressed="${saved}" title="Save to wishlist">
            ${heartSvg(saved)}
          </button>
          <button class="primary" id="modal-add" ${p.stock ? '' : 'disabled'}>${icon('cart')}Add to Cart</button>
        </div>
      </div>
    </div>`;
  const root = $('#product-detail');
  root.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.wish) return;
    if (b.dataset.img) {
      $('#main-img').src = b.dataset.img;
      $$('.thumbs button', root).forEach((t) => t.classList.toggle('active', t === b));
    }
    if (b.dataset.step) { qty = Math.min(p.stock, Math.max(1, qty + Number(b.dataset.step))); $('#qty').textContent = qty; }
    if (b.id === 'modal-add') {
      const ok = await addToCart(p.id, qty).catch(fail);
      if (ok || !token) $('#product-modal').close();
    }
  };
  $('#product-modal').showModal();
}

// ---------- Cart ----------
async function refreshCart() {
  cart = token ? await api('/cart').catch(() => ({ items: [], total: 0 })) : { items: [], total: 0 };
  const n = cart.items.reduce((s, i) => s + i.quantity, 0);
  $('#cart-count').textContent = n;
  $('#cart-count').hidden = !n;
}

async function addToCart(id, add = 1) {
  if (!token) { toast('Please sign in to add items to your cart'); afterLogin = 'shop'; show('login'); return false; }
  const current = cart.items.find((i) => i.product_id === id)?.quantity ?? 0;
  cart = await api(`/cart/${id}`, { method: 'PUT', body: { quantity: current + add } });
  await refreshCart();
  toast('Added to cart');
  return true;
}

async function setQty(id, quantity) {
  cart = await api(`/cart/${id}`, { method: 'PUT', body: { quantity } });
  await refreshCart();
  renderCart(false);
}

async function renderCart(reload = true) {
  if (reload) await refreshCart();
  const { items, total } = cart;
  $('#summary').hidden = !items.length;
  if (!items.length) {
    $('#cart-items').innerHTML = `<div class="empty">${icon('cart')}<p>Your cart is currently empty.</p>
      <button class="primary" data-view="shop">Start shopping</button></div>`;
    return;
  }
  $('#cart-items').innerHTML = items.map((i) => `
    <div class="cart-item">
      <div class="thumb">${i.image_url ? `<img src="${esc(i.image_url)}" alt="">` : ''}</div>
      <div>
        <span class="brand">${esc(i.brand)}</span>
        <h4>${esc(i.name)}</h4>
        <span class="muted">${fmt(i.price)}${i.quantity > 1 ? ` × ${i.quantity}` : ''}</span>
      </div>
      <div>
        <div class="line-price">${fmt(i.subtotal)}</div>
        <div class="controls">
          <div class="stepper">
            <button data-qty="${i.product_id}" data-to="${i.quantity - 1}" aria-label="Decrease">−</button>
            <span>${i.quantity}</span>
            <button data-qty="${i.product_id}" data-to="${i.quantity + 1}" ${i.quantity >= i.stock ? 'disabled' : ''} aria-label="Increase">+</button>
          </div>
          <button class="icon-btn" data-qty="${i.product_id}" data-to="0" title="Remove">${icon('trash')}</button>
        </div>
      </div>
    </div>`).join('');
  const count = items.reduce((s, i) => s + i.quantity, 0);
  $('#sum-items').textContent = `${count} ${count === 1 ? 'item' : 'items'}`;
  $('#sum-total').textContent = fmt(total);
}

// ---------- Orders ----------
async function loadOrders() {
  const orders = await api('/orders');
  $('#orders').innerHTML = orders.length ? orders.map((o) => `
    <div class="order">
      <div class="order-head">
        <div><strong>Order #${o.id}</strong><span class="muted">${fmtDate(o.created_at)}</span></div>
        <span class="status ${o.status}">${STATUS[o.status] || esc(o.status)}</span>
      </div>
      <div class="order-items">${o.items.map((i) => `
        <div class="order-thumb" title="${esc(i.name)}">
          ${i.image_url ? `<img src="${esc(i.image_url)}" alt="${esc(i.name)}">` : ''}
          ${i.quantity > 1 ? `<b>×${i.quantity}</b>` : ''}
        </div>`).join('')}</div>
      <div class="order-foot">
        <span class="muted">${esc(o.address)}</span>
        <strong>${fmt(o.total)}</strong>
      </div>
    </div>`).join('') : `<div class="empty">${icon('box')}<p>You haven't placed any orders yet.</p>
      <button class="primary" data-view="shop">Go to store</button></div>`;
}

// ---------- Events ----------
document.addEventListener('click', (e) => {
  if (e.target.closest('#header-saved-btn')) {
    return toggleSavedFilter();
  }

  const currBtn = e.target.closest('[data-curr]');
  if (currBtn) return setCurrency(currBtn.dataset.curr);

  const wishBtn = e.target.closest('[data-wish]');
  if (wishBtn) {
    e.stopPropagation();
    return toggleWishlist(wishBtn.dataset.wish);
  }

  const t = e.target.closest('[data-view], [data-add], [data-open], [data-cat], [data-qty], [data-reset], [data-close], [data-tab]');
  if (!t) return;
  const d = t.dataset;
  if (d.view) { e.preventDefault(); show(d.view); }
  else if (d.add) { e.stopPropagation(); addToCart(Number(d.add)).catch(fail); }
  else if (d.open) openProduct(Number(d.open)).catch(fail);
  else if (d.cat !== undefined) {
    category = d.cat;
    $$('.chip').forEach((c) => c.classList.toggle('active', c === t));
    updateSavedNavBtn();
    loadProducts().catch(fail);
  }
  else if (d.qty) setQty(Number(d.qty), Number(d.to)).catch(fail);
  else if (d.reset !== undefined) {
    $('#search').value = '';
    category = '';
    $('#sort').value = '';
    updateSavedNavBtn();
    loadCategories();
    loadProducts();
  }
  else if (d.close !== undefined) $('#product-modal').close();
  else if (d.tab) {
    $$('.tab').forEach((b) => b.classList.toggle('active', b === t));
    $('#login-form').hidden = d.tab !== 'login-form';
    $('#register-form').hidden = d.tab !== 'register-form';
  }
});

$('#product-modal').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });

let searchTimer;
$('#search').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { if ($('#view-shop').hidden) show('shop'); else loadProducts().catch(fail); }, 250);
});
$('#sort').addEventListener('change', () => loadProducts().catch(fail));

$('#logout').addEventListener('click', async () => {
  await api('/auth/logout', { method: 'POST' }).catch(() => {});
  setSession(null);
  toast('Signed out');
  show('shop');
});

function formHandler(id, fn) {
  $(id).addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button[type=submit]', e.target);
    btn.disabled = true;
    try { await fn(Object.fromEntries(new FormData(e.target))); e.target.reset(); }
    catch (err) { fail(err); }
    finally { btn.disabled = false; }
  });
}

const onAuth = (r, msg) => { setSession(r.token, r.user); toast(msg); show(afterLogin ?? 'shop'); afterLogin = null; };
formHandler('#login-form', async (body) => {
  const r = await api('/auth/login', { method: 'POST', body });
  onAuth(r, `Welcome, ${r.user.name}!`);
});
formHandler('#register-form', async (body) => onAuth(await api('/auth/register', { method: 'POST', body }), 'Account created'));
formHandler('#checkout', async (body) => {
  const o = await api('/orders', { method: 'POST', body });
  await refreshCart();
  toast(`Order #${o.id} placed`);
  show('orders');
});

if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
  document.body.classList.add('app-animating');
  setTimeout(() => document.body.classList.remove('app-animating'), 1200);
}

ensureCurrencySwitcher();
ensureHeaderSavedBtn();
setSession(token, user);
loadCategories().catch(fail);
loadHero().catch(() => {});
show('shop');
// ---------- Goal Promo Mini-Game ----------
(() => {
  const PROMOS = [
    { code: 'BOTIR10', desc: '10% off on your order' },
    { code: 'GOAL15', desc: '15% special football discount' },
    { code: 'STRIKER20', desc: '20% VIP goal reward' },
  ];

  let shotsLeft = 3;
  let goals = 0;
  let shooting = false;
  let wonPromo = null;

  function ensureGameUI() {
    if ($('#game-modal')) return;

    const cartBtn = $('#cart-btn');
    const headerTarget = cartBtn?.parentElement || $('header .actions') || $('header');
    if (headerTarget && !$('#goal-game-btn')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'goal-game-btn';
      btn.className = 'ghost game-btn';
      btn.title = 'Score a goal to win a promo code';
      btn.innerHTML = '<span>⚽ Goal Promo</span>';
      if (cartBtn && cartBtn.parentElement === headerTarget) {
        headerTarget.insertBefore(btn, cartBtn);
      } else {
        headerTarget.appendChild(btn);
      }
    }

    const dlg = document.createElement('dialog');
    dlg.id = 'game-modal';
    dlg.className = 'game-modal';
    dlg.innerHTML = `
      <button type="button" class="close" id="game-close" aria-label="Close">✕</button>
      <div class="game-box">
        <div class="game-top">
          <h3>⚽ Score a Goal, Win a Promo!</h3>
          <div class="game-stats">
            <span id="game-shots">Shots: 3</span>
            <span id="game-goals">Goals: 0</span>
          </div>
        </div>

        <div class="pitch">
          <div class="goal-frame"></div>
          <div class="keeper" id="game-keeper">🧤</div>
          <div class="ball" id="game-ball">⚽</div>
        </div>

        <div class="game-msg" id="game-msg">Choose a direction to shoot!</div>

        <div class="shot-controls" id="shot-controls">
          <button type="button" data-shot="left">⬅ Left</button>
          <button type="button" data-shot="center">⬆ Center</button>
          <button type="button" data-shot="right">Right ➡</button>
        </div>

        <div class="promo-box" id="promo-box" hidden>
          <div>
            <div class="promo-code" id="promo-code-text"></div>
            <small class="muted" id="promo-desc-text"></small>
          </div>
          <button type="button" class="primary" id="copy-promo-btn">Copy</button>
        </div>

        <button type="button" class="block" id="game-reset-btn" hidden>Play Again</button>
      </div>
    `;
    document.body.appendChild(dlg);

    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) dlg.close();
    });
    $('#game-close').addEventListener('click', () => dlg.close());

    $('#shot-controls').addEventListener('click', (e) => {
      const b = e.target.closest('[data-shot]');
      if (b && !shooting && shotsLeft > 0) takeShot(b.dataset.shot);
    });

    $('#copy-promo-btn').addEventListener('click', async () => {
      if (!wonPromo) return;
      try {
        await navigator.clipboard.writeText(wonPromo.code);
        toast(`Copied: ${wonPromo.code}`);
      } catch {
        toast(`Promo code: ${wonPromo.code}`);
      }
    });

    $('#game-reset-btn').addEventListener('click', resetGame);
  }

  function resetGame() {
    shotsLeft = 3;
    goals = 0;
    shooting = false;
    wonPromo = null;
    $('#game-shots').textContent = 'Shots: 3';
    $('#game-goals').textContent = 'Goals: 0';
    $('#game-msg').textContent = 'Choose a direction to shoot!';
    $('#game-msg').className = 'game-msg';
    $('#promo-box').hidden = true;
    $('#game-reset-btn').hidden = true;
    $$('#shot-controls button').forEach((b) => (b.disabled = false));
    resetPositions();
  }

  function resetPositions() {
    const ball = $('#game-ball');
    const keeper = $('#game-keeper');
    if (!ball || !keeper) return;
    ball.style.transition = 'none';
    keeper.style.transition = 'none';
    ball.style.left = '50%';
    ball.style.bottom = '18px';
    ball.style.transform = 'translateX(-50%) scale(1) rotate(0deg)';
    keeper.style.left = '50%';
    keeper.style.transform = 'translateX(-50%) rotate(0deg)';
    requestAnimationFrame(() => {
      ball.style.transition = '';
      keeper.style.transition = '';
    });
  }

  function takeShot(dir) {
    shooting = true;
    $$('#shot-controls button').forEach((b) => (b.disabled = true));
    shotsLeft -= 1;
    $('#game-shots').textContent = `Shots: ${shotsLeft}`;

    const dirs = ['left', 'center', 'right'];
    const keeperDir = dirs[Math.floor(Math.random() * dirs.length)];
    const xMap = { left: '28%', center: '50%', right: '72%' };

    const ball = $('#game-ball');
    const keeper = $('#game-keeper');
    const msg = $('#game-msg');

    keeper.style.left = xMap[keeperDir];
    keeper.style.transform = `translateX(-50%) rotate(${keeperDir === 'left' ? '-18deg' : keeperDir === 'right' ? '18deg' : '0deg'})`;

    ball.style.left = xMap[dir];
    ball.style.bottom = '132px';
    ball.style.transform = 'translateX(-50%) scale(0.86) rotate(360deg)';

    const isGoal = dir !== keeperDir;

    setTimeout(() => {
      if (isGoal) {
        goals += 1;
        $('#game-goals').textContent = `Goals: ${goals}`;
        msg.textContent = 'GOAL! You unlocked a promo code!';
        msg.className = 'game-msg goal';

        if (!wonPromo) {
          wonPromo = PROMOS[Math.min(goals - 1, PROMOS.length - 1)] || PROMOS[0];
          $('#promo-code-text').textContent = wonPromo.code;
          $('#promo-desc-text').textContent = wonPromo.desc;
          $('#promo-box').hidden = false;
        }
      } else {
        msg.textContent = 'Saved by the keeper! Try another angle.';
        msg.className = 'game-msg miss';
      }

      if (shotsLeft > 0) {
        setTimeout(() => {
          resetPositions();
          shooting = false;
          $$('#shot-controls button').forEach((b) => (b.disabled = false));
        }, 650);
      } else {
        shooting = false;
        $('#game-reset-btn').hidden = false;
        if (!wonPromo) {
          msg.textContent = 'Out of shots! Hit Play Again to try for a promo.';
        }
      }
    }, 400);
  }

  ensureGameUI();

  document.addEventListener('click', (e) => {
    if (e.target.closest('#goal-game-btn')) {
      resetGame();
      $('#game-modal')?.showModal();
    }
  });
})();
// ---------- AI Haggle & Smart Bundle ----------
(() => {
  let activeDeal = null; // { productId, priceUzs, expiresAt }
  let haggleHistory = [];
  let timerInterval = null;

  function toUzs(amountInCurrentCurr) {
    const val = Number(amountInCurrentCurr) || 0;
    const cfg = CURRENCIES[currency] || CURRENCIES.UZS;
    return Math.round(val / cfg.rateFromUzs);
  }

  function startDealTimer(el) {
    clearInterval(timerInterval);
    const tick = () => {
      if (!activeDeal || !el) return;
      const leftSec = Math.max(0, Math.floor((activeDeal.expiresAt - Date.now()) / 1000));
      const m = String(Math.floor(leftSec / 60)).padStart(2, '0');
      const s = String(leftSec % 60).padStart(2, '0');
      el.textContent = `⏱ ${m}:${s}`;
      if (leftSec <= 0) {
        clearInterval(timerInterval);
        activeDeal = null;
        el.textContent = 'Expired';
      }
    };
    tick();
    timerInterval = setInterval(tick, 1000);
  }

  function attachHaggleToModal(productId, basePriceUzs) {
    const info = $('#product-detail .info');
    if (!info || $('#ai-haggle-box', info)) return;

    haggleHistory = [];
    const box = document.createElement('div');
    box.id = 'ai-haggle-box';
    box.className = 'haggle-box';
    box.innerHTML = `
      <div class="haggle-head">
        <span>🤝 AI Haggle (Make an Offer)</span>
        <span class="haggle-timer" id="haggle-timer" hidden></span>
      </div>
      <div class="haggle-chat" id="haggle-chat">
        <div class="haggle-msg ai">Name your price or tell me why you deserve a deal on this item!</div>
      </div>
      <div class="haggle-row">
        <input type="number" id="haggle-offer-input" placeholder="Your offer (${currency})" min="1" step="any">
        <input type="text" id="haggle-msg-input" placeholder="e.g. Student here, can you do better?">
        <button type="button" class="primary" id="haggle-send-btn">Offer</button>
      </div>
      <button type="button" class="block" id="haggle-add-btn" hidden></button>
    `;
    info.appendChild(box);

    if (activeDeal && Number(activeDeal.productId) === Number(productId) && activeDeal.expiresAt > Date.now()) {
      const addBtn = $('#haggle-add-btn', box);
      const timerEl = $('#haggle-timer', box);
      addBtn.hidden = false;
      addBtn.textContent = `Add at agreed price: ${fmt(activeDeal.priceUzs)}`;
      timerEl.hidden = false;
      startDealTimer(timerEl);
    }

    const sendOffer = async () => {
      const offerRaw = Number($('#haggle-offer-input', box).value);
      const msgText = $('#haggle-msg-input', box).value.trim();
      const offerUzs = offerRaw > 0 ? toUzs(offerRaw) : Math.round(basePriceUzs * 0.9);
      const chat = $('#haggle-chat', box);
      const btn = $('#haggle-send-btn', box);

      const userLabel = `${msgText ? msgText + ' — ' : ''}${fmt(offerUzs)}`;
      chat.innerHTML += `<div class="haggle-msg user">${esc(userLabel)}</div>`;
      haggleHistory.push({ role: 'user', text: userLabel });
      $('#haggle-msg-input', box).value = '';

      btn.disabled = true;
      btn.textContent = '...';
      try {
        const res = await api('/ai/haggle', {
          method: 'POST',
          body: { productId, message: msgText, offeredPriceUzs: offerUzs, history: haggleHistory },
        });
        chat.innerHTML += `<div class="haggle-msg ai">${esc(res.reply)}</div>`;
        haggleHistory.push({ role: 'assistant', text: res.reply });
        chat.scrollTop = chat.scrollHeight;

        const agreed = Number(res.agreedPriceUzs) || basePriceUzs;
        if (res.accepted || agreed < basePriceUzs) {
          activeDeal = { productId, priceUzs: agreed, expiresAt: Date.now() + 10 * 60 * 1000 };
          const addBtn = $('#haggle-add-btn', box);
          const timerEl = $('#haggle-timer', box);
          addBtn.hidden = false;
          addBtn.textContent = `Add at agreed price: ${fmt(agreed)}`;
          timerEl.hidden = false;
          startDealTimer(timerEl);
        }
      } catch (err) {
        fail(err);
      } finally {
        btn.disabled = false;
        btn.textContent = 'Offer';
      }
    };

    $('#haggle-send-btn', box).addEventListener('click', sendOffer);
    $('#haggle-add-btn', box).addEventListener('click', async () => {
      if (!activeDeal || activeDeal.expiresAt <= Date.now()) return toast('Offer expired', true);
      const ok = await addToCart(productId, 1).catch(fail);
      if (ok) {
        toast(`Added at haggled price: ${fmt(activeDeal.priceUzs)}`);
        $('#product-modal').close();
      }
    });
  }

  const origOpenProduct = window.openProduct;
  if (typeof origOpenProduct === 'function') {
    window.openProduct = async function (id) {
      await origOpenProduct(id);
      const p = products.find((item) => Number(item.id) === Number(id));
      attachHaggleToModal(Number(id), p?.price || 100000);
    };
  }

  function ensureBundleUI() {
    if ($('#bundle-modal')) return;
    const cartBtn = $('#cart-btn');
    const target = cartBtn?.parentElement || $('header .actions') || $('header');
    if (target && !$('#ai-bundle-btn')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'ai-bundle-btn';
      btn.className = 'ghost bundle-btn';
      btn.innerHTML = '<span>🎁 AI Bundle</span>';
      if (cartBtn && cartBtn.parentElement === target) target.insertBefore(btn, cartBtn);
      else target.appendChild(btn);
    }

    const dlg = document.createElement('dialog');
    dlg.id = 'bundle-modal';
    dlg.className = 'bundle-modal';
    dlg.innerHTML = `
      <button type="button" class="close" id="bundle-close" aria-label="Close">✕</button>
      <div class="bundle-box">
        <h3>🎁 AI Smart Bundle Builder</h3>
        <p class="muted">Describe the occasion and your budget — AI picks matching items from the store.</p>
        <input type="text" id="bundle-prompt" placeholder="e.g. Gift for a tech student or everyday setup">
        <input type="number" id="bundle-budget" placeholder="Budget in ${currency} (e.g. 500000)" min="1" step="any">
        <button type="button" class="primary" id="bundle-generate-btn">Build Smart Bundle</button>
        <div id="bundle-result" hidden>
          <h4 id="bundle-title"></h4>
          <p class="muted" id="bundle-explain"></p>
          <div class="bundle-list" id="bundle-items"></div>
          <button type="button" class="primary block" id="bundle-add-all" style="margin-top:10px">Add Bundle to Cart</button>
        </div>
      </div>
    `;
    document.body.appendChild(dlg);

    let suggestedIds = [];
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    $('#bundle-close').addEventListener('click', () => dlg.close());

    $('#bundle-generate-btn').addEventListener('click', async () => {
      const prompt = $('#bundle-prompt').value.trim() || 'Best value combo';
      const budgetRaw = Number($('#bundle-budget').value);
      const budgetUzs = budgetRaw > 0 ? toUzs(budgetRaw) : 1000000;
      const btn = $('#bundle-generate-btn');
      btn.disabled = true;
      btn.textContent = 'Thinking...';
      try {
        const res = await api('/ai/bundle', { method: 'POST', body: { prompt, budgetUzs } });
        suggestedIds = res.productIds || [];
        const matched = products.filter((p) => suggestedIds.includes(Number(p.id)));
        $('#bundle-title').textContent = res.title || 'Smart Bundle';
        $('#bundle-explain').textContent = res.explanation || '';
        $('#bundle-items').innerHTML = matched.length
          ? matched.map((p) => `<div class="bundle-item"><span>${esc(p.name)}</span><strong>${fmt(p.price)}</strong></div>`).join('')
          : `<div class="muted">Bundle IDs: ${suggestedIds.join(', ') || 'No matching items'}</div>`;
        $('#bundle-result').hidden = false;
      } catch (err) {
        fail(err);
      } finally {
        btn.disabled = false;
        btn.textContent = 'Build Smart Bundle';
      }
    });

    $('#bundle-add-all').addEventListener('click', async () => {
      if (!suggestedIds.length) return;
      for (const pid of suggestedIds) {
        const ok = await addToCart(Number(pid), 1).catch(fail);
        if (!ok) return;
      }
      dlg.close();
      toast('Bundle added to cart!');
    });
  }

  ensureBundleUI();
  document.addEventListener('click', (e) => {
    if (e.target.closest('#ai-bundle-btn')) $('#bundle-modal')?.showModal();
  });
})();
