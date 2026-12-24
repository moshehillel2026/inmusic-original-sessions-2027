import { STATUSES, api, day, field, h, input, localDay, openForm, select, statusPill, toast } from './ui.js';

export const isDue = (r) => Boolean(r.followup_on) && r.followup_on <= localDay() && r.status !== 'closed';

export async function followup({ refresh }) {
  const people = await api('recipients');
  const update = async (r, body, message) => { try { await api(`recipients/${r.id}`, 'PUT', body); toast(message); } catch (e) { toast(e.message); } refresh(); };
  const remind = (r) => openForm({
    title: `תזכורת: ${r.name}`, body: [field('תאריך מעקב', input('followup_on', r.followup_on || localDay(), { type: 'date', required: true })), field('מה לעשות', input('followup_note', r.followup_note, { maxlength: 500 }))],
    async save(form) { await update(r, Object.fromEntries(form), 'התזכורת נשמרה'); },
  });
  const item = (r) => h('article', { class: 'crystal item' },
    h('div', { class: 'item-head' }, h('div', {}, h('h3', {}, h('a', { href: `#recipients/${r.id}` }, r.name)), h('p', {}, r.company)), statusPill(r.status)),
    r.followup_on && h('div', { class: 'meta' }, h('span', { class: isDue(r) ? 'gold' : '' }, `${isDue(r) ? (r.followup_on < localDay() ? 'באיחור מ-' : 'להיום, ') : 'ל-'}${day(r.followup_on)}`), r.followup_note && h('b', {}, r.followup_note)),
    h('div', { class: 'row' }, h('div', {}, select('status', STATUSES, r.status, { 'aria-label': `סטטוס של ${r.name}`, onchange: (e) => update(r, { status: e.target.value }, 'הסטטוס עודכן') })),
      h('button', { class: 'btn small', onclick: () => remind(r) }, r.followup_on ? 'שינוי תזכורת' : 'הוספת תזכורת'),
      r.followup_on && h('button', { class: 'btn small', onclick: () => update(r, { followup_on: null, followup_note: '' }, 'המעקב סומן כבוצע') }, 'בוצע')));
  const byDate = (a, b) => a.followup_on.localeCompare(b.followup_on);
  const open = people.filter((r) => r.status !== 'closed');
  const groups = [
    ['דורש טיפול עכשיו', open.filter(isDue).sort(byDate)], ['מתוכנן להמשך', open.filter((r) => r.followup_on && !isDue(r)).sort(byDate)],
    ['ללא תאריך מעקב', open.filter((r) => !r.followup_on)], ['נסגרו', people.filter((r) => r.status === 'closed')],
  ].filter(([, list]) => list.length);
  return { content: groups.length ? groups.flatMap(([title, list]) => [h('h2', {}, `${title} (${list.length})`), h('br'), h('div', { class: 'grid' }, list.map(item)), h('br')])
    : [h('div', { class: 'crystal empty' }, h('p', {}, 'אין פניות למעקב. נמענים חדשים יופיעו כאן אוטומטית.'), h('a', { class: 'btn primary', href: '#recipients' }, 'לעמוד הנמענים'))] };
}
