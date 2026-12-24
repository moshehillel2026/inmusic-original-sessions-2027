import { bars, columns } from './charts.js';
import { DEVICES, api, day, duration, field, h, localDay, percent, select, when } from './ui.js';

const state = { range: '30', from: '', to: '', song: '', recipient: '', link: '' };
const RANGES = { 1: 'היום', 7: '7 ימים', 30: '30 ימים', 90: '90 ימים', all: 'כל התקופה', custom: 'טווח מותאם' };
const startOf = (iso, add = 0) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d + add).getTime(); };

function range() {
  const today = localDay();
  if (state.range === 'all') return {};
  if (state.range === 'custom') return { from: state.from && startOf(state.from), to: state.to && startOf(state.to, 1) };
  return { from: startOf(today, 1 - Number(state.range)), to: startOf(today, 1) };
}
export function query() {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...range(), song: state.song, recipient: state.recipient, link: state.link })) if (v) q.set(k, v);
  return q;
}
function byDay(rows, key, { from, to }) {
  const totals = new Map();
  for (const row of rows) { const d = localDay(new Date(row.hour * 3600_000)); totals.set(d, (totals.get(d) || 0) + row[key]); }
  const first = from ? localDay(new Date(from)) : [...totals.keys()].sort()[0] || localDay();
  const last = to ? localDay(new Date(to - 1)) : localDay();
  const items = [];
  for (let i = 0, d = first; d <= last && i < 366; i += 1, d = localDay(new Date(startOf(first, i)))) {
    const [, m, dd] = d.split('-').map(Number);
    items.push({ label: `${dd}.${m}`, title: day(d), value: totals.get(d) || 0 });
  }
  return items;
}
const card = (title, note, content, wide) => h('section', { class: `crystal card ${wide ? 'wide' : ''}` }, h('header', {}, h('div', {}, h('h2', {}, title), note && h('p', {}, note))), content);
const none = (text) => h('p', { class: 'empty' }, text);

export async function overview({ refresh }) {
  const [data, songs, people, links] = await Promise.all([api(`stats?${query()}`), api('songs'), api('recipients'), api('links')]);
  const song = new Map(songs.map((x) => [x.id, x.title]));
  const person = new Map(people.map((x) => [x.id, x]));
  const link = new Map(links.map((x) => [x.id, x]));
  const t = data.totals, r = range();
  const set = (key) => (event) => { state[key] = event.target.value; if (key === 'recipient') state.link = ''; refresh(); };
  const options = (first, entries) => Object.fromEntries([['', first], ...entries]);
  const shownLinks = links.filter((l) => !state.recipient || l.recipient_id === state.recipient);

  const filters = h('div', { class: 'filters' },
    field('תקופה', h('select', { onchange: set('range') }, ['1', '7', '30', '90', 'all', 'custom'].map((k) => h('option', { value: k, selected: k === state.range }, RANGES[k])))),
    state.range === 'custom' && [field('מתאריך', h('input', { type: 'date', value: state.from, onchange: set('from') })), field('עד תאריך', h('input', { type: 'date', value: state.to, onchange: set('to') }))],
    field('שיר', select('song', options('כל השירים', songs.map((x) => [x.id, x.title])), state.song, { onchange: set('song') })),
    field('נמען', select('recipient', options('כל הנמענים', people.map((x) => [x.id, x.name])), state.recipient, { onchange: set('recipient') })),
    field('קמפיין', select('link', options('כל הקמפיינים', shownLinks.map((l) => [l.id, `${l.campaign} (${person.get(l.recipient_id)?.name})`])), state.link, { onchange: set('link') })));

  const kpi = (label, value, note) => h('div', { class: 'crystal kpi' }, h('p', {}, label), h('strong', {}, value), h('small', {}, note));
  const kpis = h('section', { class: 'kpis', 'aria-label': 'מדדים מרכזיים' },
    kpi('קישורים פעילים', t.active_links, 'נכון לעכשיו'),
    kpi('ביקורים', t.visits, t.browsers === 1 ? 'מדפדפן אחד' : `מ-${t.browsers} דפדפנים`),
    kpi('האזנות', t.listens, `מתוך ${t.plays} הפעלות`),
    kpi('זמן האזנה', duration(t.seconds), 'צליל שנוגן בפועל'),
    kpi('השלמה ממוצעת', percent(t.completion), t.completed === 1 ? 'האזנה מלאה אחת' : `${t.completed} האזנות מלאות`),
    kpi('האזנות חוזרות', t.repeats, 'אותו שיר, אותו דפדפן'));

  const listened = data.songs.filter((x) => x.listens);
  const maxListens = Math.max(1, ...listened.map((x) => x.listens));
  const linkRows = new Map();
  for (const row of [...data.linkVisits, ...data.linkPlays]) linkRows.set(row.link_id, { ...linkRows.get(row.link_id), ...row });
  const deviceTotal = data.devices.reduce((sum, d) => sum + d.visits, 0);
  const stopTotal = data.stops.reduce((sum, x) => sum + x.plays, 0);
  const stopItems = Array.from({ length: 10 }, (_, i) => ({ label: `${i * 10}%`, title: `${i * 10}% עד ${i * 10 + 10}% מהשיר`, value: data.stops.find((x) => x.bucket === i)?.plays || 0 }));

  const table = linkRows.size ? h('table', { class: 'stack' },
    h('thead', {}, h('tr', {}, ['נמען וקמפיין', 'ביקורים', 'האזנות', 'זמן האזנה', 'השלמה', 'פעילות אחרונה'].map((x) => h('th', {}, x)))),
    h('tbody', {}, [...linkRows.values()].sort((a, b) => (b.seconds || 0) - (a.seconds || 0)).map((row) => {
      const l = link.get(row.link_id), p = l && person.get(l.recipient_id);
      const open = p && (() => { location.hash = `recipients/${p.id}`; });
      return h('tr', { class: p && 'click', onclick: open }, h('td', {}, p ? h('a', { href: `#recipients/${p.id}` }, h('b', {}, p.name)) : h('b', {}, 'קהל כללי'), h('br'), h('small', {}, l ? l.campaign : 'כניסה ללא קישור אישי')),
        ...[['ביקורים', row.visits || 0], ['האזנות', row.listens || 0], ['זמן האזנה', duration(row.seconds || 0)], ['השלמה', percent(row.completion)], ['פעילות אחרונה', row.last_at ? when(row.last_at) : '']].map(([label, v]) => h('td', { class: 'num', 'data-label': label }, v)));
    }))) : none('עדיין לא נרשמה פעילות בטווח שנבחר.');

  const q = query().toString();
  return {
    actions: [h('a', { class: 'btn', href: `/api/export/plays?${q}` }, 'ייצוא האזנות CSV'), h('a', { class: 'btn', href: `/api/export/visits?${q}` }, 'ייצוא ביקורים CSV')],
    content: [filters, kpis, h('div', { class: 'grid' },
      card('האזנות לפי יום', 'הפעלה של 10 שניות ומעלה נספרת כהאזנה', t.plays ? columns(byDay(data.playHours, 'listens', r), { unit: 'האזנות', tableHead: ['תאריך', 'האזנות'] }) : none('אין האזנות בטווח שנבחר.')),
      card('ביקורים לפי יום', 'טעינת העמוד לאחר הסכמה למדידה', t.visits ? columns(byDay(data.visitHours, 'visits', r), { color: 'blue', unit: 'ביקורים', tableHead: ['תאריך', 'ביקורים'] }) : none('אין ביקורים בטווח שנבחר.')),
      card('השירים המושמעים ביותר', 'לפי מספר האזנות', listened.length ? bars(listened.map((x) => ({ name: song.get(x.id) || x.id, ratio: x.listens / maxListens, text: `${x.listens} האזנות, ${duration(x.seconds)}` }))) : none('אין האזנות בטווח שנבחר.')),
      card('שיעור ההשלמה הגבוה ביותר', 'חלק השיר שנשמע בפועל, בממוצע להאזנה', listened.length ? bars([...listened].sort((a, b) => b.completion - a.completion).map((x) => ({ name: song.get(x.id) || x.id, ratio: x.completion, text: `${percent(x.completion)}, ${x.completed} מלאות` })), 'blue') : none('אין האזנות בטווח שנבחר.')),
      card('פעילות לפי נמען וקמפיין', 'קישור עשוי לעבור הלאה, ולכן הנתונים מתארים את הקישור ולא אדם מסוים', table, true),
      card('היכן נעצרה ההאזנה', 'האזנות שלא הושלמו, לפי המיקום בשיר', stopTotal ? columns(stopItems, { unit: 'האזנות', tableHead: ['מיקום בשיר', 'האזנות'] }) : none('אין האזנות חלקיות בטווח שנבחר.')),
      h('div', { class: 'list' },
        card('מעברים בין שירים', 'מאיזה שיר עברו לאיזה', data.transitions.length ? h('table', {}, h('tbody', {}, data.transitions.map((x) => h('tr', {}, h('td', {}, `${song.get(x.from_id) || x.from_id} ← ${song.get(x.to_id) || x.to_id}`), h('td', { class: 'num' }, x.count))))) : none('לא נרשמו מעברים.')),
        card('סוגי מכשירים', 'לפי ביקורים', deviceTotal ? bars(data.devices.map((d) => ({ name: DEVICES[d.device], ratio: d.visits / deviceTotal, text: `${d.visits} (${percent(d.visits / deviceTotal)})` })), 'blue') : none('אין ביקורים.'))))],
  };
}
