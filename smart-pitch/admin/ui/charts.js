import { h, s } from './ui.js';

const tip = () => document.getElementById('tip');
function showTip(target, value, label) {
  const el = tip();
  el.replaceChildren(h('b', {}, value), h('span', {}, label));
  el.hidden = false;
  const r = target.getBoundingClientRect(), t = el.getBoundingClientRect();
  el.style.left = `${Math.max(8, Math.min(innerWidth - t.width - 8, r.left + r.width / 2 - t.width / 2))}px`;
  el.style.top = `${Math.max(8, r.top - t.height - 6)}px`;
}
const hideTip = () => { tip().hidden = true; };

function ceiling(max) {
  if (max <= 4) return 4;
  const step = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 4, 6, 8, 10].map((m) => m * step).find((v) => v >= max);
}

/** One series of columns. items: [{ label, value, title }]. Oldest on the left. */
export function columns(items, { color = 'gold', unit, tableHead }) {
  const W = 600, H = 190, left = 34, bottom = 24, top = 8;
  const max = ceiling(Math.max(...items.map((i) => i.value)));
  const slot = (W - left) / items.length;
  const width = Math.min(24, Math.max(2, slot - 2));
  const y = (v) => top + (H - top - bottom) * (1 - v / max);
  const svg = s('svg', { class: 'chart', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'group', 'aria-label': tableHead.join(', ') });
  for (const v of [0, max / 2, max]) {
    svg.append(s('line', { class: 'grid-line', x1: left, x2: W, y1: y(v), y2: y(v), 'vector-effect': 'non-scaling-stroke' }));
    svg.append(Object.assign(s('text', { x: left - 7, y: y(v) + 4, 'text-anchor': 'end' }), { textContent: v }));
  }
  const every = Math.ceil(items.length / 7);
  items.forEach((item, i) => {
    const x = left + slot * i + (slot - width) / 2;
    const height = y(0) - y(item.value), r = Math.min(4, height, width / 2);
    const g = s('g', { tabindex: '0', role: 'img', 'aria-label': `${item.title}: ${item.value} ${unit}` });
    if (height > 0) g.append(s('path', { class: `mark ${color}`, d: `M${x} ${y(0)}v${-(height - r)}q0 ${-r} ${r} ${-r}h${width - 2 * r}q${r} 0 ${r} ${r}v${height - r}z` }));
    g.append(s('rect', { class: 'hit', x: left + slot * i, y: top, width: slot, height: H - top - bottom }));
    const show = () => showTip(g, `${item.value} ${unit}`, item.title);
    g.addEventListener('pointerenter', show); g.addEventListener('focus', show);
    g.addEventListener('pointerleave', hideTip); g.addEventListener('blur', hideTip);
    svg.append(g);
    if (i % every === 0) svg.append(Object.assign(s('text', { x: left + slot * (i + 0.5), y: H - 6, 'text-anchor': 'middle' }), { textContent: item.label }));
  });
  // Draw at the real width so text never stretches.
  new ResizeObserver(([entry], observer) => {
    if (!svg.isConnected) { observer.disconnect(); return; }
    if (!entry.contentRect.width) return;
    const scale = entry.contentRect.width / W;
    svg.querySelectorAll('text').forEach((t) => { const cx = t.getAttribute('x'); t.setAttribute('transform', `translate(${cx} 0) scale(${1 / scale} 1) translate(${-cx} 0)`); });
  }).observe(svg);
  return h('div', {}, svg, h('details', { class: 'table-view' }, h('summary', {}, 'הצגה כטבלה'),
    h('table', {}, h('thead', {}, h('tr', {}, tableHead.map((t) => h('th', {}, t)))), h('tbody', {}, items.filter((i) => i.value).map((i) => h('tr', {}, h('td', {}, i.title), h('td', { class: 'num' }, i.value)))))));
}

/** Ranked horizontal bars; the value is always written out. items: [{ name, ratio 0..1, text }] */
export const bars = (items, color = '') => h('div', { class: 'bars' }, items.map((i) => h('div', { class: 'bar-row' },
  h('div', {}, h('b', {}, i.name), h('span', {}, i.text)), h('div', { class: 'track' }, h('div', { class: `fill ${color}`, 'width%': Math.max(0, Math.min(100, i.ratio * 100)) })))));
