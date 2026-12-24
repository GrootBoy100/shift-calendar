// รหัสเวร -> เหตุการณ์ -> ไฟล์ .ics (ไม่แตะ DOM จึงทดสอบใน Node ได้)

export const DEFAULTS = {
  codes: {
    'ช': { name: 'เช้า', emoji: '☀️', color: '#e0a100', start: '08:00', end: '16:00' },
    'บ': { name: 'บ่าย', emoji: '🌇', color: '#d9622b', start: '16:00', end: '00:00' },
    'ด': { name: 'ดึก', emoji: '🌙', color: '#4a55b8', start: '23:59', end: '08:00' },
    'อบรม': { name: 'อบรม', emoji: '📚', color: '#2f8f83', start: '08:00', end: '16:00' },
    'X': { name: 'หยุด', emoji: '🌿', color: '#6f8f5a', off: true },
    'VAC': { name: 'ลาพักร้อน', emoji: '🏖️', color: '#3d8fc4', off: true },
  },
  alerts: [720, 60], // นาทีก่อนเริ่มเวร
  hideOff: false,
  theme: 'auto',
  accent: '#1f6f63',
};

/** ข้อความจาก OCR -> {parts, note, sure}; sure=false แปลว่าต้องให้คนตรวจ */
export function parseCode(text, codes) {
  const raw = text.replace(/\s/g, '');
  if (Object.hasOwn(codes, raw)) return { parts: [raw], note: '', sure: true };
  // ตัวที่ OCR สับสนเป็นประจำในช่องแคบ: X ที่มี R เล็กติดกันอ่านเป็น K
  let t = raw.replace(/(.)R$/i, '$1').replace(/^ข/, 'ช').replace(/^NAC/, 'VAC').replace(/ตั|ต5/g, 'ด').replace(/8$/, 'B');
  if (/^[XxK×]$/.test(t)) return { parts: ['X'], note: '', sure: true };
  if (/^[%ฬฟฮ]$/.test(t)) return { parts: ['X'], note: '', sure: false };
  if (raw === 'ข') return { parts: ['ช'], note: '', sure: false }; // อาจเป็น ช/บ ที่วงกลมบังตัวหลัง
  const m = /^(ช|อบรม|VAC|)([A-Zห]*)(?:\/(.+))?$/.exec(t);
  if (m && (m[1] || m[3])) {
    const parts = [m[1] || 'ช']; // "/ด": ตัวหน้าหาย ในใบเวรตัวหน้าเป็น ช
    let sure = !!m[1];
    if (m[3]) { parts.push(m[3]); if (!Object.hasOwn(codes, m[3])) { parts.pop(); sure = false; } }
    return { parts, note: m[2].replace('ห', 'H').replace(/^W$/, 'HW'), sure };
  }
  if (/^ช?.*[ญฎฐQ]/.test(t)) return { parts: ['ช', 'บ'], note: '', sure: false }; // "บ" ที่มีวงกลมล้อม
  return { parts: [], note: '', sure: false };
}

/** รวมผลจากหลายโมเดล: มั่นใจเมื่อไม่มีตัวที่มั่นใจแล้วขัดกัน */
export function combine(texts, codes) {
  const r = texts.map((t) => parseCode(t, codes));
  const best = r.find((x) => x.sure) ?? r.find((x) => x.parts.length) ?? r[0];
  const id = best.parts.join('/');
  return { ...best, sure: best.sure && r.every((x) => x.parts.join('/') === id) };
}

const DAY = 864e5;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const addDay = (d, n = 1) => iso(Date.parse(d) + n * DAY);
export const dates = (start, n) => Array.from({ length: n }, (_, i) => addDay(start, i));
/** จำนวนวันตั้งแต่วันเริ่มถึงก่อนวันเดียวกันของเดือนถัดไป */
export function periodLength(start) {
  const [y, m, d] = start.split('-').map(Number);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); // เดือนถัดไปมีกี่วัน
  return Math.round((Date.UTC(y, m, Math.min(d, last)) - Date.UTC(y, m - 1, d)) / DAY);
}

/** days = [{date, parts, note}] */
export function toEvents(days, settings) {
  const out = [];
  for (const { date, parts, note } of days) {
    let prev = null;
    for (const p of parts) {
      const c = settings.codes[p];
      if (!c) throw new Error(`ยังไม่ได้ตั้งเวลาให้รหัส "${p}" (${date})`);
      const label = { names: [c.name], emojis: [c.emoji || ''], codes: [p] };
      if (c.off) { if (!settings.hideOff) out.push({ date, allDay: true, note, ...label }); prev = null; continue; }
      const start = `${date}T${c.start}`, end = `${c.end <= c.start ? addDay(date) : date}T${c.end}`;
      if (prev && prev.end === start) { // เวรต่อเนื่อง เช่น ช/บ รวมเป็นรายการเดียว
        prev.end = end; prev.names.push(c.name); prev.emojis.push(c.emoji || ''); prev.codes.push(p);
      } else out.push(prev = { date, start, end, note, ...label });
    }
  }
  return out;
}

const esc = (s) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/[,;]/g, '\\$&');
const enc = new TextEncoder();
function fold(line) {
  let out = '', n = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (n + b > 74) { out += '\r\n '; n = 1; }
    out += ch; n += b;
  }
  return out;
}
const utc = (local) => new Date(local + ':00+07:00').toISOString().replace(/[-:]|\.\d+/g, ''); // เวลาไทยไม่มี DST
export const title = (e) => `${e.emojis.join('')} ${e.names.join('+')}`.trim();

export function toICS(events, settings, now, device) {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Shift Calendar//TH', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:เวร'];
  const seen = {};
  for (const e of events) {
    const i = seen[e.date] = (seen[e.date] ?? 0) + 1;
    L.push('BEGIN:VEVENT', `UID:${e.date}-${i}-${device}@shift-calendar`, `DTSTAMP:${now.toISOString().replace(/[-:]|\.\d+/g, '')}`);
    if (e.allDay) L.push(`DTSTART;VALUE=DATE:${e.date.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${addDay(e.date).replace(/-/g, '')}`, 'TRANSP:TRANSPARENT');
    else L.push(`DTSTART:${utc(e.start)}`, `DTEND:${utc(e.end)}`);
    L.push(`SUMMARY:${esc(title(e))}`, `DESCRIPTION:${esc(`รหัสในใบเวร ${e.codes.join('/')}${e.note ? ` (${e.note})` : ''}`)}`);
    if (!e.allDay) for (const min of settings.alerts) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(title(e))}`, `TRIGGER:-PT${min}M`, 'END:VALARM');
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}

/** เทียบเวรที่อ่านได้กับยอดท้ายแถวในใบ; totals = {OFF: 7, 'บ': 10, ...} คืนเฉพาะที่ไม่ตรง */
export function checkTotals(days, totals) {
  const count = (f) => days.filter((d) => f(d.parts)).length;
  const mine = {
    OFF: count((p) => p.includes('X')), 'บ': count((p) => p.includes('บ')), 'ด': count((p) => p.includes('ด')),
    'ช/บ': count((p) => p.join('/') === 'ช/บ'), 'ช/ด': count((p) => p.join('/') === 'ช/ด'),
  };
  return Object.keys(mine).filter((k) => k in totals && totals[k] !== mine[k]).map((k) => ({ code: k, read: mine[k], printed: totals[k] }));
}

const WD = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];
export const weekday = (d) => WD[new Date(d).getUTCDay()];
/** เดาวันเริ่มจากเลขวันที่กับตัวย่อวันบนหัวตาราง; คืน null ถ้าข้อมูลไม่พอ ไม่เดามั่ว */
export function guessStart(dayText, wdText, today) {
  const day = +dayText;
  if (!/^\d{1,2}$/.test(dayText) || day < 1 || day > 31 || !WD.includes(wdText)) return null;
  const [y, m] = today.split('-').map(Number);
  let best = null;
  for (let k = -3; k <= 3; k++) {
    const t = Date.UTC(y, m - 1 + k, day);
    if (new Date(t).getUTCDate() !== day || weekday(iso(t)) !== wdText) continue;
    if (best === null || Math.abs(t - Date.parse(today)) < Math.abs(best - Date.parse(today))) best = t;
  }
  return best === null ? null : iso(best);
}
