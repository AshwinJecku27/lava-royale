# Lava Royale

A 3D "floor is lava" battle royale. Lava rises from below while everyone climbs a tall map of floating blocks. Grab tools to break floors and knock rivals off. The last player still above the lava wins.

- **Solo:** play against bots (3–11), entirely in the browser.
- **Online:** a small Node server runs one shared arena. Friends join from their browsers, and bots fill the empty slots.

## Run it

```bash
npm install
npm start
```

Open http://localhost:3000. The terminal also prints a `http://192.168.x.x:3000` address that people on your Wi-Fi can open to join. For players outside your network, deploy the folder to any Node host that supports WebSockets (Render, Railway, Fly.io, a VPS). It also works behind a tunnel such as `cloudflared tunnel --url http://localhost:3000`.

Options (environment variables):

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | HTTP/WebSocket port |
| `BOTS` | `7` | The arena is topped up with bots to this many players (`0` = humans only) |

`public/` is a static site, so solo play also works from any static host. The "Play online" button only turns on when the page is served by `server.js`.

## Controls

| | Keyboard / mouse | Touch |
|---|---|---|
| Move | WASD / arrows | left thumb stick |
| Look | mouse (click to lock) | drag on the right side |
| Jump | Space | Jump button |
| Use tool | left click / F | Use button |
| Scores / mute | Tab / M | top-right buttons |

When you're out, click to cycle which surviving player you watch.

## Tools (glowing pickups)

| Tool | What it does |
|---|---|
| Drill (5) | Destroys the block you aim at. Drill the floor out from under someone. |
| Bomb (3) | Thrown; blasts a hole in the floor and launches nearby players |
| Hammer (6) | Huge close-range knockback |
| Blaster (6) | Long-range shockwave that pushes everyone in the line |
| Builder (6) | Places a block in front of you, or under you mid-air (jump + use to tower up) |
| Jump boots | 12 s of higher jumps plus a double jump |
| Fists | Always available; a small shove |

Block types: **ice** is slippery, **pink** blocks bounce you up, **sandy** blocks crumble shortly after you step on them, and **gold** blocks were placed by a player.

## Maps

Spiral Spire, Sky Islands, Scaffold City and Cube Cloud. Each round generates a fresh variation, and the maps rotate between rounds.

## How it's built

- `public/sim.js`: the whole game simulation: physics, tools, lava, rounds and bot AI. Bots pathfind over a jump graph of the map. The same file runs in the browser (solo) and on the server (online).
- `public/game.js`: Three.js rendering, effects, sound, input, and the online client, which predicts your own movement locally and smooths other players.
- `server.js`: static file server plus WebSocket arena. It simulates at 60 Hz and sends snapshots at 20 Hz.
