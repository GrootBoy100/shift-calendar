import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs'; import { VERSION } from '../config.js';
import * as shifts from '../shifts.js'; import { toGoogle } from '../gcal.js';
import { DEFAULTS, parseCode, combine, dates, periodLength, toEvents, toICS, checkTotals, guessStart, title, googleLink } from '../shifts.js';
const P = (t) => { const r = parseCode(t, DEFAULTS.codes); return r.parts.join('/') + (r.sure ? '' : '?'); };
const ev = (date, parts, note = '') => toEvents([{ date, parts, note }], { ...DEFAULTS, hideOff: false });

test('อ่านรหัสปกติ', () => {
  for (const [t, want] of [['ช', 'ช'], ['บ', 'บ'], ['ด', 'ด'], ['ช/บ', 'ช/บ'], ['ช/ด', 'ช/ด'], ['ชF/บ', 'ช/บ'], ['ชS', 'ช'], ['X', 'X'], ['K', 'X'], ['XR', 'X'], ['VAC', 'VAC'], ['NAC', 'VAC'], ['อบรม', 'อบรม'], ['อบรม/ด', 'อบรม/ด'], ['ข/ด', 'ช/ด'], ['ซ', 'ช']])
    assert.equal(P(t), want, t);
  assert.equal(parseCode('ชF/บ', DEFAULTS.codes).note, 'F');
});
test('อ่านไม่ชัดต้องขึ้นให้ตรวจ ไม่ผ่านเงียบ ๆ', () => {
  for (const t of ['', 'ข', 'ขญ', '/ด', 'ช/B', 'น1', '???']) assert.equal(parseCode(t, DEFAULTS.codes).sure, false, t);
  assert.deepEqual(parseCode('น1', DEFAULTS.codes).parts, []);
});
test('รหัสที่ผู้ใช้เพิ่มเองมาก่อนกติกาอื่น', () => {
  const codes = { ...DEFAULTS.codes, K: { name: 'คลินิก', start: '09:00', end: '12:00' }, B: { name: 'บี', start: '12:00', end: '20:00' } };
  assert.deepEqual(parseCode('K', codes).parts, ['K']);
  assert.deepEqual(parseCode('ช/B', codes), { parts: ['ช', 'B'], note: '', sure: true });
});
test('สองโมเดลอ่านไม่ตรงกันต้องให้ตรวจ', () => {
  assert.equal(combine(['ช', 'ช/บ'], DEFAULTS.codes).sure, false);
  assert.equal(combine(['K', 'X'], DEFAULTS.codes).sure, true);
  assert.deepEqual(combine(['ขญ', 'ช/บ'], DEFAULTS.codes).parts, ['ช', 'บ']);
});
test('ดึกเริ่ม 23:59 ของวันที่ในใบ จบ 08:00 วันถัดไป', () => {
  const [e] = ev('2026-11-17', ['ด']);
  assert.equal(e.start, '2026-11-17T23:59'); assert.equal(e.end, '2026-11-18T08:00');
  const [n] = ev('2026-12-31', ['ด']);
  assert.equal(n.end, '2027-01-01T08:00');
});
test('เวรควบ', () => {
  assert.deepEqual(ev('2026-11-16', ['ช', 'ด']).map((e) => [e.start, e.end]), [['2026-11-16T08:00', '2026-11-16T16:00'], ['2026-11-16T23:59', '2026-11-17T08:00']]);
  assert.deepEqual(ev('2026-11-16', ['ช', 'บ']).map((e) => [e.start, e.end]), [['2026-11-16T08:00', '2026-11-17T00:00']]);
});
test('ชื่อรายการแบบเดียวกับปฏิทินเดิมของผู้ใช้', () => {
  assert.equal(title(ev('2026-11-16', ['บ'])[0]), 'เวรบ่าย 🍑');
  assert.equal(title(ev('2026-11-16', ['ช', 'บ'])[0]), 'เวรเช้า+บ่าย ⛅🍑');
  assert.equal(toEvents([{ date: '2026-11-16', parts: ['X'], note: '' }], DEFAULTS).length, 0);
});
test('ลิงก์ Google Calendar รายวัน', () => {
  const q = new URL(googleLink(ev('2026-12-31', ['ด'])[0])).searchParams;
  assert.deepEqual([q.get('text'), q.get('dates'), q.get('ctz')], ['เวรดึก 🌙', '20261231T235900/20270101T080000', 'Asia/Bangkok']);
  assert.equal(new URL(googleLink(ev('2026-12-31', ['X'])[0])).searchParams.get('dates'), '20261231/20270101');
});
test('รอบเดือนและข้ามปี', () => {
  assert.equal(periodLength('2026-11-16'), 30); assert.equal(periodLength('2026-12-16'), 31);
  assert.equal(periodLength('2027-02-01'), 28); assert.equal(periodLength('2027-01-31'), 28);
  assert.deepEqual(dates('2026-12-30', 4), ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
});
test('.ics: เวลา UTC, การเตือน, วันหยุดไม่เตือน', () => {
  const ics = toICS(ev('2026-11-17', ['ด']), DEFAULTS, new Date('2026-12-24T00:00:00Z'), 'dev1');
  assert.match(ics, /DTSTART:20261117T165900Z\r\n/); assert.match(ics, /DTEND:20261118T010000Z\r\n/);
  assert.match(ics, /TRIGGER:-PT720M\r\n/); assert.match(ics, /TRIGGER:-PT60M\r\n/);
  const off = toICS(ev('2026-12-31', ['X']), DEFAULTS, new Date(), 'dev1');
  assert.match(off, /DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101\r\n/); assert.doesNotMatch(off, /VALARM/);
  assert.equal(toEvents([{ date: '2026-12-31', parts: ['X'], note: '' }], { ...DEFAULTS, hideOff: true }).length, 0);
});
test('.ics: ชื่อที่มี , ; \\ ขึ้นบรรทัด และชื่อยาวต้องไม่เกิน 75 ไบต์ต่อบรรทัด', () => {
  const s = structuredClone(DEFAULTS); s.codes['ช'].name = 'เช้า, ตึก;3\\\nห้องยาวมาก👩‍⚕️'.repeat(4);
  const ics = toICS(toEvents([{ date: '2026-11-16', parts: ['ช'], note: '' }], s), s, new Date(), 'd');
  for (const l of ics.split('\r\n')) assert.ok(Buffer.byteLength(l) <= 75, l);
  const un = ics.replace(/\r\n /g, '');
  assert.match(un, /SUMMARY:.*เช้า\\, ตึก\\;3\\\\\\nห้อง/); assert.doesNotMatch(un, /\uFFFD/);
  assert.equal(un.split('\r\n').filter((l) => l.startsWith('SUMMARY')).length, 1);
});
test('รายละเอียดรายวันติดไปในปฏิทิน แม้เป็นวันหยุดที่ตั้งให้ซ่อน', () => {
  const days = [{ date: '2026-11-16', parts: ['ช'], note: '', memo: 'ประชุม 13-15 น.\nห้อง 2' }, { date: '2026-11-17', parts: ['X'], note: '', memo: 'หมอฟัน' }, { date: '2026-11-18', parts: ['X'], note: '' }];
  const e = toEvents(days, { ...DEFAULTS, hideOff: true });
  assert.equal(e.length, 2);
  const ics = toICS(e, DEFAULTS, new Date(), 'd').replace(/\r\n /g, '');
  assert.match(ics, /DESCRIPTION:ประชุม 13-15 น\.\\nห้อง 2\\n\\nรหัสในใบเวร ช\r\n/); assert.match(ics, /DESCRIPTION:หมอฟัน/);
});
test('วันที่ไม่มีคำตอบต้องไม่หายไปเงียบ ๆ', () => {
  assert.throws(() => ev('2026-11-16', ['ฮฮ']), /ฮฮ/);
});
test('เทียบยอดท้ายแถว', () => {
  const days = [['X'], ['ช', 'บ'], ['บ'], ['ช', 'ด']].map((parts) => ({ parts }));
  assert.deepEqual(checkTotals(days, { OFF: 1, 'บ': 2, 'ด': 1, 'ช/บ': 1, 'ช/ด': 1 }), []);
  assert.deepEqual(checkTotals(days, { OFF: 2 }), [{ code: 'OFF', read: 1, printed: 2 }]);
  assert.deepEqual(checkTotals(days, {}), []);
});
test('ตัวอ่านยุบเลข 11 ในช่องสรุปเหลือ 1: ไม่เตือนผิด แต่ยังเตือนเมื่อต่างจริง', () => {
  const days = Array.from({ length: 11 }, () => ({ parts: ['บ'] }));
  assert.deepEqual(checkTotals(days, { 'บ': 1 }), []);
  assert.equal(checkTotals(days.slice(1), { 'บ': 1 }).length, 1);
  assert.equal(checkTotals(days, { 'บ': 2 }).length, 1);
});
test('เดาวันเริ่มจากหัวตาราง', () => {
  assert.equal(guessStart('16', 'จ', '2026-12-24'), '2026-11-16');
  assert.equal(guessStart('16', 'พ', '2026-12-24'), '2026-12-16');
  assert.equal(guessStart('16', 'ฮ', '2026-12-24'), null);
  assert.equal(guessStart('', 'จ', '2026-12-24'), null);
});
test('เลขรุ่นต้องตรงกัน ไม่งั้นเครื่องผู้ใช้จะไม่อัปเดต', () => {
  assert.equal(readFileSync(new URL('../version.txt', import.meta.url), 'utf8').trim(), VERSION);
});
test('เตือนล่วงหน้าที่ตกช่วงดึก ย้ายไปสองทุ่มของคืนก่อน ส่วนเตือนใกล้เวลาเข้าเวรไม่ย้าย', () => {
  const at = (code, alerts, codes = {}) => {
    const S = { ...DEFAULTS, alerts, codes: { ...DEFAULTS.codes, ...codes } }, [e] = shifts.toEvents([{ date: '2026-12-27', parts: [code], note: '' }], S);
    return shifts.alertsFor(e, S).map((m) => new Date(Date.parse(`${e.start}:00Z`) - m * 6e4).toISOString().slice(5, 16));
  };
  assert.deepEqual(at('บ', [720, 60]), ['12-26T20:00', '12-27T15:00']); // เดิมดังตีสี่
  assert.deepEqual(at('ช', [720, 60]), ['12-26T20:00', '12-27T07:00']);
  assert.deepEqual(at('ด', [1440, 720, 60]), ['12-26T20:00', '12-27T11:59', '12-27T22:59']);
  assert.deepEqual(at('E', [180, 60], { E: { name: 'เช้ามืด', start: '05:00', end: '13:00' } }), ['12-27T02:00', '12-27T04:00']);
  assert.deepEqual(at('N', [1440, 720], { N: { name: 'เที่ยงคืน', start: '00:00', end: '08:00' } }), ['12-25T20:00', '12-26T12:00']);
  assert.deepEqual(at('บ', []), []);
});
test('เวลาเตือนในไฟล์ .ics กับใน Google ตรงกัน', () => {
  const [e] = shifts.toEvents([{ date: '2026-12-27', parts: ['บ'], note: '' }], DEFAULTS);
  const ics = shifts.toICS([e], DEFAULTS, new Date('2026-12-24T00:00:00Z'), 'd');
  assert.deepEqual([...ics.matchAll(/TRIGGER:-PT(\d+)M/g)].map((m) => +m[1]), [1200, 60]);
  assert.deepEqual(toGoogle(e, DEFAULTS).reminders.overrides.map((r) => r.minutes), [1200, 60]);
});
test('ตัวหนังสือบนป้ายเวรอ่านออกทุกสี', () => {
  for (const [, name, hex] of shifts.COLORS) assert.ok(shifts.contrast(hex, shifts.inkOn(hex)) >= 4.5, name);
});
