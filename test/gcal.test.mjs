import test from 'node:test'; import assert from 'node:assert/strict';
import { DEFAULTS, toEvents } from '../shifts.js'; import { sync, toGoogle } from '../gcal.js';
const ev = (list) => toEvents(list.map(([date, parts, memo]) => ({ date, parts, note: '', memo })), DEFAULTS);
function server() { // Google จำลองในหน่วยความจำ
  const cals = new Map(); let n = 0, fail = null;
  const res = (status, body) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body ?? '') });
  const fetch = async (url, { method, headers, body }) => {
    assert.equal(headers.Authorization, 'Bearer T');
    if (fail) { const f = fail(method); if (f) return res(f, { error: 'x' }); }
    const [, id, ev] = /calendars(?:\/([^/?]+))?(?:\/events(?:\/([^?]+))?)?/.exec(url);
    if (!id) { cals.set(`c${++n}`, new Map()); return res(200, { id: `c${n}` }); }
    const c = cals.get(id); if (!c) return res(404, {});
    if (method === 'GET') return res(200, { items: [...c.values()] });
    if (method === 'DELETE') { c.delete(ev); return res(204); }
    const e = { id: `e${++n}`, ...JSON.parse(body) }; c.set(e.id, e); return res(200, e);
  };
  return { cals, fetch, setFail: (f) => { fail = f; } };
}
const run = (s, events, calendarId, extra) => sync({ token: 'T', calendarId, events, settings: DEFAULTS, first: '2026-11-16', last: '2026-11-18', fetch: s.fetch, wait: 1, ...extra });

test('แปลงเวรดึกและรายละเอียด', () => {
  const g = toGoogle(ev([['2026-11-17', ['ด'], 'แลกกับพี่เอ']])[0], DEFAULTS);
  assert.deepEqual([g.start.dateTime, g.end.dateTime, g.start.timeZone], ['2026-11-17T23:59:00', '2026-11-18T08:00:00', 'Asia/Bangkok']);
  assert.deepEqual([g.summary, g.colorId], ['เวรดึก 🌙', '8']);
  assert.match(g.description, /^แลกกับพี่เอ/);
  assert.deepEqual(g.reminders, { useDefault: false, overrides: [{ method: 'popup', minutes: 720 }, { method: 'popup', minutes: 60 }] });
  assert.ok(toGoogle(ev([['2026-11-17', ['ด']]])[0], { alerts: [1440, 720, 180, 120, 60, 30] }).reminders.overrides.length <= 5);
});
test('ส่งซ้ำต้องแทนที่ ไม่ซ้อน และไม่ลบรายการของผู้ใช้หรือของรอบอื่น', async () => {
  const s = server(), id = await run(s, ev([['2026-11-16', ['ช', 'ด']], ['2026-11-17', ['บ']]]));
  const c = s.cals.get(id); assert.equal(c.size, 3);
  c.set('mine', { id: 'mine', summary: 'หมอฟัน' }); c.set('prev', { id: 'prev', extendedProperties: { private: { shiftDay: '2026-11-15' } } });
  assert.equal(await run(s, ev([['2026-11-16', ['ช']]]), id), id);
  assert.deepEqual([...c.values()].map((e) => e.summary ?? e.id).sort(), ['prev', 'หมอฟัน', 'เวรเช้า ⛅'].sort());
});
test('ปฏิทินถูกลบไปแล้วให้สร้างใหม่', async () => {
  const s = server(); const id = await run(s, ev([['2026-11-16', ['ช']]]), 'gone');
  assert.equal(s.cals.get(id).size, 1);
});
test('ส่งล้มกลางทาง: ของเก่ายังอยู่ แล้วส่งใหม่ได้ครบไม่ซ้อน', async () => {
  const s = server(), two = ev([['2026-11-16', ['ช']], ['2026-11-17', ['บ']]]), id = await run(s, two);
  let k = 0; s.setFail((m) => m === 'POST' && ++k > 1 ? 401 : 0);
  await assert.rejects(run(s, two, id), /401/);
  assert.equal(s.cals.get(id).size, 3);
  s.setFail(null); await run(s, two, id); assert.equal(s.cals.get(id).size, 2);
});
test('Google บอกให้ช้าลงต้องลองใหม่เอง', async () => {
  const s = server(); let k = 0; s.setFail(() => ++k === 2 ? 429 : 0);
  const id = await run(s, ev([['2026-11-16', ['ช']]])); assert.equal(s.cals.get(id).size, 1);
});
