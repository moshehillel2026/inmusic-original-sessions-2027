// The approved transcript exported by InMusic AI Transcription Studio (JSON) -> the lines the player shows.
// Read only: words, line times and word times are taken as they are. Shared by the browser and by build.mjs.
(() => {
  const norm = (s) => String(s).replace(/\s+/g, ' ').trim();
  /** Same rule as the studio (visual.js wordOk + rehearsal.js): otherwise the whole line is highlighted. */
  const timed = (s) => {
    const ws = s.words || [];
    return ws.length > 0
      && ws.every((w) => w.p !== null && w.p !== undefined && !w.u && w.s >= s.start - 0.25 && w.e <= s.end + 0.25)
      && norm(ws.map((w) => w.w).join(' ')) === norm(s.text);
  };
  function read(data) {
    const r = data?.recording;
    if (!r || !Array.isArray(data.segments) || !data.segments.length) throw new Error('זה אינו קובץ JSON שיוצא ממערכת התמלול');
    if (r.status !== 'approved' || r.rev !== r.approved_rev) throw new Error('התמלול בקובץ אינו מאושר, או ששונה אחרי האישור');
    const lines = data.segments.map((s) => ({ s: s.start, e: s.end, t: s.text, w: timed(s) ? s.words.map((w) => [w.w, w.s, w.e]) : null }));
    if (lines.some((l, i) => !(l.e > l.s) || (i && l.s < lines[i - 1].s))) throw new Error('זמני השורות בקובץ אינם תקינים');
    return { sha: r.sha256, rev: r.rev, approvedAt: r.approved_at, duration: r.duration, lines };
  }
  globalThis.InMusicTranscript = { read };
})();
