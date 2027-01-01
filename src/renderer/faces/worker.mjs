// Finds the faces of one photo and makes their prints (engine.js starts several of these). YuNet finds the faces, SFace makes 128 numbers of each;
// both run in ONNX Runtime Web (ort.mjs, MIT; its WebAssembly part and the two models are downloaded when the user allows the recognition).
import * as ort from './ort.mjs';

const SIDE = 1600, MIN_FACE = 45, SCORE = 0.8, NMS = 0.3, CROP = 112, THUMB = 110;
// where the eyes, the nose and the corners of the mouth are in the picture that SFace wants
const PLACES = [[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]];
let find = null, print = null;

/** the detector was saved for 640 x 640, but takes any size: the two numbers in its file become names of the same length */
function anySize(b) {
  const was = [0x0a, 3, 8, 0x80, 5, 0x0a, 3, 8, 0x80, 5], now = [0x0a, 3, 0x12, 1, 0x68, 0x0a, 3, 0x12, 1, 0x77], out = new Uint8Array(b);
  for (let i = out.length - was.length; i >= 0; i--) if (was.every((x, k) => out[i + k] === x)) { out.set(now, i); return out; }
  throw new Error('The model is damaged.');
}
async function start({ wasm, detector, recognizer }) {
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmBinary = wasm;
  ort.env.logLevel = 'error';
  const o = { executionProviders: ['wasm'], graphOptimizationLevel: 'all', logSeverityLevel: 3 };
  find = await ort.InferenceSession.create(anySize(detector), o);
  print = await ort.InferenceSession.create(new Uint8Array(recognizer), o);
}

const canvas = (w, h) => new OffscreenCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
const pen = (c) => { const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; return g; };
const clamp = (v) => Math.min(1, Math.max(0, v));

async function detect(im) {
  const k = Math.min(1, SIDE / Math.max(im.width, im.height)), w = Math.max(1, Math.round(im.width * k)), h = Math.max(1, Math.round(im.height * k));
  const W = Math.ceil(w / 32) * 32, H = Math.ceil(h / 32) * 32, g = pen(canvas(w, h));
  g.drawImage(im, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data, x = new Float32Array(3 * W * H);
  for (let r = 0, i = 0; r < h; r++) for (let c = 0, o = r * W; c < w; c++, i += 4, o++) { x[o] = px[i + 2]; x[o + W * H] = px[i + 1]; x[o + 2 * W * H] = px[i]; }
  const out = await find.run({ input: new ort.Tensor('float32', x, [1, 3, H, W]) }), all = [];
  for (const s of [8, 16, 32]) {
    const cls = out['cls_' + s].data, obj = out['obj_' + s].data, box = out['bbox_' + s].data, kps = out['kps_' + s].data, cols = W / s;
    for (let i = 0; i < cls.length; i++) {
      const score = Math.sqrt(clamp(cls[i]) * clamp(obj[i]));
      if (score < SCORE) continue;
      const r = Math.floor(i / cols), c = i % cols, bw = Math.exp(box[i * 4 + 2]) * s, bh = Math.exp(box[i * 4 + 3]) * s;
      const pts = [];
      for (let n = 0; n < 5; n++) pts.push([(kps[i * 10 + n * 2] + c) * s / k, (kps[i * 10 + n * 2 + 1] + r) * s / k]);
      all.push({ score, x: ((c + box[i * 4]) * s - bw / 2) / k, y: ((r + box[i * 4 + 1]) * s - bh / 2) / k, w: bw / k, h: bh / k, pts });
    }
  }
  all.sort((a, b) => b.score - a.score);
  const kept = [];
  for (const a of all.slice(0, 500)) {
    if (kept.every((b) => { const i = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)); return i / (a.w * a.h + b.w * b.h - i) <= NMS; })) kept.push(a);
  }
  return kept.filter((f) => Math.min(f.w, f.h) >= MIN_FACE);
}

/** the face turned upright and brought to 112 x 112: red, green, blue one after the other */
function upright(im, pts) {
  const mx = pts.reduce((a, p) => a + p[0], 0) / 5, my = pts.reduce((a, p) => a + p[1], 0) / 5, nx = PLACES.reduce((a, p) => a + p[0], 0) / 5, ny = PLACES.reduce((a, p) => a + p[1], 0) / 5;
  let a = 0, b = 0, d = 0;
  pts.forEach((p, i) => { const x = p[0] - mx, y = p[1] - my, u = PLACES[i][0] - nx, v = PLACES[i][1] - ny; a += x * u + y * v; b += x * v - y * u; d += x * x + y * y; });
  if (!(d > 0)) return null;
  a /= d; b /= d; // u = a x - b y, v = b x + a y
  const q = a * a + b * b, back = (u, v) => [(a * (u - nx) + b * (v - ny)) / q + mx, (-b * (u - nx) + a * (v - ny)) / q + my];
  const ends = [back(0, 0), back(CROP, 0), back(0, CROP), back(CROP, CROP)];
  const x0 = Math.max(0, Math.floor(Math.min(...ends.map((p) => p[0]))) - 1), y0 = Math.max(0, Math.floor(Math.min(...ends.map((p) => p[1]))) - 1);
  const x1 = Math.min(im.width, Math.ceil(Math.max(...ends.map((p) => p[0]))) + 2), y1 = Math.min(im.height, Math.ceil(Math.max(...ends.map((p) => p[1]))) + 2), w = x1 - x0, h = y1 - y0;
  if (!(w > 1 && h > 1)) return null;
  const g = pen(canvas(w, h));
  g.drawImage(im, x0, y0, w, h, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data, out = new Float32Array(3 * CROP * CROP), at = (x, y, c) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : px[(y * w + x) * 4 + c]);
  for (let v = 0, i = 0; v < CROP; v++) for (let u = 0; u < CROP; u++, i++) {
    const p = back(u, v), x = p[0] - x0, y = p[1] - y0, fx = Math.floor(x), fy = Math.floor(y), dx = x - fx, dy = y - fy;
    for (let c = 0; c < 3; c++) out[i + c * CROP * CROP] = Math.round((at(fx, fy, c) * (1 - dx) + at(fx + 1, fy, c) * dx) * (1 - dy) + (at(fx, fy + 1, c) * (1 - dx) + at(fx + 1, fy + 1, c) * dx) * dy);
  }
  return out;
}
/** how sharp the face is: the spread of the second derivative of its brightness */
function sharpness(x) {
  const n = CROP * CROP, g = new Float32Array(n), m = (i) => (i < 0 ? -i : i >= CROP ? 2 * CROP - 2 - i : i);
  for (let i = 0; i < n; i++) g[i] = 0.299 * x[i] + 0.587 * x[i + n] + 0.114 * x[i + 2 * n];
  let s = 0, q = 0;
  for (let r = 0; r < CROP; r++) for (let c = 0; c < CROP; c++) { const l = g[m(r - 1) * CROP + c] + g[m(r + 1) * CROP + c] + g[r * CROP + m(c - 1)] + g[r * CROP + m(c + 1)] - 4 * g[r * CROP + c]; s += l; q += l * l; }
  return q / n - (s / n) ** 2;
}
/** the print of the face and of its mirror image together, length 1 */
async function printOf(x) {
  const n = CROP * CROP, y = new Float32Array(x.length);
  for (let c = 0; c < 3; c++) for (let r = 0; r < CROP; r++) for (let i = 0; i < CROP; i++) y[c * n + r * CROP + i] = x[c * n + r * CROP + CROP - 1 - i];
  const one = async (t) => (await print.run({ data: new ort.Tensor('float32', t, [1, 3, CROP, CROP]) })).fc1.data, a = await one(x), b = await one(y);
  const v = a.map((p, i) => p + b[i]), l = Math.sqrt(v.reduce((s, p) => s + p * p, 0)) || 1;
  return v.map((p) => p / l);
}
async function thumb(im, f) {
  const m = 0.35 * Math.max(f.w, f.h), x = Math.max(0, f.x - m), y = Math.max(0, f.y - m), w = Math.min(im.width, f.x + f.w + m) - x, h = Math.min(im.height, f.y + f.h + m) - y, c = canvas((THUMB * w) / h, THUMB);
  pen(c).drawImage(im, x, y, w, h, 0, 0, c.width, c.height);
  return new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.82 })).arrayBuffer());
}

async function look({ bytes, raw, width, height }) {
  let im;
  if (raw) { for (let i = 0; i < raw.length; i += 4) { const r = raw[i]; raw[i] = raw[i + 2]; raw[i + 2] = r; raw[i + 3] = 255; } im = await createImageBitmap(new ImageData(new Uint8ClampedArray(raw.buffer, raw.byteOffset, raw.length), width, height)); } // (HEIC, blue first)
  else im = await createImageBitmap(new Blob([bytes]), { imageOrientation: 'from-image' });
  try {
    const faces = [];
    for (const f of await detect(im)) {
      const x = upright(im, f.pts);
      if (!x) continue;
      const [l, r, nose] = f.pts;
      faces.push({ print: await printOf(x), jpg: await thumb(im, f), size: Math.min(f.w, f.h), score: f.score, sharp: sharpness(x), side: Math.abs((nose[0] - (l[0] + r[0]) / 2) / Math.max(1e-3, Math.abs(r[0] - l[0]))) });
    }
    return faces;
  } finally { im.close(); }
}

onmessage = async ({ data: m }) => {
  try {
    if (m.start) { await start(m.start); postMessage({ ready: true }); } else postMessage({ id: m.id, faces: await look(m) });
  } catch (e) { postMessage(m.start ? { failed: e.message } : { id: m.id, error: e.message }); }
};
