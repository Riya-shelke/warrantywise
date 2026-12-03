// Accounts and database (Supabase REST API) and email (EmailJS REST API).
import { CONFIG } from './config.js';

const SESSION_KEY = 'warrantywise.session';
const base = () => CONFIG.supabaseUrl.replace(/\/+$/, '');

export const isConfigured = () => Boolean(CONFIG.supabaseUrl && CONFIG.supabaseKey);
export const emailConfigured = () => Boolean(CONFIG.emailServiceId && CONFIG.emailTemplateId && CONFIG.emailPublicKey);

let session = null;
try { session = JSON.parse(localStorage.getItem(SESSION_KEY)); } catch { /* ignore */ }

function setSession(s) {
  session = s;
  try {
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(SESSION_KEY);
  } catch { /* ignore */ }
}

export const currentUser = () => session?.user || null;

async function request(path, { method = 'GET', body, token, headers = {} } = {}) {
  const res = await fetch(base() + path, {
    method,
    headers: {
      apikey: CONFIG.supabaseKey,
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(data?.msg || data?.error_description || data?.message || `Request failed (${res.status})`);
  return data;
}

function saveAuth(data) {
  setSession({
    token: data.access_token,
    refresh: data.refresh_token,
    expiresAt: Date.now() + data.expires_in * 1000,
    user: { id: data.user.id, email: data.user.email, name: data.user.user_metadata?.name || data.user.email },
  });
}

export async function signUp(name, email, password) {
  const data = await request('/auth/v1/signup', { method: 'POST', body: { email, password, data: { name } } });
  if (!data.access_token) throw new Error('Account created. Confirm it from your email, then log in.');
  saveAuth(data);
}

export async function logIn(email, password) {
  saveAuth(await request('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } }));
}

export function logOut() {
  setSession(null);
}

async function freshToken() {
  if (!session) throw new Error('Please log in again.');
  if (Date.now() > session.expiresAt - 60000) {
    saveAuth(await request('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: session.refresh } }));
  }
  return session.token;
}

// One database row per product. Main fields are real columns; the full record is kept in "data".
export function toRow(p) {
  return {
    id: p.id,
    name: p.name,
    brand: p.brand || '',
    category: p.category || 'Other',
    purchase_date: p.purchaseDate || null,
    price: Number(p.price) || 0,
    warranty_months: Number(p.warrantyMonths) || 0,
    data: p,
  };
}

// Row level security in the database makes sure only the logged in user's rows are returned.
export async function fetchProducts() {
  const rows = await request('/rest/v1/products?select=data&order=created_at', { token: await freshToken() });
  return rows.map((r) => r.data);
}

export async function pushProducts(products, removedIds) {
  const token = await freshToken();
  if (products.length) {
    await request('/rest/v1/products?on_conflict=user_id,id', {
      method: 'POST',
      token,
      body: products.map(toRow),
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    });
  }
  for (const id of removedIds) {
    await request(`/rest/v1/products?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE', token });
  }
}

export async function sendEmail(params) {
  const res = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      service_id: CONFIG.emailServiceId,
      template_id: CONFIG.emailTemplateId,
      user_id: CONFIG.emailPublicKey,
      template_params: params,
    }),
  });
  if (!res.ok) throw new Error(await res.text());
}
