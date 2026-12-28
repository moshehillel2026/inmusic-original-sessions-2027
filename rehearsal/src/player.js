// InMusic private rehearsal player. Playback core: smart-pitch/player/player.js, without analytics and without a server.
// The page never sends anything: its security policy allows only its own media, and no requests from scripts.
(() => {
  const $ = (id) => document.getElementById(id), all = (q) => [...document.querySelectorAll(q)];
  const video = $('media'), playback = $('playback'), status = $('status'), panel = $('lyrics'), list = $('lines');
  const LIB = JSON.parse($('library-data').textContent);
  const SIZE = { min: 16, max: 80, step: 2 }, small = matchMedia('(max-width:899px)').matches;
  const fmt = (s) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00');

  const prefs = { size: 26, fullSize: small ? 32 : 44, follow: true, video: !small, continuous: true };
  try { Object.assign(prefs, JSON.parse(localStorage.getItem('inmusic-rehearsal') || '{}')); } catch { /* storage blocked */ }
  const save = () => { try { localStorage.setItem('inmusic-rehearsal', JSON.stringify(prefs)); } catch { /* storage blocked */ } };

  // ---- media: a file behind the login (cloud build), or packed into the page (offline build)
  const urls = new Map();
  function asset(ref) {
    if (!ref) return '';
    if (ref.url) return ref.url;
    if (!urls.has(ref.id)) {
      const node = $(ref.id), bin = atob(node.textContent.trim()), bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      node.remove();
      urls.set(ref.id, URL.createObjectURL(new Blob([bytes], { type: ref.type })));
    }
    return urls.get(ref.id);
  }

  // ---- one clock: the clip for the original song, the audio file for the playback
  let song = null, source = 'original', full = false, seeking = false, raf = 0, lock = null, muted = false;
  const clock = () => (source === 'playback' ? playback : video);
  const playing = () => !clock().paused && !clock().ended;
  const lyrics = createLyrics({ list, isPlaying: playing, seekTo });
  const videoShown = () => prefs.video && !full;

  /** With the playback the clip has no sound and follows the audio (same correction as syncVids in V0.7.0). */
  function followVideo() {
    if (source !== 'playback') return;
    if (!playing() || !videoShown()) {
      if (!video.paused) video.pause();
      if (videoShown() && Math.abs(video.currentTime - playback.currentTime) > 0.05 && !video.seeking) video.currentTime = playback.currentTime;
      return;
    }
    const d = video.currentTime - playback.currentTime;
    if (video.paused || Math.abs(d) > 0.25) {
      if (video.seeking) return;
      video.currentTime = playback.currentTime + 0.06; video.playbackRate = 1;
      if (video.paused) video.play().catch(() => {});
    } else video.playbackRate = 1 - Math.max(-0.12, Math.min(0.12, d * 1.5));
  }
  function frame() {
    const c = clock(), t = c.currentTime;
    if (!seeking) {
      const len = c.duration || song.duration;
      all('[data-seek]').forEach((x) => { x.value = len ? t / len * 1000 : 0; x.style.setProperty('--p', `${len ? t / len * 100 : 0}%`); });
      all('[data-elapsed]').forEach((x) => { x.textContent = fmt(t); });
    }
    lyrics.frame(t);
    followVideo();
  }
  function tick() { cancelAnimationFrame(raf); frame(); if (playing()) raf = requestAnimationFrame(tick); }

  async function awake(on) { // the screen stays on while singing
    try {
      if (on && !lock) { lock = await navigator.wakeLock?.request('screen'); lock?.addEventListener('release', () => { lock = null; }); }
      else if (!on) await lock?.release();
    } catch { /* not supported, or the page is hidden */ }
  }
  function updatePlay() {
    const on = playing();
    document.body.classList.toggle('playing', on);
    all('[data-play]').forEach((b) => b.setAttribute('aria-label', on ? 'השהיה' : 'ניגון'));
    $('stage-play').hidden = on;
    awake(on);
    tick();
  }
  const say = (text = '', bad = false) => { status.textContent = text; status.classList.toggle('bad', bad); };
  const start = () => clock().play().catch(() => { if (!clock().error) say('לחצו שוב על ניגון'); });
  const toggle = () => (playing() ? clock().pause() : start());
  function seekTo(t) { clock().currentTime = t; frame(); }

  function setSource(next) {
    if (next === source) return;
    const was = clock(), t = was.currentTime, on = playing();
    was.pause();
    source = next;
    video.playbackRate = 1;
    applyMute();
    clock().currentTime = Math.min(t, (clock().duration || Infinity) - 0.05);
    showSource(); showLength();
    if (on) start();
    frame();
  }
  /** One mode at a time: original song (cover), karaoke clip (original sound) or playback. The full-screen bar chooses the sound only. */
  function showSource() {
    all('.mini [data-source]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.source === source)));
    const mode = source === 'original' && prefs.video ? 'karaoke' : source;
    all('.player [data-source]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.source === mode)));
    $('video-toggle').setAttribute('aria-pressed', String(mode === 'karaoke'));
    all('[data-source=playback]').forEach((b) => b.classList.toggle('missing', !song.playbackUrl));
  }
  const showLength = () => all('[data-duration]').forEach((x) => { x.textContent = fmt(clock().duration || song.duration); });
  function applyMute() {
    video.muted = muted || source === 'playback'; playback.muted = muted;
    $('mute').setAttribute('aria-pressed', String(muted)); $('mute').setAttribute('aria-label', muted ? 'ביטול השתקה' : 'השתקה');
  }

  // ---- library, in the singer's own order
  const store = InMusicOrder.store(LIB.singerId);
  let order = InMusicOrder.arrange(LIB.songs, store.first);
  const songList = $('songs'), rowOf = new Map();
  const neighbour = (d) => order[order.indexOf(song) + d];

  function load(next) {
    [video, playback].forEach((m) => m.pause());
    song = next;
    video.src = asset(song.video); video.poster = asset(song.cover);
    song.playbackUrl ||= asset(song.playback);
    if (song.playbackUrl) playback.src = song.playbackUrl; else { playback.removeAttribute('src'); source = 'original'; }
    all('[data-cover]').forEach((x) => { x.src = asset(song.cover); });
    all('[data-title]').forEach((x) => { x.textContent = song.title; });
    $('subtitle').textContent = song.subtitle || '';
    lyrics.load(song.transcript?.lines || []);
    if (!song.transcript) list.replaceChildren(Object.assign(document.createElement('p'), { className: 'empty', textContent: 'המילים של השיר הזה עדיין לא יובאו ממערכת התמלול.' }));
    applyMute(); showSource(); showLength(); showTiming(); showOrder(); say(); updatePlay();
  }
  function go(d, play = playing()) { const n = neighbour(d); if (n) { load(n); if (play) start(); } }
  function showOrder() {
    order.forEach((s, i) => {
      const row = rowOf.get(s);
      row.querySelector('.song').setAttribute('aria-current', String(s === song));
      row.querySelector('[data-move="-1"]').setAttribute('aria-disabled', String(i === 0));
      row.querySelector('[data-move="1"]').setAttribute('aria-disabled', String(i === order.length - 1));
    });
    $('prev').disabled = !neighbour(-1); $('next').disabled = !neighbour(1);
  }
  const icon = (id) => { const t = document.createElement('template'); t.innerHTML = `<svg><use href="#${id}"/></svg>`; return t.content; };
  function button(cls, label, id, move) {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: cls, title: label });
    b.setAttribute('aria-label', label); if (move) b.dataset.move = move; b.append(icon(id));
    return b;
  }
  for (const s of LIB.songs) {
    const row = Object.assign(document.createElement('div'), { className: 'row' }), b = document.createElement('button');
    row.setAttribute('role', 'listitem'); b.type = 'button'; b.className = 'song';
    const text = document.createElement('span');
    text.append(Object.assign(document.createElement('strong'), { textContent: s.title }), Object.assign(document.createElement('small'), { textContent: fmt(s.duration) }));
    b.append(Object.assign(document.createElement('img'), { src: asset(s.cover), alt: '' }), text);
    b.addEventListener('click', () => { if (s !== song) load(s); start(); });
    row.append(button('handle', `גרירת «${s.title}» לשינוי הסדר`, 'i-grip'), b, button('move', `העלאת «${s.title}»`, 'i-up', '-1'), button('move', `הורדת «${s.title}»`, 'i-down', '1'));
    rowOf.set(s, row);
  }
  songList.append(...order.map((s) => rowOf.get(s)));
  InMusicOrder.sortable(songList, {
    async changed(row) {
      order = [...songList.children].map((r) => LIB.songs.find((s) => rowOf.get(s) === r));
      showOrder();
      const moved = LIB.songs.find((s) => rowOf.get(s) === row), where = `«${moved.title}» במקום ${order.indexOf(moved) + 1} מתוך ${order.length}`;
      $('order-status').textContent = where;
      const saved = await store.save(order.map((s) => s.id));
      $('order-status').textContent = `${where}. ${{ cloud: 'הסדר נשמר', device: 'הסדר נשמר במכשיר הזה' }[saved] || 'הסדר לא נשמר'}`;
    },
  });
  function setSorting(on) {
    document.body.classList.toggle('sorting', on);
    $('sort').setAttribute('aria-pressed', String(on)); $('sort').textContent = on ? 'סיום' : 'שינוי סדר';
    $('order-status').textContent = on ? 'גררו את הידית, או השתמשו בחצים. הסדר נשמר אוטומטית.' : '';
  }
  $('sort').hidden = LIB.songs.length < 2;
  $('singer').textContent = LIB.singer || '';
  $('count').textContent = LIB.songs.length === 1 ? 'שיר אחד' : `${LIB.songs.length} שירים`;

  // ---- prototype only: files that were not packed into this page. They stay on this device.
  function showTiming() {
    if (!song.transcript) { $('timing').hidden = true; return; }
    const L = song.transcript.lines, n = L.filter((l) => l.w).length;
    $('timing').hidden = n === L.length;
    $('timing-text').textContent = `תזמון מילים זמין ב-${n} מתוך ${L.length} שורות. ביתר מודגשת השורה כולה.`;
  }
  $('transcript-file').addEventListener('change', async (e) => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    try {
      let data;
      try { data = JSON.parse(await file.text()); } catch { throw new Error('הקובץ אינו JSON. יש לבחור את קובץ ה-JSON מתוך הייצוא של מערכת התמלול'); }
      const next = InMusicTranscript.read(data);
      if (next.sha !== song.transcript.sha) throw new Error('התמלול בקובץ שייך להקלטה אחרת');
      song.transcript = next; lyrics.load(next.lines); showTiming(); frame();
      say(`התמלול המאושר נטען (גרסה ${next.rev})`);
    } catch (err) { say(err.message, true); }
  });
  $('playback-file').addEventListener('change', (e) => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    const url = URL.createObjectURL(file), probe = new Audio();
    const fail = (text) => { probe.onerror = null; probe.removeAttribute('src'); probe.load(); URL.revokeObjectURL(url); say(text, true); }; // stop reading before the address goes
    probe.onerror = () => fail('לא ניתן לנגן את הקובץ. נסו WAV, MP3 או M4A');
    probe.onloadedmetadata = () => {
      const near = [song.transcript?.duration ?? song.duration, song.duration].some((d) => Math.abs(probe.duration - d) <= 0.25);
      if (!near) return fail(`אורך הפלייבק ${fmt(probe.duration)} אינו תואם לשיר (${fmt(song.duration)}), ולכן המילים לא יהיו מסונכרנות`);
      song.playbackUrl = url; playback.src = url;
      playback.addEventListener('loadedmetadata', () => { setSource('playback'); say('הפלייבק צורף'); }, { once: true });
      playback.load();
    };
    probe.src = url;
  });

  // ---- lyrics panel
  const sizeKey = () => (full ? 'fullSize' : 'size');
  function setSize(d = 0) {
    prefs[sizeKey()] = Math.max(SIZE.min, Math.min(SIZE.max, prefs[sizeKey()] + d));
    const v = prefs[sizeKey()];
    list.style.fontSize = `${v}px`; $('size').textContent = v;
    $('smaller').disabled = v <= SIZE.min; $('larger').disabled = v >= SIZE.max;
    if (d) save();
    lyrics.scroll(false);
  }
  function setFull(on) {
    if (on === full) return;
    full = on;
    panel.classList.toggle('full', on); document.body.classList.toggle('has-full', on);
    $('full').setAttribute('aria-pressed', String(on)); $('full').setAttribute('aria-label', on ? 'יציאה ממסך מלא' : 'מילים במסך מלא');
    $('full').title = $('full').getAttribute('aria-label');
    all('main > :not(#lyrics), header').forEach((x) => { x.inert = on; });
    if (on) panel.requestFullscreen?.().catch(() => {});             // the panel covers the page also where this is refused (iPhone)
    else if (document.fullscreenElement) document.exitFullscreen();
    setSize(); frame();
  }
  function setVideo(on) {
    prefs.video = on; save();
    document.body.classList.toggle('no-video', !on);
    showSource(); frame(); lyrics.scroll(false);
  }

  // ---- controls
  all('[data-play], #stage-play').forEach((b) => b.addEventListener('click', toggle));
  video.addEventListener('click', toggle); $('stage-cover').addEventListener('click', toggle);
  all('[data-source]').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.source === 'playback' && !song.playbackUrl) $('playback-file').click();
    else { setSource(b.dataset.source); if (source === 'original' && b.closest('.player')) setVideo(false); }
  }));
  all('[data-back]').forEach((b) => b.addEventListener('click', () => seekTo(Math.max(0, clock().currentTime - 10))));
  $('prev').addEventListener('click', () => go(-1)); $('next').addEventListener('click', () => go(1));
  $('sort').addEventListener('click', () => setSorting(!document.body.classList.contains('sorting')));
  $('continuous').addEventListener('change', (e) => { prefs.continuous = e.target.checked; save(); });
  $('mute').addEventListener('click', () => { muted = !muted; applyMute(); });
  $('volume').addEventListener('input', (e) => { video.volume = playback.volume = +e.target.value; muted = false; applyMute(); });
  $('video-toggle').addEventListener('click', () => { setSource('original'); setVideo(true); });
  $('smaller').addEventListener('click', () => setSize(-SIZE.step));
  $('larger').addEventListener('click', () => setSize(SIZE.step));
  $('follow').addEventListener('change', (e) => { prefs.follow = e.target.checked; save(); lyrics.setFollow(prefs.follow); });
  $('full').addEventListener('click', () => setFull(!full));
  $('transcript-pick').addEventListener('click', () => $('transcript-file').click());
  all('[data-seek]').forEach((x) => {
    const at = () => x.value / 1000 * (clock().duration || song.duration);
    x.addEventListener('input', () => { seeking = true; x.style.setProperty('--p', `${x.value / 10}%`); all('[data-elapsed]').forEach((e) => { e.textContent = fmt(at()); }); });
    x.addEventListener('change', () => { seeking = false; seekTo(at()); });
  });
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) setFull(false); else lyrics.scroll(false); });
  document.addEventListener('click', (e) => { if (e.detail > 0) e.target.closest?.('button')?.blur(); }); // space keeps meaning play / pause
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if (full) setFull(false); else setSorting(false); }
    if (e.code === 'Space' && !e.target.closest('button, input')) { e.preventDefault(); toggle(); }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && playing()) awake(true); });
  for (const m of [video, playback]) {
    const mine = (fn) => () => { if (m === clock()) fn(); };
    m.addEventListener('ended', mine(() => { if (prefs.continuous && neighbour(1)) go(1, true); }));
    ['play', 'pause', 'ended'].forEach((n) => m.addEventListener(n, mine(updatePlay)));
    ['seeked', 'timeupdate'].forEach((n) => m.addEventListener(n, mine(() => { if (!playing()) frame(); })));
    m.addEventListener('loadedmetadata', mine(showLength));
    m.addEventListener('error', mine(() => { if (m.getAttribute('src')) say('לא ניתן לנגן את הקובץ', true); }));
  }
  new ResizeObserver(() => lyrics.scroll(false)).observe(list);

  $('follow').checked = prefs.follow; lyrics.setFollow(prefs.follow);
  $('continuous').checked = prefs.continuous;
  load(order[0]); setVideo(prefs.video); setSize();
})();
