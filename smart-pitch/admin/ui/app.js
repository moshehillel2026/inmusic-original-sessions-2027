import { overview } from './view-overview.js';
import { recipients, recipientCard } from './view-recipients.js';
import { links } from './view-links.js';
import { followup, isDue } from './view-followup.js';
import { catalog } from './view-catalog.js';
import { privacy } from './view-privacy.js';
import { api, h, icon } from './ui.js';

const VIEWS = {
  overview: ['סקירה', 'סקירת פעילות', overview], recipients: ['נמענים', 'נמענים', recipients], links: ['קישורים', 'קישורים אישיים', links],
  followup: ['מעקב', 'מרכז מעקב', followup], catalog: ['קטלוג', 'קטלוג יצירות', catalog], privacy: ['פרטיות', 'פרטיות ואבטחה', privacy],
};
const $ = (id) => document.getElementById(id);
const me = await api('me');
let renderId = 0;

async function render() {
  const [name, id] = location.hash.slice(1).split('/');
  const key = VIEWS[name] ? name : 'overview';
  const [, title, view] = VIEWS[key];
  const mine = ++renderId;
  $('nav').querySelectorAll('a').forEach((a) => (a.dataset.view === key ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  $('view').classList.add('loading');
  try {
    const page = await (key === 'recipients' && id ? recipientCard(id, context) : view(context));
    if (mine !== renderId) return;
    $('title').textContent = page.title || title;
    document.title = `${page.title || title} | InMusic Studio`;
    $('actions').replaceChildren(...(page.actions || []));
    $('view').replaceChildren(...page.content.filter(Boolean));
  } catch (error) {
    if (mine !== renderId) return;
    $('title').textContent = title;
    $('actions').replaceChildren();
    $('view').replaceChildren(h('div', { class: 'crystal empty' }, h('p', {}, error.message), h('button', { class: 'btn', onclick: render }, 'ניסיון נוסף')));
  }
  $('view').classList.remove('loading');
  updateBadge();
}
async function updateBadge() {
  try {
    const due = (await api('recipients')).filter(isDue).length;
    const link = $('nav').querySelector('[data-view=followup]');
    link.querySelector('.badge')?.remove();
    if (due) link.append(h('span', { class: 'badge', 'aria-label': `${due} תזכורות שהגיע מועדן` }, due));
  } catch { /* the page itself reports connection errors */ }
}
const context = { me, refresh: render };

$('eyebrow').textContent = me.environment === 'production' ? 'INMUSIC STUDIO' : 'INMUSIC STUDIO / סביבת סקירה';
$('nav').append(...Object.entries(VIEWS).map(([key, [label]]) => h('a', { href: `#${key}`, 'data-view': key }, icon(key), label)));
addEventListener('hashchange', () => { scrollTo(0, 0); render().then(() => $('title').focus({ preventScroll: true })); });
render();
