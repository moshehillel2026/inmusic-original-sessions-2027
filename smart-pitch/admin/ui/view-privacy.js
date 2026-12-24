import { api, field, h, input, openForm, toast } from './ui.js';

export async function privacy({ refresh }) {
  const purge = () => openForm({
    title: 'מחיקת פעילות ישנה', submit: 'מחיקה לצמיתות', danger: true,
    body: field('מחיקת ביקורים והאזנות ישנים מ- (ימים)', input('days', '365', { type: 'number', min: 0, max: 3650, required: true }), '0 מוחק את כל נתוני ההאזנה. נמענים וקישורים נשמרים.'),
    async save(form) { await api('purge', 'POST', { days: Number(form.get('days')) }); toast('הנתונים נמחקו'); refresh(); },
  });
  const card = (title, ...content) => h('section', { class: 'crystal card list' }, h('h2', {}, title), ...content);
  return { content: [h('div', { class: 'grid' },
    card('מה נשמר', h('p', {}, 'רק אחרי הסכמת המאזין: מועד הביקור, סוג המכשיר, השירים, זמן ההאזנה, נקודת העצירה ומזהה דפדפן אקראי.'), h('p', { class: 'muted' }, 'לא נשמרים כתובות IP, פרטי דפדפן או טביעת אצבע דיגיטלית. מי שסירב למדידה אינו מופיע בנתונים, ולכן היעדר פעילות אינו מוכיח שהקישור לא נפתח.')),
    card('איך נספר', h('p', {}, 'ביקור: פתיחת הנגן לאחר הסכמה. רענון, או חזרה באותה לשונית בתוך 30 דקות, אינם ביקור חדש.'), h('p', {}, 'הפעלה: שיר שהתחיל להתנגן. האזנה: לפחות 10 שניות של צליל. האזנה מלאה: נשמעו 90% מהשיר. דילוג קדימה והשתקה אינם נספרים.')),
    card('מחיקת נתונים', h('p', {}, 'מחיקה לפי נמען נמצאת בכרטיס הנמען. המאזין יכול למחוק את נתוניו בעצמו מתחתית הנגן.'), h('div', { class: 'row' }, h('button', { class: 'btn danger', onclick: purge }, 'מחיקת פעילות ישנה'))),
    card('כניסה למערכת', h('p', {}, 'החיבור נסגר אוטומטית אחרי 12 שעות.'), h('div', { class: 'row' }, h('button', { class: 'btn', onclick: async () => { await api('logout', 'POST'); location.replace('/login.html'); } }, 'יציאה'))))] };
}
