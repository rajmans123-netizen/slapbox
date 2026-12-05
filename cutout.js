// SlapBox head cut-out: the shape of the real head (face + hair) from whatever is in the crop circle, all on the phone.
// Google's MediaPipe face landmarker gives the face outline (and where the chin and cheeks are), the hair segmenter adds the hair.
// Only the two models are downloaded (about 4.5 MB, once); the photo never leaves the phone.
const VER = '0.10.14';
const BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`;
const FL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const HAIR_URL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/hair_segmenter/float32/latest/hair_segmenter.tflite';

let loading = null, M = null;
export function preload() {
  if (!loading) loading = (async () => {
    const { FilesetResolver, FaceLandmarker, ImageSegmenter } = await import(`${BASE}/vision_bundle.mjs`);
    const vision = await FilesetResolver.forVisionTasks(`${BASE}/wasm`);
    const fl = await FaceLandmarker.createFromOptions(vision, { baseOptions: { modelAssetPath: FL_URL, delegate: 'CPU' }, runningMode: 'IMAGE', numFaces: 4 });
    let hair = null; // the face outline alone still works if the hair model won't load
    try { hair = await ImageSegmenter.createFromOptions(vision, { baseOptions: { modelAssetPath: HAIR_URL, delegate: 'CPU' }, runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false }); } catch (e) { console.warn('hair model', e); }
    M = { fl, hair, OVAL: FaceLandmarker.FACE_LANDMARKS_FACE_OVAL };
    return M;
  })().catch(e => { loading = null; throw e; });
  return loading;
}

function loop(conns) { // landmark indices in order around the face, from {start, end} pairs
  const next = new Map(conns.map(c => [c.start, c.end])), first = conns[0].start, out = [first];
  for (let k = next.get(first); k !== undefined && k !== first && out.length <= conns.length; k = next.get(k)) out.push(k);
  return out;
}
function inPoly(x, y, P) { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > y) !== (P[j][1] > y) && x < (P[j][0] - P[i][0]) * (y - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; }

// src: a square canvas of what's in the crop view. Returns the head outline in src pixels, plus the face's width, centre and chin,
// or null if there's no face.
export async function cutout(src) {
  const { fl, hair, OVAL } = await preload();
  const N = src.width;
  const res = fl.detect(src);
  if (!res.faceLandmarks || !res.faceLandmarks.length) return null;
  // the face nearest the middle of the circle (group photos)
  let best = null, bd = Infinity;
  for (const lm of res.faceLandmarks) { const d = Math.hypot(lm[1].x - 0.5, lm[1].y - 0.5); if (d < bd) { bd = d; best = lm; } }
  const L = best.map(p => [p.x * N, p.y * N]);
  const oval = loop(OVAL).map(i => L[i]);
  const cheekL = L[234], cheekR = L[454], chin = L[152], top = L[10];
  const faceW = Math.hypot(cheekR[0] - cheekL[0], cheekR[1] - cheekL[1]);
  const fcx = (cheekL[0] + cheekR[0]) / 2, fcy = (top[1] + chin[1]) / 2, faceH = chin[1] - top[1];
  if (faceW < N * 0.08) return null; // too small to be the face they meant
  // the oval stops at the top of the forehead: raise its upper half so a bald or short-haired head still gets a round top
  const ovalUp = oval.map(([x, y]) => y < fcy ? [x, fcy + (y - fcy) * 1.14] : [x, y]);

  // a grid of "is this head?": inside the face outline, or hair that joins on to it, no lower than just under the chin
  const G = 192, k = N / G, cut = chin[1] + faceH * 0.1;
  let hp = null, hw = 0, hh = 0;
  if (hair) {
    try {
      const sr = hair.segment(src), masks = sr.confidenceMasks;
      const m = masks[masks.length - 1]; hw = m.width; hh = m.height; hp = m.getAsFloat32Array().slice();
      masks.forEach(x => x.close && x.close());
    } catch (e) { console.warn('hair', e); hp = null; }
  }
  const isHair = (gx, gy) => { if (!hp) return false; const x = Math.min(hw - 1, Math.floor((gx + 0.5) * hw / G)), y = Math.min(hh - 1, Math.floor((gy + 0.5) * hh / G)); return hp[y * hw + x] > 0.5; };
  const head = new Uint8Array(G * G), face = new Uint8Array(G * G);
  for (let gy = 0; gy < G; gy++) for (let gx = 0; gx < G; gx++) {
    const x = (gx + 0.5) * k, y = (gy + 0.5) * k;
    if (y > cut) continue;
    if (inPoly(x, y, ovalUp)) face[gy * G + gx] = 1;
    else if (isHair(gx, gy)) head[gy * G + gx] = 2; // hair, kept only if it joins the face
  }
  // flood from the face through the hair
  const q = []; for (let i = 0; i < G * G; i++) if (face[i]) { head[i] = 1; q.push(i); }
  while (q.length) {
    const i = q.pop(), x = i % G, y = (i / G) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= G || ny >= G) continue;
      const j = ny * G + nx; if (head[j] === 2) { head[j] = 1; q.push(j); }
    }
  }
  // the outline: from the middle of the face, how far the head reaches in each direction, smoothed
  const cx = fcx / k, cy = fcy / k, A = 144, r = new Float32Array(A);
  for (let a = 0; a < A; a++) {
    const th = a / A * Math.PI * 2, dx = Math.cos(th), dy = Math.sin(th);
    let far = 0;
    for (let s = 0; s < G * 0.75; s += 0.5) {
      const x = Math.round(cx + dx * s), y = Math.round(cy + dy * s);
      if (x < 0 || y < 0 || x >= G || y >= G) break;
      if (head[y * G + x] === 1) far = s;
    }
    r[a] = far;
  }
  const med = new Float32Array(A), sm = new Float32Array(A);
  for (let a = 0; a < A; a++) { const w = []; for (let d = -3; d <= 3; d++) w.push(r[(a + d + A) % A]); w.sort((p, q2) => p - q2); med[a] = w[3]; }
  for (let a = 0; a < A; a++) { let s = 0; for (let d = -3; d <= 3; d++) s += med[(a + d + A) % A]; sm[a] = s / 7 + 0.8; }
  const pts = [];
  for (let a = 0; a < A; a++) { const th = a / A * Math.PI * 2; pts.push([(cx + Math.cos(th) * sm[a]) * k, (cy + Math.sin(th) * sm[a]) * k]); }
  return { pts, faceW, fcx, chinY: chin[1], hair: !!hp };
}
