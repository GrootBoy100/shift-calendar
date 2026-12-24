// ให้แอปติดตั้งและเปิดได้โดยไม่มีเน็ต และตอบ cal/*.ics ด้วยไฟล์ที่หน้าเว็บเตรียมไว้ในเครื่อง
// (iPhone เปิดหน้าเพิ่มลงปฏิทินให้เฉพาะไฟล์จากที่อยู่ https จริง) ไม่ส่งอะไรออกนอกเครื่อง
const VERSION = '11'; // ต้องตรงกับ config.js และ version.txt
const SHELL = ['./', 'app.js', 'autosync.js', 'book.js', 'config.js', 'gcal.js', 'grid.js', 'ocr.js', 'roster.js', 'shifts.js', 'style.css', 'manifest.webmanifest',
  'icon.svg', 'icon.png', 'icon-192.png', 'icon-512.png', 'icon-maskable.png',
  'fonts/sarabun-400.woff2', 'fonts/sarabun-600.woff2', 'fonts/poppins-400.woff2', 'fonts/poppins-600.woff2'];
const APP = `app-${VERSION}`, READER = 'reader-1'; // เปลี่ยนเลข READER เมื่อเปลี่ยนไฟล์ใน vendor/ หรือ model/
const HOME = new URL('./', self.location).href;

self.addEventListener('install', (e) => e.waitUntil((async () => {
  const cache = await caches.open(APP);
  await Promise.all(SHELL.map(async (f) => {
    const r = await fetch(new Request(f, { cache: 'reload' }));
    if (!r.ok) throw new Error(`${f}: ${r.status}`);
    await cache.put(new URL(f, HOME).href, r);
  }));
  await self.skipWaiting();
})()));

self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const n of await caches.keys()) if ((n.startsWith('app-') && n !== APP) || (n.startsWith('reader-') && n !== READER)) await caches.delete(n);
  await self.clients.claim();
})()));

const calendar = async (url) => await (await caches.open('cal')).match(url.pathname)
  ?? new Response('ไม่พบไฟล์ กลับไปกดเพิ่มลงปฏิทินอีกครั้ง', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
const stored = async (href, request) => await (await caches.open(APP)).match(href) ?? fetch(request);
/** ตัวอ่านใบเวรไฟล์ใหญ่ เก็บไว้หลังใช้ครั้งแรก */
async function reader(request) {
  const cache = await caches.open(READER), hit = await cache.match(request.url);
  if (hit) return hit;
  const r = await fetch(request);
  if (r.ok) await cache.put(request.url, r.clone()).catch(() => { /* เครื่องเต็ม: ใช้ได้แต่ไม่จำ */ });
  return r;
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || !url.href.startsWith(HOME)) return;
  const path = url.pathname.slice(new URL(HOME).pathname.length);
  if (/^cal\/[^/]+\.ics$/.test(path)) return e.respondWith(calendar(url));
  if (/^(vendor|model)\//.test(path)) return e.respondWith(reader(e.request));
  if (path === '') return e.respondWith(stored(HOME, e.request));
  if (SHELL.includes(path)) e.respondWith(stored(HOME + path, e.request));
});
