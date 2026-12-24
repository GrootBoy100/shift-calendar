import { darkMap, cellAt, rowCells, totalCells } from './grid.js';
import { loadReader } from './ocr.js';
import { findRoster } from './roster.js';
import * as gcal from './gcal.js';
import { addDays, fromLegacy, daysOf, span, monthDays, usesCode, nextShift } from './book.js';
import { createSync } from './autosync.js';
import { GOOGLE_CLIENT_ID } from './config.js';
import { DEFAULTS, COLORS, parseCode, combine, dates, addDay, periodLength, toEvents, toICS, checkTotals, guessStart, weekday, title, googleLink, inkOn } from './shifts.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const icon = (name) => { const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), u = document.createElementNS(NS, 'use'); u.setAttribute('href', `#i-${name}`); s.append(u); return s; };
const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const MONTH_NAMES = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const WEEK = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];
const FULL = { 'อา': 'อาทิตย์', 'จ': 'จันทร์', 'อ': 'อังคาร', 'พ': 'พุธ', 'พฤ': 'พฤหัสบดี', 'ศ': 'ศุกร์', 'ส': 'เสาร์' };
const thai = (d) => `${+d.slice(8)} ${MONTHS[+d.slice(5, 7) - 1]}`;
const longDate = (d) => `${FULL[weekday(d)]} ${thai(d)}`;
const thaiNow = (ms = Date.now()) => new Date(ms + 7 * 36e5).toISOString().slice(0, 16);
const today = () => thaiNow().slice(0, 10);
const LONG = 3000; // ด้านยาวของภาพที่ใช้อ่าน

// ---------- เก็บในเครื่อง ----------
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* โหมดส่วนตัว: ใช้ได้แต่ไม่จำ */ } } };
let S = { ...structuredClone(DEFAULTS), ...store.get('settings4') };
const device = store.get('device') ?? Math.random().toString(36).slice(2, 10);
store.set('device', device);
let book = store.get('book'), draft = store.get('draft'); // เวรที่ตรวจแล้ว กับใบที่ยังตรวจไม่เสร็จ
const known = (d) => d.parts.length > 0 && d.parts.every((p) => S.codes[p]);
if (!book) { // ครั้งแรกของรุ่นนี้: ย้ายใบล่าสุดจากรุ่น 10 มา (ไม่ลบของเดิม)
  const old = store.get('days');
  book = old?.days?.every(known) ? fromLegacy(old) : {};
  if (!Object.keys(book).length && old?.days?.length) setDraft(old.days, old.totals ?? {});
  store.set('book', book);
}
function setBook(next) { book = next; store.set('book', book); }

function applyTheme() {
  const r = document.documentElement;
  r.dataset.theme = S.theme;
  r.style.setProperty('--mark', S.accent);
  r.style.setProperty('--on-mark', inkOn(S.accent));
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(r).getPropertyValue('--paper').trim();
}

// ---------- ชิ้นส่วนที่ใช้ร่วมกัน ----------
/** ป้ายเวรแบบ Google Calendar: เวรต่อเนื่องติดกันเป็นแท่งเดียว วันหยุดเป็นตัวหนังสือเฉย ๆ */
function chips(parts) {
  const [a, b] = parts.map((p) => S.codes[p]);
  return el('span', { className: `chips${a && b && !a.off && !b.off && a.end === b.start ? ' joined' : ''}` }, ...parts.map((p) => {
    const c = S.codes[p], t = el('i', { textContent: p, className: p.length > 2 ? 'long' : '' });
    if (c && !c.off) { t.style.background = c.color; t.style.color = inkOn(c.color); }
    return t;
  }));
}
const label = (parts) => parts.length > 1 ? parts.map((p) => (S.codes[p]?.name ?? p).replace(/^เวร(?=.)/, '')).join('+') : S.codes[parts[0]]?.name ?? parts[0];
const eventsOf = (day) => toEvents([day], { ...S, hideOff: false });
const nameOf = (day) => eventsOf(day).map(title).join(', ');
const timeOf = (day) => eventsOf(day).map((e) => e.allDay ? 'ทั้งวัน' : `${e.start.slice(11)}–${e.end.slice(11)}`).join(', ');

/** ปุ่มเวรที่ใช้บ่อยหกแบบ ที่เหลืออยู่ในรายการเลือก */
function fillOptions(box, select, parts, pick) {
  const now = parts.join('/'), codes = Object.keys(S.codes);
  const all = [...codes, 'ช/บ', 'ช/ด', 'อบรม/ด', 'บ/ด', ...codes.filter((p) => !Object.hasOwn(DEFAULTS.codes, p)).map((p) => `ช/${p}`)].filter((k) => k.split('/').every((p) => S.codes[p]));
  if (now && !all.includes(now)) all.push(now);
  const main = ['ช', 'บ', 'ด', 'ช/บ', 'ช/ด', 'X'].filter((k) => all.includes(k)), more = all.filter((k) => !main.includes(k));
  const focused = box.contains(document.activeElement);
  box.replaceChildren(...main.map((k) => {
    const p = k.split('/'), b = el('button', { type: 'button', onclick: () => pick(p) }, chips(p), el('span', { textContent: label(p) }), icon('check'));
    b.setAttribute('aria-pressed', k === now);
    return b;
  }));
  if (focused) box.querySelector('[aria-pressed=true]')?.focus();
  select.replaceChildren(el('option', { value: '', textContent: 'เวรอื่น…' }), ...more.map((k) => el('option', { value: k, textContent: `${k}  ${label(k.split('/'))}` })));
  select.value = more.includes(now) ? now : '';
  select.onchange = () => { if (select.value) pick(select.value.split('/')); };
}
function fillMonth(box, days, tap) {
  const now = today();
  box.replaceChildren(...WEEK.map((t) => el('b', { textContent: t })), ...Array.from({ length: WEEK.indexOf(weekday(days[0].date)) }, () => el('span')),
    ...days.map((d) => {
      const b = el('button', { className: `cell${d.date === now ? ' today' : d.date < now ? ' past' : ''}${d.memo ? ' memoed' : ''}`, onclick: () => tap(d.date) },
        el('span', { className: 'no', textContent: d.date.endsWith('-01') && box !== $('month') ? thai(d.date) : +d.date.slice(8) }), d.parts.length ? chips(d.parts) : '');
      b.setAttribute('aria-label', `${thai(d.date)} ${known(d) ? nameOf(d) : 'ยังไม่มีเวร'}${d.date === now ? ' วันนี้' : ''}${d.memo ? ' มีรายละเอียด' : ''}`);
      return b;
    }));
}
/** แผ่นดูและแก้หนึ่งวัน ใช้ทั้งกับเวรที่บันทึกแล้วและใบที่กำลังตรวจ */
function openDay(date, get, put) {
  const render = () => {
    const d = { date, ...get() }, has = known(d);
    $('dayDate').textContent = longDate(date);
    $('dayName').textContent = has ? nameOf(d) : 'ยังไม่มีเวร';
    $('dayTime').textContent = has ? timeOf(d) : 'แตะเพื่อเลือกเวร';
    fillOptions($('dayOpts'), $('dayMore'), d.parts, (parts) => { put({ parts, note: '' }); render(); });
    $('dayMemo').parentElement.hidden = !has;
    // ยังไม่มี Client ID: เพิ่มทีละวันผ่านลิงก์ของ Google ไปก่อน (สร้างลิงก์ตอนกด เพื่อให้ได้รายละเอียดล่าสุด)
    $('dayLinks').replaceChildren(...GOOGLE_CLIENT_ID || !has ? [] : toEvents([d], S).map((e, i) => {
      const a = el('a', { target: '_blank', rel: 'noopener noreferrer', href: googleLink(e), textContent: `เพิ่ม${title(e)} ใน Google Calendar` });
      a.onclick = () => { a.href = googleLink(toEvents([{ date, ...get() }], S)[i]); };
      return a;
    }));
  };
  $('dayMemo').value = get().memo ?? '';
  $('dayMemo').oninput = () => put({ memo: $('dayMemo').value.trim() });
  render();
  $('day').showModal();
}

// ---------- หน้าจอ ----------
let goBack = null;
function show(id, backText, back) {
  for (const s of ['pick', 'locate', 'review', 'home']) $(s).hidden = s !== id;
  $('error').hidden = true;
  goBack = back; $('back').hidden = !back; $('appName').hidden = !!back; $('backText').textContent = backText ?? '';
  $('openSettings').hidden = id === 'locate' || id === 'review';
  scrollTo(0, 0);
}
const fail = (msg) => { $('error').textContent = msg; $('error').hidden = false; $('error').scrollIntoView({ block: 'nearest' }); };
const hasBook = () => Object.keys(book).length > 0;
function showPick() {
  job++; // ทิ้งงานอ่านที่ค้างอยู่
  $('resume').hidden = !draft;
  $('homeTip').hidden = !ios || notSafari || standalone || hasBook();
  if (hasBook()) show('pick', 'กลับ', showHome); else show('pick');
}
function showLocate() { show('locate', 'เปลี่ยนไฟล์', showPick); }

// ---------- 1 เปิดไฟล์ ----------
let pdf = null, pageNo = 1, img = null, map = null, cells = [], zoom = 1;
let rows = [], job = 0, choice = 0, busy = false; // แถวรายชื่อที่หาเจอ; job กันผลของไฟล์เก่ามาทับไฟล์ใหม่ choice กันผลของแถวก่อนหน้า
const page = $('page'), marks = $('marks'), ctx = page.getContext('2d', { willReadFrequently: true });
async function open(file) {
  if (!file) return;
  $('error').hidden = true;
  const me = ++job;
  try {
    pdf = null; pageNo = 1;
    if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
      const lib = await import('./vendor/pdf.min.mjs');
      lib.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href;
      pdf = await lib.getDocument({ data: await file.arrayBuffer() }).promise;
      await drawPdf();
    } else {
      const bmp = await createImageBitmap(file);
      const k = LONG / Math.max(bmp.width, bmp.height);
      page.width = Math.round(bmp.width * k); page.height = Math.round(bmp.height * k);
      ctx.drawImage(bmp, 0, 0, page.width, page.height);
    }
    if (me !== job) return;
    $('nextPage').hidden = !(pdf?.numPages > 1);
    showLocate(); fresh();
    await detect();
  } catch (e) { console.error(e); if (me === job) fail('เปิดไฟล์นี้ไม่ได้ ลองใช้ไฟล์ PDF หรือรูป JPG, PNG'); }
}
async function drawPdf() {
  const p = await pdf.getPage(pageNo), v = p.getViewport({ scale: 1 });
  const viewport = p.getViewport({ scale: LONG / Math.max(v.width, v.height) });
  page.width = Math.round(viewport.width); page.height = Math.round(viewport.height);
  await p.render({ canvas: page, canvasContext: ctx, viewport, intent: 'print' }).promise; // print: ไม่รอ requestAnimationFrame จึงไม่ค้างเมื่อสลับแอป
}
/** หมุนภาพเป็นองศา คืนฟังก์ชันแปลงพิกัดเดิมไปพิกัดใหม่ */
function rotate(deg) {
  const w = page.width, h = page.height, a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const W = Math.round(Math.abs(w * c) + Math.abs(h * s)), H = Math.round(Math.abs(w * s) + Math.abs(h * c));
  const copy = el('canvas', { width: w, height: h }); copy.getContext('2d').drawImage(page, 0, 0);
  page.width = W; page.height = H;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  ctx.translate(W / 2, H / 2); ctx.rotate(a); ctx.drawImage(copy, -w / 2, -h / 2); ctx.resetTransform();
  return (x, y) => [(x - w / 2) * c - (y - h / 2) * s + W / 2, (x - w / 2) * s + (y - h / 2) * c + H / 2];
}
function analyse() { img = ctx.getImageData(0, 0, page.width, page.height); map = darkMap(img); }
function fresh() { job++; choice++; rows = []; img = map = null; cells = []; manual(true); $('chosen').hidden = true; setZoom(fitZoom()); }

// ---------- 2 หาแถว ----------
/** สลับระหว่างรายชื่อกับเลือกเองบนภาพ */
function manual(on) {
  $('manual').hidden = !on; $('names').hidden = on; $('finding').hidden = true;
  $('toNames').hidden = !on || !rows.length; $('toManual').hidden = on;
  if (!on) $('hint').textContent = 'เลือกชื่อของคุณ';
}
/** ลองทุกทิศจนเจอหัววันที่ แล้วแสดงรายชื่อ; ถ้าไม่เจอให้เลือกเองบนภาพ */
async function detect() {
  const me = ++job;
  $('manual').hidden = true; $('names').hidden = true; $('toNames').hidden = $('toManual').hidden = true;
  $('finding').hidden = false; $('hint').textContent = 'กำลังหารายชื่อในใบเวร';
  $('finding').textContent = readers ? 'ใช้เวลาไม่กี่วินาที' : 'ครั้งแรกต้องโหลดตัวอ่านราว 10 MB';
  const pause = () => new Promise((f) => setTimeout(f, 20));
  let found = null;
  try {
    await getReaders();
    for (const turn of page.height > page.width ? [0, -90, 180, -90] : [0, 180, -90, 180]) {
      if (me !== job) return;
      if (turn) rotate(turn);
      await pause(); analyse();
      found = await findRoster(map, texts);
      if (found) break;
    }
    if (found && me === job) {
      const f = found.rows[0].first, t = tiltOf(f);
      if (t) { rotate(-t); analyse(); found = await findRoster(map, texts) ?? null; }
    }
  } catch (e) { console.error(e); if (me === job) fail('โหลดตัวอ่านไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วเลือกไฟล์อีกครั้ง'); }
  if (me !== job) return;
  rows = found?.rows ?? [];
  manual(!rows.length);
  if (!rows.length) return setZoom(fitZoom());
  $('names').replaceChildren(...rows.map((r) => {
    const w = r.first.x0 - r.x0, h = r.first.y1 - r.first.y0, c = el('canvas', { width: Math.round(w), height: Math.round(h) });
    c.getContext('2d').drawImage(page, r.x0, r.name.y0, w, h, 0, 0, c.width, c.height);
    const b = el('button', { onclick: () => pickRow(r) }, c, icon('check'));
    b.setAttribute('aria-label', r.text); b.setAttribute('aria-pressed', 'false');
    return b;
  }));
}
async function pickRow(r) {
  if (busy) return;
  for (const [i, b] of [...$('names').children].entries()) b.setAttribute('aria-pressed', rows[i] === r);
  await choose((r.first.x0 + r.first.x1) / 2, (r.first.y0 + r.first.y1) / 2);
}
/** องศาที่แถวเอียง หรือ 0 ถ้าไม่ต้องแก้ */
function tiltOf(first) {
  const probe = rowCells(map, first, 28), z = probe.at(-1);
  const t = Math.atan2(z.y0 - first.y0, z.x0 - first.x0) * 180 / Math.PI;
  return probe.length > 5 && Math.abs(t) > 0.7 && Math.abs(t) < 12 ? t : 0;
}
const fitZoom = () => Math.min(1, $('view').clientWidth / page.width);
function setZoom(z, cx, cy) {
  if ($('manual').hidden) return; // วัดขนาดไม่ได้ตอนซ่อนอยู่
  zoom = z;
  marks.width = page.width; marks.height = page.height;
  for (const c of [page, marks]) { c.style.width = page.width * z + 'px'; c.style.height = page.height * z + 'px'; }
  $('view').style.height = `min(62vh, ${Math.ceil(page.height * z) + 2}px)`;
  if (cx !== undefined) $('view').scrollTo(cx * z - $('view').clientWidth / 2, cy * z - $('view').clientHeight / 2);
  drawMarks();
  if (!cells.length) $('hint').textContent = z <= fitZoom() * 1.01 ? 'หมุนให้ตั้งตรง แล้วแตะแถวของคุณเพื่อขยาย' : 'แตะช่องเวรวันแรกในแถวของคุณ';
}
function drawMarks() {
  const g = marks.getContext('2d'); g.clearRect(0, 0, marks.width, marks.height);
  if (!cells.length) return;
  g.fillStyle = S.accent; g.strokeStyle = '#15171c'; g.lineWidth = 5;
  for (const c of cells) g.fillRect(c.x0, c.y0, c.x1 - c.x0, c.y1 - c.y0);
  for (const c of [cells[0], cells.at(-1)]) g.strokeRect(c.x0, c.y0, c.x1 - c.x0, c.y1 - c.y0);
}
page.addEventListener('click', async (e) => {
  if (busy) return;
  const x = e.offsetX / zoom, y = e.offsetY / zoom;
  if (zoom <= fitZoom() * 1.01 && zoom < 0.4) return setZoom(0.6, x, y);
  // แตะที่ชื่อก็ได้: หาแถวที่ตรงกัน
  const r = rows.find((r) => x >= r.x0 && x < r.first.x0 && y >= r.name.y0 && y < r.name.y1);
  await (r ? pickRow(r) : choose(x, y));
});
async function choose(x, y) {
  const me = ++choice;
  $('error').hidden = true;
  if (!map) analyse();
  let first = cellAt(map, x, y);
  if (!first) return fail('หาเส้นรอบช่องนี้ไม่เจอ แตะกลางช่องเวรวันแรกอีกครั้ง หรือใช้ภาพที่ชัดกว่านี้');
  const tilt = rows.length ? 0 : tiltOf(first); // มีรายชื่อแล้วแปลว่าหมุนตรงแล้ว
  if (tilt) { // ภาพเอียง: หมุนให้ตรงก่อนอ่าน
    [x, y] = rotate(-tilt)((first.x0 + first.x1) / 2, (first.y0 + first.y1) / 2);
    analyse();
    first = cellAt(map, x, y) ?? null;
    if (!first) { fresh(); return fail('ภาพเอียงมาก แอปหมุนให้แล้ว แตะช่องวันแรกอีกครั้ง'); }
  }
  cells = [first];
  if (rows.length === 0) $('hint').textContent = 'ตรวจแถวและวันแรก';
  $('chosen').hidden = false; $('dates').hidden = true; $('editDates').hidden = true; $('read').disabled = true;
  $('dateNote').textContent = 'กำลังอ่านวันที่';
  let start = null;
  try { start = await headerDate(first); } catch (e) { console.error(e); }
  if (me !== choice) return;
  $('start').value = start ?? ''; $('count').value = start ? periodLength(start) : 30;
  extend(); setZoom(zoom, x, y);
}
/** นับช่องตามจำนวนวัน แล้วบอกช่วงวันที่ให้ผู้ใช้เทียบกับใบ (มีชื่อวันช่วยจับวันแรกที่ผิด) */
function extend() {
  if (!cells.length) return;
  const n = Math.min(62, Math.max(1, +$('count').value || 1)), v = $('start').value, day = (d) => `${weekday(d)} ${thai(d)}`;
  cells = rowCells(map, cells[0], n);
  drawMarks();
  const short = cells.length < n;
  $('dateNote').textContent = !v ? 'ใส่วันแรกที่อยู่บนหัวตาราง' : short ? `ในภาพมีแค่ ${cells.length} ช่อง แก้จำนวนวันให้ตรง` : `เวรวันที่ ${day(v)} ถึง ${day(addDay(v, n - 1))}`;
  if (!v || short) $('dates').hidden = false;
  $('editDates').hidden = !$('dates').hidden;
  $('read').disabled = !v || short;
}

// ---------- 3 อ่านเวร ----------
let readers = null;
function getReaders() {
  return readers ??= (async () => {
    const ort = await import('./vendor/ort.wasm.min.mjs');
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmPaths = new URL('./vendor/', import.meta.url).href;
    const get = async (f) => { const r = await fetch(f); if (!r.ok) throw new Error(`${f}: ${r.status}`); return r; };
    const dict = await (await get('model/rec_dict.txt')).text();
    const out = [];
    for (const f of ['rec', 'rec2']) out.push(await loadReader(ort, new Uint8Array(await (await get(`model/${f}.onnx`)).arrayBuffer()), dict));
    return out;
  })().catch((e) => { readers = null; throw e; });
}
async function texts(cell) { const out = []; for (const r of await getReaders()) out.push((await r(img, map, cell)).text); return out; }

/** ไต่ขึ้นไปถึงหัวตาราง แล้วอ่านเลขวันที่กับตัวย่อวัน */
async function headerDate(first) {
  const up = [];
  for (let c = first; up.length < 60;) {
    const n = cellAt(map, (c.x0 + c.x1) / 2, c.y0 - (c.y1 - c.y0) * 0.35);
    if (!n || n.y1 > c.y0 + 5) break;
    up.push(c = n);
  }
  if (up.length < 2) return null;
  const today = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
  const top = await texts(up.at(-1)), wd = await texts(up.at(-2));
  for (const a of top) for (const b of wd) { const d = guessStart(a, b, today); if (d) return d; }
  return null;
}
async function readAll() {
  const btn = $('read'), text = btn.textContent, me = job, mine = cells, list = dates($('start').value, mine.length);
  busy = btn.disabled = true;
  try {
    const days = [], totals = {};
    for (const [i, cell] of mine.entries()) {
      btn.textContent = `กำลังอ่าน ${i + 1}/${mine.length}`;
      const t = await texts(cell), r = combine(t, S.codes);
      days.push({ date: list[i], parts: r.parts, note: r.note, sure: r.sure, cell });
      if (i % 3 === 2) await new Promise((f) => setTimeout(f));
      if (me !== job) return;
    }
    for (const t of totalCells(map, mine.at(-1))) {
      const [head] = (await texts(t.head)).filter(Boolean), nums = (await texts(t.value)).filter((v) => /^\d{1,2}$/.test(v));
      const key = head === 'OFF' ? 'OFF' : head && parseCode(head, S.codes).parts.join('/');
      if (['OFF', 'บ', 'ด', 'ช/บ', 'ช/ด'].includes(key) && !/S$/.test(head) && nums.length && nums.every((v) => v === nums[0])) totals[key] ??= +nums[0];
    }
    if (me !== job) return;
    setDraft(days, totals); startReview();
  } catch (e) { console.error(e); if (me === job) fail('อ่านเวรไม่สำเร็จ ลองกดอ่านเวรอีกครั้ง'); } finally { btn.textContent = text; busy = btn.disabled = false; }
}

// ---------- 4 ตรวจเฉพาะวันที่อ่านไม่ชัด ----------
let queue = [], at = 0;
/** ใบที่กำลังตรวจ จำไว้ในเครื่องเผื่อแอปถูกปิดกลางทาง (ไม่เก็บภาพใบเวรหรือชื่อ) */
function setDraft(days, totals) {
  draft = days && { totals, days: days.map((d) => { const parts = d.parts.filter((p) => S.codes[p]), sure = d.sure && known(d); return { ...d, parts, sure, guess: d.guess ?? parts.join('/'), guessNote: d.guessNote ?? d.note ?? '' }; }) };
  saveDraft();
}
function saveDraft() { store.set('draft', draft && { ...draft, days: draft.days.map(({ cell, ...d }) => d) }); }
function startReview() {
  queue = draft.days.filter((d) => !d.sure); at = 0;
  if (!queue.length && !checkTotals(draft.days, draft.totals).length) return finish();
  if (draft.days[0].cell) show('review', 'เปลี่ยนชื่อ', () => { showLocate(); if (rows.length) manual(false); else setZoom(zoom); });
  else show('review', 'กลับ', showPick);
  renderReview();
}
function renderReview() {
  const d = queue[at], asking = !!d;
  $('ask').hidden = !asking; $('totals').hidden = asking; $('askBack').hidden = !at;
  if (!asking) return renderTotals();
  const now = d.parts.join('/');
  $('left').textContent = `เหลือ ${queue.length - at} วันให้ตรวจ`;
  $('steps').replaceChildren(...queue.map((_, i) => el('i', { className: i < at ? 'done' : i === at ? 'now' : '' })));
  $('askDate').textContent = longDate(d.date);
  $('askPic').hidden = !d.cell; if (d.cell) drawCrop(d);
  $('askText').textContent = !d.cell ? (d.guess ? `แอปอ่านเป็น ${d.guess} ดูใบเวรแล้วเลือกให้ตรง` : 'แอปอ่านไม่ออก ดูใบเวรแล้วเลือกเวร') : d.guess ? `แอปอ่านเป็น ${d.guess} ตรงกับภาพไหม` : 'แอปอ่านไม่ออก ดูภาพแล้วเลือกเวร';
  fillOptions($('askOpts'), $('askMore'), d.parts, (parts) => { d.parts = parts; d.note = parts.join('/') === d.guess ? d.guessNote : ''; saveDraft(); renderReview(); });
  $('askNext').disabled = !now; $('askNext').textContent = !now ? 'เลือกเวรก่อน' : now === d.guess ? 'ถูกแล้ว' : 'ใช้เวรนี้';
}
/** ภาพช่องของวันนั้นกับช่องข้าง ๆ ไว้เทียบ */
function drawCrop(d) {
  const { x0, y0, x1, y1 } = d.cell, c = $('crop'), g = c.getContext('2d'), k = Math.min(c.width / 3 / (x1 - x0), (c.height - 40) / (y1 - y0));
  const X = (v) => (v - (x0 + x1) / 2) * k + c.width / 2, Y = (v) => (v - (y0 + y1) / 2) * k + c.height / 2;
  g.globalCompositeOperation = 'source-over'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = 'high'; g.drawImage(page, X(0), Y(0), page.width * k, page.height * k);
  g.globalCompositeOperation = 'multiply'; g.fillStyle = S.accent; g.fillRect(X(x0), Y(y0), (x1 - x0) * k, (y1 - y0) * k);
  g.globalCompositeOperation = 'source-over'; g.strokeStyle = '#1d1f23'; g.lineWidth = 9; g.strokeRect(X(x0), Y(y0), (x1 - x0) * k, (y1 - y0) * k);
  const near = (n) => { const v = addDay(d.date, n); return draft.days.some((o) => o.date === v) ? `${weekday(v)} ${+v.slice(8)}` : ''; };
  $('askDays').replaceChildren(el('span', { textContent: near(-1) }), el('strong', { textContent: near(0) }), el('span', { textContent: near(1) }));
  c.setAttribute('aria-label', `ภาพช่องวันที่ ${thai(d.date)} กับวันข้างเคียง`);
}
function renderTotals() {
  const bad = checkTotals(draft.days, draft.totals), name = (code) => code === 'OFF' ? 'หยุด' : code;
  $('totalsTitle').textContent = bad.length ? 'จำนวนเวรไม่ตรงกับใบเวร' : 'จำนวนเวรตรงกับใบเวรแล้ว';
  $('totalsText').textContent = [...bad.map((b) => `${name(b.code)}: ในใบเวร ${b.printed} แต่แอปนับได้ ${b.read}`), bad.length ? 'เทียบกับใบเวร แล้วแตะวันที่ผิดเพื่อแก้' : ''].filter(Boolean).join('\n');
  fillMonth($('draftMonth'), draft.days, (date) => {
    const d = draft.days.find((o) => o.date === date);
    openDay(date, () => d, (patch) => { Object.assign(d, patch); saveDraft(); renderTotals(); });
  });
  $('askNext').disabled = false; $('askNext').textContent = 'บันทึกเวร';
}
$('askNext').onclick = () => {
  if (!queue[at]) return finish();
  queue[at].sure = true; at++; saveDraft();
  if (at >= queue.length && !checkTotals(draft.days, draft.totals).length) return finish();
  renderReview(); scrollTo(0, 0);
};
$('askBack').onclick = () => { at--; renderReview(); scrollTo(0, 0); };
/** ตรวจครบ: เก็บลงเครื่อง แล้วส่งต่อ Google ถ้าเชื่อมไว้ */
function finish() {
  const { days } = draft, first = days[0].date, last = days.at(-1).date, now = today();
  setBook(addDays(book, days.map((d) => ({ ...d, memo: d.memo || book[d.date]?.memo })))); // อ่านใบเดิมซ้ำ รายละเอียดที่พิมพ์ไว้ไม่หาย
  setDraft(null);
  shown = (first <= now && now <= last ? now : first).slice(0, 7);
  mark(first, last); showHome(); autoConnect();
  navigator.storage?.persist?.().catch(() => { /* เบราว์เซอร์ไม่ให้: ยังใช้ได้ */ });
}

// ---------- 5 หน้าหลัก ----------
let shown = today().slice(0, 7);
function showHome() { show('home'); renderHome(); if (GOOGLE_CLIENT_ID) prepareGoogle(); }
function renderHome() {
  const now = today(), next = nextShift(book, S, new Date()), word = { [now]: 'วันนี้', [addDay(now)]: 'พรุ่งนี้' };
  $('nextLabel').textContent = next?.started ? 'กำลังอยู่เวร' : 'เวรถัดไป';
  $('nextName').firstElementChild.textContent = next ? title(next.event) : 'ยังไม่มีเวร';
  if (!next) $('nextWhen').textContent = 'เพิ่มใบเวรใหม่เมื่อได้ใบเดือนถัดไป';
  else {
    const { date, start, end } = next.event, near = word[date];
    $('nextWhen').replaceChildren(...next.started ? [el('strong', { textContent: `เลิก ${end.slice(11)} น.` })]
      : [el('strong', { textContent: `${near ?? longDate(date)} ${start.slice(11)}–${end.slice(11)}` }), near ? ` ${weekday(date)} ${thai(date)}` : '']);
  }
  const s = span(book), lo = [s?.first ?? now, now].sort()[0].slice(0, 7), hi = [s?.last ?? now, now].sort()[1].slice(0, 7);
  shown = shown < lo ? lo : shown > hi ? hi : shown;
  $('prevMonth').disabled = shown <= lo; $('nextMonth').disabled = shown >= hi;
  $('monthName').textContent = `${MONTH_NAMES[+shown.slice(5) - 1]} ${+shown.slice(0, 4) + 543}`;
  fillMonth($('month'), monthDays(book, shown), (date) => openDay(date, () => book[date] ?? { parts: [], note: '', memo: '' },
    (patch) => { edited = true; setBook({ ...book, [date]: { parts: [], note: '', memo: '', ...book[date], ...patch } }); mark(date, date); renderHome(); }));
  renderBar();
}
const step = (n) => { const [y, m] = shown.split('-').map(Number); shown = new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); renderHome(); };
$('prevMonth').onclick = () => step(-1); $('nextMonth').onclick = () => step(1);
let edited = false; // วันที่เปิดดูถูกแก้จริง
$('day').onclose = () => { if (edited) autoConnect(); edited = false; };

// ---------- 6 Google Calendar ----------
let progress = null, connecting = false;
const linked = () => !!GOOGLE_CLIENT_ID && !!store.get('linked');
const sync = createSync({ store, onChange: () => { if (!$('home').hidden) renderBar(); }, send: async ({ first, last, token }) => {
  const events = toEvents(daysOf(book, first, last).filter(known), S), before = store.get('calendar');
  progress = { n: 0, of: events.length };
  try {
    const id = await gcal.sync({ token, calendarId: before, events, settings: S, first, last, onProgress: (n, id) => { if (!linked()) return; store.set('calendar', id); progress = { n, of: events.length }; renderBar(); } });
    if (!linked()) return;
    if (before && id !== before) markAll(); // ปฏิทินเดิมถูกลบหรือเปลี่ยนบัญชี: ส่งใหม่ทั้งหมด
    store.set('sentAt', Date.now());
  } finally { progress = null; }
} });
const mark = (first, last) => { if (linked()) sync.mark(first, last); };
const markAll = () => { const s = span(book); if (s) mark(s.first, s.last); };
const prepareGoogle = () => gcal.prepare(GOOGLE_CLIENT_ID).catch((e) => console.warn(e));
/** quiet = ลองเองหลังผู้ใช้กดบันทึก: ถ้าไม่ได้ก็เงียบไว้ ปุ่ม "ส่งต่อ" ยังอยู่ */
async function connect(quiet) {
  if (connecting) return;
  $('error').hidden = true;
  if (!gcal.ready()) { prepareGoogle(); if (!quiet) fail('ยังต่อ Google ไม่ได้ ตรวจอินเทอร์เน็ต รอสักครู่แล้วกดอีกครั้ง'); return; }
  const first = !linked(); connecting = true;
  try {
    const { token, expiresIn } = await gcal.signIn(!first);
    if (first) { store.set('linked', true); markAll(); }
    sync.connect(token, expiresIn);
  } catch (e) {
    console.warn(e);
    if (!quiet) fail(/failed_to_open/.test(e.message) ? 'เบราว์เซอร์กันหน้าต่างของ Google ไว้ อนุญาตป๊อปอัปแล้วกดอีกครั้ง' : 'ยังไม่ได้เชื่อม Google Calendar กดอีกครั้งแล้วเลือกบัญชี');
  } finally { connecting = false; if (!$('home').hidden) renderBar(); }
}
function autoConnect() { if (linked() && sync.state() === 'reconnect' && navigator.userActivation?.isActive) connect(true); }
function unlink() { store.set('linked', false); sync.reset(); progress = null; }
function sentText() {
  const t = store.get('sentAt'); if (!t) return '';
  const s = thaiNow(t); return `ส่งล่าสุด${s.slice(0, 10) === today() ? 'วันนี้' : ` ${thai(s.slice(0, 10))}`} ${s.slice(11)} น.`;
}
function renderBar() {
  const g = !!GOOGLE_CLIENT_ID, on = linked(), state = on ? sync.state() : null;
  $('link').hidden = !g || on; $('export').hidden = g; $('strip').hidden = !on; $('barNote').hidden = on;
  const alerts = ALERTS.filter(([m]) => S.alerts.includes(m)).map(([, t]) => t);
  $('barNote').textContent = alerts.length ? `${g ? 'เชื่อมแล้ว' : ''}มือถือจะเตือนก่อนเข้าเวร ${alerts.map((t) => t.replace(' ', '\u00a0')).join(', ').replace(/, ([^,]*)$/, ' และ $1')}` : 'ยังไม่ได้เลือกเวลาเตือน เลือกได้ในตั้งค่า';
  $('progress').hidden = state !== 'sending';
  if (!on) return;
  const [i, head, text, go] = {
    idle: ['calcheck', 'ส่งเข้า Google แล้ว', sentText(), 'เปิดดู'],
    sending: ['cal', progress ? `กำลังส่ง ${progress.n}/${progress.of}` : 'กำลังส่ง', 'เปิดแอปไว้จนกว่าจะส่งครบ', ''],
    reconnect: ['again', 'มีเวรรอส่งเข้า Google', 'เวรเก็บในเครื่องแล้ว', 'ส่งต่อ'],
    retry: ['again', 'ส่งไม่สำเร็จ', 'ตรวจอินเทอร์เน็ตแล้วลองใหม่', 'ลองใหม่'],
  }[state];
  $('stripIcon').setAttribute('href', `#i-${i}`); $('stripTitle').textContent = head; $('stripText').textContent = text;
  $('stripGo').hidden = !go; $('stripGo').textContent = go;
  $('stripGo').onclick = state === 'idle' ? () => window.open('https://calendar.google.com/', '_blank', 'noopener') : state === 'retry' ? () => sync.flush() : () => connect();
  $('progress').setAttribute('aria-valuemax', progress?.of ?? 0); $('progress').setAttribute('aria-valuenow', progress?.n ?? 0);
  $('progress').firstElementChild.style.width = `${progress?.of ? 100 * progress.n / progress.of : 0}%`;
}
$('link').onclick = () => connect();

// ---------- 7 ไฟล์ปฏิทิน ----------
const ios = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const notSafari = /CriOS|FxiOS|EdgiOS|OPiOS|GSA\/|Line\/|FBAN|FBAV|Instagram/i.test(navigator.userAgent);
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
/** คืน true เมื่อดาวน์โหลดเป็นไฟล์ (iPhone มีหน้าต่างของตัวเอง) */
function download(ics, name) {
  if (ios) { openOnIphone(ics, name); return false; }
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
  const a = el('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}
/** iPhone: เตรียมไฟล์ไว้ที่ที่อยู่จริงผ่าน sw.js แล้วให้ผู้ใช้แตะลิงก์เอง มีปุ่มแชร์ไฟล์เป็นทางสำรอง */
async function openOnIphone(ics, name) {
  $('iosWarn').hidden = !notSafari; $('iosOpen').hidden = true; $('iosFail').hidden = true;
  const file = new File([ics], 'shifts.ics', { type: 'text/calendar' });
  $('iosShare').hidden = !navigator.canShare?.({ files: [file] });
  $('iosShare').onclick = () => navigator.share({ files: [file], title: name }).catch(() => { /* ผู้ใช้ปิดหน้าต่างแชร์ */ });
  $('ios').showModal();
  try {
    await Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(() => no(new Error('sw timeout')), 6000))]);
    const url = new URL(`cal/shifts-${Date.now()}.ics`, location.href);
    await caches.delete('cal');
    await (await caches.open('cal')).put(url.pathname, new Response(ics, { headers: { 'Content-Type': 'text/calendar; charset=utf-8' } }));
    $('iosOpen').href = url.href; $('iosOpen').hidden = false;
  } catch (e) { console.error(e); $('iosFail').hidden = false; }
}
$('iosClose').onclick = () => $('ios').close();
/** ตั้งแต่วันนี้ไป ถ้าไม่มีก็ใช้เดือนที่เปิดดูอยู่ */
function toFile() {
  const ahead = daysOf(book, today(), '9999-12-31'), days = (ahead.length ? ahead : daysOf(book, `${shown}-01`, `${shown}-31`)).filter(known), events = toEvents(days, S);
  if (!events.length) { $('settings').close(); return fail('ยังไม่มีเวรให้บันทึก เพิ่มใบเวรก่อน'); }
  const name = `เวร-${days[0].date}.ics`;
  if (download(toICS(events, S, new Date(), device), name)) { $('fileName').textContent = name; $('saved').showModal(); }
}
$('export').onclick = $('toFile').onclick = toFile;
$('testAlert').onclick = () => {
  const at = (min) => thaiNow(Date.now() + min * 6e4), start = at(5);
  download(toICS([{ date: start.slice(0, 10), start, end: at(10), names: ['ทดสอบการเตือน'], emojis: ['🔔'], codes: ['ทดสอบ'], note: '' }], { alerts: [2] }, new Date(), `test${Date.now()}`), 'ทดสอบ.ics');
};

// ---------- 8 ตั้งค่า ----------
const ALERTS = [[1440, '1 วัน'], [720, '12 ชม.'], [180, '3 ชม.'], [120, '2 ชม.'], [60, '1 ชม.'], [30, '30 นาที']];
let resend = false; // มีการแก้ที่กระทบปฏิทิน: ส่งใหม่ทีเดียวตอนปิดหน้าตั้งค่า
function save(affects = true) { store.set('settings4', S); applyTheme(); resend ||= affects; if (!$('home').hidden) renderHome(); }
function renderSettings() {
  $('alerts').replaceChildren(...ALERTS.map(([min, t]) => el('label', {}, el('input', { type: 'checkbox', checked: S.alerts.includes(min), onchange: (e) => { S.alerts = ALERTS.map((a) => a[0]).filter((m) => m === min ? e.target.checked : S.alerts.includes(m)); save(); } }), t)));
  $('codes').replaceChildren(...Object.entries(S.codes).map(([k, c]) => el('button', { type: 'button', className: 'code', onclick: () => openShift(k) },
    chips([k]), el('span', {}, `${c.name} ${c.emoji ?? ''}`.trim(), c.off ? '' : el('small', { textContent: `${c.start}–${c.end}` })), icon('right'))));
  $('linkRow').hidden = !GOOGLE_CLIENT_ID; $('linkSwitch').checked = linked();
  $('hideOff').checked = S.hideOff; $('theme').value = S.theme; $('accent').value = S.accent;
}
$('openSettings').onclick = () => { renderSettings(); $('settings').showModal(); };
$('settings').onclose = () => {
  const s = span(book), now = today();
  if (resend && s && s.last >= now) { mark(s.first > now ? s.first : now, s.last); autoConnect(); }
  resend = false;
};
$('linkSwitch').onchange = (e) => {
  if (!e.target.checked) { unlink(); if (!$('home').hidden) renderBar(); return; }
  $('settings').close(); if (hasBook()) showHome(); connect();
};
$('hideOff').onchange = (e) => { S.hideOff = e.target.checked; save(); };
$('theme').onchange = (e) => { S.theme = e.target.value; save(false); };
$('accent').oninput = (e) => { S.accent = e.target.value; save(false); };
$('reset').onclick = () => {
  if (!confirm('คืนชื่อ สี เวลา และการเตือนเป็นค่าเริ่มต้น?')) return;
  const mine = Object.entries(S.codes).filter(([k]) => !Object.hasOwn(DEFAULTS.codes, k) && inUse(k)); // ชนิดเวรที่เพิ่มเองและยังใช้อยู่ ต้องเก็บไว้
  S = structuredClone(DEFAULTS); Object.assign(S.codes, Object.fromEntries(mine)); save(); renderSettings();
};
const inUse = (k) => usesCode(book, k) + (draft?.days.filter((d) => d.parts.includes(k)).length ?? 0);

/** แก้หรือเพิ่มชนิดเวร; เก็บเมื่อกดเสร็จเท่านั้น */
function openShift(code) {
  const c = { name: '', emoji: '', color: '#7986cb', start: '08:00', end: '16:00', ...S.codes[code] };
  const note = (msg) => { $('shiftNote').textContent = msg ?? ''; $('shiftNote').hidden = !msg; };
  const render = () => {
    const tile = el('i', { textContent: code ?? ($('shiftCode').value.trim() || '?') });
    if (!$('shiftOff').checked) { tile.style.background = c.color; tile.style.color = inkOn(c.color); }
    $('shiftChip').replaceChildren(el('span', { className: 'chips' }, tile));
    $('shiftTimes').hidden = $('shiftOff').checked;
    $('shiftColor').textContent = COLORS.find((x) => x[2] === c.color)?.[1] ?? '';
    for (const b of $('swatches').children) b.setAttribute('aria-pressed', b.dataset.color === c.color);
  };
  $('shiftTitle').textContent = code ? `${c.name} ${c.emoji ?? ''}`.trim() : 'เพิ่มชนิดเวร';
  $('shiftCodeRow').hidden = !!code; $('shiftCode').value = ''; $('shiftCode').oninput = () => { note(); render(); };
  $('shiftName').value = c.name; $('shiftEmoji').value = c.emoji ?? ''; $('shiftStart').value = c.start; $('shiftEnd').value = c.end; $('shiftOff').checked = !!c.off; $('shiftOff').onchange = render;
  $('swatches').replaceChildren(...COLORS.map(([, name, hex]) => {
    const b = el('button', { type: 'button', onclick: () => { c.color = hex; render(); } }, icon('check'));
    b.dataset.color = hex; b.style.background = hex; b.style.color = inkOn(hex); b.setAttribute('aria-label', `สี${name}`);
    return b;
  }));
  $('shiftDelete').hidden = !code || Object.hasOwn(DEFAULTS.codes, code);
  $('shiftDelete').onclick = () => {
    const n = inUse(code);
    if (n) return note(`ยังมีเวรนี้อยู่ ${n} วัน เปลี่ยนเวรของวันเหล่านั้นก่อนแล้วค่อยลบ`);
    delete S.codes[code]; save(); renderSettings(); $('shift').close();
  };
  $('shiftDone').onclick = (e) => {
    e.preventDefault();
    const k = code ?? $('shiftCode').value.replace(/[\s/]/g, ''), off = $('shiftOff').checked;
    if (!k) return note('ใส่ตัวย่อที่เขียนในใบเวร');
    if (!code && Object.hasOwn(S.codes, k)) return note(`มี ${k} อยู่แล้ว ใช้ตัวย่ออื่น`);
    if (!off && !($('shiftStart').value && $('shiftEnd').value)) return note('ใส่เวลาเริ่มและเวลาเลิก');
    S.codes[k] = { name: $('shiftName').value.trim() || k, emoji: $('shiftEmoji').value.trim(), color: c.color, start: $('shiftStart').value || '08:00', end: $('shiftEnd').value || '16:00', ...(off && { off: true }) };
    save(); renderSettings(); $('shift').close();
  };
  note(); render();
  $('shift').showModal();
}
$('addCode').onclick = () => openShift(null);
let installer = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installer = e; $('install').hidden = false; });
$('install').onclick = () => { installer?.prompt(); installer = null; $('install').hidden = true; };

// ---------- ปุ่ม ----------
for (const id of ['file', 'camera']) $(id).onchange = (e) => { open(e.target.files[0]); e.target.value = ''; };
$('drop').ondragover = (e) => e.preventDefault();
$('drop').ondrop = (e) => { e.preventDefault(); open(e.dataTransfer.files[0]); };
$('back').onclick = () => goBack?.();
$('add').onclick = showPick;
$('resume').onclick = startReview;
$('rotL').onclick = () => { rotate(-90); fresh(); };
$('rotR').onclick = () => { rotate(90); fresh(); };
$('fit').onclick = () => setZoom(fitZoom());
$('nextPage').onclick = async () => { pageNo = pageNo % pdf.numPages + 1; await drawPdf(); fresh(); await detect(); };
$('toNames').onclick = () => manual(false);
$('toManual').onclick = () => { if (busy) return; choice++; cells = []; $('chosen').hidden = true; manual(true); setZoom(fitZoom()); };
$('editDates').onclick = () => { $('dates').hidden = false; $('editDates').hidden = true; $('start').focus(); };
$('start').onchange = () => { if ($('start').value) $('count').value = periodLength($('start').value); extend(); };
$('count').onchange = extend;
$('read').onclick = readAll;
for (const d of document.querySelectorAll('.sheet')) d.addEventListener('click', (e) => { if (e.target === d && e.clientY < d.getBoundingClientRect().top) d.close(); }); // แตะนอกแผ่นเพื่อปิด

applyTheme();
if (hasBook()) showHome(); else showPick();

addEventListener('online', () => { if (linked()) { prepareGoogle(); sync.flush(); } });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (!$('home').hidden && !document.querySelector('dialog[open]')) renderHome(); // เปิดค้างข้ามวัน
  navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => { /* ออฟไลน์ */ });
});
if ('serviceWorker' in navigator) {
  const before = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn(e));
  // มีรุ่นใหม่: เปิดหน้าอีกครั้งเฉพาะตอนไม่ได้ทำอะไรค้างอยู่
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (before && ($('locate').hidden && $('review').hidden) && !document.querySelector('dialog[open]') && !(linked() && sync.state() === 'sending')) location.reload();
  });
}
