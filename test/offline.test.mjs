import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';
import { VERSION } from '../config.js';
const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const BASE = 'https://x.test/shift-calendar/';

/** รัน sw.js กับแคชและเน็ตจำลอง */
function worker({ online = true } = {}) {
  const stores = new Map(), on = {}, net = [];
  const key = (r) => new URL(typeof r === 'string' ? r : r.url, BASE).href;
  const open = async (n) => {
    if (!stores.has(n)) stores.set(n, new Map());
    const m = stores.get(n);
    return { match: async (r) => m.get(key(r))?.clone(), put: async (r, v) => { m.set(key(r), v); } };
  };
  const state = { online };
  const ctx = { URL, Response, Promise, console, Request: class { constructor(u, o) { this.url = key(u); Object.assign(this, o); } },
    caches: { open, keys: async () => [...stores.keys()], delete: async (n) => stores.delete(n) },
    fetch: async (r) => { net.push(key(r)); if (!state.online) throw new TypeError('offline'); return new Response(`net:${key(r)}`); } };
  ctx.self = { location: new URL('sw.js', BASE), addEventListener: (t, f) => { on[t] = f; }, skipWaiting: async () => {}, clients: { claim: async () => {} } };
  vm.runInNewContext(read('sw.js'), ctx);
  const life = async (t) => { let p; on[t]({ waitUntil: (x) => { p = x; } }); await p; };
  const get = async (path, props = {}) => { let p; on.fetch({ request: { url: new URL(path, BASE).href, method: 'GET', mode: 'cors', ...props }, respondWith: (x) => { p = x; } }); return p && await (await p).text(); };
  return { stores, state, net, life, get, open };
}

test('เลขรุ่นใน sw.js ต้องตรงกับแอป', () => { assert.match(read('sw.js'), new RegExp(`VERSION = '${VERSION}'`)); });
test('ทุกไฟล์ที่แอปต้องใช้ตอนเปิด อยู่ในรายการของ sw.js และมีจริง', () => {
  const shell = vm.runInNewContext(`${/const SHELL = \[[^\]]*\]/.exec(read('sw.js'))[0]}; SHELL`);
  for (const f of shell) assert.ok(f === './' || existsSync(new URL(`../${f}`, import.meta.url)), f);
  const need = new Set(['manifest.webmanifest']);
  for (const [, f] of read('index.html').matchAll(/(?:href|src)="([\w.-]+\.\w+)"/g)) if (f !== 'sw.js') need.add(f);
  const walk = (f) => { need.add(f); for (const [, g] of read(f).matchAll(/from '\.\/([\w.-]+)'/g)) if (!need.has(g)) walk(g); };
  walk('app.js');
  for (const { src } of JSON.parse(read('manifest.webmanifest')).icons) need.add(src);
  for (const [, f] of read('style.css').matchAll(/url\((fonts\/[^)]+)\)/g)) need.add(f);
  assert.deepEqual([...need].filter((f) => !shell.includes(f)), []);
});
test('ติดตั้งแล้วเปิดได้โดยไม่มีเน็ต', async () => {
  const w = worker();
  await w.life('install'); await w.life('activate');
  w.state.online = false;
  assert.equal(await w.get('./', { mode: 'navigate' }), `net:${BASE}`);
  assert.equal(await w.get('?from=home', { mode: 'navigate' }), `net:${BASE}`);
  assert.equal(await w.get('app.js'), `net:${BASE}app.js`);
});
test('ตัวอ่านใบเวรเก็บไว้หลังใช้ครั้งแรก', async () => {
  const w = worker();
  await w.get('model/rec.onnx'); w.state.online = false;
  assert.equal(await w.get('model/rec.onnx'), `net:${BASE}model/rec.onnx`);
});
test('รุ่นใหม่ลบแคชรุ่นเก่า แต่เก็บตัวอ่านกับไฟล์ปฏิทินไว้', async () => {
  const w = worker();
  for (const n of ['app-1', 'cal', 'reader-1']) await w.open(n);
  await w.life('install'); await w.life('activate');
  assert.deepEqual([...w.stores.keys()].sort(), [`app-${VERSION}`, 'cal', 'reader-1']);
});
test('ไฟล์ .ics ที่เตรียมไว้ยังเปิดได้ และเลขรุ่นกับเว็บอื่นไม่ผ่านแคช', async () => {
  const w = worker();
  await (await w.open('cal')).put(`${BASE}cal/shifts-1.ics`, new Response('ICS'));
  assert.equal(await w.get('cal/shifts-1.ics'), 'ICS');
  assert.match(await w.get('cal/none.ics'), /ไม่พบไฟล์/);
  assert.equal(await w.get('version.txt'), undefined);
  assert.equal(await w.get('https://www.googleapis.com/calendar/v3/calendars'), undefined);
  assert.equal(await w.get('app.js', { method: 'POST' }), undefined);
});
