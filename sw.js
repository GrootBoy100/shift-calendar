// หน้าที่เดียว: ตอบ cal/*.ics ด้วยไฟล์ที่หน้าเว็บเตรียมไว้ในเครื่อง เพราะ iPhone เปิดหน้าเพิ่มลงปฏิทินให้เฉพาะไฟล์จากที่อยู่ https จริง
// ไม่แคชไฟล์ของแอป และไม่ส่งอะไรออกนอกเครื่อง
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const { pathname } = new URL(e.request.url);
  if (!/\/cal\/[^/]+\.ics$/.test(pathname)) return;
  e.respondWith(caches.open('cal').then((c) => c.match(pathname)).then((r) => r ?? new Response('ไม่พบไฟล์ กลับไปกดเพิ่มลงปฏิทินอีกครั้ง', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })));
});
