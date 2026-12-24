// รหัสเวร -> เหตุการณ์ -> ไฟล์ .ics (ไม่แตะ DOM จึงทดสอบใน Node ได้)

// 11 สีของรายการใน Google Calendar: [colorId, ชื่อ, สี] ใช้ชุดเดียวกันทั้งในแอปและในปฏิทิน
export const COLORS = [
  ['5', 'เหลือง', '#f6bf26'], ['6', 'ส้ม', '#f4511e'], ['11', 'แดง', '#d50000'], ['4', 'ชมพู', '#e67c73'], ['3', 'ม่วง', '#8e24aa'], ['1', 'ม่วงอ่อน', '#7986cb'],
  ['9', 'น้ำเงิน', '#3f51b5'], ['7', 'ฟ้า', '#039be5'], ['2', 'เขียวอ่อน', '#33b679'], ['10', 'เขียวเข้ม', '#0b8043'], ['8', 'เทาเข้ม', '#616161'],
];

export const DEFAULTS = {
  codes: {
    'ช': { name: 'เวรเช้า', emoji: '⛅', color: '#f6bf26', start: '08:00', end: '16:00' },
    'บ': { name: 'เวรบ่าย', emoji: '🍑', color: '#f4511e', start: '16:00', end: '00:00' },
    'ด': { name: 'เวรดึก', emoji: '🌙', color: '#616161', start: '23:59', end: '08:00' },
    'อบรม': { name: 'อบรม', emoji: '📚', color: '#0b8043', start: '08:00', end: '16:00' },
    'X': { name: 'หยุด', emoji: '', color: '#d50000', off: true },
    'VAC': { name: 'ลาพักร้อน', emoji: '', color: '#039be5', off: true },
  },
  alerts: [720, 60], // นาทีก่อนเริ่มเวร
  hideOff: true,
  theme: 'light',
  accent: '#fff1a8', // สีปากกาไฮไลต์
};

const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
/** สีตัวอักษรที่อ่านออกชัดที่สุดบนพื้นสีนี้ */
export const inkOn = (hex) => contrast(hex, '#1d1f23') >= contrast(hex, '#ffffff') ? '#1d1f23' : '#ffffff';

/** ข้อความจาก OCR -> {parts, note, sure}; sure=false แปลว่าต้องให้คนตรวจ */
export function parseCode(text, codes) {
  const raw = text.replace(/\s/g, '');
  if (Object.hasOwn(codes, raw)) return { parts: [raw], note: '', sure: true };
  // ตัวที่ OCR สับสนเป็นประจำในช่องแคบ: X ที่มี R เล็กติดกันอ่านเป็น K
  let t = raw.replace(/(.)R$/i, '$1').replace(/^[ขซ]/, 'ช').replace(/^NAC/, 'VAC').replace(/ตั|ต5/g, 'ด').replace(/8$/, 'B');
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
export const addDay = (d, n = 1) => iso(Date.parse(d) + n * DAY);
export const dates = (start, n) => Array.from({ length: n }, (_, i) => addDay(start, i));
/** จำนวนวันตั้งแต่วันเริ่มถึงก่อนวันเดียวกันของเดือนถัดไป */
export function periodLength(start) {
  const [y, m, d] = start.split('-').map(Number);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); // เดือนถัดไปมีกี่วัน
  return Math.round((Date.UTC(y, m, Math.min(d, last)) - Date.UTC(y, m - 1, d)) / DAY);
}

/** days = [{date, parts, note, memo}]; memo = รายละเอียดที่ผู้ใช้พิมพ์เอง */
export function toEvents(days, settings) {
  const out = [];
  for (const { date, parts, note, memo } of days) {
    let prev = null;
    for (const p of parts) {
      const c = settings.codes[p];
      if (!c) throw new Error(`ยังไม่ได้ตั้งเวลาให้รหัส "${p}" (${date})`);
      const label = { names: [c.name], emojis: [c.emoji || ''], codes: [p], color: c.color };
      if (c.off) { if (!settings.hideOff || memo) out.push({ date, allDay: true, note, memo, ...label }); prev = null; continue; }
      const start = `${date}T${c.start}`, end = `${c.end <= c.start ? addDay(date) : date}T${c.end}`;
      if (prev && prev.end === start) { // เวรต่อเนื่อง เช่น ช/บ รวมเป็นรายการเดียว
        prev.end = end; prev.names.push(c.name); prev.emojis.push(c.emoji || ''); prev.codes.push(p);
      } else out.push(prev = { date, start, end, note, memo, ...label });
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
/** "เวรเช้า ⛅" หรือ "เวรเช้า+บ่าย ⛅🍑" */
export const title = (e) => `${e.names.map((n, i) => i ? n.replace(/^เวร(?=.)/, '') : n).join('+')} ${e.emojis.join('')}`.trim();

export const describe = (e) => `${e.memo ? `${e.memo}\n\n` : ''}รหัสในใบเวร ${e.codes.join('/')}${e.note ? ` (${e.note})` : ''}`;

/** ลิงก์เปิดหน้าเพิ่มรายการของ Google Calendar ทีละรายการ (ลิงก์ส่งสีกับการเตือนไปด้วยไม่ได้) */
export function googleLink(e) {
  const d = (t) => t.replace(/[-:]/g, '');
  const range = e.allDay ? `${d(e.date)}/${d(addDay(e.date))}` : `${d(e.start)}00/${d(e.end)}00`;
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: 'TEMPLATE', text: title(e), dates: range, ctz: 'Asia/Bangkok', details: describe(e) })}`;
}

/** นาทีก่อนเริ่มเวรที่จะเตือน เรียงจากไกลไปใกล้; เตือนล่วงหน้านาน ๆ ที่ตกช่วง 22:00-06:00 ย้ายไป 20:00 ของคืนนั้น จะได้ไม่ปลุกกลางดึก */
export function alertsFor(e, settings) {
  const start = Date.parse(`${e.start}:00Z`);
  return [...new Set(settings.alerts.map((min) => {
    const t = new Date(start - min * 6e4), h = t.getUTCHours();
    if (min < 360 || (h >= 6 && h < 22)) return min;
    if (h < 6) t.setUTCDate(t.getUTCDate() - 1);
    return (start - t.setUTCHours(20, 0, 0, 0)) / 6e4;
  }))].sort((a, b) => b - a);
}

export function toICS(events, settings, now, device) {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Shift Calendar//TH', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:เวร'];
  const seen = {};
  for (const e of events) {
    const i = seen[e.date] = (seen[e.date] ?? 0) + 1;
    L.push('BEGIN:VEVENT', `UID:${e.date}-${i}-${device}@shift-calendar`, `DTSTAMP:${now.toISOString().replace(/[-:]|\.\d+/g, '')}`);
    if (e.allDay) L.push(`DTSTART;VALUE=DATE:${e.date.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${addDay(e.date).replace(/-/g, '')}`, 'TRANSP:TRANSPARENT');
    else L.push(`DTSTART:${utc(e.start)}`, `DTEND:${utc(e.end)}`);
    L.push(`SUMMARY:${esc(title(e))}`, `DESCRIPTION:${esc(describe(e))}`);
    if (!e.allDay) for (const min of alertsFor(e, settings)) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(title(e))}`, `TRIGGER:-PT${min}M`, 'END:VALARM');
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}

/** เทียบเวรที่อ่านได้กับยอดท้ายแถวในใบ; totals = {OFF: 7, 'บ': 10, ...} คืนเฉพาะที่ไม่ตรง */
export function checkTotals(days, totals) {
  const count = (f) => days.filter((d) => f(d.parts.map((p) => p === 'อบรม' && d.parts.length > 1 ? 'ช' : p))).length; // ใบเวรนับ อบรม/ด เป็น ช/ด
  const mine = {
    OFF: count((p) => p.includes('X')), 'บ': count((p) => p.includes('บ')), 'ด': count((p) => p.includes('ด')),
    'ช/บ': count((p) => p.join('/') === 'ช/บ'), 'ช/ด': count((p) => p.join('/') === 'ช/ด'),
  };
  const same = (printed, read) => printed === read || (printed === 1 && read === 11); // ตัวอ่านยุบเลขซ้ำ 11 เหลือ 1
  return Object.keys(mine).filter((k) => k in totals && !same(totals[k], mine[k])).map((k) => ({ code: k, read: mine[k], printed: totals[k] }));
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
