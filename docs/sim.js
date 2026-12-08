// Lava Royale — shared game simulation (runs in the browser for solo and room hosts, and on the optional Node server).
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.LavaSim = m;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const PH = 0.9, PW = 0.4;                 // player half height / half width
  const GRAV = 30, JUMP = 11, SPEED = 7.6, STEP = 0.55;
  const DASH_V = 18, DIVE_V = 14.5, DASH_T = 0.2, DASH_CD = 0.75, POUND_V = -28;
  const TOOLS = {
    drill:   { uses: 5, cd: 0.35, name: 'Drill',   tip: 'Deletes the block you aim at' },
    bomb:    { uses: 3, cd: 0.9,  name: 'Bomb',    tip: 'Throw it to blast floors and people' },
    hammer:  { uses: 6, cd: 0.55, name: 'Hammer',  tip: 'Huge knockback up close' },
    blaster: { uses: 6, cd: 0.7,  name: 'Blaster', tip: 'Long-range shockwave push' },
    builder: { uses: 6, cd: 0.3,  name: 'Builder', tip: 'Places a block (mid-air: under you)' },
    swap:    { uses: 2, cd: 1.0,  name: 'Swapper', tip: 'Trade places with whoever you aim at' },
    banana:  { uses: 3, cd: 0.6,  name: 'Banana',  tip: 'Drop a peel. Anyone who steps on it slips' },
    spring:  { uses: 3, cd: 0.5,  name: 'Spring',  tip: 'Places a bounce pad' },
    rocket:  { uses: 3, cd: 0.55, name: 'Rocket',  tip: 'Blasts you straight up. Works mid-air' },
  };
  const ITEMS = ['drill', 'bomb', 'hammer', 'blaster', 'builder', 'swap', 'banana', 'spring', 'boots', 'rocket'];
  const ITEM_W = [0.13, 0.12, 0.12, 0.10, 0.16, 0.06, 0.08, 0.07, 0.08, 0.08];
  const TOOL_IDX = [null, 'drill', 'bomb', 'hammer', 'blaster', 'builder', 'swap', 'banana', 'spring', 'rocket'];
  const MAPS = ['Spiral Spire', 'Sky Islands', 'Scaffold City', 'Cube Cloud', 'Pillar Peak', 'Sky Rings'];
  const MODS = {
    none:    { name: 'Classic',        tip: 'Climb. Survive. Shove.' },
    lowgrav: { name: 'Low Gravity',    tip: 'Floaty jumps, faster lava' },
    meteors: { name: 'Meteor Shower',  tip: 'Watch the sky!' },
    ice:     { name: 'Ice Age',        tip: 'Every floor is slippery' },
    frenzy:  { name: 'Tool Frenzy',    tip: 'Everyone starts armed, items everywhere' },
    turbo:   { name: 'Turbo',          tip: 'Everything is faster' },
  };
  const MOD_KEYS = Object.keys(MODS);
  const HATS = ['none', 'party', 'top', 'propeller', 'horns', 'chef', 'beanie', 'halo'];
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
      add(0, crownTop - 0.3, 0, 3.6, 0.3, 3.6, 'gold');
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
            const nx = x + Math.cos(ang) * d, nz = z + Math.sin(ang) * d;
            if (Math.hypot(nx, nz) > 17 || !clear(nx, y + dy, nz, s2)) continue;
            x = nx; z = nz; y += dy; s = s2; placed = true;
          }
          if (!placed) break;
        }
      }
      top = Math.max(...B.filter(b => b.t !== 'ground').map(b => b.y + b.hy));
    } else if (idx === 2) {        // Scaffold City
      top = 0; const pos = [-12, -4, 4, 12]; const H = {};
      const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1]];
      for (const gx of pos) for (const gz of pos) {
        if (r() < 0.12) continue;
        const h = 22 + r() * 34; H[gx + ',' + gz] = h;
        let side = Math.floor(r() * 4), ly = 1.2;
        for (let y = 1.2; y < h; y += 1.45) {
          const d = dirs[side % 4]; side++; ly = y;
          add(gx + d[0] * 1.7, y, gz + d[1] * 1.7, 1.0, 0.25, 1.0, pick());
        }
        const gy = ly + 1.45, ph = (gy - 0.25 - 0.5) / 2;      // the cap sits one step above the last landing
        add(gx, 0.5 + ph, gz, 0.5, ph, 0.5, 'stone');
        add(gx, gy, gz, 1.2, 0.25, 1.2, 'gold');
        top = Math.max(top, gy + 0.25);
      }
      for (const gx of pos) for (const gz of pos) {
        const h = H[gx + ',' + gz]; if (!h) continue;
        const hr = H[(gx + 8) + ',' + gz], hd = H[gx + ',' + (gz + 8)];
        for (let y = 7.3; y < Math.min(h, hr || 0) - 2; y += 7 + r() * 3) add(gx + 4, y, gz, 2.6, 0.2, 0.6, 'wood');
        for (let y = 9.6; y < Math.min(h, hd || 0) - 2; y += 7 + r() * 3) add(gx, y, gz + 4, 0.6, 0.2, 2.6, 'wood');
      }
    } else if (idx === 3) {        // Cube Cloud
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
    } else if (idx === 4) {        // Pillar Peak: columns spiral inward, each one a step higher
      let th = r() * 6.283, h = 1.3, k = 0, rad = 13.2;
      while (rad > 3.4 && h < 52) {
        add(Math.cos(th) * rad, h / 2, Math.sin(th) * rad, 1.2, h / 2, 1.2, k % 9 === 8 ? 'wood' : k % 13 === 12 ? 'ice' : 'stone');
        top = h; const dt = 2.85 / rad; th += dt; rad -= 3.9 * dt / 6.283; h += 1.0; k++;
      }
      add(0, top / 2 + 0.6, 0, 1.8, top / 2 + 0.6, 1.8, 'gold'); top += 1.2;
      const cols = B.filter(b => b.hy > 0.6 && b.t !== 'ground' && b.t !== 'gold');
      for (const [frac, dir] of [[0.27, -1], [0.52, 1], [0.76, -1]]) {     // side staircases joining the first lap
        const c = cols[Math.min(cols.length - 1, Math.round(frac * 6.283 * 13.2 / 2.85))]; if (!c) continue;
        const H = c.y + c.hy, ca = Math.atan2(c.z, c.x);
        for (let st = 1; st * 1.0 < H - 0.5; st++) {
          const a = ca + dir * (st + 0.4) * 2.3 / 16.9, h2 = H - st * 1.0, sx = Math.cos(a) * 16.9, sz = Math.sin(a) * 16.9;
          if (B.some(b => b.t !== 'ground' && Math.abs(b.x - sx) < b.hx + 1.05 && Math.abs(b.z - sz) < b.hz + 1.05)) break;
          add(sx, h2 / 2, sz, 0.95, h2 / 2, 0.95, st % 5 === 4 ? 'wood' : 'stone');
        }
      }
      for (let n = 0; n < 30; n++) {          // stepping stones around the outside
        const a = r() * 6.283, R = 15 + r() * 2.5, sz = 0.9 + r() * 0.5, x = Math.cos(a) * R, z = Math.sin(a) * R;
        if (B.some(b => b.t !== 'ground' && Math.abs(b.x - x) < b.hx + sz + 0.4 && Math.abs(b.z - z) < b.hz + sz + 0.4)) continue;
        add(x, 2 + r() * 30, z, sz, 0.3, sz, pick());
      }
      for (const g of B) if (g.t === 'ground' && Math.hypot(g.x, g.z) < 14) g.dead = true;
    } else {                       // Sky Rings: in on one half of the middle ring, out on the other half
      const radii = [14.5, 11, 7.5], seq = [0, 1, 2, 1];
      let k = 0, half = r() * 6.283;
      for (; ; k++) {
        const y = 1.2 + k * 1.4, si = k % 4;
        if (y > 50 && si === 2) break;
        if (si === 0) half += 0.2;
        const R = radii[seq[si]], n = Math.round(2 * Math.PI * R / 3.0), off = r() * 6.283;
        for (let j = 0; j < n; j++) {
          const a = off + j / n * 6.283;
          if (si === 1 || si === 3) { const sn = Math.sin(a - half); if (Math.abs(sn) < 0.22 || (sn > 0) !== (si === 1)) continue; }
          if (si === 0 || si === 2 || r() < 0.85 || j % 3 === 0) add(Math.cos(a) * R, y, Math.sin(a) * R, 1.15, 0.3, 1.15, pick());
        }
        top = y + 0.3;
      }
      for (let j = 0; j < 4; j++) add(Math.cos(j * 1.571 + 0.4) * 4.2, top + 1.1, Math.sin(j * 1.571 + 0.4) * 4.2, 1.0, 0.3, 1.0, 'stone');
      add(0, top + 2.2, 0, 2.4, 0.3, 2.4, 'gold');
      top += 2.5;
    }
    // moving lifts, placed where their path is clear
    for (let k = 0, tries = 0; k < 3 && tries < 80; tries++) {
      const a = r() * 6.283, R = 5 + r() * 13, x = Math.cos(a) * R, z = Math.sin(a) * R, amp = 9 + r() * 7, y0 = 1.3 + r() * Math.max(1, top - amp - 8);
      const ok = B.every(b => b.t === 'ground' || Math.abs(b.x - x) > b.hx + 1.6 || Math.abs(b.z - z) > b.hz + 1.6 || b.y + b.hy < y0 - 0.8 || b.y - b.hy > y0 + amp + 2.8);
      if (!ok) continue;
      const L = add(x, y0, z, 1.1, 0.3, 1.1, 'lift'); L.y0 = L.y; L.amp = R3(amp); L.per = R3(6 + r() * 3); L.ph = R3(r() * 6.283); k++;
    }
    return { blocks: B.filter(b => !b.dead), top, nextId: id };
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
  function envFor(m) { return { g: m === 'lowgrav' ? 0.62 : 1, sp: m === 'turbo' ? 1.25 : 1, ice: m === 'ice' }; }
  function blockData(b) { const o = { id: b.id, x: b.x, y: b.y, z: b.z, hx: b.hx, hy: b.hy, hz: b.hz, t: b.t }; if (b.amp) Object.assign(o, { y0: b.y0, amp: b.amp, per: b.per, ph: b.ph }); return o; }
  function liftY(b, t) { return b.y0 + b.amp * (0.5 - 0.5 * Math.cos(t / b.per * 6.2832 + b.ph)); }

  // ---------- player movement (shared by the simulation and client-side prediction) ----------
  const ENV0 = { g: 1, sp: 1, ice: false }, NEAR = [];
  // Uniform 2D grid over the blocks: each block sits in every cell its (padded) footprint touches, so a player
  // only needs to look at the one cell it stands in. Rebuilt whenever the block list changes.
  const GC = 4, GPAD = 1.6, GOFF = 64, GN = 32, EMPTY = [];
  function gridCell(blocks, x, z) {
    const key = blocks.length + ':' + (blocks.length ? blocks[blocks.length - 1].id : 0);
    let g = blocks._grid;
    if (!g || blocks._gk !== key) {
      g = new Array(GN * GN);
      for (const b of blocks) {
        if (b.dead) continue;
        const x0 = Math.max(0, Math.floor((b.x - b.hx - GPAD + GOFF) / GC)), x1 = Math.min(GN - 1, Math.floor((b.x + b.hx + GPAD + GOFF) / GC));
        const z0 = Math.max(0, Math.floor((b.z - b.hz - GPAD + GOFF) / GC)), z1 = Math.min(GN - 1, Math.floor((b.z + b.hz + GPAD + GOFF) / GC));
        for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) (g[i * GN + j] || (g[i * GN + j] = [])).push(b);
      }
      Object.defineProperty(blocks, '_grid', { value: g, writable: true, configurable: true });
      Object.defineProperty(blocks, '_gk', { value: key, writable: true, configurable: true });
    }
    const i = Math.floor((x + GOFF) / GC), j = Math.floor((z + GOFF) / GC);
    if (i < 0 || j < 0 || i >= GN || j >= GN) return EMPTY;
    return g[i * GN + j] || EMPTY;
  }
  function resolveAxis(p, blocks, axis, g) {
    for (const b of blocks) {
      if (b.dead || !overlap(p, b)) continue;
      const rise = b.y + b.hy - (p.y - PH);
      if (rise > 0 && (g ? rise <= STEP : rise <= 0.45 && p.vy < 6)) { p.y = b.y + b.hy + PH + 0.001; continue; }
      // ledge mantle: caught a ledge with your belly? pull yourself up instead of sliding down the wall
      if (rise > 0 && !g && !p.bot && rise <= 0.95 && p.vy < 4 && !p.pound && roomAt(p, b.y + b.hy + PH + 0.001, blocks, b)) {
        p.y = b.y + b.hy + PH + 0.001; p.vy = Math.max(p.vy, 0); p.ev |= 64; continue;
      }
      if (axis === 0) {
        const dir = p.vx > 0 ? -1 : p.vx < 0 ? 1 : (p.x < b.x ? -1 : 1);
        p.x = b.x + dir * (b.hx + PW + 1e-4); p.vx = 0;
      } else {
        const dir = p.vz > 0 ? -1 : p.vz < 0 ? 1 : (p.z < b.z ? -1 : 1);
        p.z = b.z + dir * (b.hz + PW + 1e-4); p.vz = 0;
      }
    }
  }
  function roomAt(p, y, blocks, skip) {
    for (const c of blocks) if (c !== skip && !c.dead && Math.abs(p.x - c.x) < PW + c.hx && Math.abs(p.z - c.z) < PW + c.hz && Math.abs(y - c.y) < PH + c.hy - 0.002) return false;
    return true;
  }
  // Moves one player one step. Handles run, coyote time, jump buffer, variable jump height, dash, dive, ground pound and slips.
  function movePlayer(p, dt, blocks, env) {
    env = env || ENV0;
    const i = p.input; let mx = +i.mx || 0, mz = +i.mz || 0;
    const l = Math.hypot(mx, mz); if (l > 1) { mx /= l; mz /= l; }
    const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
    const sp = SPEED * env.sp * (p.boots > 0 ? 1.12 : 1);
    const wx = (-sy * mz + cy * mx) * sp, wz = (-cy * mz - sy * mx) * sp;
    const g = p.ground && !p.ground.dead ? p.ground : null;
    p.ev = 0;                                   // bit flags: 1 jump, 2 dash, 4 dive, 8 pound start, 16 pound land, 32 land
    p.dashT = (p.dashT || 0) - dt; p.dashCd = (p.dashCd || 0) - dt; p.slipT = (p.slipT || 0) - dt; p.slideT = (p.slideT || 0) - dt;
    if (g) { p.coy = 0.13; p.airDash = false; } else p.coy = (p.coy || 0) - dt;
    // acceleration toward the wished velocity
    let k;
    if (p.slipT > 0) k = 0.6;
    else if (p.dashT > 0 || p.pound) k = 0;
    else if (g) k = (g.t === 'ice' || env.ice) ? 3.5 : p.slideT > 0 ? 3 : (l > 0.05 ? 16 : 22);
    else k = p.dive ? 1.4 : 9;
    if (p.kb > 0) k = Math.min(k, g ? 2.5 : 0.5);
    if (p.saveT > 0) { p.saveT -= dt; if (!g) k = 0; else p.saveT = 0; }
    const a = Math.min(1, k * dt); p.vx += (wx - p.vx) * a; p.vz += (wz - p.vz) * a;
    // dash on the ground, dive in the air
    const dashPress = i.dash && !p.dashHeld; p.dashHeld = !!i.dash;
    if (dashPress && p.dashCd <= 0 && p.slipT <= 0 && !p.pound) {
      let dx = wx, dz = wz, dl = Math.hypot(dx, dz);
      if (dl < 0.5) { dx = -sy; dz = -cy; dl = 1; }
      dx /= dl; dz /= dl;
      if (g || p.coy > 0) { p.vx = dx * DASH_V * env.sp; p.vz = dz * DASH_V * env.sp; p.dashT = DASH_T; p.dashCd = DASH_CD; p.ev |= 2; p.tackled = null; }
      else if (!p.airDash) { p.vx = dx * DIVE_V * env.sp; p.vz = dz * DIVE_V * env.sp; p.vy = Math.max(p.vy, 5); p.dive = true; p.airDash = true; p.dashT = DASH_T; p.dashCd = DASH_CD; p.ev |= 4; p.tackled = null; }
    }
    // ground pound
    const poundPress = i.pound && !p.poundHeld; p.poundHeld = !!i.pound;
    if (poundPress && !g && !p.pound && p.coy <= 0) { p.pound = true; p.poundHang = 0.12; p.vx *= 0.1; p.vz *= 0.1; p.vy = 0; p.dive = false; p.ev |= 8; }
    // jumping: buffered presses, coyote time, double jump with boots, short hops when released early
    const jumpPress = i.jump && !p.jumpHeld;
    if (jumpPress) p.jbuf = 0.16; else p.jbuf = (p.jbuf || 0) - dt;
    if ((i.jump || p.jbuf > 0) && (g || p.coy > 0) && !p.pound && p.slipT <= 0) {
      p.vy = JUMP * (p.boots > 0 ? 1.3 : 1); p.dbl = p.boots > 0; p.coy = 0; p.jbuf = 0; p.cut = false; p.ev |= 1; g && (p.ground = null);
    } else if (jumpPress && !g && p.dbl && !p.pound) { p.vy = JUMP * 1.05; p.dbl = false; p.cut = false; p.ev |= 1; }
    if (!i.jump && !p.bot && !p.cut && p.vy > 3 && !p.dive && p.kb <= 0) { p.vy *= 0.5; p.cut = true; }
    p.jumpHeld = !!i.jump;
    // gravity
    if (p.pound && p.poundHang > 0) { p.poundHang -= dt; p.vy = 0; if (p.poundHang <= 0) p.vy = POUND_V; }
    else p.vy -= GRAV * env.g * (p.vy < 0 && !p.dive ? 1.15 : 1) * dt;
    if (p.vy < -45) p.vy = -45;
    // collide axis by axis
    // broad phase: only blocks this step could touch (keeps old laptops fast on 700-block maps)
    const near = NEAR; near.length = 0;
    const rx = PW + Math.abs(p.vx * dt) + 0.6, ry = PH + Math.abs(p.vy * dt) + 1.2, rz = PW + Math.abs(p.vz * dt) + 0.6;
    const cell = gridCell(blocks, p.x, p.z);
    for (let k = 0, n = cell.length; k < n; k++) {
      const b = cell[k];
      if (!b.dead && Math.abs(p.x - b.x) < rx + b.hx && Math.abs(p.z - b.z) < rz + b.hz && Math.abs(p.y - b.y) < ry + b.hy) near.push(b);
    }
    blocks = near;
    p.x += p.vx * dt; resolveAxis(p, blocks, 0, g);
    p.z += p.vz * dt; resolveAxis(p, blocks, 2, g);
    const fall = p.vy;
    p.y += p.vy * dt; p.ground = null; p.bounced = false;
    let land = null, landY = -1e9, ceil = 1e9, hitC = false;
    for (const b of blocks) {
      if (b.dead || !overlap(p, b)) continue;
      if (p.vy <= 0) { const ty = b.y + b.hy + PH; if (ty > landY) { landY = ty; land = b; } }
      else {
        // corner correction: clipping the very edge of a block with your head slides you past it
        const ox = PW + b.hx - Math.abs(p.x - b.x), oz = PW + b.hz - Math.abs(p.z - b.z);
        if (!p.bot && Math.min(ox, oz) < 0.24) {
          const nx = ox < oz ? p.x + Math.sign(p.x - b.x || 1) * (ox + 0.002) : p.x, nz = ox < oz ? p.z : p.z + Math.sign(p.z - b.z || 1) * (oz + 0.002);
          const ox0 = p.x, oz0 = p.z; p.x = nx; p.z = nz;
          if (roomAt(p, p.y, blocks, null)) continue;
          p.x = ox0; p.z = oz0;
        }
        const c = b.y - b.hy - PH - 1e-4; if (c < ceil) { ceil = c; hitC = true; }
      }
    }
    if (land) {
      p.y = landY; p.stand = land;
      if (p.pound) { p.pound = false; p.ev |= 16; p.landBlock = land; }
      if (p.dive) { p.dive = false; p.slideT = 0.3; }
      if (fall < -8) p.ev |= 32;
      if (land.t === 'bounce') { p.vy = 17; p.bounced = true; p.airDash = false; }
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
  function lowCeil(b, c) {
    const gap = (c.y - c.hy) - (b.y + b.hy);
    if (gap < -0.01 || gap >= 3.4) return 0;
    const ox = Math.min(b.x + b.hx, c.x + c.hx) - Math.max(b.x - b.hx, c.x - c.hx), oz = Math.min(b.z + b.hz, c.z + c.hz) - Math.max(b.z - b.hz, c.z - c.hz);
    return ox > 0 && oz > 0 ? ox * oz : 0;
  }
  function covered(b, c) {
    const top = b.y + b.hy, bot = c.y - c.hy;
    return bot >= top - 0.01 && bot < top + 1.8 && Math.abs(c.x - b.x) < c.hx && Math.abs(c.z - b.z) < c.hz && c.hx >= b.hx * 0.7 && c.hz >= b.hz * 0.7;
  }
  function navAdd(nav, b, blocks) {
    const e = []; nav.adj.set(b.id, e);
    for (const c of blocks) {
      if (c === b || c.dead || c.amp) continue;
      if (covered(b, c)) b.cov = true;
      if (covered(c, b)) c.cov = true;
      if (canHop(b, c)) e.push(c);
      const ce = nav.adj.get(c.id); if (ce && canHop(c, b)) ce.push(b);
    }
  }
  function buildNav(sim) {
    const nav = { adj: new Map() };
    const bl = sim.blocks.filter(b => !b.amp);
    for (const b of bl) { nav.adj.set(b.id, []); b.cov = false; b.lowA = 0; b.low = false; }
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
  // can someone starting on the ground actually reach the summit? (bots' hop rules are a bit stricter than a human's)
  function climbable(blocks, top) {
    const fake = { blocks: blocks.map(b => Object.assign({}, b)) };
    buildNav(fake);
    const seen = new Set(), q = [];
    for (const b of fake.blocks) if (b.t === 'ground' && !b.cov) { seen.add(b.id); q.push(b); }
    let hi = -1e9;
    while (q.length) {
      const a = q.pop(); hi = Math.max(hi, a.y + a.hy);
      for (const b of fake.nav.adj.get(a.id) || []) if (!seen.has(b.id) && !b.cov) { seen.add(b.id); q.push(b); }
    }
    return { ok: hi >= top - 3, hi };
  }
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
          if (b.dead || b.cov || par.has(b.id) || b.y + b.hy < lava + 0.8 || (B.ban[b.id] || 0) > now || b.ct !== undefined) continue;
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
    B.chase = null; B.att = null; B.mode = ''; B.dash = false; B.pound = false;
    if (sim.phase === 'play' && sim.roundTime > 8) {
      let best = null, bd = 1e9;
      for (const q of sim.players) { if (q === p || !q.alive) continue; const d = Math.hypot(q.x - p.x, (q.y - p.y) * 1.5, q.z - p.z); if (d < bd) { bd = d; best = q; } }
      const t = p.tool;
      const range = { hammer: 2.7, blaster: 10, bomb: 12, drill: 5.2, builder: 0, spring: 0, banana: 5, swap: 0, rocket: 0 }[t] ?? 2.1;
      const aggro = (0.12 + 0.35 * B.skill) * Math.min(1, 0.5 + sim.roundTime / 60);
      if (best && bd < range && Math.random() < aggro && !(t === 'drill' && best.ground === p.ground)) B.att = best;
      if (t === 'swap') {     // steal the spot of whoever is highest above us
        let hi = null; for (const q of sim.players) if (q !== p && q.alive && q.y > p.y + 3 && Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) < 25 && (!hi || q.y > hi.y)) hi = q;
        if (hi && Math.random() < aggro) B.att = hi;
      }
      if (best && (!t || t === 'hammer') && Math.abs(best.y - p.y) < 1 && bd < 5 && Math.random() < 0.3) {
        B.chase = best;
        if (bd > 1.6 && bd < 4.5 && Math.random() < 0.12 * B.skill) B.dash = true;
      }
      if (best && !p.ground && best.y < p.y - 1.5 && Math.hypot(best.x - p.x, best.z - p.z) < 1.4 && Math.random() < 0.5) B.pound = true;
    }
    if ((p.tool === 'builder' || p.tool === 'rocket') && feet - lava < 2.4) { B.mode = 'tower'; return; }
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
    if (!g) return false;
    const next = navPlan(sim, p, B, g);
    if (next) { if (next !== B.goal) { B.gt = 0; B.sc = 0; } B.goal = next; }
    else {
      B.goal = null;
      if (p.tool === 'builder' || p.tool === 'spring' || p.tool === 'rocket') B.mode = 'tower';
      else if (g.t !== 'ground' || Math.random() < 0.5) B.gp = { x: g.x + (Math.random() - 0.5) * g.hx * 1.6, z: g.z + (Math.random() - 0.5) * g.hz * 1.6 };
    }
  }
  function botGhost(sim, p, dt) {
    const B = p.brain || (p.brain = { t: 0, tgt: null }); const inp = p.input;
    B.t -= dt;
    if (B.t <= 0 || !B.tgt || !B.tgt.alive) {
      B.t = 1 + Math.random();
      const alive = sim.players.filter(q => q.alive); B.tgt = alive[Math.floor(Math.random() * alive.length)] || null;
    }
    inp.mx = inp.mz = 0; inp.jump = inp.pound = inp.use = false;
    if (!B.tgt) return;
    const dx = B.tgt.x - p.x, dz = B.tgt.z - p.z, d = Math.hypot(dx, dz), dy = B.tgt.y + 1.5 - p.y;
    inp.yaw = Math.atan2(-dx, -dz); if (d > 1) inp.mz = 1;
    inp.jump = dy > 0.5; inp.pound = dy < -0.5;
    inp.use = d < 2.2 && Math.abs(dy) < 2 && Math.random() < 0.01;
  }
  function botThink(sim, p, dt) {
    const B = p.brain || (p.brain = { t: 0, goal: null, gp: null, ban: {}, visit: {}, att: null, chase: null, skill: 0.4 + Math.random() * 0.6, st: 0, sc: 0, gt: 0, mode: '' });
    const inp = p.input; B.t -= dt;
    inp.dash = false; inp.pound = false;
    if (B.t <= 0) { B.t = 0.22 + Math.random() * 0.25 + (1 - B.skill) * 0.25; if (botDecide(sim, p, B) === false) B.t = 0; }
    const feet = p.y - PH;
    if (B.mode === 'tower') {
      inp.mx = 0; inp.mz = 0; inp.jump = !!p.ground; inp.pitch = -1.2; inp.yaw = p.yaw;
      inp.use = !p.ground && (p.tool === 'rocket' ? p.vy < 3 : p.vy < 1.5 && (p.tool === 'builder' || p.tool === 'spring'));
      if (p.tool !== 'builder' && p.tool !== 'spring' && p.tool !== 'rocket') B.t = 0;
      return;
    }
    if (B.pound) { inp.pound = true; B.pound = false; }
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
      if (p.tool === 'banana') pitch = -0.6;
      const jit = (1 - B.skill) * 0.3; yaw += (Math.random() - 0.5) * jit; pitch += (Math.random() - 0.5) * jit;
      inp.use = true;
    }
    const sy = Math.sin(yaw), cy = Math.cos(yaw);
    let mz = -wx * sy - wz * cy, mx = wx * cy - wz * sy;
    if (dist < 0.6) { mz *= dist / 0.6; mx *= dist / 0.6; }
    inp.mx = mx; inp.mz = mz; inp.yaw = yaw; inp.pitch = pitch;
    if (B.dash) { inp.dash = true; B.dash = false; }
    let jump = false;
    const g = p.ground && !p.ground.dead ? p.ground : null;
    if (g) {
      if (tb && tb !== g) {
        const top = tb.y + tb.hy, ed = rectDist(p.x, p.z, tb);
        if (ed < 0.01 && tb.y - tb.hy > feet + 0.2) { B.ban[tb.id] = sim.time + 3; B.goal = null; B.t = 0; }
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
      this.players = []; this.blocks = []; this.bmap = new Map(); this.items = []; this.proj = []; this.traps = []; this.events = [];
      this.phase = 'wait'; this.timer = 0; this.lava = -2; this.mapIdx = 0; this.seed = 1; this.mod = 'none';
      this.time = 0; this.roundTime = 0; this.liftT = 0; this.nid = 1; this.bid = 1; this.itemT = 0; this.meteorT = 0; this.surgeT = 30; this.surge = 0;
      this.botTarget = o.bots == null ? 7 : o.bots; this.mapChoice = o.map == null ? -1 : o.map; this.modChoice = o.mods === false ? 'none' : 'auto';
      this.winner = 0; this.lastWinner = 0; this.top = 54; this.rounds = 0; this._dirty = false; this.mapBag = [];
    }
    emit(e) { this.events.push(e); }
    env() { return envFor(this.mod); }
    addPlayer(name, bot, look) {
      look = look || {};
      const used = new Set(this.players.map(p => p.color));
      const color = look.color && COLORS.includes(look.color) && !used.has(look.color) ? look.color : COLORS.find(c => !used.has(c)) || COLORS[this.nid % COLORS.length];
      const hat = HATS.includes(look.hat) ? look.hat : bot ? HATS[1 + Math.floor(Math.random() * (HATS.length - 2))] : 'none';
      const p = { id: this.nid++, name: String(name || 'Player').slice(0, 16), color, hat, bot: !!bot, x: 0, y: -100, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0,
        alive: false, ghost: false, inRound: false, ground: null, tool: null, uses: 0, cd: 0, boots: 0, dbl: false, jumpHeld: false, kb: 0, lastHit: 0, lastHitT: -99, hitN: 0,
        kills: 0, wins: 0, place: 0, rs: { ko: 0, tk: 0, bh: 0 }, emoteCd: 0, booCd: 0,
        input: { mx: 0, mz: 0, yaw: 0, pitch: 0, jump: false, use: false, dash: false, pound: false, emote: 0 }, brain: null };
      this.players.push(p);
      if (this.phase === 'countdown') this.spawn(p, this.players.length - 1);
      else if (this.phase === 'play') { p.ghost = true; p.x = 0; p.z = 14; p.y = this.lava + 8; p.booCd = 3; }   // late joiners haunt the round until the next one
      this.emit({ t: 'roster' });
      return p;
    }
    removePlayer(id) {
      const i = this.players.findIndex(p => p.id === id);
      if (i >= 0) { this.players.splice(i, 1); this.emit({ t: 'roster' }); }
    }
    spawn(p, i) {
      const tiles = this.blocks.filter(b => b.t === 'ground' && !b.cov && Math.hypot(b.x, b.z) > 8).sort((a, b) => Math.atan2(a.z, a.x) - Math.atan2(b.z, b.x));
      const n = Math.max(this.players.length, 1);
      for (let k = 0; k < 30; k++) {
        const t = tiles.length ? tiles[(Math.floor(i * tiles.length / n) + k * 7) % tiles.length] : { x: 12, z: 0 };
        p.x = t.x + (Math.random() - 0.5) * 0.6; p.z = t.z + (Math.random() - 0.5) * 0.6; p.y = 0.5 + PH + 0.01;
        if (!this.blocks.some(b => overlap(p, b)) && !this.players.some(q => q !== p && q.alive && Math.hypot(q.x - p.x, q.z - p.z) < 1)) break;
      }
      p.yaw = Math.atan2(p.x, p.z); p.input.yaw = p.yaw;
      Object.assign(p, { vx: 0, vy: 0, vz: 0, alive: true, ghost: false, inRound: true, tool: null, uses: 0, boots: 0, kb: 0, lastHit: 0, cd: 0, ground: null, brain: null,
        dbl: false, place: 0, dashT: 0, dashCd: 0, dive: false, pound: false, slipT: 0, rs: { ko: 0, tk: 0, bh: 0 }, bestY: p.y, bestT: 0, dropCd: 0, streak: 0, streakT: -99, saves: 1 });
      if (this.mod === 'frenzy') { const t = TOOL_IDX[1 + Math.floor(Math.random() * (TOOL_IDX.length - 1))]; p.tool = t; p.uses = TOOLS[t].uses; }
    }
    startRound() {
      this.rounds++;
      if (this.mapChoice >= 0) this.mapIdx = this.mapChoice;
      else {
        if (!this.mapBag.length) { this.mapBag = MAPS.map((_, i) => i).filter(i => i !== this.mapIdx || this.rounds === 1); for (let i = this.mapBag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [this.mapBag[i], this.mapBag[j]] = [this.mapBag[j], this.mapBag[i]]; } }
        this.mapIdx = this.mapBag.pop();
      }
      this.mod = this.modChoice === 'none' || this.rounds === 1 || Math.random() < 0.5 ? 'none' : MOD_KEYS[1 + Math.floor(Math.random() * (MOD_KEYS.length - 1))];
      let m;
      for (let k = 0; k < 12; k++) {     // never hand out a map nobody can climb
        this.seed = (Math.random() * 1e9) | 0;
        m = genMap(this.mapIdx, this.seed);
        if (climbable(m.blocks, m.top).ok) break;
      }
      this.blocks = m.blocks; this.bid = m.nextId; this.top = m.top; this.bmap = new Map(m.blocks.map(b => [b.id, b]));
      this.items = []; this.proj = []; this.traps = []; this.lava = -4; this.phase = 'countdown'; this.timer = 4.5;
      this.roundTime = 0; this.liftT = 0; this.winner = 0; this.itemT = 3; this.meteorT = 6; this.surgeT = 28 + Math.random() * 10; this.surge = 0;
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
      const cands = this.blocks.filter(b => b.t !== 'ground' && !b.cov && !b.amp && b.y + b.hy < 24 && b.hx >= 0.6);
      const nItems = this.mod === 'frenzy' ? 20 : 10;
      for (let k = 0; k < nItems && cands.length; k++) this.spawnItem(cands.splice(Math.floor(Math.random() * cands.length), 1)[0]);
      const gr = this.blocks.filter(b => b.t === 'ground' && !b.cov);
      for (let k = 0; k < 4 && gr.length; k++) this.spawnItem(gr[Math.floor(Math.random() * gr.length)]);
      this.emit({ t: 'round', map: this.mapIdx, seed: this.seed, mod: this.mod });
      this.emit({ t: 'roster' });
    }
    spawnItem(b) {
      const max = this.mod === 'frenzy' ? 26 : 14;
      if (!b) {
        if (this.items.length >= max) return;
        const c = this.blocks.filter(q => !q.dead && !q.amp && q.hx >= 0.6 && !q.cov && q.y + q.hy > this.lava + 3 && q.y + q.hy < this.lava + 20 && !this.items.some(i => i.bid === q.id));
        if (!c.length) return; b = c[Math.floor(Math.random() * c.length)];
      }
      let w = Math.random(), t = ITEMS[0];
      for (let k = 0; k < ITEMS.length; k++) { w -= ITEM_W[k]; if (w <= 0) { t = ITEMS[k]; break; } }
      // low on the map with the lava close: lean toward tools that help you go up
      if (b.y + b.hy < this.lava + 6 && Math.random() < 0.35) t = Math.random() < 0.6 ? 'builder' : 'rocket';
      this.items.push({ id: this.nid++, t, x: b.x, y: b.y + b.hy + 0.7, z: b.z, bid: b.id });
    }
    // parachute a climbing tool down to someone who is stuck
    airdrop(p) {
      const g = p.ground && !p.ground.dead ? p.ground : null; if (!g) return false;
      const t = Math.random() < 0.65 ? 'builder' : 'rocket';
      const x = clamp(p.x, g.x - g.hx + 0.3, g.x + g.hx - 0.3), z = clamp(p.z, g.z - g.hz + 0.3, g.z + g.hz - 0.3);
      const it = { id: this.nid++, t, x: R3(x), y: R3(g.y + g.hy + 0.7 + 16), z: R3(z), ty: g.y + g.hy + 0.7, bid: g.id, fall: true, own: p.id, ownT: this.time + 6, u: t === 'builder' ? 9 : 4 };
      this.items.push(it);
      p.dropCd = p.bot ? 24 : 15; p.bestT = this.roundTime; p.drops = (p.drops || 0) + 1;
      this.emit({ t: 'drop', id: p.id, item: t, x: it.x, y: R3(it.ty), z: it.z });
      return true;
    }
    removeBlock(b) {
      if (!b || b.dead) return;
      b.dead = true; this._dirty = true;
      this.emit({ t: 'rm', id: b.id });
      for (const p of this.players) if (p.ground === b) p.ground = null;
      for (const tr of this.traps) if (tr.bid === b.id) tr.dead = true;
    }
    addBlock(nb) {
      nb.id = this.bid++; this.blocks.push(nb); this.bmap.set(nb.id, nb);
      if (this.nav) navAdd(this.nav, nb, this.blocks);
      this.emit({ t: 'add', b: Object.assign({}, nb) });
    }
    knock(q, vx, vz, vy, by, kind) {
      const juggle = this.time - (q.knockT || -9) < 0.7 ? 0.65 : 1; q.knockT = this.time;    // no getting juggled into the lava by back-to-back hits
      q.vx = vx * juggle; q.vz = vz * juggle; q.vy = vy; q.ground = null; q.kb = 0.5; q.dive = false; q.pound = false; q.dashT = 0;
      if (by && by !== q) { q.lastHit = by.id; q.lastHitT = this.time; }
      q.hitN++;
      this.emit({ t: 'hit', id: q.id, by: by ? by.id : 0, k: kind || '', x: R3(q.x), y: R3(q.y), z: R3(q.z) });
    }
    useTool(p) {
      const t = p.tool;
      const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw), cp = Math.cos(p.pitch);
      const d = { x: -sy * cp, y: Math.sin(p.pitch), z: -cy * cp }, f = { x: -sy, z: -cy };
      const ex = p.x, ey = p.y + 0.6, ez = p.z;
      let ok = true;
      const melee = (range, cosMin, force, up, kind) => {
        for (const q of this.players) {
          if (q === p || !q.alive) continue;
          const dx = q.x - p.x, dz = q.z - p.z, dist = Math.hypot(dx, dz);
          if (dist < range && Math.abs(q.y - p.y) < 1.8 && (dx * f.x + dz * f.z) / Math.max(dist, 0.01) > cosMin)
            this.knock(q, dx / Math.max(dist, 0.01) * force, dz / Math.max(dist, 0.01) * force, up, p, kind);
        }
      };
      const ray = (range, width) => {     // first player along the aim line
        let best = null, bal = 1e9;
        for (const q of this.players) {
          if (q === p || !q.alive) continue;
          const rx = q.x - ex, ry = q.y - ey, rz = q.z - ez, al = rx * d.x + ry * d.y + rz * d.z;
          if (al <= 0 || al > range) continue;
          if (Math.hypot(rx - d.x * al, ry - d.y * al, rz - d.z * al) < width && al < bal) { bal = al; best = q; }
        }
        return best;
      };
      const place = (hx, hy, type) => {
        const feet = p.y - PH;
        const nb = p.ground ? { x: p.x + f.x * 2.3, y: feet + 0.65 + hy, z: p.z + f.z * 2.3 } : { x: p.x, y: feet - hy - 0.01, z: p.z };
        Object.assign(nb, { x: R3(nb.x), y: R3(nb.y), z: R3(nb.z), hx, hy, hz: hx, t: type });
        if (nb.y < this.lava || this.players.some(q => q.alive && overlap(q, nb))) return false;
        this.addBlock(nb); return true;
      };
      if (!t) { melee(2.3, 0.35, 7.5, 4.5, 'punch'); p.cd = 0.45; }
      else {
        p.cd = TOOLS[t].cd;
        if (t === 'hammer') melee(3.0, 0.2, 17, 8, 'hammer');
        else if (t === 'blaster') {
          for (const q of this.players) {
            if (q === p || !q.alive) continue;
            const rx = q.x - ex, ry = q.y - ey, rz = q.z - ez, al = rx * d.x + ry * d.y + rz * d.z;
            if (al <= 0 || al > 13) continue;
            if (Math.hypot(rx - d.x * al, ry - d.y * al, rz - d.z * al) < 1.3) this.knock(q, d.x * 12.5, d.z * 12.5, 4 + Math.max(0, d.y) * 7, p, 'blast');
          }
        } else if (t === 'drill') {
          const h = raycast(this.blocks, ex, ey, ez, d.x, d.y, d.z, 5.5);
          if (h) this.removeBlock(h.b); else { ok = false; p.cd = 0.15; }
        } else if (t === 'bomb') {
          this.proj.push({ id: this.nid++, k: 'bomb', x: ex + d.x * 0.8, y: ey + d.y * 0.8, z: ez + d.z * 0.8, vx: d.x * 15 + p.vx * 0.3, vy: d.y * 15 + 4, vz: d.z * 15 + p.vz * 0.3, fuse: 2.2, age: 0, owner: p.id });
        } else if (t === 'builder') { if (!place(1, 0.25, 'placed')) { ok = false; p.cd = 0.1; } }
        else if (t === 'spring') { if (!place(0.9, 0.2, 'bounce')) { ok = false; p.cd = 0.1; } }
        else if (t === 'rocket') {
          p.vy = Math.max(p.vy, 0) * 0.3 + 15.5; p.ground = null; p.cut = true; p.pound = false; p.dive = false; p.airDash = false; p.kb = 0; p.coy = 0;
          p.vx *= 0.6; p.vz *= 0.6;
        }
        else if (t === 'swap') {
          const q = ray(28, 1.6);
          if (!q) { ok = false; p.cd = 0.2; }
          else {
            const a = { x: p.x, y: p.y, z: p.z };
            Object.assign(p, { x: q.x, y: q.y, z: q.z, vx: 0, vy: 0, vz: 0, ground: null });
            Object.assign(q, { x: a.x, y: a.y, z: a.z, vx: 0, vy: 0, vz: 0, ground: null, kb: 0.3, lastHit: p.id, lastHitT: this.time });
            this.emit({ t: 'swap', a: p.id, b: q.id, ax: R3(p.x), ay: R3(p.y), az: R3(p.z), bx: R3(q.x), by: R3(q.y), bz: R3(q.z) });
          }
        } else if (t === 'banana') {
          const feet = p.y - PH, gx = p.x + f.x * 1.2, gz = p.z + f.z * 1.2;
          const h = raycast(this.blocks, gx, feet + 0.5, gz, 0, -1, 0, 6);
          if (!h) { ok = false; p.cd = 0.2; }
          else {
            const tr = { id: this.nid++, x: R3(gx), y: R3(h.b.y + h.b.hy), z: R3(gz), owner: p.id, bid: h.b.id, age: 0 };
            this.traps.push(tr); if (this.traps.length > 24) this.traps.shift();
          }
        }
        if (ok) { p.uses--; if (p.uses <= 0) { p.tool = null; p.uses = 0; } }
      }
      if (ok) this.emit({ t: 'use', id: p.id, tool: t || 'punch', x: R3(ex), y: R3(ey), z: R3(ez), dx: R3(d.x), dy: R3(d.y), dz: R3(d.z) });
    }
    explode(x, y, z, owner, radius) {
      radius = radius || 2.3;
      let n = 0;
      for (const b of this.blocks) {
        if (b.dead || n >= 10) continue;
        const dx = Math.max(0, Math.abs(x - b.x) - b.hx), dy = Math.max(0, Math.abs(y - b.y) - b.hy), dz = Math.max(0, Math.abs(z - b.z) - b.hz);
        if (Math.hypot(dx, dy, dz) < radius) { this.removeBlock(b); n++; }
      }
      const by = this.players.find(q => q.id === owner);
      for (const q of this.players) {
        if (!q.alive) continue;
        const dx = q.x - x, dz = q.z - z, d = Math.hypot(dx, q.y - y, dz);
        if (d > radius * 2) continue;
        const s = 1 - d / (radius * 2), h = Math.hypot(dx, dz) || 1;
        this.knock(q, dx / h * (8 + 16 * s), dz / h * (8 + 16 * s), 6 + 8 * s, by, 'boom');
      }
      this.emit({ t: 'boom', x: R3(x), y: R3(y), z: R3(z), r: radius });
    }
    kill(p) {
      p.alive = false; p.tool = null;
      const by = p.lastHit && this.time - p.lastHitT < 8 ? p.lastHit : 0;
      const k = by && this.players.find(q => q.id === by);
      let streak = 0;
      if (k && k !== p) { k.kills++; k.rs.ko++; k.streak = this.time - (k.streakT || -99) < 7 ? (k.streak || 0) + 1 : 1; k.streakT = this.time; streak = k.streak; }
      p.place = Math.max(2, this.players.filter(q => q.alive && q.inRound).length + 1);
      this.emit({ t: 'die', id: p.id, by: k ? k.id : 0, s: streak, x: R3(p.x), y: R3(this.lava), z: R3(p.z), last: this.phase === 'play' && this.players.filter(q => q.inRound).length > 1 && this.players.filter(q => q.alive && q.inRound).length <= 1 ? 1 : 0 });
      if (this.phase === 'play' || this.phase === 'countdown') {    // come back as a ghost
        p.ghost = true; p.y = this.lava + 5; p.vx = p.vy = p.vz = 0; p.booCd = 3; p.brain = null;
      }
      this.emit({ t: 'roster' });
    }
    updateGhost(p, dt) {
      const i = p.input, sy = Math.sin(+i.yaw || 0), cy = Math.cos(+i.yaw || 0);
      p.yaw = +i.yaw || 0; p.pitch = clamp(+i.pitch || 0, -1.5, 1.5);
      let mx = clamp(+i.mx || 0, -1, 1), mz = clamp(+i.mz || 0, -1, 1);
      const wx = (-sy * mz + cy * mx) * 9, wz = (-cy * mz - sy * mx) * 9, wy = ((i.jump ? 1 : 0) - (i.pound ? 1 : 0)) * 6;
      const a = Math.min(1, 6 * dt);
      p.vx += (wx - p.vx) * a; p.vz += (wz - p.vz) * a; p.vy += (wy - p.vy) * a;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const r = Math.hypot(p.x, p.z); if (r > 32) { p.x *= 32 / r; p.z *= 32 / r; }
      p.y = clamp(p.y, this.lava + 1.5, this.top + 15);
      p.booCd -= dt;
      if (i.use && p.booCd <= 0 && this.phase === 'play') {
        p.booCd = 6;
        for (const q of this.players) {
          if (!q.alive) continue;
          const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, q.y - p.y, dz);
          if (d < 3) { const h = Math.hypot(dx, dz) || 1; this.knock(q, dx / h * 6, dz / h * 6, 4, null, 'boo'); }
        }
        this.emit({ t: 'boo', id: p.id, x: R3(p.x), y: R3(p.y), z: R3(p.z) });
      }
    }
    step(dt) {
      this.time += dt;
      if (this.phase === 'wait') { if (this.players.length || this.botTarget > 0) this.startRound(); return; }
      const mod = this.mod, env = this.env();
      if (this.phase === 'countdown') { this.timer -= dt; if (this.timer <= 0) { this.phase = 'play'; this.emit({ t: 'go' }); } }
      else if (this.phase === 'play') {
        this.roundTime += dt;
        const base = (0.2 + this.roundTime * 0.0028) * (mod === 'lowgrav' ? 1.2 : mod === 'turbo' ? 1.35 : 1);
        this.surgeT -= dt;
        if (this.surgeT <= 0 && this.surge <= 0) { this.surge = 4; this.surgeT = 32 + Math.random() * 14; this.emit({ t: 'surge' }); }
        if (this.surge > 0) this.surge -= dt;
        this.lava += base * (this.surge > 0 ? 3.2 : 1) * dt;
        this.itemT -= dt; if (this.itemT <= 0) { this.itemT = mod === 'frenzy' ? 1.4 : 4.5; this.spawnItem(); }
        if (mod === 'meteors') {
          this.meteorT -= dt;
          if (this.meteorT <= 0) {
            this.meteorT = 1.6 + Math.random() * 1.4;
            const alive = this.players.filter(p => p.alive);
            const tg = alive[Math.floor(Math.random() * alive.length)];
            if (tg) {
              const x = tg.x + (Math.random() - 0.5) * 7, z = tg.z + (Math.random() - 0.5) * 7;
              const h = raycast(this.blocks, x, this.top + 20, z, 0, -1, 0, 200);
              const gy = h ? this.top + 20 - h.t : this.lava;
              this.proj.push({ id: this.nid++, k: 'meteor', x, y: gy + 42, z, vx: 0, vy: -30, vz: 0, fuse: 9, age: 0, owner: 0 });
              this.emit({ t: 'warn', x: R3(x), y: R3(gy), z: R3(z) });
            }
          }
        }
      } else if (this.phase === 'end') {
        this.timer -= dt; if (this.timer <= 0) { this.startRound(); return; }
      }
      // lifts
      this.liftT += dt;
      for (const b of this.blocks) {
        if (!b.amp || b.dead) continue;
        const ny = liftY(b, this.liftT), dy = ny - b.y; b.y = ny;
        for (const p of this.players) if (p.alive && p.ground === b) p.y += dy;
      }
      for (const p of this.players) {
        if (p.alive && p.bot) botThink(this, p, dt);
        else if (p.ghost && p.bot) botGhost(this, p, dt);
      }
      for (const p of this.players) {
        if (p.ghost) { this.updateGhost(p, dt); continue; }
        if (!p.alive) continue;
        const i = p.input;
        p.yaw = +i.yaw || 0; p.pitch = clamp(+i.pitch || 0, -1.5, 1.5);
        movePlayer(p, dt, this.blocks, env);
        if (p.ev & 1) this.emit({ t: 'jump', id: p.id });
        if (p.ev & 2) this.emit({ t: 'dash', id: p.id });
        if (p.ev & 4) this.emit({ t: 'dive', id: p.id });
        if (p.ev & 8) this.emit({ t: 'poundgo', id: p.id });
        if (p.ev & 32) this.emit({ t: 'land', id: p.id, x: R3(p.x), y: R3(p.y - PH), z: R3(p.z) });
        if (p.ev & 64) this.emit({ t: 'mantle', id: p.id });
        if (p.ev & 16) this.pounded(p);
        if (p.bounced) this.emit({ t: 'bounce', id: p.id });
        if (p.boots > 0) p.boots -= dt; if (p.kb > 0) p.kb -= dt; p.cd -= dt; p.emoteCd -= dt;
        if (p.ground && p.ground.t === 'crumble' && p.ground.ct === undefined) { p.ground.ct = 0.8; this.emit({ t: 'crumble', id: p.ground.id }); }
        if (i.use && p.cd <= 0 && this.phase === 'play') this.useTool(p);
        if (p.y - PH > p.rs.bh) p.rs.bh = p.y - PH;
        // rescue: no real height gained for a while (or the lava is right there) -> supply drop
        if (this.phase === 'play') {
          if (p.y > p.bestY + 1) { p.bestY = p.y; p.bestT = this.roundTime; }
          p.dropCd -= dt;
          const feet = p.y - PH, stuckFor = this.roundTime - p.bestT, near = feet - this.lava < 3.5;
          if (p.ground && p.dropCd <= 0 && feet < this.top - 3 && p.tool !== 'builder' && p.tool !== 'rocket' && !this.items.some(it => it.own === p.id)
            && (stuckFor > 9 || (near && stuckFor > 3.5)) && this.roundTime > 6) this.airdrop(p);
        }
      }
      for (const p of this.players) {   // emotes, for the living and ghosts alike
        const e = p.input.emote | 0;
        if (e > 0 && e <= 4 && (p.emoteCd || 0) <= 0 && (p.alive || p.ghost)) { p.emoteCd = 1.2; this.emit({ t: 'emote', id: p.id, e }); }
        if (!p.bot) p.input.emote = 0;
      }
      // tackles from dashes and dives
      const A = this.players.filter(p => p.alive);
      for (const p of A) {
        if (!(p.dashT > 0 || p.dive) || this.phase !== 'play') continue;
        for (const q of A) {
          if (q === p || (p.tackled && p.tackled.has(q.id))) continue;
          const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz);
          if (d > 1.05 || Math.abs(q.y - p.y) > 1.5) continue;
          const sp = Math.hypot(p.vx, p.vz) || 1, f = p.dive ? 13 : 11;
          (p.tackled || (p.tackled = new Set())).add(q.id);
          this.knock(q, p.vx / sp * f, p.vz / sp * f, p.dive ? 7 : 6, p, 'tackle');
          p.vx *= 0.25; p.vz *= 0.25; p.dashT = 0; p.rs.tk++;
          this.emit({ t: 'tackle', id: p.id, q: q.id, x: R3((p.x + q.x) / 2), y: R3(q.y), z: R3((p.z + q.z) / 2) });
        }
      }
      for (let a = 0; a < A.length; a++) for (let b = a + 1; b < A.length; b++) {
        const p = A[a], q = A[b], dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz);
        if (d < 0.8 && d > 1e-4 && Math.abs(q.y - p.y) < 1.8) { const s = (0.8 - d) / 2 / d; p.x -= dx * s; p.z -= dz * s; q.x += dx * s; q.z += dz * s; }
      }
      // traps (banana peels)
      for (const tr of this.traps) {
        if (tr.dead) continue; tr.age += dt;
        if (tr.y < this.lava) { tr.dead = true; continue; }
        for (const q of A) {
          if (!q.ground || (q.id === tr.owner && tr.age < 1.5) || Math.abs(q.x - tr.x) > 0.75 || Math.abs(q.z - tr.z) > 0.75 || Math.abs(q.y - PH - tr.y) > 0.4) continue;
          tr.dead = true;
          const sp = Math.hypot(q.vx, q.vz), fx = sp > 1 ? q.vx / sp : -Math.sin(q.yaw), fz = sp > 1 ? q.vz / sp : -Math.cos(q.yaw);
          q.vx = fx * 11; q.vz = fz * 11; q.vy = 6; q.ground = null; q.slipT = 1.1; q.kb = 0.6; q.hitN++;
          const ow = this.players.find(o => o.id === tr.owner); if (ow && ow !== q) { q.lastHit = ow.id; q.lastHitT = this.time; }
          this.emit({ t: 'slip', id: q.id, x: R3(tr.x), y: R3(tr.y), z: R3(tr.z) });
          break;
        }
      }
      this.traps = this.traps.filter(t => !t.dead);
      // projectiles
      for (const pr of this.proj) {
        pr.age += dt; pr.fuse -= dt; if (pr.k === 'bomb') pr.vy -= GRAV * 0.75 * env.g * dt;
        pr.x += pr.vx * dt; pr.y += pr.vy * dt; pr.z += pr.vz * dt;
        let hit = pr.fuse <= 0;
        if (!hit) for (const b of this.blocks) { if (!b.dead && Math.abs(pr.x - b.x) < b.hx + 0.2 && Math.abs(pr.y - b.y) < b.hy + 0.2 && Math.abs(pr.z - b.z) < b.hz + 0.2) { hit = true; break; } }
        if (!hit) for (const q of this.players) { if (q.alive && (q.id !== pr.owner || pr.age > 0.3) && Math.abs(pr.x - q.x) < 0.7 && Math.abs(pr.y - q.y) < 1.1 && Math.abs(pr.z - q.z) < 0.7) { hit = true; break; } }
        if (hit) { pr.dead = true; this.explode(pr.x, pr.y, pr.z, pr.owner, pr.k === 'meteor' ? 2.1 : 2.3); }
        else if (pr.y < this.lava) { pr.dead = true; this.emit({ t: 'fizz', x: R3(pr.x), y: R3(this.lava), z: R3(pr.z) }); }
      }
      this.proj = this.proj.filter(p => !p.dead);
      for (const b of this.blocks) if (b.ct !== undefined && !b.dead) { b.ct -= dt; if (b.ct <= 0) this.removeBlock(b); }
      // items
      for (const it of this.items) {
        const b = this.bmap.get(it.bid);
        if (it.fall) {
          if (b && !b.dead) it.ty = b.y + b.hy + 0.7;
          it.y = Math.max(it.ty, it.y - 5 * dt);
          if (it.y <= it.ty + 1e-3) it.fall = false;
        }
        if (!b || b.dead || it.y < this.lava) { it.dead = true; continue; }
        for (const p of A) {
          if (Math.abs(p.x - it.x) > 1.1 || Math.abs(p.z - it.z) > 1.1 || Math.abs(p.y - it.y) > 1.5) continue;
          if (it.own && it.own !== p.id && this.time < it.ownT) continue;
          if (it.t === 'boots') { p.boots = 12; p.dbl = true; } else { p.tool = it.t; p.uses = it.u || TOOLS[it.t].uses; }
          it.dead = true; this.emit({ t: 'pick', id: p.id, item: it.t }); break;
        }
      }
      this.items = this.items.filter(i => !i.dead);
      if (this._dirty) { this.blocks = this.blocks.filter(b => !b.dead); this._dirty = false; }
      for (const p of this.players) {
        if (!p.alive) continue;
        if (p.y - PH < this.lava && p.y > -60 && this.phase === 'play' && p.saves > 0) this.lavaSave(p);
        else if (p.y - PH < this.lava || p.y < -60) this.kill(p);
      }
      if (this.phase === 'play') {
        const part = this.players.filter(p => p.inRound), alive = part.filter(p => p.alive);
        if ((part.length > 1 && alive.length <= 1) || alive.length === 0) this.endRound(alive[0] || null);
      }
    }
    endRound(w) {
      this.phase = 'end'; this.timer = 8;
      if (w) { w.wins++; w.place = 1; }
      this.winner = w ? w.id : 0; this.lastWinner = this.winner;
      for (const p of this.players) p.ghost = false;
      this.emit({ t: 'end', winner: this.winner }); this.emit({ t: 'roster' });
    }
    // solo: once you're out, skip the rest of the round (highest climber still alive takes it)
    skipRound() {
      if (this.phase !== 'play') return;
      const alive = this.players.filter(p => p.alive && p.inRound).sort((a, b) => b.y - a.y);
      alive.slice(1).forEach((p, i) => { p.place = i + 2; });
      this.endRound(alive[0] || null);
    }
    // the first lava dip each round is forgiven: you're flung back toward the nearest safe block
    lavaSave(p) {
      p.saves--;
      const feet = this.lava, cands = [];
      for (const b of this.blocks) {
        if (b.dead || b.amp || b.cov || b.t === 'bounce' || b.t === 'crumble') continue;
        const top = b.y + b.hy; if (top < feet + 1.5 || top > feet + 10) continue;
        cands.push({ b, d: Math.hypot(b.x - p.x, b.z - p.z) });
      }
      cands.sort((a, b) => a.d - b.d);
      const y0 = feet + PH + 0.05; let pick = null;
      // test-fly a few arcs and take the first that really lands on something above the lava
      for (const c of cands.slice(0, 14)) {
        const b = c.b, dh = b.y + b.hy - feet, vy = clamp(Math.sqrt(60 * (dh + 2.2)), 17, 26), ap = vy * vy / 60, T = vy / 30 + Math.sqrt(Math.max(0.1, 2 * (ap - dh) / 34.5));
        for (const sc of [1, 0.85, 1.15]) {
          const dx = b.x - p.x, dz = b.z - p.z, d = c.d || 1, v = Math.min(13, d / T * sc);
          const q = { x: p.x, y: y0, z: p.z, vx: dx / d * v, vy, vz: dz / d * v, yaw: 0, pitch: 0, input: {}, bot: true, kb: 0, saveT: 3, boots: 0 };
          let hit = null;
          for (let t = 0; t < 150; t++) { movePlayer(q, 1 / 60, this.blocks); if (q.ground) { hit = q.ground; break; } if (q.y < feet) break; }
          if (hit && hit.y + hit.hy > feet + 1.2 && hit.t !== 'crumble') { pick = { vx: dx / d * v, vz: dz / d * v, T, vy }; break; }
        }
        if (pick) break;
      }
      p.y = y0; p.vy = pick ? pick.vy : 19; p.cut = true; p.ground = null; p.pound = p.dive = false; p.dashT = 0; p.airDash = false; p.dbl = true; p.slipT = 0;
      if (pick) { p.vx = pick.vx; p.vz = pick.vz; p.saveT = pick.T + 1; p.kb = 0; }
      else { p.vx = p.vz = 0; p.kb = 0.6; p.saveT = 0; }
      p.bestT = this.roundTime;
      this.emit({ t: 'save', id: p.id, x: R3(p.x), y: R3(feet), z: R3(p.z), vx: R3(p.vx), vy: R3(p.vy), vz: R3(p.vz), kb: R3(p.kb), st: R3(p.saveT) });
    }
    pounded(p) {
      const b = p.landBlock;
      for (const q of this.players) {
        if (q === p || !q.alive) continue;
        const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz);
        if (d < 3.2 && Math.abs(q.y - p.y) < 1.6) { const h = d || 1, s = 1 - d / 3.2; this.knock(q, dx / h * (7 + 6 * s), dz / h * (7 + 6 * s), 6 + 3 * s, p, 'pound'); }
      }
      if (b && !b.dead && (b.t === 'crumble' || b.t === 'placed' || b.t === 'wood') && b.ct === undefined) { b.ct = b.t === 'wood' ? 0.9 : 0.25; this.emit({ t: 'crumble', id: b.id }); }
      this.emit({ t: 'pound', id: p.id, x: R3(p.x), y: R3(p.y - PH), z: R3(p.z) });
    }
    roster() { return this.players.map(p => ({ id: p.id, name: p.name, color: p.color, hat: p.hat, bot: p.bot, kills: p.kills, wins: p.wins, place: p.place, ko: p.rs.ko, tk: p.rs.tk, bh: Math.round(p.rs.bh) })); }
    snapshot() {
      const r2 = v => Math.round(v * 100) / 100;
      return {
        phase: this.phase, timer: r2(this.timer), lava: r2(this.lava), map: this.mapIdx, top: this.top, winner: this.winner, lw: this.lastWinner, mod: this.mod, surge: this.surge > 0 ? 1 : 0, lt: r2(this.liftT),
        p: this.players.map(p => [p.id, r2(p.x), r2(p.y), r2(p.z), r2(p.vx), r2(p.vy), r2(p.vz), r2(p.yaw), r2(p.pitch),
          (p.alive ? 1 : 0) | (p.ground ? 2 : 0) | (p.inRound ? 4 : 0) | (p.kb > 0 ? 8 : 0) | (p.ghost ? 16 : 0) | (p.dashT > 0 ? 32 : 0) | (p.dive ? 64 : 0) | (p.pound ? 128 : 0) | (p.slipT > 0 ? 256 : 0),
          TOOL_IDX.indexOf(p.tool), p.uses, r2(Math.max(0, p.boots)), p.hitN, r2(Math.max(0, p.dashCd || 0)), p.saves | 0]),
        i: this.items.map(i => [i.id, ITEMS.indexOf(i.t), r2(i.x), r2(i.y), r2(i.z), i.fall ? 1 : 0]),
        b: this.proj.map(b => [b.id, r2(b.x), r2(b.y), r2(b.z), b.k === 'meteor' ? 1 : 0]),
        tr: this.traps.map(t => [t.id, t.x, t.y, t.z]),
        m: this.blocks.filter(b => b.amp).map(b => [b.id, r2(b.y)]),
      };
    }
  }

  return { Sim, climbable, genMap, movePlayer, raycast, rayBox, overlap, liftY, envFor, blockData, TOOLS, ITEMS, TOOL_IDX, MAPS, MODS, HATS, COLORS, PH, PW, DASH_CD };
});
