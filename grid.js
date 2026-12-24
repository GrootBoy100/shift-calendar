// หาช่องตารางจากจุดที่ผู้ใช้แตะ แล้วเดินตามเส้นไปทีละช่อง จึงทนต่อภาพเอียงหรือโค้งเล็กน้อย
// img = {data: RGBA, width, height} (รูปแบบเดียวกับ ImageData)

/** แผนที่จุดเข้ม: เข้มกว่าค่าเฉลี่ยรอบข้าง จึงไม่สนสีพื้นช่อง */
export function darkMap(img) {
  const { data, width: w, height: h } = img;
  const g = new Float32Array(w * h);
  for (let i = 0; i < g.length; i++) g[i] = 0.3 * data[4 * i] + 0.59 * data[4 * i + 1] + 0.11 * data[4 * i + 2];
  const S = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += g[y * w + x];
      S[(y + 1) * (w + 1) + x + 1] = S[y * (w + 1) + x + 1] + row;
    }
  }
  const r = Math.max(8, Math.round(Math.max(w, h) / 100));
  const on = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const sum = S[y1 * (w + 1) + x1] - S[y0 * (w + 1) + x1] - S[y1 * (w + 1) + x0] + S[y0 * (w + 1) + x0];
      on[y * w + x] = g[y * w + x] < sum / ((x1 - x0) * (y1 - y0)) - 22 ? 1 : 0;
    }
  }
  return { on, w, h };
}

// สัดส่วนจุดเข้มบนแนวตั้ง x (หรือแนวนอน y) เผื่อเส้นเอียง ±1px
function vScore(m, x, y0, y1) {
  if (x < 1 || x >= m.w - 1) return 0;
  y0 = Math.max(0, Math.round(y0)); y1 = Math.min(m.h, Math.round(y1));
  let n = 0;
  for (let y = y0; y < y1; y++) { const i = y * m.w + x; n += m.on[i] | m.on[i - 1] | m.on[i + 1]; }
  return n / Math.max(1, y1 - y0);
}
function hScore(m, y, x0, x1) {
  if (y < 1 || y >= m.h - 1) return 0;
  x0 = Math.max(0, Math.round(x0)); x1 = Math.min(m.w, Math.round(x1));
  let n = 0;
  for (let x = x0; x < x1; x++) { const i = y * m.w + x; n += m.on[i] | m.on[i - m.w] | m.on[i + m.w]; }
  return n / Math.max(1, x1 - x0);
}

// เส้นแรกที่เจอเมื่อเดินจาก from ไปทาง dir
function seek(score, from, dir, limit) {
  for (let k = 0; k < limit; k++) {
    let p = from + dir * k;
    if (score(p) >= 0.85) {
      const a = p;
      while (score(p + dir) >= 0.85 && Math.abs(p - a) < 12) p += dir;
      return (a + p) / 2;
    }
  }
  return null;
}
// เส้นที่ชัดสุดใกล้ตำแหน่งที่คาด ถ้าไม่มีเส้นชัดให้เชื่อตำแหน่งที่คาด
function near(score, expect, tol) {
  let best = 0.6, sum = 0, n = 0;
  for (let p = Math.round(expect - tol); p <= expect + tol; p++) {
    const s = score(p);
    if (s > best + 0.02) { best = s; sum = p; n = 1; } else if (n && s >= best - 0.02) { sum += p; n++; }
  }
  return n ? sum / n : expect;
}

/** ช่องที่ครอบจุด (x,y) หรือ null ถ้าไม่เจอเส้นรอบช่อง */
export function cellAt(m, x, y) {
  x = Math.round(x); y = Math.round(y);
  const L = Math.max(m.w, m.h), win = L * 0.013, lim = Math.round(L / 6);
  const hs = (p) => hScore(m, p, x - win, x + win);
  const y0 = seek(hs, y, -1, lim), y1 = seek(hs, y, 1, lim);
  if (y0 === null || y1 === null || y1 - y0 < 8) return null;
  const pad = (y1 - y0) * 0.12, vs = (p) => vScore(m, p, y0 + pad, y1 - pad);
  const x0 = seek(vs, x, -1, lim), x1 = seek(vs, x, 1, lim);
  if (x0 === null || x1 === null || x1 - x0 < 8) return null;
  return { x0, y0, x1, y1 };
}

/** ช่องถัดไปทางขวา (dx=1) หรือแถวบน (dy=-1) */
export function step(m, c, dx, dy, size = {}) {
  const w = size.w ?? c.x1 - c.x0, h = size.h ?? c.y1 - c.y0;
  let { x0, y0, x1, y1 } = c;
  if (dx) { x0 = c.x1; x1 = x0 + w; } else { y1 = c.y0; y0 = y1 - h; }
  const px = w * 0.12, py = h * 0.12;
  if (dx) x1 = near((p) => vScore(m, p, y0 + py, y1 - py), x1, w * 0.3);
  y0 = near((p) => hScore(m, p, x0 + px, x1 - px), y0, h * (dx ? 0.15 : 0.3));
  if (dx) y1 = near((p) => hScore(m, p, x0 + px, x1 - px), y1, h * 0.15);
  return { x0, y0, x1, y1 };
}

/** n ช่องต่อกันไปทางขวา เริ่มจากช่องที่แตะ */
export function rowCells(m, first, n) {
  const out = [first], w0 = first.x1 - first.x0, h0 = first.y1 - first.y0;
  while (out.length < n) {
    const c = step(m, out[out.length - 1], 1, 0, { w: w0, h: h0 });
    if (c.x1 > m.w + w0 * 0.3) break;
    out.push(c);
  }
  return out;
}

/** ช่องยอดรวมทางขวาของวันสุดท้าย คู่กับช่องหัวคอลัมน์บนสุด (คอลัมน์พวกนี้กว้างไม่เท่ากัน จึงหาเส้นใหม่ทุกช่อง) */
export function totalCells(m, last, max = 12) {
  const out = [];
  let c = last;
  while (out.length < max) {
    const n = cellAt(m, c.x1 + Math.max(6, (last.y1 - last.y0) * 0.2), (c.y0 + c.y1) / 2);
    if (!n || n.x0 < c.x0 + 5) break;
    let head = n;
    for (let i = 0; i < 80; i++) {
      const up = cellAt(m, (n.x0 + n.x1) / 2, head.y0 - Math.max(6, (n.y1 - n.y0) * 0.2));
      if (!up || up.y1 > head.y0 + 5) break;
      head = up;
    }
    if (head === n) break;
    out.push({ value: n, head });
    c = n;
  }
  return out;
}
