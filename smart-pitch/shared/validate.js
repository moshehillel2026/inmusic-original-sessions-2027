import { RECIPIENT_TYPES, CHANNELS, STATUSES, SONG_STATUSES } from './domain.js';

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (message) => { throw new HttpError(400, message); };

export function text(value, label, max, { required = false } = {}) {
  if (value == null) value = '';
  if (typeof value !== 'string') bad(`${label}: ערך לא תקין`);
  value = value.trim();
  if (required && !value) bad(`${label}: שדה חובה`);
  if (value.length > max) bad(`${label}: עד ${max} תווים`);
  return value;
}
export function oneOf(value, list, label) {
  if (!list.includes(value)) bad(`${label}: ערך לא תקין`);
  return value;
}
export function dateOrNull(value, label) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) bad(`${label}: תאריך לא תקין`);
  return value;
}
export function numberIn(value, label, min, max) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) bad(`${label}: מספר לא תקין`);
  return value;
}
export const isId = (value) => typeof value === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(value);

/** https address, or a path inside the player site. Blocks javascript:, data:, //host and ../ */
export function assetUrl(value, label, required = false) {
  const v = text(value, label, 500, { required });
  if (!v) return null;
  if (/^https:\/\/[^\s"'<>]+$/.test(v)) return v;
  if (/^[^:/\\?#][^:\\?#]*$/.test(v) && !v.split('/').includes('..') && !v.includes('//')) return v;
  return bad(`${label}: יש להזין כתובת https או נתיב יחסי בתוך אתר הנגן`);
}

export function recipient(body) {
  return {
    name: text(body.name, 'שם הנמען', 120, { required: true }),
    company: text(body.company, 'אמן או חברה', 160),
    type: oneOf(body.type, RECIPIENT_TYPES, 'סוג נמען'),
    phone: text(body.phone, 'טלפון', 40),
    email: text(body.email, 'דוא״ל', 160),
    notes: text(body.notes, 'הערות', 4000),
    status: oneOf(body.status, STATUSES, 'סטטוס'),
    followup_on: dateOrNull(body.followup_on, 'תאריך מעקב'),
    followup_note: text(body.followup_note, 'תזכורת', 500),
  };
}

export function link(body, knownSongs) {
  let songs = null;
  if (body.songs != null) {
    if (!Array.isArray(body.songs) || !body.songs.length) bad('יש לבחור לפחות שיר אחד');
    songs = [...new Set(body.songs)];
    if (songs.some((id) => !knownSongs.has(id))) bad('נבחר שיר שאינו קיים בקטלוג');
  }
  const first = body.first_song || null;
  if (first && !(songs ? songs.includes(first) : knownSongs.get(first)?.visible)) bad('השיר הראשון חייב להיות חלק מהרשימה');
  return {
    campaign: text(body.campaign, 'שם הקמפיין', 120, { required: true }),
    songs: songs && JSON.stringify(songs),
    first_song: first,
    message: text(body.message, 'הודעת פתיחה', 600),
    channel: oneOf(body.channel, CHANNELS, 'ערוץ'),
    sent_on: dateOrNull(body.sent_on, 'תאריך שליחה'),
    expires_at: body.expires_at == null ? null : numberIn(body.expires_at, 'תוקף', 0, 4102444800000),
  };
}

export function song(body) {
  if (typeof body.id !== 'string' || !/^[a-z0-9][a-z0-9-]{1,60}$/.test(body.id)) bad('מזהה: אותיות אנגליות קטנות, ספרות ומקפים בלבד');
  return {
    id: body.id,
    title: text(body.title, 'שם השיר', 120, { required: true }),
    mood: text(body.mood, 'תיאור קצר', 160),
    genre: text(body.genre, 'סגנון', 120),
    seconds: body.seconds == null ? null : numberIn(body.seconds, 'אורך', 1, 7200),
    src: assetUrl(body.src, 'קובץ מדיה', true),
    fallback: assetUrl(body.fallback, 'קובץ גיבוי'),
    cover: assetUrl(body.cover, 'עטיפה', true),
    captions: assetUrl(body.captions, 'כתוביות'),
    lyrics: text(body.lyrics, 'מילים', 12000),
    credits: text(body.credits, 'קרדיטים', 2000),
    status: oneOf(body.status, SONG_STATUSES, 'סטטוס היצירה'),
    visible: body.visible ? 1 : 0,
  };
}
