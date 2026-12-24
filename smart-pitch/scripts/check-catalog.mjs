// Verifies that every file named in player/catalog.json exists, and ids are unique.
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '../..');
const { songs } = JSON.parse(fs.readFileSync(path.join(root, 'smart-pitch/player/catalog.json'), 'utf8'));
const problems = [];
if (new Set(songs.map((s) => s.id)).size !== songs.length) problems.push('duplicate id');
for (const song of songs) for (const key of ['src', 'fallback', 'cover', 'captions']) {
  const file = song[key];
  if (file && !file.startsWith('https:') && !fs.existsSync(path.join(root, file))) problems.push(`${song.id}.${key}: missing ${file}`);
}
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
console.log(`catalog OK: ${songs.length} songs, all referenced files exist`);
