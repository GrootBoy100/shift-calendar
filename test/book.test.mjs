import test from 'node:test'; import assert from 'node:assert/strict';
import { DEFAULTS } from '../shifts.js';
import { addDays, fromLegacy, daysOf, span, monthDays, nextShift, usesCode } from '../book.js';
const day = (date, parts, memo) => ({ date, parts, note: '', memo });
const at = (local) => new Date(local + ':00+07:00');

test('ใบใหม่ทับเฉพาะวันที่ซ้ำ เวรเดือนก่อนยังอยู่', () => {
  const old = addDays({}, [day('2026-11-15', ['ช']), day('2026-12-15', ['บ'], 'แลกเวร')]);
  const book = addDays(old, [day('2026-12-15', ['ด']), day('2026-12-16', ['X'])]);
  assert.deepEqual(daysOf(book, '2026-11-01', '2026-12-31').map((d) => [d.date, d.parts.join('/')]), [['2026-11-15', 'ช'], ['2026-12-15', 'ด'], ['2026-12-16', 'X']]);
  assert.deepEqual(old['2026-12-15'].parts, ['บ'], 'ของเดิมต้องไม่ถูกแก้');
  assert.deepEqual(span(book), { first: '2026-11-15', last: '2026-12-16' });
  assert.equal(span({}), null);
});
test('เก็บเฉพาะข้อมูลเวร ไม่เก็บภาพหรือข้อความที่อ่านจากใบ', () => {
  const book = addDays({}, [{ ...day('2026-12-16', ['ช'], 'x'), raw: 'ช', cell: { x0: 1 }, thumb: {}, sure: true }]);
  assert.deepEqual(Object.keys(book['2026-12-16']).sort(), ['memo', 'note', 'parts']);
});
test('ย้ายเวรจากรุ่นเดิม เฉพาะใบที่ตรวจครบแล้ว', () => {
  const d = { ...day('2026-12-16', ['ช']), sure: true };
  assert.deepEqual(Object.keys(fromLegacy({ totals: {}, days: [d] })), ['2026-12-16']);
  assert.deepEqual(fromLegacy({ days: [d, { ...day('2026-12-17', []), sure: false }] }), {});
  assert.deepEqual(fromLegacy(null), {});
});
test('ปฏิทินเดือนมีครบทุกวัน วันที่ไม่มีเวรเป็นช่องว่าง', () => {
  const m = monthDays(addDays({}, [day('2027-02-28', ['ด'])]), '2027-02');
  assert.equal(m.length, 28);
  assert.deepEqual([m[0].date, m[0].parts, m[27].parts], ['2027-02-01', [], ['ด']]);
});
test('เวรถัดไป: ข้ามวันหยุด และตีสองของเวรดึกยังเป็นเวรที่กำลังทำ', () => {
  const book = addDays({}, [day('2026-12-24', ['ช', 'ด']), day('2026-12-25', ['X']), day('2026-12-26', ['บ'])]);
  const next = (t) => { const n = nextShift(book, DEFAULTS, at(t)); return n && [n.event.start, n.started]; };
  assert.deepEqual(next('2026-12-24T07:00'), ['2026-12-24T08:00', false]);
  assert.deepEqual(next('2026-12-24T16:00'), ['2026-12-24T23:59', false]);
  assert.deepEqual(next('2026-12-25T02:00'), ['2026-12-24T23:59', true]);
  assert.deepEqual(next('2026-12-25T08:00'), ['2026-12-26T16:00', false]);
  assert.equal(next('2026-12-27T00:00'), null);
});
test('รหัสที่ถูกลบไปแล้วต้องไม่ทำให้แอปล้ม และนับได้ว่ายังใช้อยู่กี่วัน', () => {
  const book = addDays({}, [day('2026-12-24', ['ช', 'B']), day('2026-12-25', ['ช'])]);
  assert.equal(nextShift(book, DEFAULTS, at('2026-12-24T06:00')).event.date, '2026-12-25');
  assert.deepEqual([usesCode(book, 'B'), usesCode(book, 'ช'), usesCode(book, 'ด')], [1, 2, 0]);
});
