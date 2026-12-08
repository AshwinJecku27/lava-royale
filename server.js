// Lava Royale — multiplayer server. Serves the game, runs one always-on arena over WebSockets (/ws), and relays
// room traffic (/relay) for players whose network blocks direct peer-to-peer connections. Everything goes over the
// same HTTP(S) port, so it works anywhere ordinary websites do.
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
    res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'cache-control': 'no-store' });
    return res.end(JSON.stringify({ lava: true, relay: true, humans: sim.players.filter(p => !p.bot).length, rooms: rooms.size }));
  }
  const file = path.normalize(path.join(PUB, url === '/' ? 'index.html' : url));
  if (!file.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
const rss = new WebSocketServer({ noServer: true, maxPayload: 1 << 20 });
server.on('upgrade', (req, sock, head) => {
  const url = (req.url || '').split('?')[0];
  const target = url === '/ws' ? wss : url === '/relay' ? rss : null;
  if (!target) return sock.destroy();
  target.handleUpgrade(req, sock, head, ws => target.emit('connection', ws, req));
});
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

// ---------- relay rooms ----------
// The host's browser still runs the game; this only forwards messages. Framing keeps the server from parsing game data:
//   control messages are '!' + JSON
//   host -> server: 'cid,cid,...|payload'  (payload delivered verbatim to those clients)
//   server -> host: 'cid|payload'          (a client's message, tagged with who sent it)
const rooms = new Map();                 // code -> { host, clients: Map(cid -> ws), info, pub }
const MAX_ROOMS = 300, ROOM_CLIENTS = 16, MSG_PER_SEC = 400;
let nextCid = 1;
const ctl = (ws, o) => { if (ws.readyState === 1) ws.send('!' + JSON.stringify(o)); };
const okCode = c => typeof c === 'string' && /^[A-Z0-9]{3,8}$/.test(c);
rss.on('connection', ws => {
  ws.role = null; ws.room = null; ws.cid = 0; ws.budget = MSG_PER_SEC; ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('message', (raw, isBin) => {
    if (--ws.budget < 0) return;                          // crude flood guard
    const str = isBin ? raw.toString() : String(raw);
    if (str[0] === '!') {
      let m; try { m = JSON.parse(str.slice(1)); } catch (e) { return; }
      if (m.type === 'host' && !ws.role) {
        const code = String(m.code || '').toUpperCase();
        if (!okCode(code)) return ctl(ws, { type: 'error', why: 'bad-code' });
        if (rooms.has(code)) return ctl(ws, { type: 'taken' });
        if (rooms.size >= MAX_ROOMS) return ctl(ws, { type: 'error', why: 'full' });
        ws.role = 'host'; ws.room = { code, host: ws, clients: new Map(), info: null, pub: !!m.pub };
        rooms.set(code, ws.room); ctl(ws, { type: 'hosted', code });
        console.log(`relay: room ${code} opened (${rooms.size} rooms)`);
      } else if (m.type === 'join' && !ws.role) {
        const r = rooms.get(String(m.code || '').toUpperCase());
        if (!r) return ctl(ws, { type: 'nohost' });
        if (r.clients.size >= ROOM_CLIENTS) return ctl(ws, { type: 'error', why: 'full' });
        ws.role = 'client'; ws.room = r; ws.cid = nextCid++; r.clients.set(ws.cid, ws);
        ctl(r.host, { type: 'open', cid: ws.cid }); ctl(ws, { type: 'joined' });
      } else if (m.type === 'kick' && ws.role === 'host') { const c = ws.room.clients.get(+m.cid); if (c) c.close(); }
      else if (m.type === 'info' && ws.role === 'host') ws.room.info = m.info && typeof m.info === 'object' ? m.info : null;
      else if (m.type === 'list') {
        const list = [...rooms.values()].filter(r => r.pub && r.info).slice(0, 40).map(r => Object.assign({}, r.info, { code: r.code }));
        ctl(ws, { type: 'list', rooms: list });
      }
      return;
    }
    if (ws.role === 'client') { const h = ws.room.host; if (h.readyState === 1) h.send(ws.cid + '|' + str); }
    else if (ws.role === 'host') {
      const bar = str.indexOf('|'); if (bar < 1) return;
      const payload = str.slice(bar + 1);
      for (const id of str.slice(0, bar).split(',')) { const c = ws.room.clients.get(+id); if (c && c.readyState === 1) c.send(payload); }
    }
  });
  ws.on('close', () => {
    const r = ws.room; if (!r) return;
    if (ws.role === 'host') {
      rooms.delete(r.code);
      for (const c of r.clients.values()) { ctl(c, { type: 'hostgone' }); c.close(); }
      console.log(`relay: room ${r.code} closed (${rooms.size} rooms)`);
    } else if (ws.role === 'client') { r.clients.delete(ws.cid); ctl(r.host, { type: 'gone', cid: ws.cid }); }
  });
});
setInterval(() => {                       // refill flood budgets; drop dead sockets (free hosts cut idle connections)
  for (const ws of rss.clients) {
    ws.budget = MSG_PER_SEC;
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false; try { ws.ping(); } catch (e) { }
  }
}, 1000 * 15).unref();
setInterval(() => { for (const ws of rss.clients) ws.budget = MSG_PER_SEC; }, 1000).unref();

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
