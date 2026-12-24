// หาหัววันที่และแถวรายชื่อทั้งใบโดยอัตโนมัติ; read(cell) -> Promise<string[]> (ผลจากแต่ละโมเดล)
import { cellAt } from './grid.js';

const midX = (c) => (c.x0 + c.x1) / 2, midY = (c) => (c.y0 + c.y1) / 2;
const right = (m, c) => { const n = cellAt(m, c.x1 + (c.y1 - c.y0) * 0.35, midY(c)); return n && n.x0 > c.x0 + 5 ? n : null; };
const left = (m, c) => { const n = cellAt(m, c.x0 - (c.y1 - c.y0) * 0.35, midY(c)); return n && n.x1 < c.x1 - 5 ? n : null; };
const up = (m, c) => { const n = cellAt(m, midX(c), c.y0 - (c.y1 - c.y0) * 0.35); return n && n.y1 < c.y1 - 5 ? n : null; };
const down = (m, c) => { const n = cellAt(m, midX(c), c.y1 + (c.y1 - c.y0) * 0.35); return n && n.y0 > c.y0 + 5 ? n : null; };
const follows = (a, b) => b === a + 1 || (b === 1 && a >= 28);

/** คืน {first, rows: [{first, name, x0, text}]} หรือ null; first = ช่องหัวตารางของวันแรก */
export async function findRoster(m, read) {
  const days = async (c) => (await read(c)).filter((t) => /^\d{1,2}$/.test(t)).map(Number).filter((n) => n >= 1 && n <= 31);
  // เลขวันที่สามช่องติดกันที่เรียงต่อกัน = หัวตารางจริง (กันภาพกลับหัวและช่องยอดรวม)
  const isHeader = async (c) => {
    const b = c && right(m, c), d = b && right(m, b);
    if (!d) return false;
    const [A, B, D] = [await days(c), await days(b), await days(d)];
    return A.some((a) => B.some((x) => follows(a, x) && D.some((y) => follows(x, y))));
  };
  const findHeader = async () => {
    const tried = new Set();
    for (const fy of [0.35, 0.5, 0.25, 0.65]) for (const fx of [0.5, 0.35, 0.65]) {
      let c = cellAt(m, m.w * fx, m.h * fy);
      if (!c) continue;
      const chain = [c];
      for (let i = 0; i < 80 && (c = up(m, c)); i++) chain.push(c);
      for (const t of chain.slice(-3).reverse()) {
        const id = `${Math.round(t.x0 / 8)},${Math.round(t.y0 / 8)}`;
        if (tried.has(id)) continue;
        tried.add(id);
        if (await isHeader(t)) return t;
      }
    }
    return null;
  };
  let first = await findHeader();
  if (!first) return null;
  for (let i = 0; i < 62; i++) { // เดินซ้ายจนสุดช่องที่เป็นเลขวันที่ ยอมให้อ่านพลาดได้หนึ่งช่อง
    const a = left(m, first);
    if (!a) break;
    if ((await days(a)).length) { first = a; continue; }
    const b = left(m, a);
    if (!b || !(await days(b)).length) break;
    first = b;
  }
  const rows = [];
  let c = first;
  for (let i = 0; i < 90 && (c = down(m, c)); i++) {
    let name = null, x0 = c.x0;
    for (let l = left(m, c), k = 0; l && k < 6; l = left(m, l), k++) {
      x0 = l.x0;
      if (!name || l.x1 - l.x0 > name.x1 - name.x0) name = l;
    }
    if (!name) continue;
    const text = (await read(name)).sort((a, b) => b.length - a.length)[0] ?? '';
    if ((text.match(/[A-Za-zก-ฮ]/g) ?? []).length < 4 || /ชื่อ|สกุล/.test(text)) continue; // หัวตาราง แถวว่าง แถวยอดรวม
    rows.push({ first: c, name, x0, text });
  }
  return rows.length ? { first, rows } : null;
}
