// Synchronised lyrics. The behaviour is that of rehearsal.js in Transcription Studio V0.7.0, without the studio around it.
(() => {
  const TAIL = 0.35;   // a line stays lit this long after its end (visual.js segAt)
  const HOLD = 4000;   // scrolling by hand pauses the automatic scroll
  const ANCHOR = 0.28; // the active line sits in the upper part, so the next lines are visible ahead

  globalThis.createLyrics = ({ list, seekTo, isPlaying }) => {
    let rows = [], active = null, wordI = -1, anchor = null, hold = 0, held = false, follow = true;

    function load(lines) {
      active = anchor = null; wordI = -1; hold = 0; held = false;
      rows = lines.map((line) => {
        const el = document.createElement('button');
        el.type = 'button'; el.className = 'line';
        let words = null;
        if (line.w) {
          words = line.w.map(([text]) => Object.assign(document.createElement('span'), { className: 'word', textContent: text }));
          words.forEach((w, i) => el.append(...(i ? [' ', w] : [w])));
        } else el.textContent = line.t;
        el.addEventListener('click', (e) => { hold = 0; seekTo(line.s); scroll(); if (e.detail > 0) el.blur(); });
        return { line, el, words };
      });
      list.replaceChildren(...rows.map((r) => r.el));
      list.scrollTop = 0;
    }
    function rowAt(t) {
      let lo = 0, hi = rows.length - 1, k = -1;
      while (lo <= hi) { const m = (lo + hi) >> 1; if (rows[m].line.s <= t) { k = m; lo = m + 1; } else hi = m - 1; }
      return k >= 0 && t <= rows[k].line.e + TAIL ? rows[k] : null;
    }
    function frame(t) {
      const r = rowAt(t);
      let wi = -1;
      if (r?.words) r.line.w.forEach((w, i) => { if (w[1] <= t) wi = i; });
      if (r !== active) {
        active?.el.classList.remove('on'); active?.el.removeAttribute('aria-current'); active?.words?.[wordI]?.classList.remove('on');
        active = r; wordI = -1;
        r?.el.classList.add('on'); r?.el.setAttribute('aria-current', 'true');
      }
      if (r && wi !== wordI) { r.words?.[wordI]?.classList.remove('on'); r.words?.[wi]?.classList.add('on'); wordI = wi; }
      // Between lines, and in an instrumental part, the panel already moves to the next line.
      const a = r || rows.find((x) => x.line.s > t) || rows.at(-1);
      if (a !== anchor) {
        anchor?.el.classList.remove('next'); anchor = a;
        const n = rows.indexOf(a);
        rows.forEach((x, i) => x.el.classList.toggle('past', i < n));
        if (performance.now() >= hold) scroll(); else held = true;
      } else if (held && performance.now() >= hold && isPlaying()) scroll();
      anchor?.el.classList.toggle('next', !r && anchor.line.s > t);
    }
    function scroll(smooth = true) { // the panel only, never the page
      held = false;
      if (!anchor || !follow) return;
      const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
      list.scrollTo({ top: Math.max(0, anchor.el.offsetTop - list.clientHeight * ANCHOR), behavior: smooth && !calm ? 'smooth' : 'auto' });
    }
    const byHand = () => { hold = performance.now() + HOLD; held = true; };
    list.addEventListener('wheel', byHand, { passive: true });
    list.addEventListener('touchmove', byHand, { passive: true });
    list.addEventListener('pointerdown', (e) => { if (e.target === list) byHand(); }); // the scroll bar
    list.addEventListener('keydown', (e) => { if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key)) byHand(); });

    return { load, frame, scroll, setFollow(on) { follow = on; hold = 0; if (on) scroll(); } };
  };
})();
