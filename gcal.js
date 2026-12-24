// ส่งเวรเข้า Google Calendar โดยตรงจากเบราว์เซอร์ ไม่มีเซิร์ฟเวอร์ของแอปคั่นกลาง
import { title, describe, addDay, alertsFor, COLORS } from './shifts.js';
// สิทธิ์แคบสุดที่พอใช้: เห็นและแก้ได้เฉพาะปฏิทินที่แอปนี้สร้างเอง
const SCOPE = 'https://www.googleapis.com/auth/calendar.app.created';
const API = 'https://www.googleapis.com/calendar/v3';

let loading = null, client = null, done = null;
/** โหลดล่วงหน้า เพราะหน้าต่างล็อกอินต้องเปิดทันทีที่กดปุ่ม ไม่งั้นเบราว์เซอร์บล็อก */
export function prepare(clientId) {
  return loading ??= new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.onload = ok; s.onerror = () => { loading = null; no(new Error('gsi')); };
    document.head.append(s);
  }).then(() => {
    client = google.accounts.oauth2.initTokenClient({ client_id: clientId, scope: SCOPE,
      callback: (r) => r.access_token ? done.ok({ token: r.access_token, expiresIn: +r.expires_in }) : done.no(new Error(r.error)),
      error_callback: (e) => done.no(new Error(e.type)) });
  });
}
export const ready = () => !!client;
/** again = เคยอนุญาตแล้ว: ต่ออายุสิทธิ์โดยไม่ถามซ้ำ */
export const signIn = (again) => new Promise((ok, no) => { done = { ok, no }; client.requestAccessToken(again ? { prompt: '' } : {}); });

export function toGoogle(e, settings) {
  const at = (t) => ({ dateTime: `${t}:00`, timeZone: 'Asia/Bangkok' });
  return {
    summary: title(e), description: describe(e),
    start: e.allDay ? { date: e.date } : at(e.start), end: e.allDay ? { date: addDay(e.date) } : at(e.end),
    colorId: COLORS.find((c) => c[2] === e.color)?.[0],
    transparency: e.allDay ? 'transparent' : 'opaque',
    reminders: { useDefault: false, overrides: e.allDay ? [] : alertsFor(e, settings).slice(-5).map((minutes) => ({ method: 'popup', minutes })) }, // Google รับได้ 5 อัน
    extendedProperties: { private: { shiftDay: e.date } },
  };
}

/** แทนที่เวรช่วง first..last ในปฏิทินของแอป; ลบของเก่าหลังใส่ของใหม่ครบเท่านั้น คืน id ปฏิทิน */
export async function sync({ token, calendarId, events, settings, first, last, onProgress = () => {}, fetch = globalThis.fetch, wait = 600 }) {
  const call = async (method, path, body) => {
    for (let n = 0; ; n++) {
      const r = await fetch(API + path, { method, headers: { Authorization: `Bearer ${token}`, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) });
      if (r.ok) return r.status === 204 ? null : r.json();
      if (method === 'DELETE' && (r.status === 404 || r.status === 410)) return null;
      const why = await r.text();
      if (n < 4 && (r.status === 429 || r.status >= 500 || (r.status === 403 && /rateLimit/i.test(why)))) { await new Promise((f) => setTimeout(f, wait * 2 ** n)); continue; }
      throw Object.assign(new Error(`Google ${r.status}: ${why.slice(0, 200)}`), { status: r.status });
    }
  };
  const list = async (id) => {
    const out = []; let page = '';
    do {
      const q = new URLSearchParams({ timeMin: `${first}T00:00:00+07:00`, timeMax: `${addDay(last, 2)}T00:00:00+07:00`, maxResults: '250', singleEvents: 'true', ...(page && { pageToken: page }) });
      const r = await call('GET', `/calendars/${encodeURIComponent(id)}/events?${q}`);
      out.push(...r.items ?? []); page = r.nextPageToken;
    } while (page);
    return out.filter((e) => { const d = e.extendedProperties?.private?.shiftDay; return d >= first && d <= last; }); // ไม่แตะรายการที่ผู้ใช้เพิ่มเอง
  };
  let old = [];
  if (calendarId) try { old = await list(calendarId); } catch (e) { if (e.status !== 404) throw e; calendarId = null; } // ผู้ใช้ลบปฏิทินทิ้งไปแล้ว
  calendarId ||= (await call('POST', '/calendars', { summary: 'เวร', timeZone: 'Asia/Bangkok' })).id;
  onProgress(0, calendarId);
  const base = `/calendars/${encodeURIComponent(calendarId)}/events`;
  for (const [i, e] of events.entries()) { await call('POST', base, toGoogle(e, settings)); onProgress(i + 1, calendarId); }
  for (const e of old) await call('DELETE', `${base}/${encodeURIComponent(e.id)}`);
  return calendarId;
}
