import { CHANNELS, api, area, copy, day, field, h, input, linkState, localDay, openForm, select, toast, when } from './ui.js';

export const linkUrl = (me, link) => `${me.player_url}?p=${link.token}`;

/** Form for a new link, or for editing `link`. The recipient is fixed when `recipientId` is given. */
export async function linkForm({ link, recipientId, refresh, me }) {
  const [songs, people] = await Promise.all([api('songs'), api('recipients')]);
  if (!people.length) { toast('יש להוסיף נמען לפני יצירת קישור'); return; }
  const chosen = new Set(link?.songs || []);
  const firstSelect = h('select', { name: 'first_song' });
  const boxes = songs.map((x) => h('input', { type: 'checkbox', name: 'songs', value: x.id, checked: chosen.has(x.id), onchange: updateFirst }));
  const list = h('div', {}, songs.map((x, i) => h('label', { class: 'check' }, boxes[i], x.title, !x.visible && h('span', { class: 'muted' }, 'מוסתרת מהקטלוג'))));
  const mode = select('mode', { all: 'כל השירים בקטלוג', custom: 'רשימה מותאמת' }, link?.songs ? 'custom' : 'all', { onchange: updateFirst });
  function updateFirst() {
    const custom = mode.value === 'custom';
    list.hidden = !custom;
    const available = songs.filter((x, i) => (custom ? boxes[i].checked : x.visible));
    const keep = firstSelect.value || link?.first_song || '';
    firstSelect.replaceChildren(h('option', { value: '' }, 'לפי סדר הקטלוג'), ...available.map((x) => h('option', { value: x.id, selected: x.id === keep }, x.title)));
  }
  updateFirst();
  openForm({
    title: link ? 'עריכת קישור' : 'קישור אישי חדש', submit: link ? 'שמירה' : 'יצירת קישור והעתקה',
    body: [
      !link && field('נמען', select('recipient_id', Object.fromEntries(people.map((p) => [p.id, p.company ? `${p.name}, ${p.company}` : p.name])), recipientId)),
      field('שם הקמפיין', input('campaign', link?.campaign, { required: true, maxlength: 120 }), 'לשימוש פנימי בלבד'),
      h('fieldset', {}, h('legend', {}, 'שירים'), mode, list),
      field('השיר הראשון', firstSelect),
      field('הודעת פתיחה אישית', area('message', link?.message, { maxlength: 600 }), 'תוצג לכל מי שפותח את הקישור, גם אם הועבר הלאה'),
      h('div', { class: 'two' }, field('ערוץ שליחה', select('channel', CHANNELS, link?.channel || 'whatsapp')), field('תאריך שליחה', input('sent_on', link?.sent_on, { type: 'date' }), 'אפשר להשאיר ריק עד לשליחה')),
      field('בתוקף עד', input('expires', link?.expires_at ? localDay(new Date(link.expires_at)) : '', { type: 'date' }), 'ריק: ללא הגבלה'),
    ],
    async save(form) {
      const [y, m, d] = (form.get('expires') || '').split('-').map(Number);
      const body = {
        recipient_id: form.get('recipient_id'), campaign: form.get('campaign'), songs: form.get('mode') === 'custom' ? form.getAll('songs') : null,
        first_song: form.get('first_song') || null, message: form.get('message'), channel: form.get('channel'), sent_on: form.get('sent_on') || null,
        expires_at: y ? new Date(y, m - 1, d, 23, 59, 59).getTime() : null,
      };
      if (link) { await api(`links/${link.id}`, 'PUT', body); toast('הקישור עודכן'); } else await copy(linkUrl(me, await api('links', 'POST', body)));
      refresh();
    },
  });
}

export function linkItem(link, { me, refresh, person, songs }) {
  const [label, tone] = linkState(link);
  const run = (path, method, body, done) => async () => { try { await api(path, method, body); toast(done); refresh(); } catch (e) { toast(e.message); } };
  return h('article', { class: 'crystal item' },
    h('div', { class: 'item-head' }, h('div', {}, h('h3', {}, link.campaign), person && h('p', {}, h('a', { href: `#recipients/${person.id}`, class: 'gold' }, person.name))), h('span', { class: `pill ${tone}` }, label)),
    h('div', { class: 'linkbox' }, linkUrl(me, link)),
    h('div', { class: 'meta' },
      h('span', {}, 'שירים: ', h('b', {}, link.songs ? link.songs.map((id) => songs.get(id) || id).join(', ') : 'כל הקטלוג')),
      link.first_song && h('span', {}, 'ראשון: ', h('b', {}, songs.get(link.first_song))),
      h('span', {}, 'ערוץ: ', h('b', {}, CHANNELS[link.channel])),
      h('span', {}, 'נשלח: ', h('b', {}, day(link.sent_on) || 'טרם')),
      link.expires_at && h('span', {}, 'בתוקף עד: ', h('b', {}, when(link.expires_at)))),
    h('div', { class: 'row' },
      h('button', { class: 'btn small primary', onclick: () => copy(linkUrl(me, link)) }, 'העתקת קישור'),
      !link.sent_on && h('button', { class: 'btn small', onclick: run(`links/${link.id}`, 'PUT', { sent_on: localDay() }, 'סומן כנשלח היום') }, 'סימון כנשלח'),
      h('button', { class: 'btn small', onclick: () => linkForm({ link, refresh, me }) }, 'עריכה'),
      link.revoked_at ? h('button', { class: 'btn small', onclick: run(`links/${link.id}/restore`, 'POST', null, 'הקישור הופעל מחדש') }, 'הפעלה מחדש')
        : h('button', { class: 'btn small danger', onclick: run(`links/${link.id}/revoke`, 'POST', null, 'הקישור בוטל') }, 'ביטול קישור')));
}

export async function links(context) {
  const [all, people, songs] = await Promise.all([api('links'), api('recipients'), api('songs')]);
  const person = new Map(people.map((p) => [p.id, p])), titles = new Map(songs.map((x) => [x.id, x.title]));
  const add = () => linkForm(context);
  return {
    actions: people.length ? [h('button', { class: 'btn primary', onclick: add }, 'קישור חדש')] : [],
    content: [all.length ? h('div', { class: 'list' }, all.map((l) => linkItem(l, { ...context, person: person.get(l.recipient_id), songs: titles })))
      : h('div', { class: 'crystal empty' }, h('p', {}, people.length ? 'עדיין אין קישורים. כל קישור מקבל מזהה אקראי שאינו חושף את פרטי הנמען.' : 'כדי ליצור קישור אישי יש להוסיף קודם נמען.'),
        people.length ? h('button', { class: 'btn primary', onclick: add }, 'קישור ראשון') : h('a', { class: 'btn primary', href: '#recipients' }, 'לעמוד הנמענים'))],
  };
}
