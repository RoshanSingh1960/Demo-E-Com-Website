const express = require('express');
const fs = require('fs');
const path = require('path');
const bodyParser = require('body-parser');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const { nanoid } = require('nanoid');

const JWT_SECRET = process.env.JWT_SECRET || 'change_this_secret';
const DATA_DIR = path.join(__dirname, '.data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR);

const USERS_FILE = path.join(DATA_DIR, 'users.json');
const ITEMS_FILE = path.join(DATA_DIR, 'items.json');

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file)); } catch(e){ return fallback; }
}
function writeJSON(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}
if (!fs.existsSync(USERS_FILE)) writeJSON(USERS_FILE, []);
if (!fs.existsSync(ITEMS_FILE)) {
  writeJSON(ITEMS_FILE, [
    { id: 'p1', title: 'Shirt', price: 900, category: 'Clothing', image: '/assets/shirt.jpg', description: 'Comfortable cotton shirt' },
    { id: 'p2', title: 'Coffee Mug', price: 500, category: 'Home', image: '/assets/mug.jpg', description: 'Ceramic mug' },
    { id: 'p3', title: 'Keyboard', price: 2500, category: 'Electronics', image: '/assets/keyboard.jpg', description: 'RGB Keyboard' }
  ]);
}


const app = express();
app.use(cors());
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, 'frontend')));

// Auth helpers
function generateToken(user) {
  return jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: '7d' });
}
function authMiddleware(req, res, next) {
  const header = req.headers.authorization;
  if (!header) return res.status(401).json({ error: 'Missing auth header' });
  const parts = header.split(' ');
  if (parts.length !== 2) return res.status(401).json({ error: 'Invalid auth header' });
  const token = parts[1];
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const users = readJSON(USERS_FILE, []);
    const user = users.find(u => u.id === payload.id);
    if (!user) return res.status(401).json({ error: 'User not found' });
    req.user = user;
    next();
  } catch(err) {
    return res.status(401).json({ error: 'Invalid token' });
  }
}

// Routes
app.post('/auth/signup', async (req, res) => {
  const { name, email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });
  const users = readJSON(USERS_FILE, []);
  if (users.find(u => u.email === email)) return res.status(400).json({ error: 'Email exists' });
  const hash = await bcrypt.hash(password, 10);
  const user = { id: nanoid(8), name: name || '', email, passwordHash: hash, cart: [] };
  users.push(user);
  writeJSON(USERS_FILE, users);
  const token = generateToken(user);
  res.json({ token, user: { id: user.id, email: user.email, name: user.name } });
});

app.post('/auth/login', async (req, res) => {
  const { email, password } = req.body;
  const users = readJSON(USERS_FILE, []);
  const user = users.find(u => u.email === email);
  if (!user) return res.status(400).json({ error: 'Invalid credentials' });
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) return res.status(400).json({ error: 'Invalid credentials' });
  const token = generateToken(user);
  res.json({ token, user: { id: user.id, email: user.email, name: user.name }, cart: user.cart || [] });
});

// Items CRUD
app.get('/items', (req, res) => {
  const items = readJSON(ITEMS_FILE, []);
  let results = items;
  const { category, minPrice, maxPrice, q } = req.query;
  if (category) results = results.filter(i => i.category && i.category.toLowerCase() === category.toLowerCase());
  if (minPrice) results = results.filter(i => i.price >= parseFloat(minPrice));
  if (maxPrice) results = results.filter(i => i.price <= parseFloat(maxPrice));
  if (q) results = results.filter(i => (i.title + ' ' + (i.description||'')).toLowerCase().includes(q.toLowerCase()));
  res.json(results);
});

app.get('/items/:id', (req, res) => {
  const items = readJSON(ITEMS_FILE, []);
  const item = items.find(i => i.id === req.params.id);
  if (!item) return res.status(404).json({ error: 'Not found' });
  res.json(item);
});

app.post('/items', authMiddleware, (req, res) => {
  const items = readJSON(ITEMS_FILE, []);
  const id = nanoid(8);
  const item = { id, ...req.body };
  items.push(item);
  writeJSON(ITEMS_FILE, items);
  res.json(item);
});

app.put('/items/:id', authMiddleware, (req, res) => {
  const items = readJSON(ITEMS_FILE, []);
  const idx = items.findIndex(i => i.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Not found' });
  items[idx] = { ...items[idx], ...req.body };
  writeJSON(ITEMS_FILE, items);
  res.json(items[idx]);
});

app.delete('/items/:id', authMiddleware, (req, res) => {
  let items = readJSON(ITEMS_FILE, []);
  items = items.filter(i => i.id !== req.params.id);
  writeJSON(ITEMS_FILE, items);
  res.json({ ok: true });
});

// Cart endpoints (user-specific)
app.get('/cart', authMiddleware, (req, res) => {
  const users = readJSON(USERS_FILE, []);
  const user = users.find(u => u.id === req.user.id);
  res.json(user.cart || []);
});

app.post('/cart', authMiddleware, (req, res) => {
  const { itemId, qty } = req.body;
  if (!itemId) return res.status(400).json({ error: 'itemId required' });
  const users = readJSON(USERS_FILE, []);
  const userIdx = users.findIndex(u => u.id === req.user.id);
  if (userIdx === -1) return res.status(404).json({ error: 'User not found' });
  const cart = users[userIdx].cart || [];
  const found = cart.find(c => c.itemId === itemId);
  if (found) found.qty = (found.qty || 0) + (qty || 1);
  else cart.push({ itemId, qty: qty || 1 });
  users[userIdx].cart = cart;
  writeJSON(USERS_FILE, users);
  res.json(cart);
});

app.delete('/cart/:itemId', authMiddleware, (req, res) => {
  const users = readJSON(USERS_FILE, []);
  const userIdx = users.findIndex(u => u.id === req.user.id);
  const cart = users[userIdx].cart || [];
  users[userIdx].cart = cart.filter(c => c.itemId !== req.params.itemId);
  writeJSON(USERS_FILE, users);
  res.json(users[userIdx].cart);
});

// Merge client cart into server cart (after login)
app.post('/cart/merge', authMiddleware, (req, res) => {
  const clientCart = req.body.cart || [];
  const users = readJSON(USERS_FILE, []);
  const userIdx = users.findIndex(u => u.id === req.user.id);
  const serverCart = users[userIdx].cart || [];
  // merge by itemId
  const map = {};
  serverCart.forEach(c => map[c.itemId] = (map[c.itemId] || 0) + c.qty);
  clientCart.forEach(c => map[c.itemId] = (map[c.itemId] || 0) + c.qty);
  const merged = Object.keys(map).map(k => ({ itemId: k, qty: map[k] }));
  users[userIdx].cart = merged;
  writeJSON(USERS_FILE, users);
  res.json(merged);
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log('Server running on port', PORT));
