// Lava Royale — multiplayer server. Serves the game and runs one authoritative arena over WebSockets.
// Usage: npm install && npm start   (PORT and BOTS environment variables are optional)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const Lava = require('./docs/sim.js');

const PORT = +process.env.PORT || 3000;
const BOTS = process.env.BOTS === undefined ? 7 : +process.env.BOTS;   // arena is topped up to this many players with bots
const MAX_HUMANS = 12;
const PUB = path.join(__dirname, 'docs');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };

const sim = new Lava.Sim({ bots: BOTS });
const clients = new Set();

const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (url === '/api/ping') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ lava: true, humans: sim.players.filter(p => !p.bot).length }));
  }
  const vendor = { '/vendor/three.min.js': 'node_modules/three/build/three.min.js', '/vendor/peerjs.min.js': 'node_modules/peerjs/dist/peerjs.min.js' }[url];
  if (vendor) {   // offline fallbacks when a CDN is unreachable
    return fs.readFile(path.join(__dirname, vendor), (err, data) => {
      if (err) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': TYPES['.js'] }); res.end(data);
    });
  }
  const file = path.normalize(path.join(PUB, url === '/' ? 'index.html' : url));
  if (!file.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
const send = (ws, o) => { if (ws.readyState === 1) ws.send(typeof o === 'string' ? o : JSON.stringify(o)); };
const roundMsg = () => JSON.stringify({ type: 'round', map: sim.mapIdx, top: sim.top, mod: sim.mod, blocks: sim.blocks.filter(b => !b.dead).map(Lava.blockData) });
const num = (v, lo, hi) => { v = +v; return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0; };

wss.on('connection', ws => {
  ws.player = null;
  clients.add(ws);
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (m.type === 'join' && !ws.player) {
      if (sim.players.filter(p => !p.bot).length >= MAX_HUMANS) { send(ws, { type: 'full' }); return ws.close(); }
      const name = String(m.name || 'Player').replace(/[^\p{L}\p{N} _\-.]/gu, '').trim().slice(0, 16) || 'Player';
      if (sim.phase === 'wait') sim.step(1 / 60);          // make sure a map exists
      const look = m.look && typeof m.look === 'object' ? { color: String(m.look.color || ''), hat: String(m.look.hat || '') } : {};
      ws.player = sim.addPlayer(name, false, look);
      // swap out a bot so the arena doesn't overflow mid-round
      const bot = sim.players.find(p => p.bot && !p.alive) || null;
      if (bot && sim.players.length > Math.max(BOTS, 2)) sim.removePlayer(bot.id);
      send(ws, { type: 'welcome', id: ws.player.id, roster: sim.roster() });
      send(ws, roundMsg());
      console.log(`+ ${name} joined (${clients.size} connected)`);
    } else if (m.type === 'in' && ws.player) {
      const i = ws.player.input;
      i.mx = num(m.mx, -1, 1); i.mz = num(m.mz, -1, 1); i.yaw = num(m.yaw, -1e4, 1e4); i.pitch = num(m.pitch, -1.6, 1.6);
      i.jump = !!m.jump; i.use = !!m.use; i.dash = !!m.dash; i.pound = !!m.pound;
      if (m.emote) i.emote = num(m.emote, 0, 4) | 0;
    } else if (m.type === 'ping') send(ws, { type: 'pong', t: m.t });
  });
  ws.on('close', () => {
    clients.delete(ws);
    if (ws.player) { sim.removePlayer(ws.player.id); console.log(`- ${ws.player.name} left (${clients.size} connected)`); }
  });
});

// Fixed 60 Hz simulation, 20 Hz snapshots.
let pending = [], rosterDirty = true, tick = 0, last = process.hrtime.bigint(), acc = 0;
setInterval(() => {
  const now = process.hrtime.bigint(); acc += Number(now - last) / 1e9; last = now;
  if (acc > 0.25) acc = 0.25;
  const humans = sim.players.some(p => !p.bot);
  while (acc >= 1 / 60) {
    acc -= 1 / 60;
    if (!humans) continue;                    // idle when nobody is playing
    sim.step(1 / 60); tick++;
    for (const e of sim.events.splice(0)) {
      if (e.t === 'round') { pending = []; const msg = roundMsg(); for (const c of clients) if (c.player) send(c, msg); }
      else if (e.t === 'roster') rosterDirty = true;
      else pending.push(e);
    }
    if (tick % 3 === 0) {
      const snap = sim.snapshot(); snap.type = 'snap'; snap.e = pending; pending = [];
      if (rosterDirty) { snap.r = sim.roster(); rosterDirty = false; }
      const msg = JSON.stringify(snap);
      for (const c of clients) if (c.player) send(c, msg);
    }
  }
}, 1000 / 120);

server.listen(PORT, () => {
  console.log(`Lava Royale running: http://localhost:${PORT}`);
  const nets = require('os').networkInterfaces();
  for (const k in nets) for (const a of nets[k]) if (a.family === 'IPv4' && !a.internal) console.log(`  on your network: http://${a.address}:${PORT}`);
});
