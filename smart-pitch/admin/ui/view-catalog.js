import { SONG_STATUSES, api, area, clock, field, h, icon, input, openForm, select, toast } from './ui.js';

const media = (me, path) => (path.startsWith('https:') ? path : me.player_url + path.split('/').map(encodeURIComponent).join('/'));
function seconds(value) {
  if (!value) return null;
  const match = value.match(/^(\d{1,3}):([0-5]\d)$/);
  if (!match) throw new Error('אורך השיר: יש להזין דקות ושניות, למשל 3:45');
  return Number(match[1]) * 60 + Number(match[2]);
}
function songForm(song, refresh) {
  const x = song || {};
  openForm({
    title: song ? `עריכה: ${song.title}` : 'יצירה חדשה',
    body: [
      h('div', { class: 'two' }, field('שם השיר', input('title', x.title, { required: true, maxlength: 120 })), field('תיאור קצר', input('mood', x.mood, { maxlength: 160 }))),
      !song && field('מזהה באנגלית', input('id', '', { required: true, dir: 'ltr', pattern: '[a-z0-9][a-z0-9\\-]{1,60}' }), 'קבוע, למשל shir-chadash. ישמש בקישור הישיר לשיר'),
      field('קובץ מדיה', input('src', x.src, { required: true, dir: 'ltr' }), 'כתובת https, או נתיב באתר הנגן כמו media/shir-chadash.mp4'),
      field('קובץ גיבוי (לא חובה)', input('fallback', x.fallback, { dir: 'ltr' })),
      field('תמונת עטיפה', input('cover', x.cover, { required: true, dir: 'ltr' })),
      h('div', { class: 'two' }, field('אורך', input('seconds', x.seconds ? clock(x.seconds) : '', { dir: 'ltr', placeholder: '3:45' })), field('סגנון מוזיקלי', input('genre', x.genre, { maxlength: 120 }))),
      field('קובץ כתוביות VTT (לא חובה)', input('captions', x.captions, { dir: 'ltr' }), 'לא נדרש כשהכתוביות צרובות בסרטון'),
      field('מילים', area('lyrics', x.lyrics, { maxlength: 12000 })), field('קרדיטים', area('credits', x.credits, { maxlength: 2000 })),
      h('div', { class: 'two' }, field('סטטוס היצירה', select('status', SONG_STATUSES, x.status || 'available')), h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'visible', checked: song ? Boolean(x.visible) : true }), 'הצגה בקטלוג הכללי')),
    ],
    async save(form) {
      const body = { ...Object.fromEntries(form), visible: form.has('visible') };
      // Keep the exact stored length unless the text was really changed.
      body.seconds = song?.seconds && body.seconds === clock(song.seconds) ? song.seconds : seconds(body.seconds);
      await (song ? api(`songs/${song.id}`, 'PUT', body) : api('songs', 'POST', body));
      toast('היצירה נשמרה'); refresh();
    },
  });
}

export async function catalog({ me, refresh }) {
  const songs = await api('songs');
  const act = async (call, message) => { try { await call; toast(message); } catch (e) { toast(e.message); } refresh(); };
  const move = (i, by) => { const ids = songs.map((x) => x.id); [ids[i], ids[i + by]] = [ids[i + by], ids[i]]; act(api('song-order', 'POST', { ids }), 'הסדר עודכן'); };
  return {
    actions: [h('a', { class: 'btn', href: '/api/catalog' }, 'הורדת catalog.json'), h('button', { class: 'btn primary', onclick: () => songForm(null, refresh) }, 'יצירה חדשה')],
    content: [
      h('p', { class: 'notice info' }, 'השינויים מופיעים בנגן המחובר מיד. הקובץ catalog.json הוא עותק הגיבוי שהנגן משתמש בו כשהשרת אינו זמין, ולכן כדאי לעדכן אותו באתר אחרי שינוי.'), h('br'),
      h('div', { class: 'list' }, songs.map((x, i) => h('article', { class: `crystal song ${x.visible ? '' : 'off'}` }, h('img', { src: media(me, x.cover), alt: '', loading: 'lazy' }),
        h('div', {}, h('h3', {}, x.title), h('p', { class: 'muted' }, [x.mood, x.seconds && clock(x.seconds), x.genre].filter(Boolean).join(' · ')), h('div', { class: 'row' }, h('span', { class: 'pill' }, SONG_STATUSES[x.status]), !x.visible && h('span', { class: 'pill warn' }, 'מוסתרת'))),
        h('div', { class: 'row' },
          h('button', { class: 'btn small icon-only', 'aria-label': `העלאת ${x.title} בסדר`, disabled: i === 0, onclick: () => move(i, -1) }, icon('up')), h('button', { class: 'btn small icon-only', 'aria-label': `הורדת ${x.title} בסדר`, disabled: i === songs.length - 1, onclick: () => move(i, 1) }, icon('down')),
          h('button', { class: 'btn small', onclick: () => act(api(`songs/${x.id}`, 'PUT', { visible: !x.visible }), x.visible ? 'היצירה הוסתרה' : 'היצירה מוצגת') }, x.visible ? 'הסתרה' : 'הצגה'),
          h('button', { class: 'btn small', onclick: () => songForm(x, refresh) }, 'עריכה'))))),
    ],
  };
}
