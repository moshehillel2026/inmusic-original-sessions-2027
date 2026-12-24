const HEADERS = {
  started_at: 'מועד', last_at: 'פעילות אחרונה', created_at: 'נוצר', name: 'נמען', company: 'אמן או חברה', campaign: 'קמפיין', song: 'שיר',
  device: 'מכשיר', browser: 'מזהה דפדפן אקראי', seq: 'סדר בביקור', listened: 'שניות האזנה', covered: 'שניות ייחודיות', duration: 'אורך השיר',
  completion: 'אחוז השלמה', last_pos: 'נקודת עצירה (שניות)', reason: 'סיום', is_listen: 'נספר כהאזנה', type: 'סוג', phone: 'טלפון', email: 'דוא״ל',
  status: 'סטטוס', followup_on: 'תאריך מעקב', followup_note: 'תזכורת', notes: 'הערות',
};
const stamp = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'medium' });

function cell(key, value) {
  if (value == null) return '';
  if (key.endsWith('_at')) return stamp.format(value);
  let v = String(value);
  // A leading = + - @ would run as a formula when the file is opened in Excel.
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(v)) v = `'${v}`;
  return /[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v;
}
const EMPTY = {
  plays: ['started_at', 'name', 'company', 'campaign', 'song', 'device', 'browser', 'seq', 'listened', 'covered', 'duration', 'completion', 'last_pos', 'reason', 'is_listen'],
  visits: ['started_at', 'last_at', 'name', 'company', 'campaign', 'device', 'browser'],
  recipients: ['name', 'company', 'type', 'phone', 'email', 'status', 'followup_on', 'followup_note', 'notes', 'created_at'],
};
export function csvResponse(kind, rows) {
  const keys = EMPTY[kind];
  const lines = [keys.map((k) => HEADERS[k]).join(','), ...rows.map((r) => keys.map((k) => cell(k, r[k])).join(','))];
  return new Response('\ufeff' + lines.join('\r\n'), {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'cache-control': 'no-store', 'content-disposition': `attachment; filename="inmusic-${kind}.csv"` },
  });
}
