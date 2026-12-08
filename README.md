# Lava Royale

A 3D "floor is lava" battle royale. Lava rises from below while everyone climbs a tall map of floating blocks. Grab tools to break floors and knock rivals off. The last player still above the lava wins.

**Play now: https://ashwinjecku27.github.io/lava-royale/** (nothing to install).

- **Solo:** play against bots (3–11).
- **Rooms:** press **Host a room** to get a room code and an invite link. Friends join by opening the link, typing the code, or picking your room from the **Public rooms** list. Bots fill the empty spots, and up to 12 people can play in one room.

## How multiplayer works

Rooms are peer-to-peer. The host's browser runs the arena, and other players connect straight to it over WebRTC. [PeerJS](https://peerjs.com)'s free public service only introduces players to each other, so there is no game server to run or pay for. Things to know:

- If the host leaves, the room ends. Keep the host tab open (it keeps running in a background tab).
- Players on a few strict networks (some offices and schools) can't connect directly. There's no relay server, so they won't be able to join.
- Rooms ticked "List publicly" use codes `PUB1`–`PUB16`. Private rooms get a random 5-letter code.

## Self-hosting (optional)

`docs/` is a static site; GitHub Pages serves it straight from this repository. You can also run it with Node:

```bash
npm install
npm start
```

Open http://localhost:3000. This serves the game and also runs one always-on arena that anyone visiting your server can join with **Join this server's arena**. It also works offline on a LAN, because it serves its own copies of three.js and PeerJS.

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | HTTP/WebSocket port |
| `BOTS` | `7` | The server arena is topped up with bots to this many players |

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

- `docs/sim.js`: the whole game simulation: physics, tools, lava, rounds and bot AI. Bots pathfind over a jump graph of the map. The same file runs in the browser (solo) and on the server (online).
- `docs/game.js`: Three.js rendering, effects, sound and input; room hosting, joining and the public room list; and the online client, which predicts your own movement locally and smooths other players.
- `server.js` (optional): static file server plus an always-on WebSocket arena. It simulates at 60 Hz and sends snapshots at 20 Hz.
