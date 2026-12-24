import { darkMap, cellAt, rowCells, totalCells } from './grid.js';
import { loadReader } from './ocr.js';
import { DEFAULTS, parseCode, combine, dates, periodLength, toEvents, toICS, checkTotals, guessStart, weekday } from './shifts.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const thai = (d) => `${+d.slice(8)} ${MONTHS[+d.slice(5, 7) - 1]}`;
const FULL = { 'อา': 'อาทิตย์', 'จ': 'จันทร์', 'อ': 'อังคาร', 'พ': 'พุธ', 'พฤ': 'พฤหัสบดี', 'ศ': 'ศุกร์', 'ส': 'เสาร์' };
const LONG = 3000; // ด้านยาวของภาพที่ใช้อ่าน

// ---------- การตั้งค่า (เก็บในเครื่องเท่านั้น) ----------
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* โหมดส่วนตัว: ใช้ได้แต่ไม่จำ */ } } };
let S = { ...structuredClone(DEFAULTS), ...store.get('settings') };
const device = store.get('device') ?? Math.random().toString(36).slice(2, 10);
store.set('device', device);
function save() { store.set('settings', S); applyTheme(); if (days.length) renderReview(); }
function applyTheme() {
  const r = document.documentElement;
  r.dataset.theme = S.theme;
  r.style.setProperty('--accent', S.accent);
  const [R, G, B] = [1, 3, 5].map((i) => parseInt(S.accent.slice(i, i + 2), 16));
  r.style.setProperty('--on', 0.3 * R + 0.59 * G + 0.11 * B > 150 ? '#111' : '#fff');
}

// ---------- สถานะ ----------
let days = [], totals = {};
let pdf = null, pageNo = 1, img = null, map = null, cells = [], zoom = 1;
const page = $('page'), marks = $('marks'), ctx = page.getContext('2d', { willReadFrequently: true });
const show = (id) => { for (const s of ['pick', 'locate', 'review']) $(s).hidden = s !== id; $('error').hidden = true; scrollTo(0, 0); };
const fail = (msg) => { $('error').textContent = msg; $('error').hidden = false; $('error').scrollIntoView({ block: 'nearest' }); };

// ---------- 1 เปิดไฟล์ ----------
async function open(file) {
  if (!file) return;
  $('error').hidden = true;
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
    $('nextPage').hidden = !(pdf?.numPages > 1);
    show('locate'); fresh();
  } catch (e) { console.error(e); fail('เปิดไฟล์นี้ไม่ได้ ลองใช้ PDF หรือรูป JPG/PNG'); }
}
async function drawPdf() {
  const p = await pdf.getPage(pageNo), v = p.getViewport({ scale: 1 });
  const viewport = p.getViewport({ scale: LONG / Math.max(v.width, v.height) });
  page.width = Math.round(viewport.width); page.height = Math.round(viewport.height);
  await p.render({ canvas: page, canvasContext: ctx, viewport }).promise;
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
function fresh() { img = map = null; cells = []; $('chosen').hidden = true; setZoom(fitZoom()); }

// ---------- 2 หาแถว ----------
const fitZoom = () => Math.min(1, $('view').clientWidth / page.width);
function setZoom(z, cx, cy) {
  zoom = z;
  marks.width = page.width; marks.height = page.height;
  for (const c of [page, marks]) { c.style.width = page.width * z + 'px'; c.style.height = page.height * z + 'px'; }
  $('view').style.height = `min(62vh, ${Math.ceil(page.height * z) + 2}px)`;
  if (cx !== undefined) $('view').scrollTo(cx * z - $('view').clientWidth / 2, cy * z - $('view').clientHeight / 2);
  drawMarks();
  if (!cells.length) $('hint').textContent = z <= fitZoom() * 1.01 ? 'หมุนให้ตั้งตรง แล้วแตะแถวของคุณเพื่อซูม' : 'แตะช่องเวรวันแรกในแถวของคุณ';
}
function drawMarks() {
  const g = marks.getContext('2d'); g.clearRect(0, 0, marks.width, marks.height);
  if (!cells.length) return;
  g.fillStyle = S.accent + '40'; g.strokeStyle = S.accent; g.lineWidth = 5;
  for (const c of cells) g.fillRect(c.x0, c.y0, c.x1 - c.x0, c.y1 - c.y0);
  for (const c of [cells[0], cells.at(-1)]) g.strokeRect(c.x0, c.y0, c.x1 - c.x0, c.y1 - c.y0);
}
page.addEventListener('click', async (e) => {
  const x = e.offsetX / zoom, y = e.offsetY / zoom;
  if (zoom <= fitZoom() * 1.01 && zoom < 0.4) return setZoom(0.6, x, y);
  await choose(x, y);
});
async function choose(x, y) {
  $('error').hidden = true;
  if (!map) analyse();
  let first = cellAt(map, x, y);
  if (!first) return fail('หาเส้นรอบช่องนี้ไม่เจอ ลองแตะกลางช่องเวรวันแรกอีกครั้ง หรือใช้ภาพที่ชัดกว่านี้');
  const probe = rowCells(map, first, 28), z = probe.at(-1);
  const tilt = Math.atan2(z.y0 - first.y0, z.x0 - first.x0) * 180 / Math.PI;
  if (probe.length > 5 && Math.abs(tilt) > 0.7 && Math.abs(tilt) < 12) { // ภาพเอียง: หมุนให้ตรงก่อนอ่าน
    [x, y] = rotate(-tilt)((first.x0 + first.x1) / 2, (first.y0 + first.y1) / 2);
    analyse();
    first = cellAt(map, x, y) ?? null;
    if (!first) { fresh(); return fail('ภาพเอียงมาก แอปหมุนให้แล้ว แตะช่องวันแรกอีกครั้ง'); }
  }
  cells = [first];
  $('hint').textContent = 'ตรวจกรอบและวันแรก';
  $('chosen').hidden = false;
  $('start').value = ''; $('count').value = 30;
  try { $('start').value = await headerDate(first) ?? ''; } catch (e) { console.error(e); }
  if ($('start').value) $('count').value = periodLength($('start').value);
  extend(); setZoom(zoom, x, y);
  $('read').scrollIntoView({ block: 'end', behavior: 'smooth' });
}
function extend() {
  if (!cells.length) return;
  const n = Math.min(62, Math.max(1, +$('count').value || 1)), v = $('start').value;
  cells = rowCells(map, cells[0], n);
  drawMarks();
  $('dateNote').textContent = (v ? `วัน${FULL[weekday(v)]}ที่ ${thai(v)} ถึงวัน${FULL[weekday(dates(v, n).at(-1))]}ที่ ${thai(dates(v, n).at(-1))}` : 'กรอกวันแรกที่อยู่บนหัวตาราง')
    + (cells.length < n ? ` — ในภาพมีแค่ ${cells.length} ช่อง` : '');
  $('read').disabled = !v || cells.length < n;
}

// ---------- 3 OCR ----------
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
  const btn = $('read'), label = btn.textContent, list = dates($('start').value, cells.length);
  btn.disabled = true;
  try {
    days = []; totals = {};
    for (const [i, cell] of cells.entries()) {
      btn.textContent = `กำลังอ่าน ${i + 1}/${cells.length}`;
      const t = await texts(cell), r = combine(t, S.codes);
      days.push({ date: list[i], parts: r.parts, note: r.note, sure: r.sure, raw: t.find(Boolean) ?? '', cell });
      if (i % 3 === 2) await new Promise((f) => setTimeout(f));
    }
    for (const t of totalCells(map, cells.at(-1))) {
      const [head] = (await texts(t.head)).filter(Boolean), nums = (await texts(t.value)).filter((v) => /^\d{1,2}$/.test(v));
      const key = head === 'OFF' ? 'OFF' : head && parseCode(head, S.codes).parts.join('/');
      if (['OFF', 'บ', 'ด', 'ช/บ', 'ช/ด'].includes(key) && !/S$/.test(head) && nums.length && nums.every((v) => v === nums[0])) totals[key] ??= +nums[0];
    }
    show('review'); renderReview();
  } catch (e) { console.error(e); fail('อ่านเวรไม่สำเร็จ เช็กอินเทอร์เน็ตแล้วลองใหม่ (ครั้งแรกต้องโหลดตัวอ่าน)'); }
  btn.textContent = label; btn.disabled = false;
}

// ---------- 4 ตรวจ ----------
function options(day) {
  const list = [...Object.keys(S.codes), 'ช/บ', 'ช/ด', 'อบรม/ด', 'บ/ด'].filter((k) => k.split('/').every((p) => S.codes[p]));
  for (const p of Object.keys(S.codes)) if (!Object.hasOwn(DEFAULTS.codes, p) && S.codes['ช']) list.push(`ช/${p}`);
  const now = day.parts.join('/');
  if (now && !list.includes(now)) list.push(now);
  return [el('option', { value: '', textContent: 'เลือกเวร…', disabled: true, selected: !now }), ...list.map((k) => el('option', { value: k, textContent: `${k}  ${k.split('/').map((p) => S.codes[p]?.name ?? p).join('+')}`, selected: k === now }))];
}
function thumb(day) {
  const { x0, y0, x1, y1 } = day.cell, c = el('canvas', { width: 184, height: 116 }), g = c.getContext('2d');
  const m = 4, w = x1 - x0 + 2 * m, h = y1 - y0 + 2 * m, k = Math.min(184 / w, 116 / h);
  g.fillStyle = '#fff'; g.fillRect(0, 0, 184, 116);
  g.drawImage(page, x0 - m, y0 - m, w, h, (184 - w * k) / 2, (116 - h * k) / 2, w * k, h * k);
  c.setAttribute('role', 'img'); c.setAttribute('aria-label', `ภาพช่องวันที่ ${thai(day.date)}`);
  return c;
}
const times = (day) => toEvents([day], { ...S, hideOff: false }).map((e) => e.allDay ? 'ทั้งวัน' : `${e.start.slice(11)}–${e.end.slice(11)}${e.end.slice(0, 10) > e.start.slice(0, 10) && !e.end.endsWith('00:00') ? ' วันถัดไป' : ''}`).join(', ');
function renderReview() {
  for (const d of days) if (!d.parts.length || d.parts.some((p) => !S.codes[p])) { d.sure = false; d.parts = d.parts.filter((p) => S.codes[p]); }
  const left = days.filter((d) => !d.sure).length, bad = checkTotals(days, totals);
  const st = $('status'); st.className = left || bad.length ? 'warn' : '';
  st.textContent = [
    left ? `เหลือ ${left} วันที่ต้องตรวจ เทียบกับภาพแล้วเลือกให้ถูก` : 'ตรวจครบแล้ว',
    ...bad.map((b) => `ยอด ${b.code} ไม่ตรง: ในใบ ${b.printed} แต่ในแอป ${b.read}`),
    !bad.length && Object.keys(totals).length ? `ยอดตรงกับท้ายแถวในใบ (${Object.keys(totals).join(', ')})` : '',
  ].filter(Boolean).join('\n');
  $('export').textContent = left ? `ตรวจอีก ${left} วัน` : 'เพิ่มลงปฏิทิน';

  const lead = new Date(days[0].date).getUTCDay();
  $('month').replaceChildren(...['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'].map((t) => el('b', { textContent: t })), ...Array.from({ length: lead }, () => el('span')),
    ...days.map((d, i) => {
      const b = el('button', { className: d.sure ? '' : 'check', onclick: () => $('days').children[i].scrollIntoView({ block: 'center' }) },
        el('span', { textContent: i === 0 || d.date.endsWith('-01') ? thai(d.date) : +d.date.slice(8) }), el('i', { textContent: d.sure ? d.parts.map((p) => S.codes[p].emoji || p).join('') : '?' }), el('span', { textContent: d.parts.join('/') }));
      b.style.setProperty('--c', S.codes[d.parts.at(-1)]?.color ?? 'var(--line)');
      return b;
    }));
  $('days').replaceChildren(...days.map((d) => {
    const sel = el('select', { onchange: (e) => { d.parts = e.target.value.split('/'); d.note = ''; d.sure = true; renderReview(); } }, ...options(d));
    sel.setAttribute('aria-label', `เวรวันที่ ${thai(d.date)}`);
    const right = el('div', {}, sel, el('span', { className: 'when', textContent: (d.parts.length ? times(d) : 'อ่านไม่ออก') + (!d.sure && d.raw ? ` · OCR เห็น “${d.raw}”` : '') }));
    if (!d.sure && d.parts.length) right.append(el('button', { className: 'ok', textContent: 'ถูกแล้ว', onclick: () => { d.sure = true; renderReview(); } }));
    return el('li', { className: d.sure ? '' : 'check' }, el('time', { dateTime: d.date }, thai(d.date), el('small', { textContent: weekday(d.date) })), d.thumb ??= thumb(d), right);
  }));
}

// ---------- 5 ส่งออก ----------
function download(ics, name) {
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
  // iPhone/iPad: เปิดไฟล์ตรง ๆ เพื่อให้ Safari แสดงหน้าเพิ่มลงปฏิทิน; เครื่องอื่นดาวน์โหลด
  const ios = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const a = el('a', { href: url }); if (!ios) a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
$('export').onclick = () => {
  const i = days.findIndex((d) => !d.sure);
  if (i >= 0) return $('days').children[i].scrollIntoView({ block: 'center', behavior: 'smooth' });
  download(toICS(toEvents(days, S), S, new Date(), device), `เวร-${days[0].date}.ics`);
};
$('testAlert').onclick = () => {
  const at = (min) => new Date(Date.now() + min * 6e4 + 7 * 36e5).toISOString().slice(0, 16), start = at(5);
  download(toICS([{ date: start.slice(0, 10), start, end: at(10), names: ['ทดสอบการเตือน'], emojis: ['🔔'], codes: ['ทดสอบ'], note: '' }], { alerts: [2] }, new Date(), `test${Date.now()}`), 'ทดสอบ.ics');
};

// ---------- หน้าปรับแต่ง ----------
const ALERTS = [[1440, '1 วัน'], [720, '12 ชม.'], [180, '3 ชม.'], [120, '2 ชม.'], [60, '1 ชม.'], [30, '30 นาที']];
function renderSettings() {
  $('codes').replaceChildren(...Object.entries(S.codes).map(([k, c]) => {
    const bind = (type, key, aria) => { const i = el('input', { type, value: c[key] ?? '', onchange: () => { if (type === 'time' && !i.value) i.value = c[key]; c[key] = i.value; save(); } }); i.setAttribute('aria-label', `${aria}ของรหัส ${k}`); return i; };
    const off = el('input', { type: 'checkbox', checked: !!c.off, onchange: () => { c.off = off.checked; c.start ||= '08:00'; c.end ||= '16:00'; save(); renderSettings(); } });
    const row = el('div', {});
    if (!c.off) row.append(bind('time', 'start', 'เวลาเริ่ม'), 'ถึง', bind('time', 'end', 'เวลาเลิก'));
    row.append(el('label', {}, off, 'วันหยุด/ลา'));
    if (!Object.hasOwn(DEFAULTS.codes, k)) row.append(el('button', { type: 'button', className: 'quiet', textContent: 'ลบ', onclick: () => { delete S.codes[k]; save(); renderSettings(); } }));
    return el('div', { className: 'code' }, el('b', { textContent: k }), bind('text', 'emoji', 'อีโมจิ'), bind('text', 'name', 'ชื่อ'), bind('color', 'color', 'สี'), row);
  }));
  $('alerts').replaceChildren(...ALERTS.map(([min, t]) => el('label', {}, el('input', { type: 'checkbox', checked: S.alerts.includes(min), onchange: (e) => { S.alerts = ALERTS.map((a) => a[0]).filter((m) => m === min ? e.target.checked : S.alerts.includes(m)); save(); } }), t)));
  $('hideOff').checked = S.hideOff; $('theme').value = S.theme; $('accent').value = S.accent;
}
$('openSettings').onclick = () => { renderSettings(); $('settings').showModal(); };
$('hideOff').onchange = (e) => { S.hideOff = e.target.checked; save(); };
$('theme').onchange = (e) => { S.theme = e.target.value; save(); };
$('accent').oninput = (e) => { S.accent = e.target.value; save(); };
$('addCode').onclick = () => {
  const k = $('newCode').value.replace(/[\s/]/g, '');
  if (!k || Object.hasOwn(S.codes, k)) return $('newCode').focus();
  S.codes[k] = { name: k, emoji: '🔖', color: '#8a5fb0', start: '08:00', end: '16:00' };
  $('newCode').value = ''; save(); renderSettings();
};
$('reset').onclick = () => { if (confirm('คืนชื่อ สี เวลา และการเตือนเป็นค่าเริ่มต้น?')) { S = structuredClone(DEFAULTS); save(); renderSettings(); } };

// ---------- ปุ่ม ----------
$('file').onchange = (e) => { open(e.target.files[0]); e.target.value = ''; };
$('drop').ondragover = (e) => e.preventDefault();
$('drop').ondrop = (e) => { e.preventDefault(); open(e.dataTransfer.files[0]); };
$('rotL').onclick = () => { rotate(-90); fresh(); };
$('rotR').onclick = () => { rotate(90); fresh(); };
$('fit').onclick = () => setZoom(fitZoom());
$('nextPage').onclick = async () => { pageNo = pageNo % pdf.numPages + 1; await drawPdf(); fresh(); };
$('other').onclick = () => show('pick');
$('back').onclick = () => show('locate');
$('start').onchange = () => { if ($('start').value) $('count').value = periodLength($('start').value); extend(); };
$('count').onchange = extend;
$('read').onclick = readAll;
applyTheme();
