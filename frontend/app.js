const API = location.origin; // assumes backend serves frontend
// simple client SPA
const state = { token: localStorage.getItem('token'), user: null, cart: JSON.parse(localStorage.getItem('cart')||'[]') };

function $(sel) { return document.querySelector(sel); }
function render(templateId) {
  const tpl = document.getElementById(templateId);
  const clone = tpl.content.cloneNode(true);
  const app = document.getElementById('app');
  app.innerHTML = '';
  app.appendChild(clone);
}

async function api(path, opts={}) {
  opts.headers = opts.headers||{};
  if (state.token) opts.headers['Authorization'] = 'Bearer ' + state.token;
  if (opts.body && typeof opts.body === 'object') {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(opts.body);
  }
  const res = await fetch(API + path, opts);
  return res.json().then(j => {
    if (!res.ok) throw j;
    return j;
  });
}

async function loadHome() {
  render('home-tpl');
  document.getElementById('year').textContent = new Date().getFullYear();
  document.getElementById('shop-now').addEventListener('click', () => loadList());
}

async function loadList() {
  render('list-tpl');
  const itemsEl = document.getElementById('items');
  const catSel = document.getElementById('category');
  const search = document.getElementById('search');
  const minP = document.getElementById('minPrice');
  const maxP = document.getElementById('maxPrice');
  document.getElementById('applyFilters').addEventListener('click', fetchAndShow);
  async function fetchAndShow(){
    const q = search.value;
    const cat = catSel.value;
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (cat) params.set('category', cat);
    if (minP.value) params.set('minPrice', minP.value);
    if (maxP.value) params.set('maxPrice', maxP.value);
    const items = await api('/items?'+params.toString());
    // populate category list
    const cats = Array.from(new Set(items.map(i=>i.category))).filter(Boolean);
    catSel.innerHTML = '<option value="">All categories</option>'+cats.map(c=>`<option>${c}</option>`).join('');
    itemsEl.innerHTML = items.map(i=>`
      <div class="card">
        <img src="${i.image || '/assets/logo.png'}" alt="">
        <h3>${i.title}</h3>
        <div class="small">${i.category || ''}</div>
        <div class="price">₹${i.price.toFixed(2)}</div>
        <div style="display:flex;gap:8px;margin-top:8px">
          <button class="btn add" data-id="${i.id}">Add</button>
          <button class="btn view" data-id="${i.id}">View</button>
        </div>
      </div>
    `).join('');
    // attach handlers
    itemsEl.querySelectorAll('.add').forEach(b=>{
      b.addEventListener('click', async e=>{
        const id = b.dataset.id;
        await addToCart(id,1);
      });
    });
  }
  fetchAndShow();
}

async function loadCart() {
  render('cart-tpl');
  const cartItemsEl = document.getElementById('cart-items');
  async function refresh(){
    // show combined view of cart server cart if logged in, else local cart
    let cart = state.cart || [];
    // if logged in, get server cart too
    if (state.token) {
      try {
        const serverCart = await api('/cart');
        cart = serverCart;
      } catch(e) { console.warn(e); }
    }
    // fetch item details
    const ids = cart.map(c=>c.itemId);
    const all = await api('/items');
    const items = all.filter(i=>ids.includes(i.id));
    cartItemsEl.innerHTML = cart.map(c=>{
      const it = items.find(i=>i.id===c.itemId);
      return `<div class="cart-item">
        <div style="flex:1"><strong>${it?it.title:'Item'}</strong><div class="small">${it?it.category:''}</div></div>
        <div style="width:120px;text-align:right">Qty: ${c.qty}</div>
        <div style="width:120px;text-align:right">$${(it?it.price:0 * c.qty).toFixed(2)}</div>
        <div><button class="btn remove" data-id="${c.itemId}">Remove</button></div>
      </div>`;
    }).join('') || '<div class="small">Cart is empty</div>';
    document.getElementById('cart-total').textContent = (cart.reduce((s,c)=>{
      const it = items.find(i=>i.id===c.itemId);
      return s + (it?it.price:0)*c.qty;
    },0)).toFixed(2);
    cartItemsEl.querySelectorAll('.remove').forEach(b=>{
      b.addEventListener('click', async e=>{
        const id = b.dataset.id;
        await removeFromCart(id);
        refresh();
        updateCartCount();
      });
    });
  }
  refresh();
}

async function loadAuth() {
  render('auth-tpl');
  let signup = false;
  const title = document.getElementById('auth-title');
  const toggle = document.getElementById('toggle-auth');
  const form = document.getElementById('auth-form');
  toggle.addEventListener('click', ()=> {
    signup = !signup;
    title.textContent = signup ? 'Signup' : 'Login';
    document.getElementById('name').style.display = signup ? 'block' : 'none';
  });
  form.addEventListener('submit', async (e)=>{
    e.preventDefault();
    const name = document.getElementById('name').value;
    const email = document.getElementById('email').value;
    const password = document.getElementById('password').value;
    try {
      if (signup) {
        const res = await api('/auth/signup', { method: 'POST', body: { name, email, password }});
        state.token = res.token;
        state.user = res.user;
        localStorage.setItem('token', res.token);
        // merge local cart to server
        const local = JSON.parse(localStorage.getItem('cart')||'[]');
        if (local.length) {
          await api('/cart/merge', { method: 'POST', body: { cart: local }});
          localStorage.removeItem('cart');
        }
      } else {
        const res = await api('/auth/login', { method: 'POST', body: { email, password }});
        state.token = res.token;
        state.user = res.user;
        localStorage.setItem('token', res.token);
        // merge local cart
        const local = JSON.parse(localStorage.getItem('cart')||'[]');
        if (local.length) {
          await api('/cart/merge', { method: 'POST', body: { cart: local }});
          localStorage.removeItem('cart');
        }
      }
      updateAuthArea();
      loadList();
    } catch(err) {
      alert(err.error || 'Auth failed');
    }
  });
}

async function addToCart(itemId, qty=1) {
  if (state.token) {
    await api('/cart', { method: 'POST', body: { itemId, qty }});
  } else {
    // local cart
    const cart = JSON.parse(localStorage.getItem('cart')||'[]');
    const found = cart.find(c=>c.itemId===itemId);
    if (found) found.qty += qty; else cart.push({ itemId, qty });
    localStorage.setItem('cart', JSON.stringify(cart));
    state.cart = cart;
  }
  updateCartCount();
  alert('Added to cart');
}

async function removeFromCart(itemId) {
  if (state.token) {
    await api('/cart/'+itemId, { method: 'DELETE' });
  } else {
    const cart = JSON.parse(localStorage.getItem('cart')||'[]').filter(c=>c.itemId!==itemId);
    localStorage.setItem('cart', JSON.stringify(cart));
    state.cart = cart;
  }
}

function updateAuthArea() {
  const authArea = document.getElementById('auth-area');
  if (!authArea) return;
  authArea.innerHTML = '';
  if (state.token) {
    const name = state.user ? state.user.name || state.user.email : 'Me';
    const div = document.createElement('div');
    div.innerHTML = `<span class="small">${name}</span> <button id="logout" class="btn">Logout</button>`;
    authArea.appendChild(div);
    document.getElementById('logout').addEventListener('click', ()=> {
      state.token = null;
      state.user = null;
      localStorage.removeItem('token');
      updateAuthArea();
      loadHome();
    });
  } else {
    const btn = document.createElement('button');
    btn.textContent = 'Login';
    btn.className = 'btn-primary';
    btn.addEventListener('click', ()=> loadAuth());
    authArea.appendChild(btn);
  }
}

function updateCartCount() {
  const el = document.getElementById('cart-count');
  let count = 0;
  if (state.token) {
    // attempt to fetch server cart
    api('/cart').then(c=>{
      const s = c.reduce((a,b)=>a+b.qty,0);
      el.textContent = s;
    }).catch(()=> el.textContent = '0');
  } else {
    const cart = JSON.parse(localStorage.getItem('cart')||'[]');
    el.textContent = cart.reduce((a,b)=>a+b.qty,0);
  }
}

document.getElementById('logo').addEventListener('click', loadHome);
document.getElementById('btn-home').addEventListener('click', loadHome);
document.getElementById('btn-list').addEventListener('click', loadList);
document.getElementById('btn-cart').addEventListener('click', loadCart);

window.addEventListener('load', async ()=>{
  // if token exists, try to load user 
  const token = localStorage.getItem('token');
  if (token) {
    state.token = token;
    // attempt to refresh user by calling /cart . token validity checked by server
    try {
      const cart = await api('/cart');
      state.cart = cart;
      // attempt to get user info from login token 
    } catch(e) {
      localStorage.removeItem('token');
      state.token = null;
    }
  }
  updateAuthArea();
  loadHome();
  updateCartCount();
});
