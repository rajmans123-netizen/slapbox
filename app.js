'use strict';
// SlapBox: put any face on a bobblehead dummy, then slap it, kick it or throw a chappal.
// Everything is drawn in code, sounds are synthesised, and the photo never leaves the phone.

const cv = document.getElementById('stage');
const ctx = cv.getContext('2d');
let W = 0, H = 0, DPR = 1, U = 10, floorY = 0, hudTop = 70;

const SKIN = '#F2C29B', SKIN_D = '#D99B70', INK = '#1E1A16', ACCENT = '#FF4D2E';
const SHIRTS = ['#2F7BF6', '#13A67A', '#8B5CF6', '#F59E0B', '#EC4899'];
const state = {
  tool: 'slap', name: '', face: null, shirt: SHIRTS[Math.floor(Math.random() * SHIRTS.length)],
  counts: { slap: 0, kick: 0, chappal: 0 }, total: 0,
  combo: 0, comboT: 0, comboShow: 0, shake: 0, hint: '', hintT: 0, time: 0,
};

// ---------- the dummy ----------
// One rigid body (centre cx, cy, angle ang). Standing: it leans about its feet (fx, lean).
// Local frame (relative to the centre, before rotation): head at (0, -17U), hips at (0, 12U), feet at (0, 27U).
const C = {
  mode: 'stand', t: 0,
  fx: 0, lean: 0, vlean: 0,
  cx: 0, cy: 0, ang: 0, vx: 0, vy: 0, va: 0,
  hx: 0, vhx: 0, hy: 0, vhy: 0, hr: 0, vhr: 0, sq: 0, vsq: 0,
  wince: 0, dizzy: 0, walk: 0, rest: 0,
  g0: null, red: [0, 0], marks: [],
};

function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  cv.style.width = W + 'px'; cv.style.height = H + 'px';
  const tb = document.getElementById('toolbar').getBoundingClientRect();
  floorY = Math.min(H - 40, (tb.top || H - 100) - 18);
  hudTop = document.getElementById('btn-face').getBoundingClientRect().bottom + 24;
  U = Math.max(4, Math.min((floorY - 80) / 62, W / 34));
  if (C.mode === 'stand' || C.mode === 'walk') { C.fx = Math.min(Math.max(C.fx || W / 2, 16 * U), W - 16 * U); standPose(); }
}

// Camera: zoomed in (z = 1) while standing; zooms out around the floor centre when kicked, so there's room to fly.
const ZF = 0.46;
const cam = { z: 1 };
const room = () => { const half = (W / 2) / ZF - 4; return { l: W / 2 - half, r: W / 2 + half, t: floorY - (floorY - 30) / ZF }; };
const toWorld = (sx, sy) => [W / 2 + (sx - W / 2) / cam.z, floorY + (sy - floorY) / cam.z];
function camTarget() {
  if (C.mode === 'fly' || C.mode === 'down' || C.mode === 'getup') return ZF;
  if (C.mode === 'walk') return 1 - (1 - ZF) * Math.min(1, Math.abs(C.fx - W / 2) / (W * 0.45));
  return 1;
}

function standPose() {
  const bob = C.mode === 'walk' ? -Math.abs(Math.sin(C.walk)) * 0.8 * U : Math.sin(state.time * 2.1) * 0.25 * U;
  C.ang = C.lean;
  C.cx = C.fx + Math.sin(C.lean) * 27 * U;
  C.cy = floorY - Math.cos(C.lean) * 27 * U + bob;
}

function local2world(lx, ly) {
  const c = Math.cos(C.ang), s = Math.sin(C.ang);
  return [C.cx + c * lx - s * ly, C.cy + s * lx + c * ly];
}
const headR = () => 11 * U;
function headWorld() { return local2world(C.hx, -17 * U + C.hy); }
function bodyParts() { // collision circles in the local frame: [lx, ly, r]
  return [[0, -17 * U, 11 * U], [0, 4 * U, 7.5 * U], [0, 20 * U, 7 * U]];
}

function toFly() {
  if (C.mode === 'fly') return;
  if (C.mode === 'stand' || C.mode === 'walk') { C.vx = 0; C.vy = 0; C.va = C.vlean; }
  C.mode = 'fly'; C.t = 0; C.rest = 0;
}

function impulse(px, py, jx, jy) { // rigid-body impulse at world point (px, py)
  const m = 1, I = 260 * U * U;
  const rx = px - C.cx, ry = py - C.cy;
  C.vx += jx / m; C.vy += jy / m;
  C.va += (rx * jy - ry * jx) / I;
  C.va = Math.max(-16, Math.min(16, C.va));
}

function collide() {
  const m = 1, I = 260 * U * U, e = 0.42, mu = 0.45;
  let hit = 0;
  const c = Math.cos(C.ang), s = Math.sin(C.ang);
  for (const [lx, ly, r] of bodyParts()) {
    const ox = c * lx - s * ly, oy = s * lx + c * ly;
    const px = C.cx + ox, py = C.cy + oy;
    const rm = room();
    const planes = [[0, -1, py + r - floorY], [0, 1, rm.t + r - py], [1, 0, rm.l + r - px], [-1, 0, px + r - rm.r]];
    for (const [nx, ny, pen] of planes) {
      if (pen <= 0) continue;
      C.cx += nx * pen; C.cy += ny * pen;
      const rx = ox - nx * r, ry = oy - ny * r;           // contact point on the circle
      const vpx = C.vx - C.va * ry, vpy = C.vy + C.va * rx;
      const vn = vpx * nx + vpy * ny;
      if (vn >= 0) continue;
      const rn = rx * ny - ry * nx;
      const j = -(1 + e) * vn / (1 / m + rn * rn / I);
      C.vx += j * nx / m; C.vy += j * ny / m; C.va += rn * j / I;
      const tx = -ny, ty = nx;
      const vt = (C.vx - C.va * ry) * tx + (C.vy + C.va * rx) * ty;
      const rt = rx * ty - ry * tx;
      let jt = -vt / (1 / m + rt * rt / I);
      jt = Math.max(-mu * j, Math.min(mu * j, jt));
      C.vx += jt * tx / m; C.vy += jt * ty / m; C.va += rt * jt / I;
      hit = Math.max(hit, -vn);
    }
  }
  return hit;
}

function normAng(a) { a = (a + Math.PI) % (2 * Math.PI); if (a < 0) a += 2 * Math.PI; return a - Math.PI; }
const easeOut = k => 1 - Math.pow(1 - Math.min(1, Math.max(0, k)), 3);
const easeBack = k => { k = Math.min(1, Math.max(0, k)); const c1 = 1.9, c3 = c1 + 1; return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2); };

let bumpCooldown = 0;
function stepDummy(dt) {
  C.t += dt;
  // head and face springs (all modes)
  C.vhx += (-260 * C.hx - 11 * C.vhx) * dt; C.hx += C.vhx * dt;
  C.vhy += (-260 * C.hy - 11 * C.vhy) * dt; C.hy += C.vhy * dt;
  C.vhr += (-200 * C.hr - 9 * C.vhr) * dt; C.hr += C.vhr * dt;
  C.vsq += (-420 * C.sq - 10 * C.vsq) * dt; C.sq += C.vsq * dt;
  C.wince = Math.max(0, C.wince - dt * 2.2);
  C.dizzy = Math.max(0, C.dizzy - dt);
  C.red[0] = Math.max(0, C.red[0] - dt * 0.035); C.red[1] = Math.max(0, C.red[1] - dt * 0.035);
  for (const mk of C.marks) mk.a -= dt * 0.2;
  C.marks = C.marks.filter(mk => mk.a > 0);

  if (C.mode === 'stand' || C.mode === 'walk') {
    const target = Math.sin(state.time * 1.3) * 0.015 + (C.mode === 'walk' ? Math.sign(W / 2 - C.fx) * 0.05 : 0);
    C.vlean += (-55 * (C.lean - target) - 5.5 * C.vlean) * dt; C.lean += C.vlean * dt;
    if (Math.abs(C.lean) > 0.75) { standPose(); toFly(); return; }
    if (C.mode === 'walk') {
      const d = W / 2 - C.fx, sp = 34 * U;
      C.walk += dt * 11;
      if (Math.abs(d) < sp * dt) { C.fx = W / 2; C.mode = 'stand'; C.walk = 0; }
      else C.fx += Math.sign(d) * sp * dt;
    }
    standPose();
  } else if (C.mode === 'fly' || C.mode === 'down') {
    C.vy += 230 * U * dt;
    C.cx += C.vx * dt; C.cy += C.vy * dt; C.ang += C.va * dt;
    C.va *= Math.exp(-dt * 0.35);
    const hit = collide();
    bumpCooldown -= dt;
    if (hit > 40 * U && bumpCooldown <= 0) { sfxBump(Math.min(1, hit / (160 * U))); state.shake = Math.max(state.shake, Math.min(10, hit / (18 * U))); bumpCooldown = 0.12; vibrate(15); }
    const calm = Math.hypot(C.vx, C.vy) < 18 * U && Math.abs(C.va) < 1.6;
    const touching = bodyParts().some(([lx, ly, r]) => local2world(lx, ly)[1] + r > floorY - 1.5);
    C.rest = calm && touching ? C.rest + dt : 0;
    if (C.mode === 'fly' && C.rest > 0.25) { C.mode = 'down'; C.t = 0; C.dizzy = Math.max(C.dizzy, 1.6); }
    if (C.mode === 'down') { C.vx *= Math.exp(-dt * 4); C.va *= Math.exp(-dt * 4); if (C.t > 1.15) startGetup(); }
  } else if (C.mode === 'getup') {
    const g = C.g0, k = C.t / 0.6;
    const e = easeBack(k), ep = easeOut(k);
    C.cx = g.cx + (g.tx - g.cx) * ep;
    C.cy = g.cy + (g.ty - g.cy) * ep;
    C.ang = g.ang * (1 - e);
    if (k >= 1) { C.fx = g.tx; C.lean = 0; C.vlean = 0; C.mode = Math.abs(C.fx - W / 2) > 3 * U ? 'walk' : 'stand'; C.t = 0; standPose(); }
  }
}

function startGetup() {
  const rm = room(), tx = Math.min(Math.max(C.cx, rm.l + 16 * U), rm.r - 16 * U);
  C.g0 = { cx: C.cx, cy: C.cy, ang: normAng(C.ang), tx, ty: floorY - 27 * U };
  C.mode = 'getup'; C.t = 0; C.vx = C.vy = C.va = 0;
}

// ---------- attacks ----------
const attacks = [], pops = [], sparks = [], chappals = [];

function headHit(side, power) { // side: the hit comes FROM this side (-1 left, +1 right)
  const dir = -side;
  C.vhx += dir * 62 * U * power; C.vhr += dir * 7.5 * power; C.vsq += 5.5 * power;
  C.wince = 1;
  if (C.mode === 'stand' || C.mode === 'walk') C.vlean += dir * 0.55 * power;
  else C.vx += dir * 30 * U * power;
  const cheek = side < 0 ? 0 : 1;
  C.red[cheek] = Math.min(1, C.red[cheek] + 0.12 * power);
}

function addHit(kind) {
  state.counts[kind]++; state.total++;
  state.combo = state.comboT > 0 ? state.combo + 1 : 1;
  state.comboT = 1.1;
  if (state.combo >= 3) state.comboShow = 1;
  if (state.combo >= 6) C.dizzy = Math.max(C.dizzy, 2.4);
}

const WORDS = {
  slap: ['THAPPAD!', 'CHATAAK!', 'SLAP!', 'PATAAK!', 'CHAT!'],
  kick: ['DISHOOM!', 'DHISHKYAAON!', 'BOOM!', 'THADD!'],
  chappal: ['CHAPPAL!', 'MUMMY STYLE!', 'THWACK!', 'PHATAAK!'],
};
const pick = a => a[Math.floor(Math.random() * a.length)];

function doSlap(side) {
  const [hx, hy] = headWorld(), R = headR();
  attacks.push({ kind: 'slap', side, t: 0, hit: false, x: hx + side * R * 0.78, y: hy + 1.5 * U, rot: (Math.random() - 0.5) * 0.4 });
  sfxWhoosh(0.5);
}
function doKick(px, py) {
  const side = px < C.cx ? -1 : 1;
  const [tx, ty] = nearestBodyPoint(px, py);
  attacks.push({ kind: 'kick', side, t: 0, hit: false, x: tx, y: ty });
  sfxWhoosh(0.7);
}
function doChappal(px, py) {
  const side = px < W / 2 ? 1 : -1; // thrown from the far bottom corner of the screen
  const [sx, sy] = toWorld(side > 0 ? W + 40 : -40, floorY + 10);
  chappals.push({ phase: 'air', x: sx, y: sy, sx, sy, tx: px, ty: py, t: 0, dur: 0.36, arc: Math.max(60, Math.abs(px - sx) * 0.25 + 30), rot: 0, spin: side * -18, vx: 0, vy: 0, life: 7, dir: -side, s: 0.85 + Math.random() * 0.2 });
  sfxWhoosh(0.45);
}

function nearestBodyPoint(px, py) {
  let best = null, bd = 1e9;
  for (const [lx, ly, r] of bodyParts()) {
    const [cx, cy] = local2world(lx, ly);
    const dx = px - cx, dy = py - cy, d = Math.hypot(dx, dy);
    const k = d > r * 0.85 ? (r * 0.85) / d : 1;
    const qx = cx + dx * k, qy = cy + dy * k;
    const dd = Math.hypot(px - qx, py - qy);
    if (dd < bd) { bd = dd; best = [qx, qy]; }
  }
  return best;
}
function hitTest(px, py, pad) {
  for (const [lx, ly, r] of bodyParts()) { const [cx, cy] = local2world(lx, ly); if (Math.hypot(px - cx, py - cy) < r + pad) return ly < -8 * U ? 'head' : 'body'; }
  return null;
}

function burst(x, y, kind, side) {
  const n = kind === 'kick' ? 12 : 9;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, sp = (60 + Math.random() * 90) * U * (kind === 'kick' ? 1.2 : 1);
    sparks.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, t: 0, life: 0.28 + Math.random() * 0.12, star: i < 3 });
  }
  pops.push({ text: pick(WORDS[kind]), x, y: y - 9 * U, t: 0, life: 0.9, rot: (Math.random() - 0.5) * 0.35, spikes: Array.from({ length: 14 }, () => 0.78 + Math.random() * 0.22) });
}

function stepAttacks(dt) {
  for (const a of attacks) {
    a.t += dt;
    if (a.kind === 'slap' && !a.hit && a.t >= 0.085) {
      a.hit = true;
      headHit(a.side, 1);
      C.marks.push({ side: a.side, a: 0.62, rot: a.side * (0.25 + Math.random() * 0.3), dx: (Math.random() - 0.5) * 0.12, dy: (Math.random() - 0.5) * 0.15 });
      if (C.marks.length > 4) C.marks.shift();
      addHit('slap'); burst(a.x, a.y, 'slap', a.side); sfxSlap(1); state.shake = Math.max(state.shake, 7); vibrate(25);
    }
    if (a.kind === 'kick' && !a.hit && a.t >= 0.1) {
      a.hit = true;
      const dir = -a.side, pw = 0.9 + Math.random() * 0.25;
      toFly();
      impulse(a.x, a.y, dir * 105 * U * pw, -120 * U * pw);
      C.va += dir * (a.y < C.cy ? 1 : -1) * (5 + Math.random() * 4); // tumble
      if (hitTest(a.x, a.y, 0) === 'head') headHit(a.side, 1.3);
      else { C.vhx += dir * 30 * U; C.wince = 1; }
      addHit('kick'); burst(a.x, a.y, 'kick', a.side); sfxKick(); state.shake = Math.max(state.shake, 12); vibrate(45);
    }
  }
  for (let i = attacks.length - 1; i >= 0; i--) if (attacks[i].t > (attacks[i].kind === 'slap' ? 0.33 : 0.42)) attacks.splice(i, 1);

  for (const ch of chappals) {
    ch.life -= dt;
    if (ch.phase === 'air') {
      ch.t += dt; const k = Math.min(1, ch.t / ch.dur);
      ch.x = ch.sx + (ch.tx - ch.sx) * k;
      ch.y = ch.sy + (ch.ty - ch.sy) * k - ch.arc * 4 * k * (1 - k);
      ch.rot += ch.spin * dt;
      if (k >= 1) {
        const where = hitTest(ch.x, ch.y, 2 * U);
        if (where) {
          if (where === 'head') headHit(-ch.dir, 1.1);
          else { if (C.mode === 'stand' || C.mode === 'walk') C.vlean += ch.dir * 0.45; else C.vx += ch.dir * 40 * U; C.wince = 1; }
          addHit('chappal'); burst(ch.x, ch.y, 'chappal', -ch.dir); sfxChappal(); state.shake = Math.max(state.shake, 8); vibrate(30);
          ch.vx = -ch.dir * (25 + Math.random() * 30) * U; ch.vy = -(60 + Math.random() * 30) * U;
        } else {
          ch.vx = (ch.tx - ch.sx) / ch.dur * 0.5; ch.vy = 20 * U;
          pops.push({ text: 'MISS!', x: ch.x, y: ch.y - 6 * U, t: 0, life: 0.7, rot: 0, small: true, spikes: Array.from({ length: 14 }, () => 0.85) });
        }
        ch.phase = 'fall'; ch.life = 7;
      }
    } else if (ch.phase === 'fall') {
      ch.vy += 230 * U * dt; ch.x += ch.vx * dt; ch.y += ch.vy * dt; ch.rot += ch.spin * dt * 0.6;
      const bottom = floorY - 1.4 * U * ch.s;
      if (ch.y > bottom) {
        ch.y = bottom;
        if (ch.vy > 40 * U) { ch.vy *= -0.32; ch.vx *= 0.6; ch.spin *= 0.5; }
        else { ch.phase = 'rest'; ch.vy = 0; ch.rot = Math.round(ch.rot / Math.PI) * Math.PI; }
      }
      const rm = room(); if (ch.x < rm.l || ch.x > rm.r) { ch.vx *= -0.5; ch.x = Math.max(rm.l, Math.min(rm.r, ch.x)); }
    } else {
      ch.vx *= Math.exp(-dt * 8); ch.x += ch.vx * dt;
    }
  }
  for (let i = chappals.length - 1; i >= 0; i--) if (chappals[i].life <= 0) chappals.splice(i, 1);
  while (chappals.filter(c => c.phase === 'rest').length > 6) chappals.splice(chappals.findIndex(c => c.phase === 'rest'), 1);

  for (const s of sparks) { s.t += dt; s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= Math.exp(-dt * 7); s.vy *= Math.exp(-dt * 7); }
  for (let i = sparks.length - 1; i >= 0; i--) if (sparks[i].t > sparks[i].life) sparks.splice(i, 1);
  for (const p of pops) p.t += dt;
  for (let i = pops.length - 1; i >= 0; i--) if (pops[i].t > pops[i].life) pops.splice(i, 1);
  while (pops.length > 4) pops.shift();
}

function step(dt) {
  state.time += dt;
  state.comboT = Math.max(0, state.comboT - dt);
  if (state.comboT === 0) state.combo = 0;
  state.comboShow = Math.max(0, state.comboShow - dt * 0.9);
  state.shake *= Math.exp(-dt * 14);
  state.hintT = Math.max(0, state.hintT - dt);
  const n = Math.ceil(dt / 0.008), h = dt / n;
  for (let i = 0; i < n; i++) { stepDummy(h); }
  stepAttacks(dt);
  const zt = camTarget(); cam.z += (zt - cam.z) * (1 - Math.exp(-dt * (zt < cam.z ? 7 : 2.6)));
  if (hold.on && state.tool === 'slap') { hold.t -= dt; if (hold.t <= 0) { hold.side = -hold.side; doSlap(hold.side); hold.t = 0.14; } }
}

// ---------- drawing ----------
function rr(c, x, y, w, h, r) { c.beginPath(); c.roundRect ? c.roundRect(x, y, w, h, r) : c.rect(x, y, w, h); }

function handShapes(S) { // open hand, fingers up, palm centre at the origin
  const sh = [];
  sh.push(['rr', -0.33 * S, -0.2 * S, 0.66 * S, 0.58 * S, 0.2 * S]);
  const tops = [-0.6, -0.7, -0.68, -0.56];
  for (let i = 0; i < 4; i++) sh.push(['rr', -0.31 * S + i * 0.158 * S, tops[i] * S, 0.145 * S, (-0.1 - tops[i]) * S, 0.072 * S]);
  sh.push(['thumb', S]);
  return sh;
}
function pathShape(c, s) {
  if (s[0] === 'rr') { rr(c, s[1], s[2], s[3], s[4], s[5]); return; }
  const S = s[1]; c.save(); c.translate(0.3 * S, 0.06 * S); c.rotate(-0.85); rr(c, -0.075 * S, -0.36 * S, 0.15 * S, 0.4 * S, 0.075 * S); c.restore();
}
function drawHand(c, S, fill, stroke) {
  const shapes = handShapes(S);
  if (stroke) { c.lineWidth = Math.max(2, S * 0.06); c.strokeStyle = stroke; c.lineJoin = 'round'; for (const s of shapes) { pathShape(c, s); c.stroke(); } }
  c.fillStyle = fill; for (const s of shapes) { pathShape(c, s); c.fill(); }
}

function drawBackground() {
  const g = ctx.createLinearGradient(0, room().t, 0, floorY);
  g.addColorStop(0, '#FFF6E6'); g.addColorStop(1, '#FFE6C2');
  const rm = room(), L = rm.l - W, Rr = rm.r + W, T = rm.t - H, B = floorY + H / ZF;
  ctx.fillStyle = g; ctx.fillRect(L, T, Rr - L, floorY - T);
  // soft wallpaper stripes + a skirting board, so the room reads as a room when the camera pulls back
  const sw = 9 * U;
  ctx.fillStyle = 'rgba(255, 77, 46, .045)';
  for (let x = W / 2 - sw * 0.5 - Math.ceil((W / 2 - L) / (2 * sw)) * 2 * sw; x < Rr; x += 2 * sw) ctx.fillRect(x, T, sw, floorY - T);
  ctx.fillStyle = '#FFFDF8'; ctx.fillRect(L, floorY - 2.2 * U, Rr - L, 2.2 * U);
  ctx.fillStyle = 'rgba(120, 70, 20, .12)'; ctx.fillRect(L, floorY - 2.2 * U, Rr - L, 2);
  const fg = ctx.createLinearGradient(0, floorY, 0, H);
  fg.addColorStop(0, '#E8C49A'); fg.addColorStop(1, '#DDB283');
  ctx.fillStyle = fg; ctx.fillRect(L, floorY, Rr - L, B - floorY);
  ctx.fillStyle = 'rgba(120, 70, 20, .25)'; ctx.fillRect(L, floorY, Rr - L, 3);
  // shadow under the dummy
  const lowest = Math.max(...bodyParts().map(([lx, ly, r]) => local2world(lx, ly)[1] + r));
  const hgt = Math.max(0, floorY - lowest), k = Math.max(0.25, 1 - hgt / (40 * U));
  ctx.fillStyle = `rgba(90, 50, 10, ${0.22 * k})`;
  ctx.beginPath(); ctx.ellipse(C.cx, floorY + 4, 15 * U * k, 2.6 * U * k, 0, 0, Math.PI * 2); ctx.fill();
}

function limb(x1, y1, a1, l1, a2, l2, w, col1, col2) {
  const kx = x1 + Math.sin(a1) * l1, ky = y1 + Math.cos(a1) * l1;
  const ex = kx + Math.sin(a2) * l2, ey = ky + Math.cos(a2) * l2;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = INK; ctx.lineWidth = w + 0.8 * U;
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(kx, ky); ctx.lineTo(ex, ey); ctx.stroke();
  ctx.strokeStyle = col1; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(kx, ky); ctx.stroke();
  ctx.strokeStyle = col2; ctx.beginPath(); ctx.moveTo(kx, ky); ctx.lineTo(ex, ey); ctx.stroke();
  return [ex, ey, a2];
}

function drawDummy() {
  ctx.save();
  ctx.translate(C.cx, C.cy); ctx.rotate(C.ang); ctx.translate(0, 12 * U); // hip origin
  const T = state.time, flying = C.mode === 'fly', down = C.mode === 'down', walking = C.mode === 'walk';
  const flail = flying ? 1 : down ? 0.15 : 0;
  const swing = (C.mode === 'stand' ? C.vlean * 0.6 : 0);
  const legs = [], arms = [];
  for (const side of [-1, 1]) {
    let ta = side * 0.12, ka = side * 0.06;
    if (walking) { const p = C.walk + (side > 0 ? Math.PI : 0); ta = side * 0.08 + Math.sin(p) * 0.42; ka = ta - Math.max(0, Math.sin(p + 1.2)) * 0.5; }
    if (flail) { ta = side * 0.35 + Math.sin(T * 15 + side) * 0.7 * flail; ka = ta + Math.sin(T * 17 + side * 2) * 0.6 * flail; }
    legs.push([side, ta, ka]);
    let ua = side * 0.28 - swing, fa = side * 0.16 - swing * 1.4;
    if (walking) { const p = C.walk + (side > 0 ? 0 : Math.PI); ua = side * 0.22 + Math.sin(p) * 0.35; fa = ua - 0.25; }
    if (flail) { ua = side * (1.6 + Math.sin(T * 13 + side * 1.7) * 0.9 * flail); fa = ua + Math.sin(T * 19 + side) * 0.8; }
    if (C.wince > 0.6 && !flail) { ua = side * 0.9; fa = side * 2.4; } // hands up after a hit
    arms.push([side, ua, fa]);
  }
  // legs (pants + shoes)
  for (const [side, ta, ka] of legs) {
    const [ex, ey, a] = limb(side * 3 * U, -0.5 * U, ta, 7.8 * U, ka, 7.4 * U, 4.2 * U, '#2C3E66', '#2C3E66');
    ctx.save(); ctx.translate(ex, ey); ctx.rotate(-a);
    ctx.fillStyle = INK; rr(ctx, -2.1 * U + side * 0.9 * U, -0.6 * U, 4.6 * U, 2.6 * U, 1.2 * U); ctx.fill();
    ctx.fillStyle = '#fff'; rr(ctx, -1.7 * U + side * 0.9 * U, 1.1 * U, 3.8 * U, 0.7 * U, 0.35 * U); ctx.fill();
    ctx.restore();
  }
  // torso
  ctx.fillStyle = INK; rr(ctx, -7.1 * U, -17.6 * U, 14.2 * U, 18.8 * U, 4.6 * U); ctx.fill();
  ctx.fillStyle = state.shirt; rr(ctx, -6.6 * U, -17.1 * U, 13.2 * U, 17.8 * U, 4.2 * U); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.16)'; rr(ctx, -5.6 * U, -16.2 * U, 4 * U, 15 * U, 2 * U); ctx.fill();
  if (state.name) {
    let fs = 3.6 * U; ctx.font = `900 ${fs}px system-ui, sans-serif`;
    const tw = ctx.measureText(state.name).width; if (tw > 11.4 * U) { fs *= 11.4 * U / tw; ctx.font = `900 ${fs}px system-ui, sans-serif`; }
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(state.name, 0, -8.5 * U);
  }
  // neck
  ctx.fillStyle = SKIN; rr(ctx, -1.7 * U, -20 * U, 3.4 * U, 3.6 * U, 1 * U); ctx.fill();
  // arms
  for (const [side, ua, fa] of arms) {
    const [ex, ey] = limb(side * 5.4 * U, -15.4 * U, ua, 6.6 * U, fa, 6 * U, 3.3 * U, state.shirt, SKIN);
    ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(ex, ey, 2.1 * U, 0, 7); ctx.fill();
    ctx.fillStyle = SKIN; ctx.beginPath(); ctx.arc(ex, ey, 1.65 * U, 0, 7); ctx.fill();
  }
  // head
  const R = headR();
  ctx.translate(C.hx, -29 * U + C.hy); ctx.rotate(C.hr);
  const sq = Math.max(-0.3, Math.min(0.35, C.sq));
  ctx.scale(1 - sq * 0.55, 1 + sq * 0.3);
  ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(0, 0, R + 0.5 * U, 0, 7); ctx.fill();
  ctx.save(); ctx.beginPath(); ctx.arc(0, 0, R, 0, 7); ctx.clip();
  if (state.face) ctx.drawImage(state.face, -R, -R, 2 * R, 2 * R); else drawCartoonFace(R);
  // red cheeks and handprints
  for (const cheek of [0, 1]) {
    const a = C.red[cheek]; if (a < 0.01) continue;
    const x = (cheek ? 1 : -1) * 0.55 * R;
    const g = ctx.createRadialGradient(x, 0.2 * R, 0, x, 0.2 * R, 0.6 * R);
    g.addColorStop(0, `rgba(240, 30, 40, ${0.55 * a})`); g.addColorStop(1, 'rgba(240, 30, 40, 0)');
    ctx.fillStyle = g; ctx.fillRect(-R, -R, 2 * R, 2 * R);
  }
  for (const mk of C.marks) {
    ctx.save(); ctx.translate(mk.side * (0.5 + mk.dx) * R, (0.16 + mk.dy) * R); ctx.rotate(mk.rot); ctx.scale(-mk.side, 1);
    ctx.globalAlpha = Math.min(0.38, mk.a); drawHand(ctx, 0.8 * R, '#E0202A', null); ctx.restore();
  }
  ctx.restore();
  // band-aids after a beating
  if (state.total >= 12) bandAid(-0.35 * R, -0.62 * R, -0.5, R);
  if (state.total >= 30) bandAid(0.38 * R, -0.5 * R, 0.6, R);
  // sweat drop
  if (C.wince > 0.2 || C.dizzy > 0) {
    ctx.save(); ctx.translate(0.95 * R, -0.55 * R + (1 - C.wince) * 0.15 * R);
    ctx.fillStyle = '#7CC6FF'; ctx.strokeStyle = INK; ctx.lineWidth = 0.35 * U;
    ctx.beginPath(); ctx.moveTo(0, -1.6 * U); ctx.quadraticCurveTo(1.3 * U, 0.2 * U, 0, 1.1 * U); ctx.quadraticCurveTo(-1.3 * U, 0.2 * U, 0, -1.6 * U); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
  // dizzy stars (world space, around the head)
  if (C.dizzy > 0) {
    const [hx, hy] = headWorld(), a = Math.min(1, C.dizzy * 2);
    for (let i = 0; i < 5; i++) {
      const t = state.time * 4 + i * (Math.PI * 2 / 5);
      const x = hx + Math.cos(t) * R * 0.95, y = hy - R * 0.95 + Math.sin(t) * R * 0.22;
      star(x, y, 1.6 * U * (0.8 + 0.25 * Math.sin(t)), `rgba(255, 205, 40, ${a})`);
    }
  }
}

function bandAid(x, y, rot, R) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  ctx.fillStyle = '#F6D2A8'; ctx.strokeStyle = 'rgba(30,26,22,.55)'; ctx.lineWidth = 0.25 * U;
  rr(ctx, -0.42 * R, -0.12 * R, 0.84 * R, 0.24 * R, 0.12 * R); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#E9B887'; rr(ctx, -0.13 * R, -0.1 * R, 0.26 * R, 0.2 * R, 0.04 * R); ctx.fill();
  ctx.restore();
}

function drawCartoonFace(R) {
  ctx.fillStyle = SKIN; ctx.fillRect(-R, -R, 2 * R, 2 * R);
  ctx.fillStyle = '#2A1D16'; ctx.beginPath(); ctx.ellipse(0, -0.95 * R, 1.05 * R, 0.62 * R, 0, 0, 7); ctx.fill(); // hair
  ctx.fillStyle = SKIN_D; ctx.beginPath(); ctx.arc(-1.0 * R, 0.08 * R, 0.2 * R, 0, 7); ctx.arc(1.0 * R, 0.08 * R, 0.2 * R, 0, 7); ctx.fill(); // ears
  const w = C.wince, dz = C.dizzy > 0;
  ctx.strokeStyle = INK; ctx.lineCap = 'round'; ctx.lineWidth = 0.075 * R;
  for (const s of [-1, 1]) {
    const ex = s * 0.36 * R, ey = -0.08 * R;
    if (dz) { // spiral eyes
      ctx.beginPath(); for (let k = 0; k < 40; k++) { const a = k * 0.45 + state.time * 6 * s, r = k / 40 * 0.17 * R; const x = ex + Math.cos(a) * r, y = ey + Math.sin(a) * r; k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke();
    } else if (w > 0.3) { // squeezed shut  > <
      ctx.beginPath(); ctx.moveTo(ex - s * 0.13 * R, ey - 0.1 * R); ctx.lineTo(ex + s * 0.08 * R, ey); ctx.lineTo(ex - s * 0.13 * R, ey + 0.1 * R); ctx.stroke();
    } else {
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(ex, ey, 0.17 * R, 0.2 * R, 0, 0, 7); ctx.fill();
      ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(ex + 0.03 * R, ey + 0.03 * R, 0.085 * R, 0, 7); ctx.fill();
    }
    ctx.beginPath(); ctx.moveTo(ex - 0.17 * R, -0.36 * R - s * w * 0.05 * R); ctx.lineTo(ex + 0.17 * R, -0.36 * R + s * w * 0.08 * R); ctx.stroke(); // brows
  }
  ctx.strokeStyle = SKIN_D; ctx.beginPath(); ctx.moveTo(0, -0.02 * R); ctx.quadraticCurveTo(0.1 * R, 0.16 * R, -0.03 * R, 0.2 * R); ctx.stroke(); // nose
  ctx.strokeStyle = INK;
  if (w > 0.3 || dz) { ctx.fillStyle = '#7A2A22'; ctx.beginPath(); ctx.ellipse(0, 0.48 * R, 0.16 * R, 0.13 * R + w * 0.06 * R, 0, 0, 7); ctx.fill(); }
  else { ctx.beginPath(); ctx.arc(0, 0.3 * R, 0.25 * R, 0.25, Math.PI - 0.25); ctx.stroke(); }
}

function star(x, y, r, col) {
  ctx.fillStyle = col; ctx.beginPath();
  for (let k = 0; k < 10; k++) { const rr2 = k % 2 ? r * 0.45 : r, a = k * Math.PI / 5 - Math.PI / 2; ctx.lineTo(x + Math.cos(a) * rr2, y + Math.sin(a) * rr2); }
  ctx.closePath(); ctx.fill();
}

function drawAttacks() {
  for (const a of attacks) {
    if (a.kind === 'slap') {
      const t = a.t; let k, alpha = 1;
      if (t < 0.085) k = Math.pow(t / 0.085, 1.6); // ease-in approach
      else if (t < 0.13) k = 1;
      else { k = 1 - (t - 0.13) / 0.2; alpha = Math.max(0, k); }
      const R = headR(), off = (1 - k) * 26 * U;
      const x = a.x + a.side * off, y = a.y - (1 - k) * 4 * U;
      ctx.save(); ctx.globalAlpha = alpha;
      // forearm from the screen edge
      const edgeX = toWorld(a.side < 0 ? -30 : W + 30, 0)[0];
      ctx.lineCap = 'round'; ctx.strokeStyle = INK; ctx.lineWidth = 6.2 * U;
      ctx.beginPath(); ctx.moveTo(edgeX, y + 9 * U); ctx.lineTo(x + a.side * 3 * U, y + 3 * U); ctx.stroke();
      ctx.strokeStyle = SKIN; ctx.lineWidth = 5 * U; ctx.beginPath(); ctx.moveTo(edgeX, y + 9 * U); ctx.lineTo(x + a.side * 3 * U, y + 3 * U); ctx.stroke();
      ctx.strokeStyle = '#E8E2D8'; ctx.lineWidth = 6.6 * U; ctx.beginPath(); ctx.moveTo(edgeX, y + 9 * U); ctx.lineTo(edgeX + (x - edgeX) * 0.35, y + 9 * U + (3 * U - 9 * U) * 0.35); ctx.stroke(); // sleeve
      ctx.translate(x, y); ctx.rotate(a.rot + a.side * 0.35); ctx.scale(-a.side, 1);
      drawHand(ctx, 1.05 * R, SKIN, INK);
      ctx.restore();
      if (t >= 0.085 && t < 0.16) { // impact flash lines
        ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 0.6 * U; ctx.lineCap = 'round';
        for (let i = 0; i < 7; i++) { const an = -a.side * 0 + (i / 7) * Math.PI * 2; const r1 = 3 * U, r2 = 7 * U; ctx.beginPath(); ctx.moveTo(a.x + Math.cos(an) * r1, a.y + Math.sin(an) * r1); ctx.lineTo(a.x + Math.cos(an) * r2, a.y + Math.sin(an) * r2); ctx.stroke(); }
        ctx.restore();
      }
    } else if (a.kind === 'kick') {
      const t = a.t; let k, alpha = 1;
      if (t < 0.1) k = Math.pow(t / 0.1, 1.5); else if (t < 0.16) k = 1; else { k = 1 - (t - 0.16) / 0.26; alpha = Math.max(0, k * 1.5); }
      const edgeX = toWorld(a.side < 0 ? -40 : W + 40, 0)[0], edgeY = a.y + 14 * U;
      const fx = edgeX + (a.x - a.side * 3 * U - edgeX) * k, fy = edgeY + (a.y - edgeY) * k;
      ctx.save(); ctx.globalAlpha = Math.min(1, alpha);
      ctx.lineCap = 'round'; ctx.strokeStyle = INK; ctx.lineWidth = 7.4 * U;
      ctx.beginPath(); ctx.moveTo(edgeX, edgeY); ctx.lineTo(fx, fy); ctx.stroke();
      ctx.strokeStyle = '#3A5BA0'; ctx.lineWidth = 6.4 * U; ctx.beginPath(); ctx.moveTo(edgeX, edgeY); ctx.lineTo(fx, fy); ctx.stroke();
      const ang = Math.atan2(fy - edgeY, fx - edgeX);
      ctx.translate(fx, fy); ctx.rotate(ang);
      ctx.fillStyle = INK; rr(ctx, -2 * U, -4.2 * U, 9.6 * U, 6.8 * U, 3 * U); ctx.fill();
      ctx.fillStyle = '#fff'; rr(ctx, -1.5 * U, -3.7 * U, 8.6 * U, 5.8 * U, 2.6 * U); ctx.fill();
      ctx.fillStyle = ACCENT; rr(ctx, 0.5 * U, -2.6 * U, 4.6 * U, 1.3 * U, 0.65 * U); ctx.fill();
      ctx.fillStyle = '#d9d2c6'; rr(ctx, -1.5 * U, 1.2 * U, 8.6 * U, 0.9 * U, 0.45 * U); ctx.fill();
      ctx.restore();
    }
  }
}

function drawChappal(ch) {
  const s = U * ch.s;
  ctx.save(); ctx.translate(ch.x, ch.y); ctx.rotate(ch.rot);
  if (ch.phase !== 'air' && ch.life < 1) ctx.globalAlpha = Math.max(0, ch.life);
  ctx.fillStyle = INK; ctx.beginPath(); ctx.ellipse(0, 0, 5.2 * s, 2.15 * s, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#2F6FD6'; ctx.beginPath(); ctx.ellipse(0, 0, 4.8 * s, 1.8 * s, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(0.1 * s, -0.25 * s, 4.3 * s, 1.35 * s, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = '#2F6FD6'; ctx.lineWidth = 0.75 * s; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(2.6 * s, -0.3 * s); ctx.lineTo(-0.6 * s, -1.6 * s); ctx.moveTo(2.6 * s, -0.3 * s); ctx.lineTo(-0.6 * s, 1.1 * s); ctx.stroke();
  ctx.restore();
}

function drawFx() {
  for (const s of sparks) {
    const a = 1 - s.t / s.life;
    if (s.star) star(s.x, s.y, 1.3 * U * a + 0.3 * U, `rgba(255, 205, 40, ${a})`);
    else { ctx.strokeStyle = `rgba(255, 255, 255, ${a})`; ctx.lineWidth = 0.7 * U; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - s.vx * 0.03, s.y - s.vy * 0.03); ctx.stroke(); }
  }
  for (const p of pops) {
    const k = p.t / p.life, sc = easeBack(p.t / 0.14) * (p.small ? 0.7 : 1), a = k > 0.65 ? 1 - (k - 0.65) / 0.35 : 1;
    ctx.font = `900 italic ${5.2 * U}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const tw = ctx.measureText(p.text).width, rx = tw / 2 + 3.6 * U, ry = 5.2 * U;
    const half = rx * 1.15 * (p.small ? 0.7 : 1), px = Math.max(half + 6, Math.min(W - half - 6, p.x));
    const py = Math.max(hudTop + ry * 1.2, p.y - k * 5 * U);
    ctx.save(); ctx.globalAlpha = Math.max(0, a); ctx.translate(px, py); ctx.rotate(p.rot); ctx.scale(sc, sc);
    ctx.beginPath();
    for (let i = 0; i < 28; i++) { const an = i / 28 * Math.PI * 2, r = i % 2 ? 0.8 : 1.12 * p.spikes[(i >> 1) % 14]; ctx.lineTo(Math.cos(an) * rx * r, Math.sin(an) * ry * r); }
    ctx.closePath(); ctx.fillStyle = p.small ? '#EDE6DA' : '#FFE14D'; ctx.fill(); ctx.lineWidth = 0.5 * U; ctx.strokeStyle = INK; ctx.stroke();
    ctx.lineWidth = 0.9 * U; ctx.strokeStyle = INK; ctx.strokeText(p.text, 0, 0.2 * U);
    ctx.fillStyle = p.small ? '#8a7d72' : ACCENT; ctx.fillText(p.text, 0, 0.2 * U);
    ctx.restore();
  }
}

function drawHud() {
  const top = hudTop;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `800 ${Math.max(14, 1.7 * U)}px system-ui, sans-serif`;
  const c = state.counts;
  const txt = `✋ ${c.slap}    🦶 ${c.kick}    🩴 ${c.chappal}`;
  const tw = ctx.measureText(txt).width + 28;
  ctx.fillStyle = 'rgba(255,255,255,.85)'; rr(ctx, W / 2 - tw / 2, top - 17, tw, 34, 17); ctx.fill();
  ctx.fillStyle = INK; ctx.fillText(txt, W / 2, top + 1);
  if (state.combo >= 3 && state.comboShow > 0) {
    const a = Math.min(1, state.comboShow * 2), sc = 1 + Math.max(0, state.comboT - 0.95) * 3;
    // sticker in the bottom-left corner, clear of the head where the pops go
    const fs = Math.min(5.2 * U, W * 0.13);
    ctx.save(); ctx.globalAlpha = a; ctx.translate(Math.max(fs * 1.25, W * 0.15), floorY - fs * 1.9); ctx.rotate(-0.14); ctx.scale(sc, sc);
    ctx.lineJoin = 'round';
    ctx.font = `900 italic ${fs}px system-ui, sans-serif`;
    ctx.lineWidth = 0.22 * fs; ctx.strokeStyle = '#fff'; ctx.strokeText(`x${state.combo}`, 0, 0);
    ctx.fillStyle = ACCENT; ctx.fillText(`x${state.combo}`, 0, 0);
    ctx.font = `900 italic ${fs * 0.42}px system-ui, sans-serif`;
    ctx.lineWidth = 0.1 * fs; ctx.strokeText('COMBO', 0, fs * 0.72);
    ctx.fillStyle = INK; ctx.fillText('COMBO', 0, fs * 0.72);
    ctx.restore();
  }
  if (state.hintT > 0) {
    ctx.globalAlpha = Math.min(1, state.hintT);
    ctx.font = `700 ${Math.max(15, 1.8 * U)}px system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(30,26,22,.72)'; ctx.fillText(state.hint, W / 2, top + 40);
    ctx.globalAlpha = 1;
  }
  if (rec) { // only in recorded clips, where the buttons aren't
    ctx.font = `800 14px system-ui, sans-serif`; ctx.textAlign = 'center';
    const t = 'SlapBox · @raj_triess', w = ctx.measureText(t).width + 24;
    ctx.fillStyle = 'rgba(255,255,255,.9)'; rr(ctx, W / 2 - w / 2, hudTop - 50, w, 30, 15); ctx.fill();
    ctx.fillStyle = ACCENT; ctx.fillText(t, W / 2, hudTop - 34);
  }
}

function render() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const sh = state.shake;
  ctx.translate((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh);
  ctx.translate(W / 2, floorY); ctx.scale(cam.z, cam.z); ctx.translate(-W / 2, -floorY);
  drawBackground();
  for (const ch of chappals) if (ch.phase !== 'air') drawChappal(ch);
  drawDummy();
  drawAttacks();
  for (const ch of chappals) if (ch.phase === 'air') drawChappal(ch);
  drawFx();
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  drawHud();
}

// ---------- sound (synthesised) ----------
let AC = null, master = null, recDest = null, noiseBuf = null;
function audio() {
  if (!AC) {
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return null;
    AC = new A(); master = AC.createGain(); master.gain.value = 0.85; master.connect(AC.destination);
    if (AC.createMediaStreamDestination) { recDest = AC.createMediaStreamDestination(); master.connect(recDest); }
    const n = Math.floor(AC.sampleRate * 0.6); noiseBuf = AC.createBuffer(1, n, AC.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  }
  if (AC.state === 'suspended') AC.resume();
  return AC;
}
function env(g, t, peak, attack, decay) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay); }
function noiseNode(t, dur) { const s = AC.createBufferSource(); s.buffer = noiseBuf; s.start(t, Math.random() * 0.3, dur); return s; }
function sfxSlap(p) {
  const a = audio(); if (!a) return; const t = a.currentTime;
  const n = noiseNode(t, 0.16), hp = a.createBiquadFilter(), pk = a.createBiquadFilter(), g = a.createGain();
  hp.type = 'highpass'; hp.frequency.value = 700 + Math.random() * 500; pk.type = 'peaking'; pk.frequency.value = 2600; pk.gain.value = 9;
  env(g, t, 1.0 * p, 0.002, 0.13); n.connect(hp).connect(pk).connect(g).connect(master);
  const o = a.createOscillator(), g2 = a.createGain(); o.frequency.setValueAtTime(240, t); o.frequency.exponentialRampToValueAtTime(90, t + 0.07);
  env(g2, t, 0.45 * p, 0.002, 0.08); o.connect(g2).connect(master); o.start(t); o.stop(t + 0.12);
}
function sfxKick() {
  const a = audio(); if (!a) return; const t = a.currentTime;
  const o = a.createOscillator(), g = a.createGain(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.2);
  env(g, t, 1.0, 0.003, 0.24); o.connect(g).connect(master); o.start(t); o.stop(t + 0.3);
  const n = noiseNode(t, 0.08), lp = a.createBiquadFilter(), g2 = a.createGain(); lp.type = 'lowpass'; lp.frequency.value = 2200;
  env(g2, t, 0.6, 0.002, 0.07); n.connect(lp).connect(g2).connect(master);
}
function sfxChappal() {
  const a = audio(); if (!a) return; const t = a.currentTime;
  const n = noiseNode(t, 0.1), bp = a.createBiquadFilter(), g = a.createGain(); bp.type = 'bandpass'; bp.frequency.value = 1700; bp.Q.value = 1.4;
  env(g, t, 1.0, 0.002, 0.08); n.connect(bp).connect(g).connect(master);
  const o = a.createOscillator(), g2 = a.createGain(); o.type = 'triangle'; o.frequency.setValueAtTime(460, t); o.frequency.exponentialRampToValueAtTime(170, t + 0.16);
  env(g2, t, 0.35, 0.003, 0.16); o.connect(g2).connect(master); o.start(t); o.stop(t + 0.22);
}
function sfxWhoosh(p) {
  const a = audio(); if (!a) return; const t = a.currentTime;
  const n = noiseNode(t, 0.16), bp = a.createBiquadFilter(), g = a.createGain(); bp.type = 'bandpass'; bp.Q.value = 1.2;
  bp.frequency.setValueAtTime(350, t); bp.frequency.exponentialRampToValueAtTime(1800, t + 0.12);
  env(g, t, 0.25 * p, 0.05, 0.09); n.connect(bp).connect(g).connect(master);
}
function sfxBump(p) {
  const a = audio(); if (!a) return; const t = a.currentTime;
  const o = a.createOscillator(), g = a.createGain(); o.frequency.setValueAtTime(95, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.12);
  env(g, t, 0.7 * p + 0.05, 0.003, 0.14); o.connect(g).connect(master); o.start(t); o.stop(t + 0.2);
  const n = noiseNode(t, 0.06), lp = a.createBiquadFilter(), g2 = a.createGain(); lp.type = 'lowpass'; lp.frequency.value = 900;
  env(g2, t, 0.4 * p + 0.03, 0.002, 0.05); n.connect(lp).connect(g2).connect(master);
}
function vibrate(ms) { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) { } }

// ---------- input ----------
const hold = { on: false, t: 0, side: 1, timer: 0 };
let down = null;
cv.addEventListener('pointerdown', e => {
  audio();
  down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
  cv.setPointerCapture(e.pointerId);
  if (state.tool === 'slap') { clearTimeout(hold.timer); hold.timer = setTimeout(() => { if (down) { hold.on = true; hold.t = 0; hold.side = toWorld(down.x, down.y)[0] < headWorld()[0] ? 1 : -1; } }, 380); }
});
cv.addEventListener('pointerup', e => {
  clearTimeout(hold.timer);
  if (!down || e.pointerId !== down.id) return;
  const dx = e.clientX - down.x, dt = performance.now() - down.t;
  const wasHold = hold.on; hold.on = false;
  const d0 = down; down = null;
  if (wasHold) return;
  if (state.tool === 'slap') {
    let side;
    if (Math.abs(dx) > 25 && dt < 500) side = dx > 0 ? -1 : 1; // swipe right: the hand moves right, coming from the left
    else side = toWorld(d0.x, d0.y)[0] < headWorld()[0] ? -1 : 1;
    doSlap(side);
  } else if (state.tool === 'kick') doKick(...toWorld(e.clientX, e.clientY));
  else doChappal(...toWorld(e.clientX, e.clientY));
});
cv.addEventListener('pointercancel', () => { clearTimeout(hold.timer); hold.on = false; down = null; });

const HINTS = { slap: 'Tap or swipe to slap. Hold for a combo!', kick: 'Tap anywhere on them to kick', chappal: 'Tap where the chappal should land' };
function setTool(t) {
  state.tool = t;
  document.querySelectorAll('.tool').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
  state.hint = HINTS[t]; state.hintT = 2.6;
}
document.querySelectorAll('.tool').forEach(b => b.addEventListener('click', () => { audio(); setTool(b.dataset.tool); }));

// ---------- face: pick, crop ----------
const sheetStart = document.getElementById('sheet-start'), sheetCrop = document.getElementById('sheet-crop');
const cropCv = document.getElementById('crop-cv'), cctx = cropCv.getContext('2d'), zoomIn = document.getElementById('crop-zoom');
const crop = { img: null, fit: 1, z: 0, ox: 0, oy: 0, pts: new Map(), pinch: null };
const CR = 230; // crop circle radius in crop-canvas pixels (canvas is 600)

function show(el, on) { el.classList.toggle('show', on); }
function cropScale() { return crop.fit * Math.exp(crop.z); }
function drawCrop() {
  const c = cctx; c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#2b2420'; c.fillRect(0, 0, 600, 600);
  if (crop.img) { const s = cropScale(), iw = crop.img.naturalWidth || crop.img.width, ih = crop.img.naturalHeight || crop.img.height; c.drawImage(crop.img, 300 + crop.ox - iw * s / 2, 300 + crop.oy - ih * s / 2, iw * s, ih * s); }
  c.fillStyle = 'rgba(20,14,10,.62)'; c.beginPath(); c.rect(0, 0, 600, 600); c.arc(300, 300, CR, 0, Math.PI * 2, true); c.fill('evenodd');
  c.strokeStyle = '#fff'; c.lineWidth = 4; c.setLineDash([14, 10]); c.beginPath(); c.arc(300, 300, CR, 0, 7); c.stroke(); c.setLineDash([]);
}
async function openPhoto(file) {
  if (!file) return;
  const url = URL.createObjectURL(file);
  const img = new Image(); img.decoding = 'async';
  img.onload = async () => {
    crop.img = img; const iw = img.naturalWidth, ih = img.naturalHeight;
    crop.fit = (2 * CR * 1.15) / Math.min(iw, ih); crop.z = 0; crop.ox = 0; crop.oy = ih * crop.fit * 0.08;
    if ('FaceDetector' in window) { // where the browser can find the face itself, centre on it
      try {
        const faces = await new window.FaceDetector({ fastMode: true, maxDetectedFaces: 1 }).detect(img);
        if (faces[0]) { const b = faces[0].boundingBox; crop.fit = (2 * CR * 0.78) / Math.max(b.width, b.height * 0.85); crop.ox = (iw / 2 - (b.x + b.width / 2)) * crop.fit; crop.oy = (ih / 2 - (b.y + b.height * 0.45)) * crop.fit; }
      } catch (e) { }
    }
    zoomIn.value = 0; drawCrop(); show(sheetStart, false); show(sheetCrop, true);
  };
  img.onerror = () => { alert("Couldn't open that photo. Try another one."); };
  img.src = url;
}
document.getElementById('in-cam').addEventListener('change', e => { openPhoto(e.target.files[0]); e.target.value = ''; });
document.getElementById('in-file').addEventListener('change', e => { openPhoto(e.target.files[0]); e.target.value = ''; });
zoomIn.addEventListener('input', () => { crop.z = parseFloat(zoomIn.value); drawCrop(); });
const cropPt = e => { const r = cropCv.getBoundingClientRect(); return [(e.clientX - r.left) * 600 / r.width, (e.clientY - r.top) * 600 / r.height]; };
cropCv.addEventListener('pointerdown', e => { cropCv.setPointerCapture(e.pointerId); crop.pts.set(e.pointerId, cropPt(e)); crop.pinch = null; });
cropCv.addEventListener('pointermove', e => {
  if (!crop.pts.has(e.pointerId)) return;
  const p = cropPt(e), prev = crop.pts.get(e.pointerId); crop.pts.set(e.pointerId, p);
  if (crop.pts.size === 1) { crop.ox += p[0] - prev[0]; crop.oy += p[1] - prev[1]; }
  else if (crop.pts.size === 2) {
    const [a, b] = [...crop.pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (crop.pinch) { const f = d / crop.pinch; crop.z = Math.max(-1.5, Math.min(1.5, crop.z + Math.log(f))); crop.ox *= f; crop.oy *= f; zoomIn.value = crop.z; }
    crop.pinch = d;
  }
  drawCrop();
});
const endPt = e => { crop.pts.delete(e.pointerId); crop.pinch = null; };
cropCv.addEventListener('pointerup', endPt); cropCv.addEventListener('pointercancel', endPt);
cropCv.addEventListener('wheel', e => { e.preventDefault(); const f = Math.exp(-e.deltaY * 0.0015); crop.z = Math.max(-1.5, Math.min(1.5, crop.z + Math.log(f))); crop.ox *= f; crop.oy *= f; zoomIn.value = crop.z; drawCrop(); }, { passive: false });

function finishFace(canvasOrNull) {
  state.face = canvasOrNull;
  state.name = document.getElementById('in-name').value.trim().toUpperCase().slice(0, 12);
  state.shirt = SHIRTS[Math.floor(Math.random() * SHIRTS.length)];
  state.counts = { slap: 0, kick: 0, chappal: 0 }; state.total = 0; C.red = [0, 0]; C.marks = [];
  show(sheetCrop, false); show(sheetStart, false);
  setTool(state.tool);
  if (C.mode === 'stand') { C.vhy = -40 * U; C.vsq = -3; } // a little hop when the face lands
}
document.getElementById('crop-ok').addEventListener('click', () => {
  audio();
  const out = document.createElement('canvas'); out.width = out.height = 512;
  const o = out.getContext('2d'), k = 512 / (2 * CR), s = cropScale();
  const iw = crop.img.naturalWidth, ih = crop.img.naturalHeight;
  o.fillStyle = SKIN; o.fillRect(0, 0, 512, 512);
  o.drawImage(crop.img, (300 + crop.ox - iw * s / 2 - (300 - CR)) * k, (300 + crop.oy - ih * s / 2 - (300 - CR)) * k, iw * s * k, ih * s * k);
  finishFace(out);
});
document.getElementById('crop-back').addEventListener('click', () => { show(sheetCrop, false); show(sheetStart, true); });
document.getElementById('btn-dummy').addEventListener('click', () => { audio(); finishFace(null); });
document.getElementById('btn-face').addEventListener('click', () => { show(sheetStart, true); });

// ---------- record a clip ----------
const recBtn = document.getElementById('btn-rec'), recLabel = document.getElementById('rec-label');
const sheetClip = document.getElementById('sheet-clip'), clipVideo = document.getElementById('clip-video');
let rec = null, recChunks = [], recStart = 0, recTimer = 0, clipBlob = null, clipUrl = null;
function startRec() {
  if (!window.MediaRecorder || !cv.captureStream) { alert('Recording isn’t supported in this browser. Use your phone’s screen recorder instead.'); return; }
  audio();
  const tracks = [...cv.captureStream(30).getVideoTracks()];
  if (recDest) tracks.push(...recDest.stream.getAudioTracks());
  const types = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  const type = types.find(t => MediaRecorder.isTypeSupported(t)) || '';
  try { rec = new MediaRecorder(new MediaStream(tracks), type ? { mimeType: type, videoBitsPerSecond: 6e6 } : undefined); }
  catch (e) { alert('Recording didn’t start. Use your phone’s screen recorder instead.'); return; }
  recChunks = []; rec.ondataavailable = e => { if (e.data && e.data.size) recChunks.push(e.data); };
  rec.onstop = finishRec; rec.start(250); recStart = performance.now();
  recBtn.classList.add('on');
  recTimer = setInterval(() => { const s = Math.floor((performance.now() - recStart) / 1000); recLabel.textContent = `Stop 0:${String(s).padStart(2, '0')}`; if (s >= 30) stopRec(); }, 250);
  recLabel.textContent = 'Stop 0:00';
}
function stopRec() { if (rec && rec.state !== 'inactive') rec.stop(); clearInterval(recTimer); recBtn.classList.remove('on'); recLabel.textContent = 'Record'; }
function finishRec() {
  const type = (rec && rec.mimeType) || 'video/webm';
  clipBlob = new Blob(recChunks, { type }); rec = null;
  if (clipUrl) URL.revokeObjectURL(clipUrl);
  clipUrl = URL.createObjectURL(clipBlob);
  const ext = type.includes('mp4') ? 'mp4' : 'webm';
  clipVideo.src = clipUrl; clipVideo.play().catch(() => { });
  const save = document.getElementById('clip-save'); save.href = clipUrl; save.download = `slapbox.${ext}`;
  show(sheetClip, true);
}
recBtn.addEventListener('click', () => { if (rec) stopRec(); else startRec(); });
document.getElementById('clip-close').addEventListener('click', () => { clipVideo.pause(); show(sheetClip, false); });
document.getElementById('clip-share').addEventListener('click', async () => {
  if (!clipBlob) return;
  const ext = clipBlob.type.includes('mp4') ? 'mp4' : 'webm';
  const file = new File([clipBlob], `slapbox.${ext}`, { type: clipBlob.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: 'SlapBox' }); } catch (e) { } }
  else document.getElementById('clip-save').click();
});

// ---------- go ----------
window.addEventListener('resize', resize);
resize(); C.fx = W / 2; standPose();
let last = performance.now();
let paused = false;
function frame(now) { const dt = Math.min(0.034, Math.max(0, (now - last) / 1000)); last = now; if (!paused) { step(dt); render(); } requestAnimationFrame(frame); }
requestAnimationFrame(frame);

// test hooks (used to check frames while developing)
window.__sb = {
  C, state, attacks, chappals, cam,
  run(sec) { const n = Math.round(sec * 60); for (let i = 0; i < n; i++) step(1 / 60); render(); },
  slap: s => doSlap(s), kick: (x, y) => doKick(x, y), chappal: (x, y) => doChappal(x, y), head: () => headWorld(),
  face(c, name) { document.getElementById('in-name').value = name || ''; finishFace(c); },
  start: () => { show(sheetStart, false); },
  pause: on => { paused = on; },
};
