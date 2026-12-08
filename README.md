# Lava Royale

A 3D "floor is lava" battle royale. Lava rises from below while everyone climbs a tall map of floating blocks. Grab tools to break floors and knock rivals off. The last player still above the lava wins.

**Play now: https://ashwinjecku27.github.io/lava-royale/** (nothing to install).
Relay server for blocked networks: https://lava-royale.onrender.com (also plays the full game, including the always-on arena).

- **Solo:** play against bots (3–11). Pick a colour and a hat first.
- **Rooms:** press **Host a room** to get a room code and an invite link. Friends join by opening the link, typing the code, or picking your room from the **Public rooms** list. Bots fill the empty spots, and up to 12 people can play in one room.

## How multiplayer works

Rooms are peer-to-peer. The host's browser runs the arena, and other players connect straight to it over WebRTC. [PeerJS](https://peerjs.com)'s free public service only introduces players to each other. Things to know:

- If the host leaves, the room ends. Keep the host tab open (it keeps running in a background tab).
- Rooms ticked "List publicly" use codes `PUB1`–`PUB16`. Private rooms get a random 5-letter code.

### Networks that block direct connections (school, office, campus Wi-Fi)

Many managed networks block WebRTC (the UDP traffic peer-to-peer play uses) and sometimes the matchmaking service too. For those, the game has a **relay fallback**: a small Node server (`server.js`) forwards room traffic over a normal secure WebSocket on port 443, the same as any website. The host's browser still runs the game; the server only passes messages along.

What happens automatically once a relay server is set:

1. **Hosting** opens the room both ways at once under the same code: directly (if PeerJS works) and on the relay.
2. **Joining** tries a direct connection first. If it hasn't connected within 8 seconds, or the network refuses it outright, the game switches to the relay with a "switching to the relay" banner.
3. **Public rooms** hosted through the relay appear in everyone's room list.
4. **Invite links** include the relay address, so friends who open them get it without any setup.

Settings → **Connection** can force *Relay (school Wi-Fi)* (handy at school, where direct attempts just waste a few seconds) or *Direct only*.

The relay rate-limits messages, caps room sizes and only forwards data between a host and the players in their room.

#### Setting up the relay (free, about 5 minutes)

1. Sign in at [render.com](https://render.com) with GitHub, then **New → Blueprint** and pick this repository. `render.yaml` sets everything up (free plan).
2. When it's live you get an address like `https://lava-royale.onrender.com`. Opening it plays the whole game from that server too, including the always-on arena.
3. To make the GitHub Pages site use it, put the address in `docs/config.js`:
   ```js
   window.LAVA_SERVER = 'https://lava-royale.onrender.com';
   ```
   Or, without editing code, paste it into Settings → **Relay server**, or share links with `?server=https://lava-royale.onrender.com`.

On Render's free plan the server goes to sleep after about 15 minutes with no visitors and takes up to a minute to wake. The menu shows "Waking up the relay server…" while that happens. Any Node host with WebSocket support works (Railway, Fly.io, a school or lab machine): run `npm ci --omit=dev && npm start`.

Testing it without a restrictive network: set Settings → Connection to *Relay (school Wi-Fi)* on both computers, then host and join as usual.

## Self-hosting (optional)

`docs/` is a static site; GitHub Pages serves it straight from this repository. You can also run it with Node:

```bash
npm install
npm start
```

Open http://localhost:3000. This serves the game, runs the room relay at `/relay`, and runs one always-on arena (`/ws`) that anyone visiting your server can join with **Join this server's arena**. Copies of three.js and PeerJS are bundled in `docs/vendor/` in case a network blocks the CDNs.

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | HTTP/WebSocket port |
| `BOTS` | `7` | The server arena is topped up with bots to this many players |

## Controls

| | Keyboard / mouse | Touch |
|---|---|---|
| Move | WASD | left thumb stick |
| Look | mouse (click to lock), or **Q/E** and arrow keys | drag on the right side |
| Jump | Space (tap for a short hop, hold to go higher) | Jump |
| Dash / dive | Shift or right-click (in the air it becomes a dive) | Dash |
| Ground pound | C (in the air) | Pound |
| Use tool | left click / F | Use |
| Emotes | 1–4 | ! |
| Scores / mute | Tab / M | top-right buttons |

Trackpad friendly: **Auto camera** swings the view behind you while you run, and **Aim assist** nudges punches, hammers, blasters, bombs and swaps toward the nearest target. Both are on by default and live in Settings, with sensitivity, invert, graphics and volume.

## Moves

- **Dash** on the ground: a quick burst. Run into someone and you tackle them.
- **Dive** in the air: a long lunge, once per jump. Great for saving a short jump, or for a flying tackle.
- **Ground pound**: hang, then slam down. It shoves everyone around you and cracks wood and crumbly blocks you land on.
- **Ghosts**: when you melt you come back as a ghost. Fly around and click to BOO living players off their perch (6 s cooldown).

## Tools (glowing pickups)

| Tool | What it does |
|---|---|
| Drill (5) | Destroys the block you aim at |
| Bomb (3) | Thrown; blasts a hole and launches nearby players |
| Hammer (6) | Huge close-range knockback |
| Blaster (6) | Long-range shockwave that pushes everyone in the line |
| Builder (6) | Places a block in front of you, or under you mid-air |
| Swapper (2) | Trade places with whoever you aim at |
| Banana (3) | Drop a peel; whoever steps on it slips |
| Spring (3) | Places a bounce pad |
| Rocket (3) | Blasts you straight up; works mid-air |
| Jump boots | 12 s of higher jumps plus a double jump |

**Forgiving by design:** your first lava dip each round is a free *Lava Bounce* that flings you back onto the nearest safe block. Grab a ledge with your belly and you pull yourself up. Clip a block edge with your head and you slide past it. Back-to-back hits knock you less, so you can't get juggled into the lava. Jump timing is lenient. Out of the round in solo? Press **N** to skip to the next one.

**Runs on old laptops:** Graphics defaults to *Auto*. It picks a starting level from your GPU, then lowers resolution and effects whenever frames drop below about 42 fps. *Fast* turns off shadows and post-processing, uses cheaper lava and sky shaders and fewer particles. Blocks are drawn as one batch per material, and collision uses a spatial grid.

**Supply drops:** if you go about 9 seconds without gaining height (sooner when the lava is close), a crate holding a Builder (9 blocks) or a Rocket parachutes onto your block. For its first 6 seconds only you can grab it. Items that spawn low near the lava also lean toward climbing tools.

**Every map is climbable:** each generated layout is checked with the same jump graph the bots use, and any layout without a route from the ground to the summit is re-rolled.

Blocks: **ice** is slippery, **pink** pads bounce you, **sandy** blocks crumble, **teal** lifts ride up and down, **gold** marks the summit.

## Maps and wild rounds

Spiral Spire, Sky Islands, Scaffold City, Cube Cloud, Pillar Peak and Sky Rings, each under its own sky (sunset, violet dusk, red night, pink dawn, ash storm, teal twilight). Each round generates a fresh variation. With **Wild rounds** on, about half the rounds get a modifier: Low Gravity, Meteor Shower, Ice Age, Tool Frenzy or Turbo. Every so often the lava surges. Chain KOs for DOUBLE / TRIPLE KO call-outs, and the final KO plays in slow motion. Rounds end with a results card (KOs, tackles, best climb) and the winner wears a crown next round.

## How it's built

- `docs/sim.js`: the whole game simulation: physics, tools, lava, rounds and bot AI. Bots pathfind over a jump graph of the map. The same file runs in the browser (solo) and on the server (online).
- `docs/game.js`: Three.js rendering, effects, sound and input; room hosting, joining and the public room list; and the online client, which predicts your own movement locally and smooths other players.
- `server.js` (optional): static file server, the room relay for blocked networks, and an always-on WebSocket arena (60 Hz simulation, 20 Hz snapshots).
