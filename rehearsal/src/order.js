// The singer's own order of the songs. The catalogue is never changed: only a list of song ids is kept.
(() => {
  /** Saved order first; songs that were added to the catalogue since then follow, in catalogue order. */
  const arrange = (songs, ids) => {
    const known = (ids || []).map((id) => songs.find((s) => s.id === id)).filter((s, i, a) => s && a.indexOf(s) === i);
    return [...known, ...songs.filter((s) => !known.includes(s))];
  };

  /** Kept with the singer in the cloud, and on this device as a copy for when there is no connection. */
  function store(singer) {
    const cell = `inmusic-rehearsal-order:${singer}`, cloud = document.querySelector('meta[name=song-order]').content;
    let local = null, queue = Promise.resolve();
    try { local = JSON.parse(localStorage.getItem(cell)); } catch { /* storage blocked */ }
    const keep = (order, pending) => { try { localStorage.setItem(cell, JSON.stringify({ order, pending })); return true; } catch { return false; } };
    async function send(order) {
      const r = await fetch('/order', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(order) });
      if (!r.ok) throw new Error(String(r.status));
    }
    /** 'cloud' | 'device' | '' */
    const save = (order) => {
      const kept = keep(order, cloud !== 'offline');
      if (cloud === 'offline') return Promise.resolve(kept ? 'device' : '');
      queue = queue.then(() => send(order)).then(() => { keep(order, false); return 'cloud'; }, () => (kept ? 'device' : ''));
      return queue;
    };
    let first = cloud === 'offline' || local?.pending ? local?.order : cloud.split(',').filter(Boolean);
    if (cloud !== 'offline' && local?.pending) save(local.order);
    return { first, save };
  }

  /** Drag by the handle (mouse, touch, pen), arrow keys on the handle, or the up / down buttons. */
  function sortable(list, { changed }) {
    const rows = () => [...list.children];
    // The neighbour moves, never the row itself: the row keeps its focus and the pointer.
    const step = (row, d) => { const other = d < 0 ? row.previousElementSibling : row.nextElementSibling; if (!other) return false; if (d < 0) row.after(other); else row.before(other); return true; };
    const move = (row, d) => { if (step(row, d)) { row.scrollIntoView({ block: 'nearest' }); changed(row); } };
    list.addEventListener('click', (e) => { const b = e.target.closest('[data-move]'); if (b) move(b.closest('.row'), +b.dataset.move); });
    list.addEventListener('keydown', (e) => {
      const d = { ArrowUp: -1, ArrowDown: 1 }[e.key];
      if (d && e.target.closest('.handle')) { e.preventDefault(); move(e.target.closest('.row'), d); }
    });
    list.addEventListener('pointerdown', (e) => {
      const handle = e.target.closest('.handle');
      if (!handle || e.button) return;
      e.preventDefault();
      const row = handle.closest('.row'), before = rows();
      let y = e.clientY, raf = 0;
      const box = () => { const r = list.getBoundingClientRect(); return { top: Math.max(0, r.top), bottom: Math.min(innerHeight, r.bottom) }; };
      const top0 = () => row.offsetTop - list.scrollTop + list.getBoundingClientRect().top;
      const grab = e.clientY - top0();
      handle.setPointerCapture(e.pointerId); row.classList.add('dragged');
      const place = () => {
        const mid = y - grab + row.offsetHeight / 2;
        for (let o; (o = row.previousElementSibling) && mid < top0() - o.offsetHeight / 2;) step(row, -1);
        for (let o; (o = row.nextElementSibling) && mid > top0() + row.offsetHeight + o.offsetHeight / 2;) step(row, 1);
        row.style.transform = `translateY(${y - grab - top0()}px)`;
      };
      const loop = () => { // near the edge the list scrolls
        const b = box(), v = y < b.top + 40 ? -7 : y > b.bottom - 40 ? 7 : 0;
        if (v) { const s = list.scrollTop; list.scrollTop += v; if (s !== list.scrollTop) place(); }
        raf = requestAnimationFrame(loop);
      };
      const onMove = (m) => { y = m.clientY; place(); };
      const end = (m) => {
        cancelAnimationFrame(raf); handle.removeEventListener('pointermove', onMove);
        ['pointerup', 'pointercancel'].forEach((n) => handle.removeEventListener(n, end));
        row.classList.remove('dragged'); row.style.transform = '';
        if (m.type === 'pointercancel') list.append(...before);
        else if (rows().some((r, i) => r !== before[i])) changed(row);
      };
      handle.addEventListener('pointermove', onMove);
      ['pointerup', 'pointercancel'].forEach((n) => handle.addEventListener(n, end));
      loop();
    });
  }
  globalThis.InMusicOrder = { arrange, store, sortable };
})();
