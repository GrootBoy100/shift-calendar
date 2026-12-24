// อ่านข้อความหนึ่งช่องด้วย OpenThai2.2-OCR-Text (Apache-2.0) ขั้นเตรียมภาพทำตาม runtime ของโมเดล
import { darkMap } from './grid.js';
const H = 48;

/** ตัดช่องออกมาเป็นภาพเทา ตัดขอบเส้นและพื้นที่ว่างออก คืน null ถ้าช่องว่าง */
export function cropCell(img, m, c) {
  const iw = c.x1 - c.x0, ih = c.y1 - c.y0;
  const inX = Math.max(3, iw * 0.06), inY = Math.max(3, ih * 0.07);
  const X0 = Math.round(c.x0 + inX), X1 = Math.round(c.x1 - inX), Y0 = Math.round(c.y0 + inY), Y1 = Math.round(c.y1 - inY);
  let a = 1e9, b = -1, t = 1e9, u = -1, n = 0;
  for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) {
    if (m.on[y * m.w + x]) { n++; if (x < a) a = x; if (x > b) b = x; if (y < t) t = y; if (y > u) u = y; }
  }
  if (n < iw * ih * 0.004) return null;
  const p = Math.round((u - t) * 0.25) + 2;
  a -= p; b += p; t -= p; u += p;
  const w = b - a + 1, h = u - t + 1, g = new Float32Array(w * h).fill(NaN);
  let bg = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = x + a, sy = y + t;
    if (sx < X0 || sx >= X1 || sy < Y0 || sy >= Y1) continue; // นอกช่อง: เติมด้วยสีพื้นทีหลัง
    const i = 4 * (sy * img.width + sx);
    const v = 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2];
    g[y * w + x] = v;
    if (!m.on[sy * m.w + sx]) bg.push(v);
  }
  bg.sort((p, q) => p - q);
  const mid = bg[bg.length >> 1] ?? 255;
  for (let i = 0; i < g.length; i++) if (Number.isNaN(g[i])) g[i] = mid;
  return { g, w, h, bg: mid };
}

/** ภาพเทา -> tensor [1,3,48,W] ค่า -1..1 ตัวเข้มบนพื้นขาว */
export function toInput({ g, w, h, bg }) {
  const W = Math.max(16, Math.ceil(H * w / h)), d = new Float32Array(W * H);
  let hi = 24;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const fx = Math.min(w - 1, Math.max(0, (x + 0.5) * w / W - 0.5)), fy = Math.min(h - 1, Math.max(0, (y + 0.5) * h / H - 0.5));
    const x0 = fx | 0, y0 = fy | 0, x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), ax = fx - x0, ay = fy - y0;
    const v = (g[y0 * w + x0] * (1 - ax) + g[y0 * w + x1] * ax) * (1 - ay) + (g[y1 * w + x0] * (1 - ax) + g[y1 * w + x1] * ax) * ay;
    d[y * W + x] = Math.abs(v - bg);
  }
  const s = Float32Array.from(d).sort();
  hi = Math.max(hi, s[Math.floor(0.98 * (s.length - 1))]);
  const out = new Float32Array(3 * W * H);
  for (let i = 0; i < d.length; i++) {
    const v = (1 - Math.min(1, d[i] / hi)) * 2 - 1;
    out[i] = out[i + W * H] = out[i + 2 * W * H] = v;
  }
  return { data: out, dims: [1, 3, H, W] };
}

/** คืนฟังก์ชัน read(img, m, cell) -> {text, conf}; ort = onnxruntime-web */
export async function loadReader(ort, model, dictText) {
  const chars = ['', ...dictText.split('\n').filter(Boolean), ' '];
  const s = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
  return async (img, m, cell) => {
    const crop = cropCell(img, m, cell);
    if (!crop) return { text: '', conf: 1 };
    const { data, dims } = toInput(crop);
    const res = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', data, dims) });
    const o = res[s.outputNames[0]], [, T, K] = o.dims;
    let text = '', conf = 0, n = 0, prev = 0;
    for (let t = 0; t < T; t++) {
      let k = 0;
      for (let j = 1; j < K; j++) if (o.data[t * K + j] > o.data[t * K + k]) k = j;
      if (k && k !== prev) { text += chars[k] ?? ''; conf += o.data[t * K + k]; n++; }
      prev = k;
    }
    return { text: text.trim(), conf: n ? conf / n : 0 };
  };
}
export { darkMap };
