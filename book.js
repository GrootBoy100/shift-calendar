// เวรที่ตรวจแล้วทั้งหมดในเครื่อง เก็บเป็นรายวัน: { 'YYYY-MM-DD': {parts, note, memo} } (ไม่แตะ DOM จึงทดสอบใน Node ได้)
import { addDay, dates, toEvents } from './shifts.js';

/** ใบใหม่ทับเฉพาะวันที่ซ้ำกัน */
export function addDays(book, days) {
  const out = { ...book };
  for (const { date, parts, note, memo } of days) out[date] = { parts, note: note ?? '', memo: memo ?? '' };
  return out;
}

/** เวรจากรุ่น 10 ที่จำได้แค่ใบล่าสุด; ใบที่ยังตรวจไม่ครบไม่นับ */
export const fromLegacy = (saved) => saved?.days?.length && saved.days.every((d) => d.sure && d.parts.length) ? addDays({}, saved.days) : {};

const list = (book) => Object.keys(book).sort();
export const daysOf = (book, first, last) => list(book).filter((d) => d >= first && d <= last).map((date) => ({ date, ...book[date] }));
export function span(book) { const all = list(book); return all.length ? { first: all[0], last: all.at(-1) } : null; }

export function monthDays(book, month) {
  const [y, m] = month.split('-').map(Number);
  return dates(`${month}-01`, new Date(Date.UTC(y, m, 0)).getUTCDate()).map((date) => ({ date, ...(book[date] ?? { parts: [], note: '', memo: '' }) }));
}

export const usesCode = (book, code) => Object.values(book).filter((d) => d.parts.includes(code)).length;

/** เวรที่กำลังทำอยู่ หรือเวรถัดไป; เริ่มดูจากเมื่อวานเพราะเวรดึกข้ามเที่ยงคืน */
export function nextShift(book, settings, now) {
  const local = new Date(+now + 7 * 36e5).toISOString().slice(0, 16), from = addDay(local.slice(0, 10), -1);
  for (const day of daysOf(book, from, '9999-12-31')) {
    if (!day.parts.every((p) => settings.codes[p])) continue; // รหัสถูกลบไปแล้ว
    const event = toEvents([day], settings).find((e) => !e.allDay && e.end > local);
    if (event) return { event, started: event.start <= local };
  }
  return null;
}
