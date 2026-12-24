import { DEVICES, REASONS, STATUSES, TYPES, api, area, clock, day, duration, field, h, input, openForm, percent, select, statusPill, toast, when } from './ui.js';
import { linkForm, linkItem } from './view-links.js';

const search = { text: '', status: '' };
const data = (form) => Object.fromEntries(form);

export function recipientForm(recipient, done) {
  const r = recipient || {};
  openForm({
    title: recipient ? 'עריכת נמען' : 'נמען חדש',
    body: [
      h('div', { class: 'two' }, field('שם הנמען', input('name', r.name, { required: true, maxlength: 120 })), field('אמן או חברה', input('company', r.company, { maxlength: 160 }))),
      h('div', { class: 'two' }, field('סוג נמען', select('type', TYPES, r.type || 'singer')), field('סטטוס', select('status', STATUSES, r.status || 'not_sent'))),
      h('div', { class: 'two' }, field('טלפון (לא חובה)', input('phone', r.phone, { type: 'tel', dir: 'ltr', maxlength: 40 })), field('דוא״ל (לא חובה)', input('email', r.email, { type: 'email', dir: 'ltr', maxlength: 160 }))),
      field('הערות אישיות', area('notes', r.notes, { maxlength: 4000 })),
      h('div', { class: 'two' }, field('תאריך מעקב', input('followup_on', r.followup_on, { type: 'date' })), field('תזכורת', input('followup_note', r.followup_note, { maxlength: 500 }))),
    ],
    async save(form) {
      const saved = recipient ? await api(`recipients/${r.id}`, 'PUT', data(form)) : await api('recipients', 'POST', data(form));
      toast('הנמען נשמר');
      done(saved);
    },
  });
}

export async function recipients({ refresh }) {
  const people = await api('recipients');
  const add = () => recipientForm(null, (r) => { location.hash = `recipients/${r.id}`; });
  const body = h('tbody');
  const draw = () => {
    const needle = search.text.trim().toLowerCase();
    const rows = people.filter((p) => (!search.status || p.status === search.status) && `${p.name} ${p.company} ${p.email} ${p.phone}`.toLowerCase().includes(needle));
    body.replaceChildren(...(rows.length ? rows.map((p) => h('tr', { class: 'click', onclick: () => { location.hash = `recipients/${p.id}`; } },
      h('td', {}, h('a', { href: `#recipients/${p.id}` }, h('b', {}, p.name)), p.company && [h('br'), h('small', {}, p.company)]), h('td', { 'data-label': 'סוג' }, TYPES[p.type]), h('td', {}, statusPill(p.status)),
      h('td', { class: 'num', 'data-label': 'מעקב' }, day(p.followup_on) || 'לא נקבע'), h('td', { class: 'num', 'data-label': 'עודכן' }, when(p.updated_at)))) : [h('tr', {}, h('td', { colspan: 5, class: 'empty' }, 'לא נמצאו נמענים מתאימים.'))]));
  };
  draw();
  return {
    actions: [people.length > 0 && h('a', { class: 'btn', href: '/api/export/recipients' }, 'ייצוא CSV'), h('button', { class: 'btn primary', onclick: add }, 'נמען חדש')].filter(Boolean),
    content: people.length ? [
      h('div', { class: 'filters' }, field('חיפוש', h('input', { type: 'search', value: search.text, oninput: (e) => { search.text = e.target.value; draw(); } })), field('סטטוס', select('status', { '': 'כל הסטטוסים', ...STATUSES }, search.status, { onchange: (e) => { search.status = e.target.value; draw(); } }))),
      h('section', { class: 'crystal card' }, h('table', { class: 'stack' }, h('thead', {}, h('tr', {}, ['נמען', 'סוג', 'סטטוס', 'מעקב', 'עודכן'].map((x) => h('th', {}, x)))), body)),
    ] : [h('div', { class: 'crystal empty' }, h('p', {}, 'עדיין אין נמענים. הוסיפו זמר, אמרגן, מפיק או חברת הפקות.'), h('button', { class: 'btn primary', onclick: add }, 'נמען ראשון'))],
  };
}

const ACTIVITY = {
  created: () => 'הנמען נוסף', status: (d) => `הסטטוס שונה ידנית: ${STATUSES[d]}`, followup: (d) => (d ? `נקבע מעקב ל-${day(d)}` : 'תאריך המעקב הוסר'), note: (d) => d,
  link_created: (d) => `נוצר קישור: ${d}`, sent: (d) => `סומן כנשלח: ${d}`, link_revoked: (d) => `קישור בוטל: ${d}`, link_restored: (d) => `קישור הופעל מחדש: ${d}`,
  visited: (d) => `כניסה ראשונה לקישור: ${d}`, listened: (d) => `האזנה ראשונה בקישור: ${d}`,
};

export async function recipientCard(id, context) {
  const { refresh } = context;
  const [{ recipient: r, links, activity, sessions }, songs] = await Promise.all([api(`recipients/${id}`), api('songs')]);
  const titles = new Map(songs.map((x) => [x.id, x.title]));
  const card = (title, note, action, ...content) => h('section', { class: 'crystal card' }, h('header', {}, h('div', {}, h('h2', {}, title), note && h('p', {}, note)), action), ...content);
  const browsersByLink = Map.groupBy(sessions, (x) => x.link_id);
  const shared = [...browsersByLink.values()].some((list) => new Set(list.map((x) => x.browser)).size > 1);
  const listens = sessions.flatMap((x) => x.plays).filter((p) => p.listened >= 10);

  const confirmDelete = (title, text, path, done) => openForm({ title, submit: 'מחיקה לצמיתות', danger: true, body: h('p', {}, text), async save() { await api(path, 'DELETE'); toast('הנתונים נמחקו'); done(); } });
  const addNote = () => openForm({ title: 'הוספת הערה להיסטוריה', body: field('הערה', area('text', '', { required: true, maxlength: 1000 })), async save(form) { await api(`recipients/${id}/notes`, 'POST', data(form)); refresh(); } });

  const visits = sessions.map((v) => h('div', { class: 'visit' },
    h('div', { class: 'row' }, h('b', {}, when(v.started_at)), h('span', { class: 'muted' }, `${v.campaign} · ${DEVICES[v.device]} · דפדפן ${v.browser}`)),
    v.plays.length ? v.plays.map((p, i) => h('div', { class: 'play' }, h('i', {}, i + 1), h('div', {}, h('b', {}, titles.get(p.song_id) || p.song_id), h('br'), h('small', {}, `${REASONS[p.reason]}${p.reason === 'ended' ? '' : ` ב-${clock(p.last_pos)}`}`)),
      h('div', { class: 'track' }, h('div', { class: 'fill', 'width%': Math.min(100, p.covered / p.duration * 100) })), h('small', {}, `${duration(p.listened)}, ${percent(Math.min(1, p.covered / p.duration))}`))) : h('span', { class: 'muted' }, 'כניסה לעמוד ללא הפעלת שיר')));

  return {
    title: r.name,
    actions: [h('button', { class: 'btn', onclick: () => recipientForm(r, refresh) }, 'עריכה'), h('button', { class: 'btn primary', onclick: () => linkForm({ ...context, recipientId: id }) }, 'קישור חדש')],
    content: [
      h('div', { class: 'crystal item' }, h('div', { class: 'item-head' }, h('div', { class: 'meta' }, h('span', {}, TYPES[r.type]), r.company && h('b', {}, r.company), r.phone && h('span', { dir: 'ltr' }, r.phone), r.email && h('span', { dir: 'ltr' }, r.email)), statusPill(r.status)),
        h('div', { class: 'meta' }, h('span', {}, 'ביקורים: ', h('b', {}, sessions.length)), h('span', {}, 'האזנות: ', h('b', {}, listens.length)), h('span', {}, 'זמן האזנה: ', h('b', {}, duration(sessions.flatMap((x) => x.plays).reduce((sum, p) => sum + p.listened, 0)))), h('span', {}, 'מעקב: ', h('b', {}, day(r.followup_on) || 'לא נקבע'), r.followup_note && ` ${r.followup_note}`)),
        r.notes && h('p', {}, r.notes)),
      h('br'),
      shared && h('p', { class: 'notice' }, 'קישור אחד לפחות נפתח ביותר מדפדפן אחד. ייתכן שהנמען עבר מכשיר, או שהקישור הועבר לאדם נוסף.'),
      shared && h('br'),
      h('div', { class: 'grid' },
        card('היסטוריית האזנה', 'רק ביקורים שאושרה בהם מדידה', null, visits.length ? visits : h('p', { class: 'empty' }, 'לא נרשמה פעילות. ייתכן שהקישור לא נפתח, או שהמדידה לא אושרה.')),
        h('div', { class: 'list' }, h('div', { class: 'list' }, links.length ? links.map((l) => linkItem(l, { ...context, songs: titles })) : h('div', { class: 'crystal empty' }, h('p', {}, 'עדיין אין קישורים לנמען.'))),
          card('ציר פעילות', null, h('button', { class: 'btn small', onclick: addNote }, 'הוספת הערה'), h('ul', { class: 'timeline' }, activity.map((a) => h('li', {}, h('time', {}, when(a.at)), ACTIVITY[a.kind](a.detail))))),
          h('div', { class: 'row' },
            h('button', { class: 'btn small danger', onclick: () => confirmDelete('מחיקת נתוני האזנה', `כל הביקורים וההאזנות של ${r.name} יימחקו. הנמען והקישורים יישמרו.`, `recipients/${id}/analytics`, refresh) }, 'מחיקת נתוני האזנה'),
            h('button', { class: 'btn small danger', onclick: () => confirmDelete('מחיקת נמען', `${r.name}, כל הקישורים וכל נתוני ההאזנה יימחקו. הקישורים שנשלחו יפסיקו לפעול.`, `recipients/${id}`, () => { location.hash = 'recipients'; }) }, 'מחיקת נמען')))),
    ],
  };
}
