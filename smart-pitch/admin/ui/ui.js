// Small DOM toolkit. Text always goes in as text nodes, so stored data can never become markup.
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'width%') el.style.width = `${value}%`;
    else if (['value', 'checked', 'disabled', 'required', 'hidden', 'selected', 'open'].includes(key)) el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat(Infinity).filter((c) => c != null && c !== false));
  return el;
}
export function s(tag, attrs = {}, ...children) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...children);
  return el;
}
const ICONS = {
  overview: 'M4 20V10M10 20V4M16 20v-7M21 20H3', recipients: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM2 21a7 7 0 0 1 14 0M17 4a4 4 0 0 1 0 7M19 14a7 7 0 0 1 3 6',
  links: 'M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1', followup: 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z',
  catalog: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z', privacy: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.500-1-8-4-8-9V6l8-3Z', up: 'M6 15l6-6 6 6', down: 'M6 9l6 6 6-6',
};
export const icon = (name) => s('svg', { class: 'icon', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, s('path', { d: ICONS[name] }));

export async function api(path, method = 'GET', body) {
  let response;
  try {
    response = await fetch(`/api/${path}`, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body && JSON.stringify(body) });
  } catch { throw new Error('אין חיבור לשרת. נסו שוב.'); }
  if (response.status === 401) { location.replace('/login.html'); return new Promise(() => {}); }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

let toastTimer;
export function toast(message) {
  const el = document.getElementById('toast');
  el.textContent = message; el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
}
export async function copy(value) {
  try { await navigator.clipboard.writeText(value); toast('הקישור הועתק'); } catch { prompt('העתיקו את הקישור:', value); }
}

export const field = (label, control, hint) => h('label', { class: 'field' }, h('span', {}, label), control, hint && h('small', {}, hint));
export const input = (name, value = '', props = {}) => h('input', { name, value: value ?? '', ...props });
export const area = (name, value = '', props = {}) => h('textarea', { name, value: value ?? '', ...props });
export const select = (name, options, value, props = {}) => h('select', { name, ...props }, Object.entries(options).map(([v, label]) => h('option', { value: v, selected: v === (value ?? '') }, label)));

/** Opens a form dialog. `save(FormData)` may throw to show its message and keep the dialog open. */
export function openForm({ title, body, submit = 'שמירה', danger = false, save }) {
  const dialog = document.getElementById('dialog');
  const error = h('p', { class: 'error', role: 'alert' });
  const button = h('button', { class: `btn ${danger ? 'danger' : 'primary'}`, type: 'submit' }, submit);
  const form = h('form', { class: 'crystal', onsubmit: async (event) => {
    event.preventDefault();
    button.disabled = true; error.textContent = '';
    try { await save(new FormData(form)); dialog.close(); } catch (e) { error.textContent = e.message; }
    button.disabled = false;
  } }, h('h2', {}, title), body, error, h('div', { class: 'dialog-actions' }, button, h('button', { class: 'btn', type: 'button', onclick: () => dialog.close() }, 'ביטול')));
  dialog.replaceChildren(form);
  dialog.showModal();
}

export const TYPES = { singer: 'זמר/ת', manager: 'אמרגן/ית', producer: 'מפיק/ה', company: 'חברת הפקות', other: 'אחר' };
export const CHANNELS = { whatsapp: 'WhatsApp', email: 'דוא״ל', other: 'אחר' };
export const STATUSES = { not_sent: 'טרם נשלח', sent: 'נשלח', visited: 'נרשמה כניסה לקישור', listened: 'נרשמה האזנה', replied: 'התקבלה תגובה', waiting: 'ממתין למעקב', negotiating: 'בתהליך התקשרות', closed: 'נסגר' };
const TONES = { not_sent: '', sent: 'blue', visited: 'blue', listened: 'gold', replied: 'good', waiting: 'warn', negotiating: 'good', closed: '' };
export const SONG_STATUSES = { available: 'זמינה', in_production: 'בהפקה', reserved: 'שמורה', released: 'פורסמה' };
export const DEVICES = { mobile: 'נייד', tablet: 'טאבלט', desktop: 'מחשב' };
export const REASONS = { playing: 'בניגון או נותק', paused: 'הושהה', switched: 'מעבר לשיר אחר', left: 'יציאה מהעמוד', ended: 'הושמע עד הסוף' };
export const statusPill = (status) => h('span', { class: `pill ${TONES[status]}` }, STATUSES[status]);

const dateTime = new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'numeric', year: '2-digit', hour: '2-digit', minute: '2-digit' });
export const when = (ms) => dateTime.format(ms);
export const day = (iso) => (iso ? iso.split('-').reverse().map(Number).join('.') : '');
export const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
export function duration(seconds) {
  if (seconds < 60) return `${Math.round(seconds)} שנ׳`;
  if (seconds < 3600) return `${clock(seconds)} דק׳`;
  return `${Math.floor(seconds / 3600)}:${String(Math.floor(seconds % 3600 / 60)).padStart(2, '0')} שע׳`;
}
export const percent = (ratio) => (ratio == null ? 'אין נתון' : `${Math.round(ratio * 100)}%`);
export const linkState = (l) => (l.revoked_at ? ['מבוטל', 'bad'] : l.expires_at && l.expires_at < Date.now() ? ['פג תוקף', 'warn'] : ['פעיל', 'good']);
