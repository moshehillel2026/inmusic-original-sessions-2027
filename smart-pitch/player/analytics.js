// Listening measurement. Does nothing at all until the listener agrees.
// Any failure here is swallowed: playback never depends on this module.
const CONSENT = 'inmusic-consent';
const VISITOR = 'inmusic-visitor';
const VISIT = 'inmusic-visit';
const VISIT_GAP_MS = 30 * 60_000;
const REPORT_MS = 15_000;

const newId = () => crypto.randomUUID();
const store = {
  get(area, key) { try { return area.getItem(key); } catch { return null; } },
  set(area, key, value) { try { area.setItem(key, value); } catch { /* storage blocked */ } },
  remove(area, key) { try { area.removeItem(key); } catch { /* storage blocked */ } },
};
function device() {
  if (!matchMedia('(pointer: coarse)').matches) return 'desktop';
  return Math.min(screen.width, screen.height) >= 600 ? 'tablet' : 'mobile';
}

export function createAnalytics({ api, token, media, currentSong }) {
  let visit = null;      // Promise<boolean> once the visit was reported
  let play = null;       // the playback being measured
  let seq = Number(store.get(sessionStorage, `${VISIT}-seq`)) || 0;
  let last = null;       // { position, clock } of the previous progress sample
  let reportedAt = 0;

  const consent = () => store.get(localStorage, CONSENT);
  const active = () => consent() === 'granted' && !navigator.webdriver;

  function visitorId() {
    let id = store.get(localStorage, VISITOR);
    if (!id) store.set(localStorage, VISITOR, id = newId());
    return id;
  }
  // A refresh, or a return within 30 minutes in the same tab, continues the same visit.
  function visitId() {
    const saved = JSON.parse(store.get(sessionStorage, VISIT) || 'null');
    const fresh = saved && Date.now() - saved.at < VISIT_GAP_MS && saved.token === token;
    const id = fresh ? saved.id : newId();
    if (!fresh) { seq = 0; visit = null; }
    store.set(sessionStorage, VISIT, JSON.stringify({ id, token, at: Date.now() }));
    return id;
  }
  // text/plain keeps this a simple request; keepalive lets the final report survive closing the page.
  const pending = new Set();
  function post(path, body) {
    const request = send(path, body);
    pending.add(request);
    request.finally(() => pending.delete(request));
    return request;
  }
  const send = (path, body) => fetch(api + path, {
    method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'text/plain' }, keepalive: true, credentials: 'same-origin', referrerPolicy: 'no-referrer',
  }).then((r) => r.ok, () => false);

  function openVisit() {
    if (!active() || document.prerendering || document.visibilityState !== 'visible') return Promise.resolve(false);
    const sid = visitId();
    visit ??= post('/v1/session', { consent: true, sid, vid: visitorId(), token, device: device() }).then((ok) => { if (!ok) visit = null; return ok; });
    return visit;
  }
  async function report(reason) {
    if (!play || !active()) return;
    play.reason = reason;
    reportedAt = Date.now();
    const p = play;
    const body = { sid: p.sid, pid: p.pid, song: p.song, seq: p.seq, duration: p.duration, listened: p.listened, covered: p.covered.size, position: p.position, reason };
    if (p.visitOpen) return void post('/v1/play', body);
    if (await openVisit() && active()) { p.visitOpen = true; post('/v1/play', body); }
  }

  function begin() {
    const song = currentSong();
    if (!active() || play || !song || !Number.isFinite(media.duration)) return;
    const sid = visitId();
    seq += 1;
    store.set(sessionStorage, `${VISIT}-seq`, seq);
    play = { sid, pid: newId(), song: song.id, seq, duration: media.duration, listened: 0, covered: new Set(), position: media.currentTime, reason: 'playing', visitOpen: false };
    last = { position: media.currentTime, clock: performance.now() };
    report('playing');
  }
  /** Adds only sound that was really heard: no seeking, no muted playback. */
  function sample() {
    if (!play) return;
    const now = { position: media.currentTime, clock: performance.now() };
    const step = last && !media.seeking ? now.position - last.position : 0;
    const possible = last ? (now.clock - last.clock) / 1000 * media.playbackRate + 0.75 : 0;
    if (step > 0 && step <= possible && !media.muted && media.volume > 0) {
      play.listened += step;
      const end = Math.min(now.position, play.duration);
      for (let s = Math.floor(last.position); s < end; s += 1) play.covered.add(s);
    }
    play.position = now.position;
    last = now;
    if (!media.paused && Date.now() - reportedAt > REPORT_MS) { visitId(); report('playing'); }
  }
  function finish(reason) {
    if (!play) return;
    report(reason);
    play = null;
    last = null;
  }

  media.addEventListener('playing', () => { begin(); if (play) last = { position: media.currentTime, clock: performance.now() }; });
  media.addEventListener('timeupdate', sample);
  media.addEventListener('seeking', () => { last = null; });
  media.addEventListener('seeked', () => { last = { position: media.currentTime, clock: performance.now() }; });
  media.addEventListener('pause', () => { if (play && !media.ended) { sample(); report('paused'); } });
  addEventListener('pagehide', () => { if (play) { sample(); report('left'); } });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') openVisit();
    else if (play && !media.paused) { sample(); report('playing'); }
  });

  return {
    consent,
    start: openVisit,
    songEnded() { sample(); finish('ended'); },
    songChanging() { finish('switched'); },
    async grant() {
      store.set(localStorage, CONSENT, 'granted');
      await openVisit();
      if (!media.paused) begin();
    },
    deny() {
      play = null; visit = null;
      store.set(localStorage, CONSENT, 'denied');
      // The random id stays only while there is collected data it can still delete.
    },
    hasData: () => Boolean(store.get(localStorage, VISITOR)),
    async forget() {
      const vid = store.get(localStorage, VISITOR);
      play = null; visit = null;
      // Stop measuring first, then let reports already on their way arrive, so none can land after the deletion.
      store.set(localStorage, CONSENT, 'denied');
      while (pending.size) await Promise.allSettled([...pending]);
      if (vid && !(await post('/v1/forget', { vid }))) return false;
      store.remove(localStorage, VISITOR);
      store.remove(sessionStorage, VISIT);
      store.remove(sessionStorage, `${VISIT}-seq`);
      return true;
    },
  };
}
