// Thin wrapper around localStorage. Never throws (private mode / quota errors are handled).

const KEY = 'warrantywise.products.v1';
const THEME_KEY = 'warrantywise.theme';
const SETTINGS_KEY = 'warrantywise.settings';
const NOTIFY_KEY = 'warrantywise.lastNotified';

export function loadProducts() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const data = JSON.parse(raw);
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

export function saveProducts(products) {
  try {
    localStorage.setItem(KEY, JSON.stringify(products));
    return true;
  } catch {
    return false;
  }
}

export function getTheme() {
  try {
    return localStorage.getItem(THEME_KEY) || 'light';
  } catch {
    return 'light';
  }
}

export function setTheme(theme) {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    /* ignore */
  }
}

export function getLastNotified() {
  try {
    return localStorage.getItem(NOTIFY_KEY) || '';
  } catch {
    return '';
  }
}

export function setLastNotified(day) {
  try {
    localStorage.setItem(NOTIFY_KEY, day);
  } catch {
    /* ignore */
  }
}

export function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}
