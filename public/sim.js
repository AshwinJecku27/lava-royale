// Lava Royale — shared game simulation (runs in the browser for solo, on the server for online).
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.LavaSim = m;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const PH = 0.9, PW = 0.4;                 // player half height / half width
  const GRAV = 28, JUMP = 10.6, SPEED = 7.2, STEP = 0.55;
  const TOOLS = {
    drill:   { uses: 5, cd: 0.35, name: 'Drill',   tip: 'Destroys the block you aim at' },
    bomb:    { uses: 3, cd: 0.9,  name: 'Bomb',    tip: 'Throw to blast floors and players' },
    hammer:  { uses: 6, cd: 0.55, name: 'Hammer',  tip: 'Huge melee knockback' },
    blaster: { uses: 6, cd: 0.7,  name: 'Blaster', tip: 'Long-range shockwave push' },
    builder: { uses: 6, cd: 0.3,  name: 'Builder', tip: 'Places a block (mid-air = under you)' },
  };
  const ITEMS = ['drill', 'bomb', 'hammer', 'blaster', 'builder', 'boots'];
  const TOOL_IDX = [null, 'drill', 'bomb', 'hammer', 'blaster', 'builder'];
  const MAPS = ['Spiral Spire', 'Sky Islands', 'Scaffold City', 'Cube Cloud'];
  const COLORS = ['#ff5a5f', '#3aa0ff', '#ffd23f', '#5fd38d', '#c77dff', '#ff8fab', '#4cc9f0', '#f4a261', '#b5e48c', '#f1f1f1', '#9d4edd', '#06d6a0'];
  const BOT_NAMES = ['Ember', 'Cinder', 'Pyro Pete', 'Ashley', 'Blaze', 'Scorch', 'Flint', 'Smokey', 'Sizzle', 'Torchy', 'Coal', 'Magma Max', 'Sparky', 'Fumo'];

  function rng(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  const R3 = v => Math.round(v * 1000) / 1000;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

  // ---------- maps ----------
  function genMap(idx, seed) {
    const r = rng(seed);
    const B = []; let id = 1;
    const add = (x, y, z, hx, hy, hz, t) => { const b = { id: id++, x: R3(x), y: R3(y), z: R3(z), hx: R3(hx), hy: R3(hy), hz: R3(hz), t: t || 'stone' }; B.push(b); return b; };
    const pick = () => { const v = r(); return v < 0.1 ? 'ice' : v < 0.18 ? 'crumble' : v < 0.23 ? 'bounce' : v < 0.55 ? 'wood' : 'stone'; };
    for (let gx = -6; gx <= 6; gx++) for (let gz = -6; gz <= 6; gz++) {
      const x = gx * 3, z = gz * 3;
      if (x * x + z * z <= 19 * 19) add(x, 0, z, 1.5, 0.5, 1.5, 'ground');
    }
    let top = 54;
    if (idx === 0) {               // Spiral Spire
      const H = 54; let maxTop = 0;
      for (let arm = 0; arm < 3; arm++) {
        let a = arm * 2.0944;
        for (let i = 0; ; i++) {
          const y = 1.25 + i * 1.15; if (y > H) break;
          a += 0.4;
          const v = r();
          const t = i % 13 === 12 ? 'bounce' : v < 0.07 ? 'crumble' : v < 0.15 ? 'ice' : v < 0.55 ? 'wood' : 'stone';
          add(Math.cos(a) * 6.3, y, Math.sin(a) * 6.3, 1.25, 0.3, 1.25, t);
          maxTop = Math.max(maxTop, y + 0.3);
        }
      }
      const crownTop = maxTop + 1.4;
      for (let y = 0; y + 4 <= crownTop - 2.2; y += 4) add(0, y + 2, 0, 2.4, 2, 2.4, 'stone');
      add(0, crownTop - 0.3, 0, 3.6, 0.3, 3.6, 'stone');
      for (let k = 0; k < 40; k++) {
        const a = r() * 6.283, R = 9.5 + r() * 7.5, s = 0.9 + r() * 0.7;
        add(Math.cos(a) * R, 2 + r() * (H - 2), Math.sin(a) * R, s, 0.3, s, pick());
      }
      top = crownTop;
    } else if (idx === 1) {        // Sky Islands
      const clear = (x, y, z, s) => B.every(b => b.t === 'ground' || Math.max(Math.abs(x - b.x) - s - b.hx, Math.abs(z - b.z) - s - b.hz) > 0.4 || Math.abs(y - b.y) > 2.8);
      for (let c = 0; c < 6; c++) {
        const a0 = c * 1.047 + r(), R0 = 9 + r() * 6;
        let x = Math.cos(a0) * R0, z = Math.sin(a0) * R0, y = 1.2, s = 1.1 + r() * 1.1;
        while (y < 54) {
          add(x, y, z, s, 0.4, s, pick());
          let placed = false;
          for (let tries = 0; tries < 12 && !placed; tries++) {
            const s2 = 1.0 + r() * 1.1, ang = r() * 6.283, d = s + s2 + 0.5 + r() * 1.3, dy = 0.9 + r() * 0.7;
            let nx = x + Math.cos(ang) * d, nz = z + Math.sin(ang) * d;
            const rr = Math.hypot(nx, nz); if (rr > 17) continue;
            if (!clear(nx, y + dy, nz, s2)) continue;
            x = nx; z = nz; y += dy; s = s2; placed = true;
          }
          if (!placed) break;
        }
      }
      top = 55;
    } else if (idx === 2) {        // Scaffold City
      const pos = [-12, -4, 4, 12]; const H = {};
      const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1]];
      for (const gx of pos) for (const gz of pos) {
        if (r() < 0.12) continue;
        const h = 22 + r() * 34; H[gx + ',' + gz] = h;
        add(gx, h / 2 + 0.5, gz, 0.5, h / 2, 0.5, 'stone');
        let side = Math.floor(r() * 4);
        for (let y = 1.2; y < h; y += 1.45) {
          const d = dirs[side % 4]; side++;
          add(gx + d[0] * 1.7, y, gz + d[1] * 1.7, 1.0, 0.25, 1.0, pick());
        }
        add(gx, h + 1.0, gz, 1.9, 0.25, 1.9, 'stone');
      }
      for (const gx of pos) for (const gz of pos) {
        const h = H[gx + ',' + gz]; if (!h) continue;
        const hr = H[(gx + 8) + ',' + gz], hd = H[gx + ',' + (gz + 8)];
        for (let y = 7.3; y < Math.min(h, hr || 0) - 2; y += 7 + r() * 3) add(gx + 4, y, gz, 2.6, 0.2, 0.6, 'wood');
        for (let y = 9.6; y < Math.min(h, hd || 0) - 2; y += 7 + r() * 3) add(gx, y, gz + 4, 0.6, 0.2, 2.6, 'wood');
      }
      top = 57;
    } else {                       // Cube Cloud
      const occ = new Set(); const key = (i, j, L) => i + ',' + j + ',' + L; const N = 4, LMAX = 35;
      const ok = (i, j, L) => { for (let d = -3; d <= 3; d++) if (d && occ.has(key(i, j, L + d))) return false; return true; };
      for (let w = 0; w < 7; w++) {
        let i = Math.floor(r() * 9) - 4, j = Math.floor(r() * 9) - 4;
        for (let L = 1; L <= LMAX; L++) {
          const opts = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([a, b]) => Math.abs(i + a) <= N && Math.abs(j + b) <= N && ok(i + a, j + b, L));
          if (!opts.length) continue;
          const [a, b] = opts[Math.floor(r() * opts.length)]; i += a; j += b; occ.add(key(i, j, L));
        }
      }
      for (let L = 1; L <= LMAX; L++) for (let i = -N; i <= N; i++) for (let j = -N; j <= N; j++)
        if (!occ.has(key(i, j, L)) && ok(i, j, L) && r() < 0.15) occ.add(key(i, j, L));
      for (const k of occ) {
        const [i, j, L] = k.split(',').map(Number);
        add(i * 3.2, L * 1.5, j * 3.2, 1.0, 0.5, 1.0, pick());
      }
      top = LMAX * 1.5 + 0.5;
    }
    return { blocks: B, top, nextId: id };
  }

  // ---------- geometry helpers ----------
  const overlap = (p, b) => Math.abs(p.x - b.x) < PW + b.hx && Math.abs(p.z - b.z) < PW + b.hz && Math.abs(p.y - b.y) < PH + b.hy - 0.002;
  function rectDist(x, z, b) { const dx = Math.max(0, Math.abs(x - b.x) - b.hx), dz = Math.max(0, Math.abs(z - b.z) - b.hz); return Math.hypot(dx, dz); }
  function rectRect(a, b) { const dx = Math.max(0, Math.abs(a.x - b.x) - a.hx - b.hx), dz = Math.max(0, Math.abs(a.z - b.z) - a.hz - b.hz); return Math.hypot(dx, dz); }
  function rayBox(ox, oy, oz, dx, dy, dz, b, max) {
    let tmin = 0, tmax = max;
    const O = [ox, oy, oz], D = [dx, dy, dz], C = [b.x, b.y, b.z], H = [b.hx, b.hy, b.hz];
    for (let k = 0; k < 3; k++) {
      if (Math.abs(D[k]) < 1e-9) { if (O[k] < C[k] - H[k] || O[k] > C[k] + H[k]) return -1; continue; }
      let t1 = (C[k] - H[k] - O[k]) / D[k], t2 = (C[k] + H[k] - O[k]) / D[k];
      if (t1 > t2) { const s = t1; t1 = t2; t2 = s; }
      if (t1 > tmin) tmin = t1; if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return -1;
    }
    return tmin;
  }
  function raycast(blocks, ox, oy, oz, dx, dy, dz, max) {
    let best = null, bt = max;
    for (const b of blocks) { if (b.dead) continue; const t = rayBox(ox, oy, oz, dx, dy, dz, b, bt); if (t >= 0 && t < bt) { bt = t; best = b; } }
    return best ? { b: best, t: bt } : null;
  }

  // ---------- player movement (shared by server sim and client prediction) ----------
  function resolveAxis(p, blocks, axis, g) {
    for (const b of blocks) {
      if (b.dead || !overlap(p, b)) continue;
      const rise = b.y + b.hy - (p.y - PH);
      if (rise > 0 && (g ? rise <= STEP : rise <= 0.45 && p.vy < 6)) { p.y = b.y + b.hy + PH + 0.001; continue; }
      if (axis === 0) {
        const dir = p.vx > 0 ? -1 : p.vx < 0 ? 1 : (p.x < b.x ? -1 : 1);
        p.x = b.x + dir * (b.hx + PW + 1e-4); p.vx = 0;
      } else {
        const dir = p.vz > 0 ? -1 : p.vz < 0 ? 1 : (p.z < b.z ? -1 : 1);
        p.z = b.z + dir * (b.hz + PW + 1e-4); p.vz = 0;
      }
    }
  }
  function movePlayer(p, dt, blocks) {
    const i = p.input; let mx = +i.mx || 0, mz = +i.mz || 0;
    const l = Math.hypot(mx, mz); if (l > 1) { mx /= l; mz /= l; }
    const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
    const sp = SPEED * (p.boots > 0 ? 1.15 : 1);
    const wx = (-sy * mz + cy * mx) * sp, wz = (-cy * mz - sy * mx) * sp;
    const g = p.ground && !p.ground.dead ? p.ground : null;
    let k = g ? (g.t === 'ice' ? 3.5 : 14) : 8; if (p.kb > 0) k = g ? 2.5 : 0.4;
    const a = Math.min(1, k * dt); p.vx += (wx - p.vx) * a; p.vz += (wz - p.vz) * a;
    p.jumped = false;
    if (i.jump) {
      if (g) { p.vy = JUMP * (p.boots > 0 ? 1.3 : 1); p.dbl = p.boots > 0; p.jumped = true; }
      else if (!p.jumpHeld && p.dbl) { p.vy = JUMP * 1.05; p.dbl = false; p.jumped = true; }
    }
    p.jumpHeld = !!i.jump;
    p.vy -= GRAV * dt; if (p.vy < -45) p.vy = -45;
    p.x += p.vx * dt; resolveAxis(p, blocks, 0, g);
    p.z += p.vz * dt; resolveAxis(p, blocks, 2, g);
    p.y += p.vy * dt; p.ground = null; p.bounced = false;
    let land = null, landY = -1e9, ceil = 1e9, hitC = false;
    for (const b of blocks) {
      if (b.dead || !overlap(p, b)) continue;
      if (p.vy <= 0) { const ty = b.y + b.hy + PH; if (ty > landY) { landY = ty; land = b; } }
      else { const c = b.y - b.hy - PH - 1e-4; if (c < ceil) { ceil = c; hitC = true; } }
    }
    if (land) {
      p.y = landY;
      p.stand = land;
      if (land.t === 'bounce') { p.vy = 17; p.bounced = true; }
      else { p.vy = 0; p.ground = land; }
      if (p.boots > 0) p.dbl = true;
    }
    if (hitC) { p.y = ceil; p.vy = 0; }
  }

  // ---------- bots: navigation graph over standable block tops ----------
  function canHop(a, b) {
    const dh = (b.y + b.hy) - (a.y + a.hy); if (dh > 1.75 || dh < -9) return false;
    const gap = rectRect(a, b);
    if (dh > 1.25) return gap <= 2.1;
    if (dh > 0.3) return gap <= 2.5;
    if (dh >= -0.3) return gap <= 3.0;
    return gap <= 3.0 + Math.min(-dh, 4) * 0.4;
  }
  function lowCeil(b, c) { // c hangs over b low enough to block jumping
    const gap = (c.y - c.hy) - (b.y + b.hy);
    if (gap < -0.01 || gap >= 3.4) return 0;
    const ox = Math.min(b.x + b.hx, c.x + c.hx) - Math.max(b.x - b.hx, c.x - c.hx), oz = Math.min(b.z + b.hz, c.z + c.hz) - Math.max(b.z - b.hz, c.z - c.hz);
    return ox > 0 && oz > 0 ? ox * oz : 0;
  }
  function covered(b, c) { // c sits on b's top so a player can't stand there
    const top = b.y + b.hy, bot = c.y - c.hy;
    return bot >= top - 0.01 && bot < top + 1.8 && Math.abs(c.x - b.x) < c.hx && Math.abs(c.z - b.z) < c.hz && c.hx >= b.hx * 0.7 && c.hz >= b.hz * 0.7;
  }
  function navAdd(nav, b, blocks) {
    const e = []; nav.adj.set(b.id, e);
    for (const c of blocks) {
      if (c === b || c.dead) continue;
      if (covered(b, c)) b.cov = true;
      if (covered(c, b)) c.cov = true;
      if (canHop(b, c)) e.push(c);
      const ce = nav.adj.get(c.id); if (ce && canHop(c, b)) ce.push(b);
    }
  }
  function buildNav(sim) {
    const nav = { adj: new Map() };
    for (const b of sim.blocks) nav.adj.set(b.id, []);
    const bl = sim.blocks;
    for (let i = 0; i < bl.length; i++) for (let j = 0; j < bl.length; j++) {
      if (i === j) continue; const a = bl[i], b = bl[j];
      if (covered(a, b)) a.cov = true;
      a.lowA = (a.lowA || 0) + lowCeil(a, b);
    }
    for (const a of bl) a.low = a.lowA > 0.6 * 4 * a.hx * a.hz;
    for (const a of bl) for (const b of bl) {
      if (a !== b && canHop(a, b) && !(a.low && b.y + b.hy - a.y - a.hy > 0.3)) nav.adj.get(a.id).push(b);
    }
    sim.nav = nav;
  }
  // Breadth-first search from the bot's block; returns the next block toward the best (highest, nearest) reachable spot.
  function navPlan(sim, p, B, from) {
    const nav = sim.nav; if (!nav || !from) return null;
    const lava = sim.lava, now = sim.time;
    const par = new Map([[from.id, null]]), cost = new Map([[from.id, 0]]);
    let q = [from], best = from, bs = -1e9;
    const noise = (1 - B.skill) * 1.2;
    for (let depth = 0; depth < 40 && q.length; depth++) {
      const nq = [];
      for (const a of q) {
        const ca = cost.get(a.id);
        const s = (a.y + a.hy) - ca * 0.3 + Math.random() * noise;
        if (s > bs) { bs = s; best = a; }
        for (const b of nav.adj.get(a.id) || []) {
          if (b.dead || b.cov || par.has(b.id) || b.y + b.hy < lava + 0.8 || (B.ban[b.id] || 0) > now) continue;
          if (b.ct !== undefined) continue;
          par.set(b.id, a); cost.set(b.id, ca + 1 + (b.t === 'crumble' ? 2 : b.t === 'ice' ? 0.6 : b.t === 'bounce' ? 1.5 : 0));
          nq.push(b);
        }
      }
      q = nq;
    }
    if (best === from) return null;
    let n = best; while (par.get(n.id) !== from) n = par.get(n.id);
    return n;
  }
  function botDecide(sim, p, B) {
    const feet = p.y - PH, lava = sim.lava;
    B.chase = null; B.att = null; B.mode = '';
    if (sim.phase === 'play') {
      let best = null, bd = 1e9;
      for (const q of sim.players) { if (q === p || !q.alive) continue; const d = Math.hypot(q.x - p.x, (q.y - p.y) * 1.5, q.z - p.z); if (d < bd) { bd = d; best = q; } }
      const t = p.tool;
      const range = t === 'hammer' ? 2.7 : t === 'blaster' ? 10 : t === 'bomb' ? 12 : t === 'drill' ? 5.2 : t === 'builder' ? 0 : 2.1;
      if (best && bd < range && Math.random() < 0.25 + 0.6 * B.skill) {
        if (!(t === 'drill' && best.ground === p.ground)) B.att = best;
      }
      if (B.att && (!t || t === 'hammer') && Math.abs(best.y - p.y) < 1 && bd < 4 && Math.random() < 0.6) B.chase = best;
    }
    if (p.tool === 'builder' && feet - lava < 2.4) { B.mode = 'tower'; return; }
    const g = p.ground && !p.ground.dead ? p.ground : (p.stand && p.stand.t === 'bounce' && !p.stand.dead && p.y - PH < p.stand.y + 6 ? p.stand : null);
    if (!p.tool || Math.random() < 0.25) {
      let bi = null, bdi = 1e9;
      for (const it of sim.items) {
        const dy = it.y - 0.7 - feet; if (dy < -1.5 || dy > 1.6) continue;
        const d = Math.hypot(it.x - p.x, it.z - p.z); if (d < 7 && d < bdi) { bdi = d; bi = it; }
      }
      if (bi) { const blk = sim.blocks.find(b => b.id === bi.bid); if (blk && !blk.dead && (blk === g || (g && canHop(g, blk)))) { B.goal = blk; B.gp = { x: bi.x, z: bi.z }; return; } }
    }
    B.gp = null;
    if (!g) return false;                // mid-air: keep current plan, retry when landed
    const next = navPlan(sim, p, B, g);
    if (next) { if (next !== B.goal) { B.gt = 0; B.sc = 0; } B.goal = next; }
    else {
      B.goal = null;
      if (p.tool === 'builder') B.mode = 'tower';
      else if (g.t !== 'ground' || Math.random() < 0.5) B.gp = { x: g.x + (Math.random() - 0.5) * g.hx * 1.6, z: g.z + (Math.random() - 0.5) * g.hz * 1.6 };
    }
  }
  function botThink(sim, p, dt) {
    const B = p.brain || (p.brain = { t: 0, goal: null, gp: null, ban: {}, visit: {}, att: null, chase: null, skill: 0.4 + Math.random() * 0.6, st: 0, sc: 0, gt: 0, mode: '' });
    const inp = p.input; B.t -= dt;
    if (B.t <= 0) { B.t = 0.22 + Math.random() * 0.25 + (1 - B.skill) * 0.25; if (botDecide(sim, p, B) === false) B.t = 0; }
    const feet = p.y - PH;
    if (B.mode === 'tower') {
      inp.mx = 0; inp.mz = 0; inp.jump = !!p.ground; inp.pitch = -1.2; inp.yaw = p.yaw;
      inp.use = !p.ground && p.vy < 1.5 && p.tool === 'builder';
      if (p.tool !== 'builder') B.t = 0;
      return;
    }
    let tx = null, tz = null, tb = null;
    if (B.chase && B.chase.alive) { tx = B.chase.x; tz = B.chase.z; }
    else if (B.goal && !B.goal.dead) {
      tb = B.goal;
      if (B.gp) { tx = B.gp.x; tz = B.gp.z; }
      else {
        tx = tb.hx > 0.45 ? clamp(p.x, tb.x - tb.hx + 0.35, tb.x + tb.hx - 0.35) : tb.x;
        tz = tb.hz > 0.45 ? clamp(p.z, tb.z - tb.hz + 0.35, tb.z + tb.hz - 0.35) : tb.z;
      }
    } else if (B.gp) { tx = B.gp.x; tz = B.gp.z; }
    let wx = 0, wz = 0, dist = 0;
    if (tx !== null) { const dx = tx - p.x, dz = tz - p.z; dist = Math.hypot(dx, dz); if (dist > 0.1) { wx = dx / dist; wz = dz / dist; } }
    let yaw = (wx || wz) ? Math.atan2(-wx, -wz) : p.yaw, pitch = 0;
    inp.use = false;
    const A = B.att;
    if (A && A.alive && sim.phase === 'play') {
      let ax = A.x, ay = A.y, az = A.z;
      if (p.tool === 'drill' && A.ground && !A.ground.dead) { ax = A.ground.x; ay = A.ground.y; az = A.ground.z; }
      const dx = ax - p.x, dy = ay - (p.y + 0.6), dz = az - p.z, h = Math.hypot(dx, dz);
      yaw = Math.atan2(-dx, -dz); pitch = Math.atan2(dy, h);
      if (p.tool === 'bomb') pitch += Math.min(0.5, h * 0.03);
      const jit = (1 - B.skill) * 0.3; yaw += (Math.random() - 0.5) * jit; pitch += (Math.random() - 0.5) * jit;
      inp.use = true;
    }
    const sy = Math.sin(yaw), cy = Math.cos(yaw);
    let mz = -wx * sy - wz * cy, mx = wx * cy - wz * sy;
    if (dist < 0.6) { mz *= dist / 0.6; mx *= dist / 0.6; }
    inp.mx = mx; inp.mz = mz; inp.yaw = yaw; inp.pitch = pitch;
    let jump = false;
    const g = p.ground && !p.ground.dead ? p.ground : null;
    if (g) {
      if (tb && tb !== g) {
        const top = tb.y + tb.hy, ed = rectDist(p.x, p.z, tb);
        if (ed < 0.01 && tb.y - tb.hy > feet + 0.2) { B.ban[tb.id] = sim.time + 3; B.goal = null; B.t = 0; } // target is overhead
        else if (top - feet > 0.25 && ed < 1.3) jump = true;
        const ax = p.x + wx * 0.55, az = p.z + wz * 0.55;
        if ((Math.abs(ax - g.x) > g.hx || Math.abs(az - g.z) > g.hz) && ed > 0.05 && !(top - feet < -0.3 && ed < 0.5)) jump = true;
      }
      if (tb === g && dist < 0.3) B.t = Math.min(B.t, 0.05);
      const hs = Math.hypot(p.vx, p.vz);
      if ((wx || wz) && dist > 0.5 && hs < 0.8) {
        B.st += dt;
        if (B.st > 0.45) { jump = true; B.st = 0; B.sc++; }
      } else B.st = 0;
    } else if (p.dbl && p.vy < -2 && tb && tb.y + tb.hy > feet - 0.5) jump = !p.jumpHeld;
    B.gt += dt;
    if (tb && (B.sc > 4 || B.gt > 6)) { B.ban[tb.id] = sim.time + 7; B.goal = null; B.sc = 0; B.gt = 0; B.t = 0; }
    inp.jump = jump;
  }

  // ---------- simulation ----------
  class Sim {
    constructor(o) {
      o = o || {};
      this.players = []; this.blocks = []; this.items = []; this.proj = []; this.events = [];
      this.phase = 'wait'; this.timer = 0; this.lava = -2; this.mapIdx = 0; this.seed = 1;
      this.time = 0; this.roundTime = 0; this.nid = 1; this.bid = 1; this.itemT = 0;
      this.botTarget = o.bots == null ? 7 : o.bots; this.mapChoice = o.map == null ? -1 : o.map;
      this.winner = 0; this.top = 54; this.rounds = 0; this._dirty = false;
    }
    emit(e) { this.events.push(e); }
    addPlayer(name, bot) {
      const used = new Set(this.players.map(p => p.color));
      const color = COLORS.find(c => !used.has(c)) || COLORS[this.nid % COLORS.length];
      const p = { id: this.nid++, name: String(name || 'Player').slice(0, 16), color, bot: !!bot, x: 0, y: -100, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0,
        alive: false, inRound: false, ground: null, tool: null, uses: 0, cd: 0, boots: 0, dbl: false, jumpHeld: false, kb: 0, lastHit: 0, lastHitT: -99, hitN: 0,
        kills: 0, wins: 0, input: { mx: 0, mz: 0, yaw: 0, pitch: 0, jump: false, use: false }, brain: null };
      this.players.push(p);
      if (this.phase === 'countdown') this.spawn(p, this.players.length - 1);
      this.emit({ t: 'roster' });
      return p;
    }
    removePlayer(id) {
      const i = this.players.findIndex(p => p.id === id);
      if (i >= 0) { this.players.splice(i, 1); this.emit({ t: 'roster' }); }
    }
    spawn(p, i) {
      const n = Math.max(this.players.length, 6);
      for (let k = 0; k < 24; k++) {
        const a = (i + k * 0.37) / n * Math.PI * 2, R = 12.5 + (k % 3) * 1.5;
        p.x = Math.cos(a) * R; p.z = Math.sin(a) * R; p.y = 0.5 + PH + 0.01;
        if (!this.blocks.some(b => overlap(p, b))) break;
      }
      p.yaw = Math.atan2(p.x, p.z); p.input.yaw = p.yaw;
      Object.assign(p, { vx: 0, vy: 0, vz: 0, alive: true, inRound: true, tool: null, uses: 0, boots: 0, kb: 0, lastHit: 0, cd: 0, ground: null, brain: null, dbl: false });
    }
    startRound() {
      this.rounds++;
      this.mapIdx = this.mapChoice >= 0 ? this.mapChoice : this.rounds === 1 ? Math.floor(Math.random() * MAPS.length) : (this.mapIdx + 1) % MAPS.length;
      this.seed = (Math.random() * 1e9) | 0;
      const m = genMap(this.mapIdx, this.seed);
      this.blocks = m.blocks; this.bid = m.nextId; this.top = m.top;
      this.items = []; this.proj = []; this.lava = -3; this.phase = 'countdown'; this.timer = 4;
      this.roundTime = 0; this.winner = 0; this.itemT = 3;
      const humans = this.players.filter(p => !p.bot).length;
      const need = Math.max(0, this.botTarget - humans);
      let bots = this.players.filter(p => p.bot);
      while (bots.length > need) { const b = bots.pop(); this.players.splice(this.players.indexOf(b), 1); }
      while (bots.length < need) {
        const names = new Set(this.players.map(p => p.name));
        const nm = BOT_NAMES.find(n => !names.has(n)) || 'Bot ' + this.nid;
        bots.push(this.addPlayer(nm, true));
      }
      buildNav(this);
      this.players.forEach((p, i) => this.spawn(p, i));
      const cands = this.blocks.filter(b => b.t !== 'ground' && !b.cov && b.y + b.hy < 24 && b.hx >= 0.6);
      for (let k = 0; k < 10 && cands.length; k++) this.spawnItem(cands.splice(Math.floor(Math.random() * cands.length), 1)[0]);
      const gr = this.blocks.filter(b => b.t === 'ground');
      for (let k = 0; k < 4; k++) this.spawnItem(gr[Math.floor(Math.random() * gr.length)]);
      this.emit({ t: 'round', map: this.mapIdx, seed: this.seed });
      this.emit({ t: 'roster' });
    }
    spawnItem(b) {
      if (!b) {
        if (this.items.length >= 14) return;
        const c = this.blocks.filter(q => !q.dead && q.hx >= 0.6 && !q.cov && q.y + q.hy > this.lava + 3 && q.y + q.hy < this.lava + 20 && !this.items.some(i => i.bid === q.id));
        if (!c.length) return; b = c[Math.floor(Math.random() * c.length)];
      }
      const w = Math.random();
      const t = w < 0.2 ? 'drill' : w < 0.38 ? 'bomb' : w < 0.56 ? 'hammer' : w < 0.72 ? 'blaster' : w < 0.9 ? 'builder' : 'boots';
      this.items.push({ id: this.nid++, t, x: b.x, y: b.y + b.hy + 0.7, z: b.z, bid: b.id });
    }
    removeBlock(b) {
      if (!b || b.dead) return;
      b.dead = true; this._dirty = true;
      this.emit({ t: 'rm', id: b.id });
      for (const p of this.players) if (p.ground === b) p.ground = null;
    }
    knock(q, vx, vz, vy, by) {
      q.vx = vx; q.vz = vz; q.vy = vy; q.ground = null; q.kb = 0.5;
      if (by && by !== q) { q.lastHit = by.id; q.lastHitT = this.time; }
      q.hitN++;
      this.emit({ t: 'hit', id: q.id, x: R3(q.x), y: R3(q.y), z: R3(q.z) });
    }
    useTool(p) {
      const t = p.tool;
      const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw), cp = Math.cos(p.pitch);
      const d = { x: -sy * cp, y: Math.sin(p.pitch), z: -cy * cp }, f = { x: -sy, z: -cy };
      const ex = p.x, ey = p.y + 0.6, ez = p.z;
      let ok = true;
      const melee = (range, cosMin, force, up) => {
        for (const q of this.players) {
          if (q === p || !q.alive) continue;
          const dx = q.x - p.x, dz = q.z - p.z, dist = Math.hypot(dx, dz);
          if (dist < range && Math.abs(q.y - p.y) < 1.8 && (dx * f.x + dz * f.z) / Math.max(dist, 0.01) > cosMin)
            this.knock(q, dx / Math.max(dist, 0.01) * force, dz / Math.max(dist, 0.01) * force, up, p);
        }
      };
      if (!t) { melee(2.3, 0.35, 9, 5); p.cd = 0.45; }
      else {
        p.cd = TOOLS[t].cd;
        if (t === 'hammer') melee(3.0, 0.2, 17, 8);
        else if (t === 'blaster') {
          for (const q of this.players) {
            if (q === p || !q.alive) continue;
            const rx = q.x - ex, ry = q.y - ey, rz = q.z - ez, al = rx * d.x + ry * d.y + rz * d.z;
            if (al <= 0 || al > 13) continue;
            if (Math.hypot(rx - d.x * al, ry - d.y * al, rz - d.z * al) < 1.3) this.knock(q, d.x * 15, d.z * 15, 4 + Math.max(0, d.y) * 8, p);
          }
        } else if (t === 'drill') {
          const h = raycast(this.blocks, ex, ey, ez, d.x, d.y, d.z, 5.5);
          if (h) this.removeBlock(h.b); else { ok = false; p.cd = 0.15; }
        } else if (t === 'bomb') {
          this.proj.push({ id: this.nid++, x: ex + d.x * 0.8, y: ey + d.y * 0.8, z: ez + d.z * 0.8, vx: d.x * 15 + p.vx * 0.3, vy: d.y * 15 + 4, vz: d.z * 15 + p.vz * 0.3, fuse: 2.2, age: 0, owner: p.id });
        } else if (t === 'builder') {
          const feet = p.y - PH;
          const nb = p.ground ? { x: p.x + f.x * 2.3, y: feet + 0.9, z: p.z + f.z * 2.3 } : { x: p.x, y: feet - 0.26, z: p.z };
          Object.assign(nb, { x: R3(nb.x), y: R3(nb.y), z: R3(nb.z), hx: 1, hy: 0.25, hz: 1, t: 'placed' });
          if (nb.y < this.lava || this.players.some(q => q.alive && overlap(q, nb))) { ok = false; p.cd = 0.1; }
          else { nb.id = this.bid++; this.blocks.push(nb); if (this.nav) navAdd(this.nav, nb, this.blocks); this.emit({ t: 'add', b: Object.assign({}, nb) }); }
        }
        if (ok) { p.uses--; if (p.uses <= 0) { p.tool = null; p.uses = 0; } }
      }
      if (ok) this.emit({ t: 'use', id: p.id, tool: t || 'punch', x: R3(ex), y: R3(ey), z: R3(ez), dx: R3(d.x), dy: R3(d.y), dz: R3(d.z) });
    }
    explode(x, y, z, owner) {
      let n = 0;
      for (const b of this.blocks) {
        if (b.dead || n >= 10) continue;
        const dx = Math.max(0, Math.abs(x - b.x) - b.hx), dy = Math.max(0, Math.abs(y - b.y) - b.hy), dz = Math.max(0, Math.abs(z - b.z) - b.hz);
        if (Math.hypot(dx, dy, dz) < 2.3) { this.removeBlock(b); n++; }
      }
      const by = this.players.find(q => q.id === owner);
      for (const q of this.players) {
        if (!q.alive) continue;
        const dx = q.x - x, dz = q.z - z, d = Math.hypot(dx, q.y - y, dz);
        if (d > 4.5) continue;
        const s = 1 - d / 4.5, h = Math.hypot(dx, dz) || 1;
        this.knock(q, dx / h * (8 + 16 * s), dz / h * (8 + 16 * s), 6 + 8 * s, by);
      }
      this.emit({ t: 'boom', x: R3(x), y: R3(y), z: R3(z) });
    }
    kill(p) {
      p.alive = false; p.tool = null;
      const by = p.lastHit && this.time - p.lastHitT < 8 ? p.lastHit : 0;
      const k = by && this.players.find(q => q.id === by);
      if (k && k !== p) k.kills++;
      this.emit({ t: 'die', id: p.id, by: k ? k.id : 0, x: R3(p.x), y: R3(this.lava), z: R3(p.z) });
    }
    step(dt) {
      this.time += dt;
      if (this.phase === 'wait') { if (this.players.length || this.botTarget > 0) this.startRound(); return; }
      if (this.phase === 'countdown') { this.timer -= dt; if (this.timer <= 0) { this.phase = 'play'; this.emit({ t: 'go' }); } }
      else if (this.phase === 'play') {
        this.roundTime += dt;
        this.lava += (0.2 + this.roundTime * 0.0028) * dt;
        this.itemT -= dt; if (this.itemT <= 0) { this.itemT = 4.5; this.spawnItem(); }
      } else if (this.phase === 'end') {
        this.timer -= dt; if (this.timer <= 0) { this.startRound(); return; }
      }
      for (const p of this.players) if (p.alive && p.bot) botThink(this, p, dt);
      for (const p of this.players) {
        if (!p.alive) continue;
        const i = p.input;
        p.yaw = +i.yaw || 0; p.pitch = clamp(+i.pitch || 0, -1.5, 1.5);
        movePlayer(p, dt, this.blocks);
        if (p.bounced) this.emit({ t: 'bounce', id: p.id });
        if (p.boots > 0) p.boots -= dt; if (p.kb > 0) p.kb -= dt; p.cd -= dt;
        if (p.ground && p.ground.t === 'crumble' && p.ground.ct === undefined) { p.ground.ct = 0.8; this.emit({ t: 'crumble', id: p.ground.id }); }
        if (i.use && p.cd <= 0 && this.phase === 'play') this.useTool(p);
      }
      // players bump each other
      const A = this.players.filter(p => p.alive);
      for (let a = 0; a < A.length; a++) for (let b = a + 1; b < A.length; b++) {
        const p = A[a], q = A[b], dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz);
        if (d < 0.8 && d > 1e-4 && Math.abs(q.y - p.y) < 1.8) { const s = (0.8 - d) / 2 / d; p.x -= dx * s; p.z -= dz * s; q.x += dx * s; q.z += dz * s; }
      }
      // projectiles
      for (const pr of this.proj) {
        pr.age += dt; pr.fuse -= dt; pr.vy -= GRAV * 0.75 * dt;
        pr.x += pr.vx * dt; pr.y += pr.vy * dt; pr.z += pr.vz * dt;
        let hit = pr.fuse <= 0;
        if (!hit) for (const b of this.blocks) { if (!b.dead && Math.abs(pr.x - b.x) < b.hx + 0.2 && Math.abs(pr.y - b.y) < b.hy + 0.2 && Math.abs(pr.z - b.z) < b.hz + 0.2) { hit = true; break; } }
        if (!hit) for (const q of this.players) { if (q.alive && (q.id !== pr.owner || pr.age > 0.3) && Math.abs(pr.x - q.x) < 0.7 && Math.abs(pr.y - q.y) < 1.1 && Math.abs(pr.z - q.z) < 0.7) { hit = true; break; } }
        if (hit) { pr.dead = true; this.explode(pr.x, pr.y, pr.z, pr.owner); }
        else if (pr.y < this.lava) { pr.dead = true; this.emit({ t: 'fizz', x: R3(pr.x), y: R3(this.lava), z: R3(pr.z) }); }
      }
      this.proj = this.proj.filter(p => !p.dead);
      // crumbling blocks
      for (const b of this.blocks) if (b.ct !== undefined && !b.dead) { b.ct -= dt; if (b.ct <= 0) this.removeBlock(b); }
      // items
      for (const it of this.items) {
        const b = this.blocks.find(q => q.id === it.bid);
        if (!b || b.dead || it.y < this.lava) { it.dead = true; continue; }
        for (const p of this.players) {
          if (!p.alive || Math.abs(p.x - it.x) > 1.1 || Math.abs(p.z - it.z) > 1.1 || Math.abs(p.y - it.y) > 1.5) continue;
          if (it.t === 'boots') { p.boots = 12; p.dbl = true; } else { p.tool = it.t; p.uses = TOOLS[it.t].uses; }
          it.dead = true; this.emit({ t: 'pick', id: p.id, item: it.t }); break;
        }
      }
      this.items = this.items.filter(i => !i.dead);
      if (this._dirty) { this.blocks = this.blocks.filter(b => !b.dead); this._dirty = false; }
      for (const p of this.players) if (p.alive && (p.y - PH < this.lava || p.y < -60)) this.kill(p);
      if (this.phase === 'play') {
        const part = this.players.filter(p => p.inRound), alive = part.filter(p => p.alive);
        if ((part.length > 1 && alive.length <= 1) || alive.length === 0) {
          this.phase = 'end'; this.timer = 6;
          const w = alive[0] || null; if (w) w.wins++;
          this.winner = w ? w.id : 0;
          this.emit({ t: 'end', winner: this.winner }); this.emit({ t: 'roster' });
        }
      }
    }
    roster() { return this.players.map(p => ({ id: p.id, name: p.name, color: p.color, bot: p.bot, kills: p.kills, wins: p.wins })); }
    snapshot() {
      const r2 = v => Math.round(v * 100) / 100;
      return {
        phase: this.phase, timer: r2(this.timer), lava: r2(this.lava), map: this.mapIdx, top: this.top, winner: this.winner,
        p: this.players.map(p => [p.id, r2(p.x), r2(p.y), r2(p.z), r2(p.vx), r2(p.vy), r2(p.vz), r2(p.yaw), r2(p.pitch), p.alive ? 1 : 0,
          TOOL_IDX.indexOf(p.tool), p.uses, r2(Math.max(0, p.boots)), p.kb > 0 ? 1 : 0, p.hitN, p.ground ? 1 : 0, p.inRound ? 1 : 0]),
        i: this.items.map(i => [i.id, ITEMS.indexOf(i.t), r2(i.x), r2(i.y), r2(i.z)]),
        b: this.proj.map(b => [b.id, r2(b.x), r2(b.y), r2(b.z)]),
      };
    }
  }

  return { Sim, genMap, movePlayer, raycast, rayBox, overlap, TOOLS, ITEMS, TOOL_IDX, MAPS, COLORS, PH, PW };
});
