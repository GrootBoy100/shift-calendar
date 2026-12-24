import test from 'node:test'; import assert from 'node:assert/strict';
import { createSync } from '../autosync.js';
const memory = () => { const m = new Map(); return { get: (k) => m.get(k) ?? null, set: (k, v) => { m.set(k, structuredClone(v)); } }; };
const gate = () => { let open; const wait = new Promise((r) => { open = r; }); return { wait, open }; };
function setup(send, store = memory()) {
  const sent = []; let clock = 0;
  const s = createSync({ store, delay: 1e6, now: () => clock, onChange() {}, send: async (r) => { sent.push([r.first, r.last, r.token]); await send?.(r, sent.length); } });
  return { s, sent, store, tick: (ms) => { clock += ms; } };
}

test('มีเวรรอส่งแต่ยังไม่ได้ล็อกอิน: รอให้แตะ แล้วส่งเองทันทีที่เชื่อมต่อ', async () => {
  const { s, sent } = setup();
  assert.equal(s.state(), 'idle');
  s.mark('2026-12-16', '2027-01-14');
  assert.equal(s.state(), 'reconnect');
  await s.flush(); assert.equal(sent.length, 0);
  await s.connect('T', 3600);
  assert.deepEqual(sent, [['2026-12-16', '2027-01-14', 'T']]);
  assert.equal(s.state(), 'idle');
});
test('แก้หลายวันรวมเป็นช่วงเดียว', async () => {
  const { s, sent } = setup();
  await s.connect('T', 3600);
  s.mark('2026-12-20', '2026-12-20'); s.mark('2026-12-18', '2026-12-18');
  assert.equal(s.state(), 'sending');
  await s.flush();
  assert.deepEqual(sent, [['2026-12-18', '2026-12-20', 'T']]);
});
test('แก้ระหว่างกำลังส่ง ต้องส่งตามให้ ไม่หาย', async () => {
  const g = gate();
  const { s, sent } = setup((_, n) => n === 1 ? g.wait : undefined);
  s.mark('2026-12-16', '2026-12-16');
  const done = s.connect('T', 3600);
  s.mark('2026-12-16', '2026-12-16');
  g.open(); await done;
  assert.equal(sent.length, 2);
  assert.equal(s.state(), 'idle');
});
test('แอปถูกปิดระหว่างส่ง: เปิดใหม่แล้วยังจำว่าค้างส่ง', async () => {
  const store = memory(), g = gate(), a = setup(() => g.wait, store);
  a.s.mark('2026-12-16', '2026-12-17');
  const done = a.s.connect('T', 3600);
  const b = setup(undefined, store); // เปิดแอปใหม่ก่อนของเดิมส่งเสร็จ
  assert.equal(b.s.state(), 'reconnect');
  await b.s.connect('T2', 3600);
  assert.deepEqual(b.sent, [['2026-12-16', '2026-12-17', 'T2']]);
  g.open(); await done;
});
test('เน็ตหลุด: ลองใหม่ได้ ช่วงที่ค้างไม่หาย', async () => {
  const { s, sent, store } = setup((_, n) => { if (n === 1) throw new TypeError('Failed to fetch'); });
  s.mark('2026-12-16', '2026-12-17');
  await s.connect('T', 3600);
  assert.equal(s.state(), 'retry');
  assert.deepEqual(store.get('pending'), { first: '2026-12-16', last: '2026-12-17' });
  await s.flush();
  assert.equal(sent.length, 2); assert.equal(s.state(), 'idle'); assert.equal(store.get('pending'), null);
});
test('สิทธิ์หมดอายุ ทั้งก่อนส่งและกลางทาง ต้องขอให้แตะใหม่', async () => {
  const { s, sent, tick } = setup((_, n) => { if (n === 1) throw Object.assign(new Error('Google 401'), { status: 401 }); });
  s.mark('2026-12-16', '2026-12-16');
  await s.connect('T', 3600);
  assert.equal(s.state(), 'reconnect');
  await s.connect('T2', 3600); assert.equal(s.state(), 'idle');
  tick(3600e3); s.mark('2026-12-18', '2026-12-18');
  assert.equal(s.state(), 'reconnect');
  await s.flush(); assert.equal(sent.length, 2);
});
test('ยกเลิกการเชื่อมแล้วไม่ส่งอะไรอีก', async () => {
  const { s, sent, store } = setup();
  await s.connect('T', 3600); s.mark('2026-12-16', '2026-12-16'); s.reset();
  await s.flush();
  assert.deepEqual([sent.length, s.state(), store.get('pending')], [0, 'idle', null]);
});
test('ยกเลิกการเชื่อมระหว่างกำลังส่ง แล้วส่งล้ม ต้องไม่กลับมาค้างส่ง', async () => {
  const g = gate(), { s, store } = setup(async () => { await g.wait; throw new TypeError('x'); });
  s.mark('2026-12-16', '2026-12-16'); const done = s.connect('T', 3600);
  s.reset(); g.open(); await done;
  assert.deepEqual([s.state(), store.get('pending')], ['idle', null]);
});
test('ยกเลิกแล้วเชื่อมใหม่ระหว่างที่ของเดิมยังส่งอยู่: ต้องส่งต่อจนครบ', async () => {
  const g = gate();
  const { s, sent } = setup((_, n) => n === 1 ? g.wait : undefined);
  s.mark('2026-12-16', '2026-12-17');
  s.connect('T', 3600); s.reset();
  s.mark('2026-12-16', '2026-12-17'); s.connect('T2', 3600);
  g.open(); await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(sent.at(-1), ['2026-12-16', '2026-12-17', 'T2']);
  assert.equal(s.state(), 'idle');
});
