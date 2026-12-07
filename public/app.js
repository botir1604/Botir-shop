const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const CURRENCIES = {
  UZS: { label: 'UZS', rateFromUzs: 1, decimals: 0, prefix: '', suffix: ' UZS', locale: 'en-US' },
  INR: { label: '₹ INR', rateFromUzs: 1 / 129.5, decimals: 0, prefix: '₹', suffix: '', locale: 'en-IN' },
  USD: { label: '$ USD', rateFromUzs: 1 / 12060, decimals: 2, prefix: '$', suffix: '', locale: 'en-US' },
};

let currency = CURRENCIES[localStorage.getItem('currency')] ? localStorage.getItem('currency') : 'UZS';

const fmt = (n) => {
  const num = Number(n) || 0;
  const cfg = CURRENCIES[currency] || CURRENCIES.UZS;
  const val = num * cfg.rateFromUzs;
  const formatted = cfg.decimals > 0
    ? val.toLocaleString(cfg.locale, { minimumFractionDigits: cfg.decimals, maximumFractionDigits: cfg.decimals }).replace(/,/g, ' ')
    : Math.round(val).toLocaleString(cfg.locale).replace(/,/g, ' ');
  return `${cfg.prefix}${formatted}${cfg.suffix}`;
};

const toUzs = (amount) => {
  const val = Number(amount) || 0;
  const cfg = CURRENCIES[currency] || CURRENCIES.UZS;
  return Math.round(val / cfg.rateFromUzs);
};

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
let onProductOpened = null;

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
  if (!t) return;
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
  const nameEl = $('#user-name');
  if (nameEl) nameEl.textContent = u?.name ?? '';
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
  return `
  <article class="card" data-open="${p.id}">
    <div class="card-img">
      ${p.discount > 0 ? `<span class="badge">−${p.discount}%</span>` : ''}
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
  const params = new URLSearchParams({
    q: $('#search').value.trim(),
    category,
    sort: $('#sort').value,
  });
  products = await api('/products?' + params);
  $('#result-count').textContent = `${products.length} ${products.length === 1 ? 'product' : 'products'}`;
  grid.innerHTML = products.length ? products.map(cardHtml).join('') : `
    <div class="empty" style="grid-column:1/-1">${icon('search')}
      <p>Nothing found. Try searching with another keyword.</p>
      <button data-reset>Clear filters</button></div>`;
}

// ---------- Product Modal ----------
async function openProduct(id) {
  const p = await api(`/products/${id}`);
  const imgs = p.images?.length ? p.images : [p.image_url].filter(Boolean);
  const old = oldPrice(p);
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
          <button class="primary" id="modal-add" ${p.stock ? '' : 'disabled'}>${icon('cart')}Add to Cart</button>
        </div>
      </div>
    </div>`;
  const root = $('#product-detail');
  root.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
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
  onProductOpened?.(p);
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

// ---------- Currency Switcher ----------
function ensureCurrencySwitcher() {
  if ($('#currency-switch')) return;
  const target = $('[data-view="cart"]')?.parentElement || $('header .actions');
  if (!target) return;

  const wrap = document.createElement('div');
  wrap.id = 'currency-switch';
  wrap.className = 'currency-switch';
  wrap.innerHTML = Object.entries(CURRENCIES)
    .map(([code, cfg]) => `<button type="button" class="curr-btn ${code === currency ? 'active' : ''}" data-curr="${code}">${esc(cfg.label)}</button>`)
    .join('');
  target.prepend(wrap);

  wrap.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-curr]');
    if (!btn || btn.dataset.curr === currency) return;
    currency = btn.dataset.curr;
    localStorage.setItem('currency', currency);
    $$('.curr-btn', wrap).forEach((b) => b.classList.toggle('active', b.dataset.curr === currency));

    const offerInput = $('#haggle-offer-input');
    if (offerInput) offerInput.placeholder = `Your offer (${currency})`;
    const budgetInput = $('#bundle-budget');
    if (budgetInput) budgetInput.placeholder = `Budget in ${currency}`;

    if (!$('#view-shop')?.hidden) {
      if (products.length) $('#products').innerHTML = products.map(cardHtml).join('');
      else loadProducts().catch(fail);
    }
    if (!$('#view-cart')?.hidden && token) renderCart(false);
    if (!$('#view-orders')?.hidden && token) loadOrders();
    toast(`Currency: ${currency}`);
  });
}

// ---------- Events ----------
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-view], [data-add], [data-open], [data-cat], [data-qty], [data-reset], [data-close], [data-tab]');
  if (!t) return;
  const d = t.dataset;
  if (d.view) { e.preventDefault(); show(d.view); }
  else if (d.add) { e.stopPropagation(); addToCart(Number(d.add)).catch(fail); }
  else if (d.open) openProduct(Number(d.open)).catch(fail);
  else if (d.cat !== undefined) {
    category = d.cat;
    $$('.chip').forEach((c) => c.classList.toggle('active', c === t));
    loadProducts().catch(fail);
  }
  else if (d.qty) setQty(Number(d.qty), Number(d.to)).catch(fail);
  else if (d.reset !== undefined) {
    $('#search').value = '';
    category = '';
    $('#sort').value = '';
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

// ---------- OptiCart AI Haggle & Smart Bundle ----------
(() => {
  let activeDeal = null;
  let haggleHistory = [];
  let timerInterval = null;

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

  function attachHaggleToModal(product) {
    const info = $('#product-detail .info');
    if (!info || $('#ai-haggle-box', info)) return;

    const productId = Number(product.id);
    const basePriceUzs = Number(product.price) || 0;
    haggleHistory = [];

    const box = document.createElement('div');
    box.id = 'ai-haggle-box';
    box.className = 'haggle-box';
    box.innerHTML = `
      <div class="haggle-head">
        <span>🤝 OptiCart AI Haggle</span>
        <span class="haggle-timer" id="haggle-timer" hidden></span>
      </div>
      <div class="haggle-chat" id="haggle-chat">
        <div class="haggle-msg ai">Name your price or tell me why you deserve a deal on ${esc(product.name)}!</div>
      </div>
      <div class="haggle-row">
        <input type="number" id="haggle-offer-input" placeholder="Your offer (${currency})" min="1" step="any">
        <input type="text" id="haggle-msg-input" placeholder="e.g. Student here, can you do better?">
        <button type="button" class="primary" id="haggle-send-btn">Offer</button>
      </div>
      <button type="button" class="block" id="haggle-add-btn" hidden></button>
    `;
    info.appendChild(box);

    if (activeDeal && Number(activeDeal.productId) === productId && activeDeal.expiresAt > Date.now()) {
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

  onProductOpened = (p) => attachHaggleToModal(p);

  function ensureBundleUI() {
    if ($('#bundle-modal')) return;

    const cartBtn = $('[data-view="cart"]');
    const headerTarget = cartBtn?.parentElement || $('header .actions') || $('header');
    if (headerTarget && !$('#ai-bundle-btn')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'ai-bundle-btn';
      btn.className = 'ghost bundle-btn';
      btn.innerHTML = '<span>✨ AI Bundle</span>';
      if (cartBtn && cartBtn.parentElement === headerTarget) {
        headerTarget.insertBefore(btn, cartBtn);
      } else {
        headerTarget.appendChild(btn);
      }
    }

    const dlg = document.createElement('dialog');
    dlg.id = 'bundle-modal';
    dlg.className = 'bundle-modal';
    dlg.innerHTML = `
      <button type="button" class="close" id="bundle-close" aria-label="Close">✕</button>
      <div class="bundle-box">
        <div>
          <h3>✨ OptiCart AI Smart Bundle Builder</h3>
          <p class="muted" style="margin:4px 0 0">Describe the occasion and your budget — AI picks matching items from the store.</p>
        </div>
        <form id="bundle-form" style="display:grid;gap:10px">
          <input type="text" id="bundle-prompt" placeholder="e.g. birthday gift, study setup, travel kit" required>
          <input type="number" id="bundle-budget" placeholder="Budget in ${currency}" min="1" step="any" required>
          <button type="submit" class="primary" id="bundle-submit">Build Smart Bundle</button>
        </form>
        <div id="bundle-result" hidden></div>
      </div>
    `;
    document.body.appendChild(dlg);

    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) dlg.close();
    });
    $('#bundle-close').addEventListener('click', () => dlg.close());

    $('#bundle-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const prompt = $('#bundle-prompt', dlg).value.trim();
      const budgetRaw = Number($('#bundle-budget', dlg).value);
      const submitBtn = $('#bundle-submit', dlg);
      const resultBox = $('#bundle-result', dlg);
      if (!prompt || !(budgetRaw > 0)) return;

      submitBtn.disabled = true;
      submitBtn.textContent = 'Building...';
      try {
        const res = await api('/ai/bundle', {
          method: 'POST',
          body: { prompt, budgetUzs: toUzs(budgetRaw) },
        });
        const items = (res.productIds || [])
          .map((id) => products.find((p) => Number(p.id) === Number(id)))
          .filter(Boolean);

        resultBox.hidden = false;
        resultBox.innerHTML = `
          <div style="display:grid;gap:10px">
            <div>
              <strong>${esc(res.title)}</strong>
              <p class="muted" style="margin:4px 0 0">${esc(res.explanation)}</p>
            </div>
            <div class="bundle-list">
              ${items.length ? items.map((item) => `
                <div class="bundle-item">
                  <span>${esc(item.name)}</span>
                  <strong>${fmt(item.price)}</strong>
                </div>`).join('') : '<p class="muted">No matching items found in current list.</p>'}
            </div>
            ${items.length ? `<button type="button" class="primary block" id="bundle-add-all">Add Bundle (${items.length} items)</button>` : ''}
          </div>
        `;

        $('#bundle-add-all', resultBox)?.addEventListener('click', async () => {
          for (const item of items) {
            const ok = await addToCart(item.id, 1).catch(fail);
            if (!ok) return;
          }
          toast('Bundle added to cart!');
          dlg.close();
        });
      } catch (err) {
        fail(err);
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Build Smart Bundle';
      }
    });
  }

  ensureBundleUI();

  document.addEventListener('click', (e) => {
    if (e.target.closest('#ai-bundle-btn')) {
      const budgetInput = $('#bundle-budget');
      if (budgetInput) budgetInput.placeholder = `Budget in ${currency}`;
      $('#bundle-modal')?.showModal();
    }
  });
})();

// ---------- OptiCart AI Chatbot Widget ----------
(() => {
  const chatHistory = [];
  const fab = document.createElement('button');
  fab.type = 'button';
  fab.id = 'ai-chat-fab';
  fab.className = 'chat-fab';
  fab.textContent = '💬 OptiCart AI';

  const panel = document.createElement('div');
  panel.id = 'ai-chat-panel';
  panel.className = 'chat-panel';
  panel.hidden = true;
  panel.innerHTML = `
    <div class="chat-header">
      <span>💬 OptiCart Assistant</span>
      <button type="button" class="ghost" id="ai-chat-close" aria-label="Close">✕</button>
    </div>
    <div class="chat-body" id="ai-chat-body">
      <div class="chat-bubble bot">Hi! Ask me about OptiCart products, prices, bundles, or deals.</div>
    </div>
    <form class="chat-form" id="ai-chat-form">
      <input type="text" id="ai-chat-input" placeholder="Ask a question..." required autocomplete="off">
      <button type="submit" class="primary" id="ai-chat-send">➤</button>
    </form>
  `;

  document.body.append(fab, panel);

  fab.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    if (!panel.hidden) $('#ai-chat-input', panel)?.focus();
  });

  $('#ai-chat-close', panel).addEventListener('click', () => {
    panel.hidden = true;
  });

  $('#ai-chat-form', panel).addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('#ai-chat-input', panel);
    const body = $('#ai-chat-body', panel);
    const sendBtn = $('#ai-chat-send', panel);
    const text = input.value.trim();
    if (!text) return;

    input.value = '';
    body.innerHTML += `<div class="chat-bubble me">${esc(text)}</div>`;
    chatHistory.push({ role: 'user', text });
    body.scrollTop = body.scrollHeight;

    sendBtn.disabled = true;
    try {
      const res = await api('/ai/chat', {
        method: 'POST',
        body: { message: text, history: chatHistory },
      });
      const reply = res.reply || 'How can I help you?';
      body.innerHTML += `<div class="chat-bubble bot">${esc(reply)}</div>`;
      chatHistory.push({ role: 'assistant', text: reply });
      body.scrollTop = body.scrollHeight;
    } catch (err) {
      fail(err);
    } finally {
      sendBtn.disabled = false;
    }
  });
})();

ensureCurrencySwitcher();
setSession(token, user);
loadCategories().catch(fail);
loadHero().catch(() => {});
show('shop');
