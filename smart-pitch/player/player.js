// InMusic player. Playback behaviour is that of player-v2.js; the song list now comes from data.
import { createAnalytics } from './analytics.js';

const API_TIMEOUT_MS = 2500;
const api = (window.INMUSIC_PLAYER?.api || '').replace(/\/$/, '');
const token = new URLSearchParams(location.search).get('p');
const $ = (id) => document.getElementById(id);
const media = $('media'), seek = $('seek'), status = $('status');
const fmt = (s) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00');
const asset = (path) => (/^https:/.test(path) ? path : path.split('/').map(encodeURIComponent).join('/'));

let songs = [], trackEls = [], current = -1, seeking = false, triedFallback = false, playRequested = false;

const analytics = createAnalytics({ api, token, media, currentSong: () => songs[current] });

async function getJson(url, options) {
  const response = await fetch(url, options);
  return { status: response.status, body: await response.json() };
}
/** The API decides when it answers in time; otherwise the bundled catalog plays. */
async function loadCollection() {
  const bundled = getJson('catalog.json').then((r) => r.body.songs);
  bundled.catch(() => {});
  if (api) {
    try {
      const { status: code, body } = await getJson(`${api}${token ? `/v1/link/${encodeURIComponent(token)}` : '/v1/catalog'}`, { signal: AbortSignal.timeout(API_TIMEOUT_MS), credentials: 'same-origin' });
      if (code === 200 && body.songs.length) return { songs: body.songs, message: body.message, online: true };
      if (code === 404 || code === 410) return { inactive: true };
    } catch { /* offline: fall through */ }
  }
  return { songs: await bundled, online: false };
}

const WORDS = ['', 'יצירה מקורית אחת', 'שתי יצירות', 'שלוש יצירות', 'ארבע יצירות', 'חמש יצירות', 'שש יצירות', 'שבע יצירות', 'שמונה יצירות', 'תשע יצירות', 'עשר יצירות'];
function renderCollection() {
  const n = songs.length;
  const words = n === 1 ? WORDS[1] : `${WORDS[n] || `${n} יצירות`} מקוריות`;
  document.querySelectorAll('[data-works]').forEach((el) => { el.textContent = words; });
  $('hero-count').textContent = String(n).padStart(2, '0');
  $('count').textContent = n;
  trackEls = songs.map((song, i) => {
    const b = document.createElement('button');
    b.className = 'track'; b.type = 'button'; b.dataset.id = song.id;
    b.setAttribute('aria-label', `נגן ${song.title}`);
    const img = document.createElement('img');
    img.src = asset(song.cover); img.alt = ''; img.loading = 'lazy';
    const copy = document.createElement('div');
    const h = document.createElement('h3'); h.textContent = song.title;
    const p = document.createElement('p'); p.textContent = song.mood;
    const time = document.createElement('span'); time.className = 'track-time'; time.textContent = song.seconds ? fmt(song.seconds) : '';
    copy.append(h, p, time);
    const glyph = document.createElement('span');
    glyph.className = 'track-play'; glyph.textContent = '▶'; glyph.setAttribute('aria-hidden', 'true');
    b.append(img, copy, glyph);
    b.addEventListener('click', () => (i === current ? toggle() : load(i, true)));
    return b;
  });
  $('tracks').replaceChildren(...trackEls);
}

function updatePlay() {
  const playing = !media.paused && !media.ended;
  $('play').textContent = playing ? 'Ⅱ' : '▶';
  $('play').setAttribute('aria-label', playing ? 'השהה' : 'נגן');
  $('stage-play').hidden = playing;
  trackEls.forEach((b, i) => { b.querySelector('.track-play').textContent = i === current && playing ? 'Ⅱ' : '▶'; });
  status.textContent = playing ? 'מנגן כעת' : 'מוכן לניגון';
}
function setSource(path) { $('media-error').hidden = true; media.src = asset(path); media.load(); }
function load(i, autoplay = false) {
  analytics.songChanging();
  current = (i + songs.length) % songs.length;
  const s = songs[current];
  triedFallback = false; playRequested = autoplay;
  media.pause();
  media.replaceChildren();
  if (s.captions) {
    const track = document.createElement('track');
    Object.assign(track, { kind: 'subtitles', srclang: 'he', label: 'עברית', src: asset(s.captions), default: true });
    media.append(track);
  }
  media.poster = asset(s.cover);
  $('audio-cover').src = media.poster;
  $('current-title').textContent = s.title;
  $('elapsed').textContent = '0:00';
  $('duration').textContent = fmt(s.seconds);
  seek.value = 0;
  $('song-genre').textContent = s.genre ? `סגנון: ${s.genre}` : '';
  $('song-lyrics').textContent = s.lyrics || '';
  $('song-credits').textContent = s.credits || '';
  $('song-info').hidden = !(s.genre || s.lyrics || s.credits);
  trackEls.forEach((b, j) => b.setAttribute('aria-current', String(j === current)));
  history.replaceState(null, '', `#${s.id}`);
  setSource(s.src);
  updatePlay();
  if (autoplay) start();
}
function start() {
  playRequested = true;
  if (media.error) { triedFallback = false; setSource(songs[current].src); }
  media.play().catch(() => { if (!media.error) status.textContent = 'לחצו לניגון'; });
}
function toggle() { if (media.paused) start(); else { playRequested = false; media.pause(); } }
function setMode(audio) {
  media.style.opacity = audio ? '0' : '1';
  $('audio-cover').hidden = !audio;
  $('video-mode').setAttribute('aria-pressed', String(!audio));
  $('audio-mode').setAttribute('aria-pressed', String(audio));
  $('fullscreen').disabled = audio;
}

for (const id of ['play', 'stage-play', 'media', 'audio-cover']) $(id).addEventListener('click', toggle);
$('prev').addEventListener('click', () => load(current - 1, true));
$('next').addEventListener('click', () => load(current + 1, true));
$('audio-mode').addEventListener('click', () => setMode(true));
$('video-mode').addEventListener('click', () => setMode(false));
$('mute').addEventListener('click', () => {
  media.muted = !media.muted;
  $('mute').textContent = media.muted ? '×' : '◖))';
  $('mute').setAttribute('aria-label', media.muted ? 'בטל השתקה' : 'השתק');
});
$('volume').addEventListener('input', (e) => { media.volume = +e.target.value; media.muted = false; $('mute').textContent = '◖))'; });
$('fullscreen').addEventListener('click', () => {
  if (media.requestFullscreen) media.requestFullscreen().catch(() => {});
  else if (media.webkitEnterFullscreen) media.webkitEnterFullscreen();
});
media.addEventListener('loadedmetadata', () => { $('duration').textContent = fmt(media.duration); });
media.addEventListener('timeupdate', () => {
  if (!seeking && Number.isFinite(media.duration) && media.duration > 0) {
    seek.value = media.currentTime / media.duration * 1000;
    $('elapsed').textContent = fmt(media.currentTime);
  }
});
seek.addEventListener('input', () => { if (Number.isFinite(media.duration)) { seeking = true; $('elapsed').textContent = fmt(seek.value / 1000 * media.duration); } });
seek.addEventListener('change', () => { if (Number.isFinite(media.duration)) media.currentTime = seek.value / 1000 * media.duration; seeking = false; });
media.addEventListener('play', updatePlay);
media.addEventListener('pause', updatePlay);
media.addEventListener('ended', () => {
  analytics.songEnded();
  if ($('continuous').checked && current < songs.length - 1) load(current + 1, true); else updatePlay();
});
media.addEventListener('error', () => {
  const song = songs[current];
  if (song.fallback && !triedFallback) {
    triedFallback = true;
    setSource(song.fallback);
    if (playRequested) start();
    return;
  }
  $('media-error').hidden = false;
  status.textContent = 'שגיאה בניגון';
});

const NOTICE = 'inmusic-notice';
/** The notice only informs. Closing it stores that it was read; measuring still needs an explicit yes in the preferences. */
function setupConsent() {
  const box = $('consent'), notice = $('notice'), openers = [$('notice-privacy'), $('privacy-open')];
  const show = (open) => { box.hidden = !open; openers.forEach((b) => b.setAttribute('aria-expanded', String(open))); };
  const noticeRead = () => { try { return localStorage.getItem(NOTICE) === 'read'; } catch { return false; } };
  $('consent-text').textContent = token
    ? 'קיבלתם קישור אישי. באישורכם, נתוני ההאזנה ישויכו לפנייה שנשלחה אליכם ויעזרו לנו להציע יצירות מתאימות. המוזיקה פתוחה במלואה בכל בחירה.'
    : 'באישורכם נמדוד אילו יצירות הושמעו ולכמה זמן, בלי פרטים מזהים. המוזיקה פתוחה במלואה בכל בחירה.';
  const close = () => { show(false); notice.hidden = true; $('consent-status').textContent = ''; };
  $('notice-ok').addEventListener('click', () => { try { localStorage.setItem(NOTICE, 'read'); } catch { /* storage blocked */ } close(); });
  $('consent-yes').addEventListener('click', () => { analytics.grant(); close(); });
  $('consent-no').addEventListener('click', () => { analytics.deny(); close(); });
  $('privacy-open').hidden = false;
  for (const b of openers) b.addEventListener('click', () => {
    if (!box.hidden) return show(false);
    $('consent-delete').hidden = !analytics.hasData();
    show(true);
    $('consent-yes').focus();
  });
  $('consent-delete').addEventListener('click', async () => {
    const ok = await analytics.forget();
    $('consent-delete').hidden = ok;
    $('consent-status').textContent = ok ? 'הנתונים נמחקו והמדידה כבויה.' : 'המחיקה לא הושלמה. נסו שוב בעוד רגע.';
  });
  if (analytics.consent() === 'granted') analytics.start();
  else if (analytics.consent() !== 'denied') notice.hidden = noticeRead();
}

const collection = await loadCollection();
if (collection.inactive) $('inactive').hidden = false;
else {
  songs = collection.songs;
  renderCollection();
  if (collection.message) { $('greeting-text').textContent = collection.message; $('greeting').hidden = false; }
  const fromHash = songs.findIndex((s) => `#${s.id}` === location.hash);
  load(Math.max(fromHash, 0));
  if (collection.online) setupConsent();
}
