// Packs the private library.
//   node build.mjs            one offline page: dist/InMusic-Rehearsal.html
//   node build.mjs --cloud    dist/cloud: the page and the media files, for the password-protected Worker
// Songs, playbacks and lyrics live only in private/ and dist/, which git ignores.
import { readFile, writeFile, mkdir, rm, stat, mkdtemp } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import './src/transcript.js';

const here = import.meta.dirname, src = (f) => path.join(here, 'src', f);
const cloud = process.argv.includes('--cloud'), CHUNK = 2 * 1024 * 1024;
const libFile = path.join(here, 'private/library.json');
const outFile = path.join(here, cloud ? 'dist/cloud/files/page.html' : 'dist/InMusic-Rehearsal.html');
if (cloud) await rm(path.join(here, 'dist/cloud'), { recursive: true, force: true });
await mkdir(path.dirname(outFile), { recursive: true });
const TYPES = { '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.flac': 'audio/flac' };
const probe = (f) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_format', '-of', 'json', f])).format;
const b64 = async (f) => (await readFile(f)).toString('base64');

const lib = JSON.parse(await readFile(libFile, 'utf8')), assets = [], media = {};
async function embed(file) {
  const type = TYPES[path.extname(file).toLowerCase()], id = `asset-${assets.length}`;
  if (!type) throw new Error(`Unsupported file type: ${file}`);
  if (cloud) { // in parts, so that the Worker can answer a seek without reading the whole file
    const data = await readFile(file), key = createHash('sha256').update(data).digest('hex').slice(0, 24);
    media[key] = { type, size: data.length, chunk: CHUNK };
    for (let i = 0; i * CHUNK < data.length; i++) await writeFile(path.join(path.dirname(outFile), `${key}.${i}`), data.subarray(i * CHUNK, (i + 1) * CHUNK));
    return { url: `/media/${key}` };
  }
  assets.push(`<script type="text/plain" id="${id}">${await b64(file)}</script>`);
  return { id, type };
}
const temp = await mkdtemp(path.join(tmpdir(), 'covers-'));
/** A large cover is served as a 1280-pixel copy; the original stays as it is. */
async function cover(file) {
  if ((await stat(file)).size < 300_000) return file;
  const small = path.join(temp, `${path.basename(file)}.jpg`);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', file, '-vf', "scale='min(1280,iw)':-2", '-q:v', '3', small]);
  return small;
}
const songs = [];
for (const s of lib.songs) {
  const at = (f) => path.resolve(path.dirname(libFile), f);
  if (!s.transcript && !cloud) continue; // the offline page holds only complete songs
  const transcript = s.transcript ? InMusicTranscript.read(JSON.parse(await readFile(at(s.transcript), 'utf8'))) : null;
  // The studio writes the recording and the transcript revision into every clip: they must be the same ones.
  const clip = probe(at(s.video)), note = clip.tags?.comment || '';
  if (transcript && (!note.includes(transcript.sha.slice(0, 16)) || !note.includes(`Transcript revision: ${transcript.rev}`))) throw new Error(`${s.id}: the clip was not made from this recording and transcript revision (${note || 'no studio signature'})`);
  if (s.playback && Math.abs(+probe(at(s.playback)).duration - (transcript?.duration ?? +clip.duration)) > 0.25) throw new Error(`${s.id}: the playback length does not match the recording`);
  songs.push({ id: s.id, title: s.title, subtitle: s.subtitle, duration: +clip.duration, transcript, cover: await embed(await cover(at(s.cover))), video: await embed(at(s.video)), playback: s.playback ? await embed(at(s.playback)) : null });
  console.log(`${s.id}: ${transcript ? `${transcript.lines.length} lines, word times in ${transcript.lines.filter((l) => l.w).length}` : 'no transcript yet'}, playback ${s.playback ? 'packed' : 'missing'}`);
}
const font = async (set, weight, range) => `@font-face{font-family:Heebo;font-weight:${weight};unicode-range:${range};src:url(data:font/woff2;base64,${await b64(src(`assets/heebo-${set}-${weight}-normal.woff2`))}) format("woff2")}`;
const HE = 'U+0590-05FF,U+200C-2010,U+20AA,U+25CC,U+FB1D-FB4F', LA = 'U+0000-00FF,U+2013-2014,U+2018-201E,U+2026,U+2212';
const fonts = (await Promise.all([font('hebrew', 400, HE), font('hebrew', 700, HE), font('latin', 400, LA), font('latin', 700, LA)])).join('');
const parts = {
  '/*{{style}}*/': fonts + await readFile(src('style.css'), 'utf8'),
  '{{self}} data: blob:; media-src {{self}}': cloud ? "'self' data: blob:; media-src 'self'" : 'data: blob:; media-src',
  '{{connect}}': cloud ? " connect-src 'self';" : '',
  '{{logo}}': `data:image/webp;base64,${await b64(src('assets/logo.webp'))}`,
  '{{library}}': JSON.stringify({ singer: lib.singer, singerId: lib.singerId, songs }).replace(/</g, '\\u003c'),
  '<!--{{assets}}-->': assets.join('\n'),
  '/*{{transcript}}*/': await readFile(src('transcript.js'), 'utf8'),
  '/*{{lyrics}}*/': await readFile(src('lyrics.js'), 'utf8'),
  '/*{{order}}*/': await readFile(src('order.js'), 'utf8'),
  '/*{{player}}*/': await readFile(src('player.js'), 'utf8'),
};
let html = await readFile(src('index.html'), 'utf8');
for (const [mark, value] of Object.entries(parts)) { if (html.split(mark).length !== 2) throw new Error(`Template mark ${mark}`); html = html.replace(mark, () => value); }
await writeFile(outFile, html);
if (cloud) await writeFile(path.join(here, 'dist/cloud/media.json'), JSON.stringify(media));
console.log(`${outFile}  ${(html.length / 1e6).toFixed(1)} MB`);
