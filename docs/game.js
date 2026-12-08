// Lava Royale — client: rendering, input, effects, sound, solo and online play.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const S = window.LavaSim, T = window.THREE;
  if (!T || !S) { $('loading').textContent = 'Could not load the 3D engine. Check your connection and reload.'; return; }
  $('loading').hidden = true;

  const TOOL_COL = { drill: 0x9ad1ff, bomb: 0xff5a3c, hammer: 0xffc23d, blaster: 0x6cf5d0, builder: 0xf0c66b, boots: 0xc77dff, punch: 0xffffff };
  const TOOL_LET = { drill: 'D', bomb: 'B', hammer: 'H', blaster: 'Z', builder: '+' };
  const BLOCK_COL = { ground: 0x2f2328, stone: 0x6f7890, wood: 0xa2602e, ice: 0xa5e6ff, crumble: 0xc98a3f, bounce: 0xff4fa3, placed: 0xf0c66b };
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const isTouch = matchMedia('(pointer:coarse)').matches;

  // ---------------- renderer & scene ----------------
  const canvas = $('c');
  const renderer = new T.WebGLRenderer({ canvas, antialias: !isTouch, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, isTouch ? 1.5 : 2));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.outputEncoding = T.sRGBEncoding; renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95;
  const scene = new T.Scene();
  scene.fog = new T.FogExp2(0x2a0c10, 0.012);
  const camera = new T.PerspectiveCamera(68, 1, 0.1, 600);
  camera.rotation.order = 'YXZ';

  const sky = new T.Mesh(new T.SphereGeometry(400, 32, 16), new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vD;void main(){vD=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'varying vec3 vD;void main(){float y=vD.y;vec3 top=vec3(.05,.02,.06),mid=vec3(.22,.05,.08),hor=vec3(.95,.3,.08);' +
      'vec3 c=mix(hor,mid,smoothstep(-.05,.25,y));c=mix(c,top,smoothstep(.25,.85,y));c=mix(c,vec3(.35,.06,.02),smoothstep(0.,-.3,y));' +
      'float s=fract(sin(dot(floor(vD*300.),vec3(12.9,78.2,37.7)))*43758.5);c+=step(.9985,s)*smoothstep(.2,.6,y)*.8;gl_FragColor=vec4(c,1.);}'
  }));
  scene.add(sky);
  const hemi = new T.HemisphereLight(0xffd8c0, 0x7a1e08, 0.6); scene.add(hemi);
  const sun = new T.DirectionalLight(0xffeedd, 0.95);
  sun.castShadow = true; sun.shadow.mapSize.set(isTouch ? 1024 : 2048, isTouch ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -32, right: 32, top: 32, bottom: -32, near: 1, far: 160 });
  sun.shadow.bias = -0.0006; scene.add(sun, sun.target);
  const lavaLight = new T.PointLight(0xff5a1a, 3.2, 34, 1.4); scene.add(lavaLight);

  const lavaMat = new T.ShaderMaterial({
    uniforms: { t: { value: 0 } }, fog: false,
    vertexShader: 'varying vec3 vW;void main(){vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}',
    fragmentShader: `uniform float t;varying vec3 vW;
      float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=a*n(p);p*=2.03;a*=.5;}return v;}
      void main(){vec2 p=vW.xz*.07;float q=fbm(p+vec2(t*.05,t*.03));float r=fbm(p*1.7+q*2.6-vec2(t*.07,t*.02));
        vec3 c=mix(vec3(.32,.02,0.),vec3(1.,.3,.02),smoothstep(.3,.8,r));c=mix(c,vec3(1.,.86,.35),smoothstep(.68,.95,r));
        float d=length(vW.xz-cameraPosition.xz);c=mix(c,vec3(.55,.09,.03),smoothstep(90.,300.,d));gl_FragColor=vec4(c*1.35,1.);}`
  });
  const lava = new T.Mesh(new T.PlaneGeometry(900, 900), lavaMat); lava.rotation.x = -Math.PI / 2; scene.add(lava);

  // embers
  const EMB = 260, embGeo = new T.BufferGeometry(), embPos = new Float32Array(EMB * 3), embV = new Float32Array(EMB);
  embGeo.setAttribute('position', new T.BufferAttribute(embPos, 3));
  const embers = new T.Points(embGeo, new T.PointsMaterial({ color: 0xffa040, size: 0.22, transparent: true, opacity: 0.85, blending: T.AdditiveBlending, depthWrite: false }));
  embers.frustumCulled = false; scene.add(embers);
  for (let i = 0; i < EMB; i++) { embPos[i * 3 + 1] = -999; embV[i] = 1 + Math.random() * 2; }

  // ---------------- blocks ----------------
  const boxGeo = new T.BoxGeometry(1, 1, 1);
  { const pos = boxGeo.attributes.position, nor = boxGeo.attributes.normal, c = [];
    for (let i = 0; i < pos.count; i++) { const ny = nor.getY(i), y = pos.getY(i); const v = ny > 0.5 ? 1.08 : ny < -0.5 ? 0.38 : 0.55 + (y + 0.5) * 0.35; c.push(v, v, v); }
    boxGeo.setAttribute('color', new T.Float32BufferAttribute(c, 3)); }
  const blockMats = {};
  for (const k in BLOCK_COL) blockMats[k] = [0.9, 1, 1.08].map(m => {
    const col = new T.Color(BLOCK_COL[k]).multiplyScalar(m);
    const mat = new T.MeshStandardMaterial({ color: col, vertexColors: true, roughness: k === 'ice' ? 0.15 : 0.85, metalness: k === 'ice' ? 0.1 : 0 });
    if (k === 'ice') { mat.transparent = true; mat.opacity = 0.8; }
    if (k === 'bounce') mat.emissive = new T.Color(0x5a0a30);
    if (k === 'placed') mat.emissive = new T.Color(0x2a1a00);
    if (k === 'crumble') mat.emissive = new T.Color(0x1a0800);
    return mat;
  });
  const blockGroup = new T.Group(); scene.add(blockGroup);
  const blockMeshes = new Map(); const shaking = new Map();
  function addBlockMesh(b) {
    const m = new T.Mesh(boxGeo, blockMats[b.t] ? blockMats[b.t][b.id % 3] : blockMats.stone[0]);
    m.position.set(b.x, b.y, b.z); m.scale.set(b.hx * 2, b.hy * 2, b.hz * 2);
    m.castShadow = b.t !== 'ground'; m.receiveShadow = true; m.userData.b = b;
    blockGroup.add(m); blockMeshes.set(b.id, m);
  }
  function rebuildBlocks(blocks) {
    for (const m of blockMeshes.values()) blockGroup.remove(m);
    blockMeshes.clear(); shaking.clear();
    for (const b of blocks) if (!b.dead) addBlockMesh(b);
  }
  function removeBlockMesh(id) {
    const m = blockMeshes.get(id); if (!m) return;
    const b = m.userData.b; blockGroup.remove(m); blockMeshes.delete(id); shaking.delete(id);
    const n = Math.min(26, 6 + Math.round(b.hx * b.hz * 5));
    for (let i = 0; i < n; i++) debris.spawn(b.x + (Math.random() - 0.5) * b.hx * 2, b.y + (Math.random() - 0.5) * b.hy * 2, b.z + (Math.random() - 0.5) * b.hz * 2,
      (Math.random() - 0.5) * 6, Math.random() * 6 + 1, (Math.random() - 0.5) * 6, 0.25 + Math.random() * 0.3, BLOCK_COL[b.t] || 0x888888, 1.4);
  }

  // ---------------- particles ----------------
  class Parts {
    constructor(mat, max) {
      this.max = max; this.p = [];
      this.mesh = new T.InstancedMesh(boxGeo, mat, max); this.mesh.frustumCulled = false; this.mesh.count = 0;
      this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      this.mesh.setColorAt(0, new T.Color()); scene.add(this.mesh);
      this.m = new T.Matrix4(); this.q = new T.Quaternion(); this.e = new T.Euler(); this.v = new T.Vector3(); this.s = new T.Vector3(); this.c = new T.Color();
    }
    spawn(x, y, z, vx, vy, vz, size, color, life, grav = 1) {
      if (this.p.length >= this.max) this.p.shift();
      this.p.push({ x, y, z, vx, vy, vz, size, color, life, l0: life, grav, r: Math.random() * 6 });
    }
    update(dt) {
      const P = this.p; let n = 0;
      for (let i = 0; i < P.length; i++) {
        const a = P[i]; a.life -= dt; if (a.life <= 0) continue;
        a.vy -= 22 * a.grav * dt; a.x += a.vx * dt; a.y += a.vy * dt; a.z += a.vz * dt; a.r += dt * 6;
        P[n++] = a;
      }
      P.length = n;
      for (let i = 0; i < n; i++) {
        const a = P[i], k = a.size * Math.min(1, a.life / a.l0 * 2);
        this.e.set(a.r, a.r * 0.7, 0); this.q.setFromEuler(this.e);
        this.m.compose(this.v.set(a.x, a.y, a.z), this.q, this.s.set(k, k, k));
        this.mesh.setMatrixAt(i, this.m); this.mesh.setColorAt(i, this.c.set(a.color));
      }
      this.mesh.count = n; this.mesh.instanceMatrix.needsUpdate = true; if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
  }
  const debris = new Parts(new T.MeshStandardMaterial({ roughness: 0.8 }), 600);
  const sparks = new Parts(new T.MeshBasicMaterial({ transparent: true, opacity: 0.95, blending: T.AdditiveBlending, depthWrite: false }), 600);
  const fx = [];
  function addFx(mesh, life, fn) { scene.add(mesh); fx.push({ mesh, life, l0: life, fn }); }
  function burst(x, y, z, n, color, speed, size, up = 2) {
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, s = Math.random() * speed; sparks.spawn(x, y, z, Math.cos(a) * s, Math.random() * speed * 0.6 + up, Math.sin(a) * s, size * (0.5 + Math.random()), color, 0.4 + Math.random() * 0.5, 0.6); }
  }
  function ring(x, y, z, color, r0, r1, life) {
    const m = new T.Mesh(new T.TorusGeometry(1, 0.08, 6, 32), new T.MeshBasicMaterial({ color, transparent: true, blending: T.AdditiveBlending, depthWrite: false }));
    m.position.set(x, y, z); m.rotation.x = Math.PI / 2;
    addFx(m, life, (k) => { const r = r0 + (r1 - r0) * (1 - k); m.scale.set(r, r, r); m.material.opacity = k; });
  }
  let shake = 0;

  // ---------------- avatars, items, bombs ----------------
  function toolMesh(t) {
    const g = new T.Group(), M = (c, e) => new T.MeshStandardMaterial({ color: c, roughness: 0.4, metalness: 0.35, emissive: e || 0 });
    const add = (geo, mat, x, y, z, rx) => { const m = new T.Mesh(geo, mat); m.position.set(x, y, z); if (rx) m.rotation.x = rx; m.castShadow = true; g.add(m); return m; };
    if (t === 'drill') { add(new T.ConeGeometry(0.15, 0.5, 10), M(0xc7d6e8), 0, 0, -0.35, -Math.PI / 2); add(new T.CylinderGeometry(0.13, 0.13, 0.3, 10), M(0x3a7bd5), 0, 0, 0, Math.PI / 2); }
    else if (t === 'bomb') { add(new T.SphereGeometry(0.22, 14, 10), M(0x1c1c22)); add(new T.CylinderGeometry(0.03, 0.03, 0.15), M(0x886644), 0, 0.27, 0); add(new T.SphereGeometry(0.06, 6, 6), new T.MeshBasicMaterial({ color: 0xffd060 }), 0, 0.36, 0); }
    else if (t === 'hammer') { add(new T.CylinderGeometry(0.04, 0.04, 0.7, 8), M(0x7a4b25), 0, 0.15, 0); add(new T.BoxGeometry(0.42, 0.22, 0.22), M(0xffc23d, 0x332200), 0, 0.5, 0); }
    else if (t === 'blaster') { add(new T.CylinderGeometry(0.1, 0.13, 0.55, 12), M(0x2b3a40), 0, 0, -0.1, Math.PI / 2); add(new T.TorusGeometry(0.13, 0.04, 6, 16), new T.MeshBasicMaterial({ color: 0x6cf5d0 }), 0, 0, -0.38); }
    else if (t === 'builder') { add(new T.BoxGeometry(0.34, 0.34, 0.34), M(0xf0c66b, 0x302000)); }
    else if (t === 'boots') { add(new T.BoxGeometry(0.16, 0.18, 0.3), M(0xc77dff, 0x301050), -0.12, 0, 0); add(new T.BoxGeometry(0.16, 0.18, 0.3), M(0xc77dff, 0x301050), 0.12, 0, 0); }
    return g;
  }
  function nameSprite(text, color) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 64;
    const x = c.getContext('2d'); x.font = '900 32px Nunito, sans-serif'; x.textAlign = 'center';
    x.lineWidth = 6; x.strokeStyle = 'rgba(0,0,0,.65)'; x.strokeText(text, 128, 42); x.fillStyle = color; x.fillText(text, 128, 42);
    const s = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(c), depthTest: false, transparent: true }));
    s.scale.set(2.2, 0.55, 1); s.position.y = 1.5; s.renderOrder = 10; return s;
  }
  const avatars = new Map();
  function makeAvatar(p) {
    const g = new T.Group(), col = new T.Color(p.color);
    const mat = new T.MeshStandardMaterial({ color: col, roughness: 0.5 });
    const body = new T.Mesh(new T.SphereGeometry(0.55, 24, 18), mat); body.scale.set(1, 1.22, 0.95); body.castShadow = true;
    const belly = new T.Mesh(new T.SphereGeometry(0.4, 16, 12), new T.MeshStandardMaterial({ color: col.clone().lerp(new T.Color(0xffffff), 0.45), roughness: 0.6 }));
    belly.position.set(0, -0.15, -0.24); belly.scale.set(1, 1.1, 0.7);
    const bodyG = new T.Group(); bodyG.add(body, belly); g.add(bodyG);
    const white = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 }), black = new T.MeshBasicMaterial({ color: 0x111111 });
    for (const sx of [-0.2, 0.2]) {
      const e = new T.Mesh(new T.SphereGeometry(0.17, 12, 10), white); e.position.set(sx, 0.3, -0.42); bodyG.add(e);
      const pu = new T.Mesh(new T.SphereGeometry(0.085, 8, 8), black); pu.position.set(sx * 1.05, 0.3, -0.58); bodyG.add(pu);
    }
    const footMat = new T.MeshStandardMaterial({ color: col.clone().multiplyScalar(0.45), roughness: 0.7 });
    const feet = [-0.22, 0.22].map(sx => { const f = new T.Mesh(new T.SphereGeometry(0.2, 10, 8), footMat); f.scale.set(1, 0.6, 1.35); f.position.set(sx, -0.78, -0.05); f.castShadow = true; g.add(f); return f; });
    const hand = new T.Group(); hand.position.set(0.55, -0.05, -0.25); bodyG.add(hand);
    const tag = nameSprite(p.name, p.color); g.add(tag);
    scene.add(g);
    return { g, bodyG, feet, footMat, hand, tag, tool: undefined, swing: 0, land: 0, wasGround: true, phase: Math.random() * 6 };
  }
  const itemMeshes = new Map(), bombMeshes = new Map();
  function makeItem(it) {
    const g = new T.Group(); const t = toolMesh(it.t); t.scale.setScalar(1.6); g.add(t);
    const r = new T.Mesh(new T.TorusGeometry(0.6, 0.06, 6, 24), new T.MeshBasicMaterial({ color: TOOL_COL[it.t], transparent: true, opacity: 0.9 })); r.rotation.x = Math.PI / 2; r.position.y = -0.45; g.add(r);
    const beam = new T.Mesh(new T.CylinderGeometry(0.08, 0.3, 4, 8, 1, true), new T.MeshBasicMaterial({ color: TOOL_COL[it.t], transparent: true, opacity: 0.22, blending: T.AdditiveBlending, depthWrite: false }));
    beam.position.y = 1.6; g.add(beam);
    g.userData.spin = t; scene.add(g); return g;
  }
  const hl = new T.LineSegments(new T.EdgesGeometry(boxGeo), new T.LineBasicMaterial({ color: 0x9ad1ff })); hl.visible = false; scene.add(hl);
  const ghost = new T.Mesh(boxGeo, new T.MeshBasicMaterial({ color: 0xf0c66b, transparent: true, opacity: 0.35, depthWrite: false })); ghost.visible = false; scene.add(ghost);

  // ---------------- sound ----------------
  const Snd = {
    ac: null, on: true,
    init() {
      try {
        if (!this.ac) { this.ac = new (window.AudioContext || window.webkitAudioContext)(); this.g = this.ac.createGain(); this.g.gain.value = 0.45; this.g.connect(this.ac.destination); }
        else if (this.ac.state === 'suspended') this.ac.resume();
      } catch (e) { this.ac = null; }
    },
    tone(f0, f1, dur, type, vol, delay = 0) {
      const a = this.ac, t = a.currentTime + delay, o = a.createOscillator(), g = a.createGain();
      o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(g); g.connect(this.g); o.start(t); o.stop(t + dur + 0.02);
    },
    noise(dur, vol, freq, type = 'lowpass') {
      const a = this.ac, len = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
      s.buffer = buf; f.type = type; f.frequency.value = freq; g.gain.value = vol; s.connect(f); f.connect(g); g.connect(this.g); s.start();
    },
    play(n, v = 1) {
      if (!this.ac || !this.on || v <= 0.02) return;
      try {
        switch (n) {
          case 'jump': this.tone(260, 520, 0.12, 'square', 0.06 * v); break;
          case 'boing': this.tone(180, 720, 0.25, 'sine', 0.2 * v); break;
          case 'hit': this.noise(0.15, 0.5 * v, 900); this.tone(160, 60, 0.15, 'sine', 0.35 * v); break;
          case 'boom': this.noise(0.8, 0.9 * v, 500); this.tone(90, 30, 0.6, 'sine', 0.6 * v); break;
          case 'break': this.noise(0.25, 0.35 * v, 1800, 'bandpass'); break;
          case 'whoosh': this.noise(0.12, 0.25 * v, 2500, 'highpass'); break;
          case 'zap': this.tone(900, 120, 0.25, 'sawtooth', 0.12 * v); break;
          case 'place': this.tone(320, 300, 0.08, 'triangle', 0.25 * v); break;
          case 'pick': this.tone(660, 990, 0.1, 'triangle', 0.2 * v); this.tone(990, 1320, 0.12, 'triangle', 0.18 * v, 0.08); break;
          case 'die': this.tone(500, 60, 0.7, 'sawtooth', 0.15 * v); this.noise(0.5, 0.3 * v, 700); break;
          case 'go': [523, 659, 784].forEach((f, i) => this.tone(f, f, 0.18, 'square', 0.08, i * 0.1)); break;
          case 'tick': this.tone(880, 880, 0.08, 'square', 0.06); break;
          case 'win': [523, 659, 784, 1047].forEach((f, i) => this.tone(f, f * 1.01, 0.3, 'triangle', 0.18, i * 0.13)); break;
          case 'crumble': this.noise(0.4, 0.2 * v, 400); break;
        }
      } catch (e) { /* audio is optional */ }
    }
  };

  // ---------------- state ----------------
  let mode = 'attract';       // attract | solo | online
  let sim = null, net = null, myId = 0;
  let world = null;           // the object the renderer reads: a Sim, or net.state
  let acc = 0, specIdx = 0, lastPhase = '', lastCount = -1, bannerT = 0, alignCam = true;
  let camYaw = 0, camPitch = -0.2, camDist = 6.5;
  const camT = new T.Vector3(0, 5, 0);
  const keys = {}; let useHeld = false, useLatch = false, locked = false;
  const touchMove = { x: 0, y: 0 };

  const findP = id => world && world.players.find(p => p.id === id);
  const me = () => findP(myId);
  const pName = id => { const p = findP(id); return p ? p.name : 'Someone'; };

  function startAttract() {
    mode = 'attract'; myId = 0; leaveNet();
    sim = new S.Sim({ bots: 8 }); world = sim; acc = 0;
    $('menu').hidden = false; $('hud').hidden = true; $('touch').hidden = true; $('pause').hidden = true;
  }
  function startSolo() {
    Snd.init();
    const name = playerName();
    leaveNet();
    sim = new S.Sim({ bots: +$('bots').value, map: +$('mapSel').value }); world = sim;
    myId = sim.addPlayer(name, false).id; mode = 'solo'; acc = 0;
    enterGame();
  }
  function startOnline() {
    Snd.init();
    const name = playerName();
    leaveNet();
    sim = null; net = new Net(name, wsLink()); world = net.state; mode = 'online'; myId = 0;
    rebuildBlocks([]);
    enterGame();
  }
  function enterGame() {
    $('menu').hidden = true; $('hud').hidden = false; $('touch').hidden = !isTouch; $('pause').hidden = true;
    $('feed').innerHTML = ''; specIdx = 0; lastPhase = ''; camPitch = -0.2;
    if (!isTouch) tryLock();
  }
  function saveName(n) { try { localStorage.setItem('lavaName', n); } catch (e) { } }
  try { const n = localStorage.getItem('lavaName'); if (n) $('nm').value = n; } catch (e) { }

  // ---------------- online client ----------------
  class Net {
    constructor(name, link) {
      this.state = { phase: 'wait', timer: 0, lava: -3, mapIdx: 0, top: 54, winner: 0, blocks: [], items: [], proj: [], players: [] };
      this.pm = new Map(); this.evq = []; this.rtt = 80; this.sendT = 0; this.pingT = 0; this.snapMe = true; this.lastHitN = -1;
      this.pred = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, ground: null, input: {}, boots: 0, kb: 0, dbl: false, jumpHeld: false };
      this.link = link; this.opened = false;
      link.onopen = () => { this.opened = true; this.send({ type: 'join', name }); };
      link.onmsg = m => { try { this.onMsg(m); } catch (e) { console.error(e); } };
      link.onclose = why => {
        if (net !== this) return;
        if (!this.opened) { startAttract(); menuStatus(why || 'Could not connect to that room.', true); return; }
        banner('Disconnected', why || 'The host left or the connection dropped'); setTimeout(() => net === this && startAttract(), 2500);
      };
    }
    send(o) { this.link.send(o); }
    close() { this.link.close(); }
    onMsg(m) {
      const st = this.state; this.got = this.got || {}; this.got[m.type] = (this.got[m.type] || 0) + 1;
      if (m.type === 'welcome') { myId = m.id; this.roster(m.roster); if (m.room) setRoomChip(m.room); if (m.phase === 'play') banner('Round in progress', 'You join in next round · click to spectate'); }
      else if (m.type === 'full') { this.opened = false; this.link.onclose('That room is full.'); }
      else if (m.type === 'round') {
        st.blocks = m.blocks; st.mapIdx = m.map; st.top = m.top; st.items = []; st.proj = [];
        this.snapMe = true; this.evq.push({ t: 'round' });
      } else if (m.type === 'pong') this.rtt = this.rtt * 0.7 + (performance.now() - m.t) * 0.3;
      else if (m.type === 'snap') {
        Object.assign(st, { phase: m.phase, timer: m.timer, lava: m.lava, mapIdx: m.map, top: m.top, winner: m.winner });
        if (m.r) this.roster(m.r);
        const seen = new Set(), now = performance.now();
        for (const a of m.p) {
          let p = this.pm.get(a[0]);
          if (!p) { p = { id: a[0], name: 'Player', color: '#ffffff', kills: 0, wins: 0, rx: a[1], ry: a[2], rz: a[3] }; this.pm.set(a[0], p); }
          Object.assign(p, { sx: a[1], sy: a[2], sz: a[3], vx: a[4], vy: a[5], vz: a[6], syaw: a[7], pitch: a[8], alive: !!a[9], tool: S.TOOL_IDX[a[10]] || null, uses: a[11],
            boots: a[12], kb: a[13], hitN: a[14], onGround: !!a[15], inRound: !!a[16], st: now });
          if (p.yaw === undefined) p.yaw = p.syaw;
          seen.add(a[0]);
        }
        for (const id of [...this.pm.keys()]) if (!seen.has(id)) this.pm.delete(id);
        st.players = [...this.pm.values()];
        st.items = m.i.map(a => ({ id: a[0], t: S.ITEMS[a[1]], x: a[2], y: a[3], z: a[4] }));
        st.proj = m.b.map(a => ({ id: a[0], x: a[1], y: a[2], z: a[3] }));
        for (const e of m.e || []) {
          if (e.t === 'rm') { const i = st.blocks.findIndex(b => b.id === e.id); if (i >= 0) { st.blocks[i].dead = true; st.blocks.splice(i, 1); } }
          else if (e.t === 'add') st.blocks.push(e.b);
          this.evq.push(e);
        }
      }
    }
    roster(r) {
      for (const o of r) { let p = this.pm.get(o.id); if (!p) { p = { id: o.id, alive: false, rx: 0, ry: -50, rz: 0 }; this.pm.set(o.id, p); } Object.assign(p, o); }
      this.state.players = [...this.pm.values()];
    }
    update(dt, inp) {
      this.sendT -= dt; this.pingT -= dt;
      if (this.sendT <= 0) { this.sendT = 1 / 30; this.send(Object.assign({ type: 'in' }, inp)); useLatch = false; }
      if (this.pingT <= 0) { this.pingT = 2; this.send({ type: 'ping', t: performance.now() }); }
      const now = performance.now();
      for (const p of this.state.players) {
        if (p.sx === undefined) continue;
        const ext = Math.min(0.12, (now - p.st) / 1000);
        const k = Math.min(1, dt * 14);
        p.rx += (p.sx + p.vx * ext - p.rx) * k; p.ry += (p.sy + p.vy * ext - p.ry) * k; p.rz += (p.sz + p.vz * ext - p.rz) * k;
        p.yaw = lerpAng(p.yaw, p.syaw, k);
        if (Math.hypot(p.sx - p.rx, p.sy - p.ry, p.sz - p.rz) > 6) { p.rx = p.sx; p.ry = p.sy; p.rz = p.sz; }
      }
      // client-side prediction for our own player
      const s = this.pm.get(myId), P = this.pred;
      if (!s || !s.alive || s.sx === undefined) { this.snapMe = true; return; }
      if (this.snapMe) { Object.assign(P, { x: s.sx, y: s.sy, z: s.sz, vx: 0, vy: 0, vz: 0 }); this.snapMe = false; this.lastHitN = s.hitN; }
      if (s.hitN !== this.lastHitN) { this.lastHitN = s.hitN; P.vx = s.vx; P.vy = s.vy; P.vz = s.vz; P.kb = 0.5; P.ground = null; }
      P.input = inp; P.yaw = inp.yaw; P.pitch = inp.pitch; P.boots = s.boots;
      this.acc = (this.acc || 0) + dt;
      while (this.acc >= 1 / 60) { this.acc -= 1 / 60; S.movePlayer(P, 1 / 60, this.state.blocks); if (P.kb > 0) P.kb -= 1 / 60; if (P.jumped) Snd.play('jump', 0.7); }
      const lead = Math.min(0.2, this.rtt / 2000 + 0.03);
      const tx = s.sx + s.vx * lead, ty = s.sy + s.vy * lead, tz = s.sz + s.vz * lead;
      const err = Math.hypot(tx - P.x, ty - P.y, tz - P.z);
      if (err > 4) { P.x = tx; P.y = ty; P.z = tz; }
      else { const k = Math.min(1, dt * (P.kb > 0 ? 8 : 2.5)); P.x += (tx - P.x) * k; P.z += (tz - P.z) * k; if (err > 0.6) P.y += (ty - P.y) * k; }
      s.rx = P.x; s.ry = P.y; s.rz = P.z; s.yaw = P.yaw;
    }
  }
  // ---------------- transports ----------------
  function wsLink() {
    const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
    const L = { send: o => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); }, close: () => { try { ws.close(); } catch (e) { } } };
    ws.onopen = () => L.onopen && L.onopen();
    ws.onmessage = e => { try { L.onmsg(JSON.parse(e.data)); } catch (err) { } };
    ws.onclose = () => L.onclose && L.onclose();
    return L;
  }
  // Peer-to-peer rooms: the host's browser runs the arena; PeerJS's free public service only introduces players.
  const PREFIX = 'lavaroyale-v1-', PUB_SLOTS = 16, MAX_HUMANS = 12;
  const SITE = 'https://ashwinjecku27.github.io/lava-royale/';
  const PEER_OPTS = Object.assign({ debug: 0, config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }, { urls: 'stun:global.stun.twilio.com:3478' }] } }, window.LAVA_PEER_OPTS || {});
  function makePeer(id) {
    return new Promise((res, rej) => {
      if (!window.Peer) return rej({ type: 'no-lib' });
      let p; try { p = id ? new Peer(id, PEER_OPTS) : new Peer(PEER_OPTS); } catch (e) { return rej(e); }
      const to = setTimeout(() => { rej({ type: 'timeout' }); p.destroy(); }, 12000);
      p.on('open', () => { clearTimeout(to); res(p); });
      p.on('error', e => { clearTimeout(to); rej(e); });
    });
  }
  const netErr = e => e && e.type === 'unavailable-id' ? 'That room code is taken.' : e && e.type === 'peer-unavailable' ? 'No room with that code. Check the code, or the host may have left.'
    : `Couldn't reach the matchmaking service.${location.href.startsWith(SITE) ? ' Check your connection.' : ' Play online at ' + SITE}`;
  function peerLink(peer, id, name) {
    const L = { send: o => { if (conn.open) conn.send(o); }, close: () => { try { conn.close(); } catch (e) { } try { peer.destroy(); } catch (e) { } } };
    const conn = peer.connect(id, { reliable: true, metadata: { name } });
    let done = false;
    const fail = why => { if (done) return; done = true; L.close(); L.onclose && L.onclose(why); };
    const to = setTimeout(() => !conn.open && fail("Couldn't connect to that room. The host's network may block direct connections."), 15000);
    conn.on('open', () => { clearTimeout(to); L.onopen && L.onopen(); });
    conn.on('data', m => L.onmsg && L.onmsg(m));
    conn.on('close', () => fail());
    conn.on('error', () => fail());
    peer.on('error', e => { if (e.type === 'peer-unavailable') fail(netErr(e)); });
    return L;
  }
  class Host {
    constructor(sim, peer, code, isPublic, roomName) {
      Object.assign(this, { sim, peer, code, isPublic, roomName, conns: new Set(), pending: [], rosterDirty: true, tick: 0 });
      peer.on('connection', c => this.accept(c));
      peer.on('disconnected', () => { if (host === this) setTimeout(() => { try { peer.reconnect(); } catch (e) { } }, 1500); });
    }
    info() { return { type: 'info', name: this.roomName, players: this.sim.players.filter(p => !p.bot).length, max: MAX_HUMANS, map: S.MAPS[this.sim.mapIdx], phase: this.sim.phase }; }
    roundMsg() { return { type: 'round', map: this.sim.mapIdx, top: this.sim.top, blocks: this.sim.blocks.filter(b => !b.dead).map(b => ({ id: b.id, x: b.x, y: b.y, z: b.z, hx: b.hx, hy: b.hy, hz: b.hz, t: b.t })) }; }
    accept(c) {
      if (c.metadata && c.metadata.probe) { c.on('open', () => { c.send(this.info()); setTimeout(() => c.close(), 2000); }); return; }
      c.on('data', m => this.onMsg(c, m));
      c.on('close', () => this.drop(c)); c.on('error', () => this.drop(c));
    }
    onMsg(c, m) {
      if (!m || typeof m !== 'object') return;
      const sim = this.sim;
      if (m.type === 'join' && !c.player) {
        if (sim.players.filter(p => !p.bot).length >= MAX_HUMANS) { c.send({ type: 'full' }); return setTimeout(() => c.close(), 500); }
        const name = String(m.name || 'Player').replace(/[^\p{L}\p{N} _\-.]/gu, '').trim().slice(0, 16) || 'Player';
        c.player = sim.addPlayer(name, false); this.conns.add(c);
        const bot = sim.players.find(p => p.bot && !p.alive);
        if (bot && sim.players.length > Math.max(sim.botTarget, 2)) sim.removePlayer(bot.id);
        c.send({ type: 'welcome', id: c.player.id, roster: sim.roster(), room: this.code, phase: sim.phase });
        c.send(this.roundMsg());
        feed(`<b style="color:${esc(c.player.color)}">${esc(name)}</b> joined the room`);
      } else if (m.type === 'in' && c.player) {
        const i = c.player.input, num = (v, lo, hi) => { v = +v; return Number.isFinite(v) ? clamp(v, lo, hi) : 0; };
        i.mx = num(m.mx, -1, 1); i.mz = num(m.mz, -1, 1); i.yaw = num(m.yaw, -1e4, 1e4); i.pitch = num(m.pitch, -1.6, 1.6); i.jump = !!m.jump; i.use = !!m.use;
      } else if (m.type === 'ping') c.send({ type: 'pong', t: m.t });
    }
    drop(c) {
      if (!this.conns.has(c)) return;
      this.conns.delete(c);
      if (c.player) { this.sim.removePlayer(c.player.id); feed(`<b>${esc(c.player.name)}</b> left the room`); }
    }
    broadcast(o) { for (const c of this.conns) if (c.open) { try { c.send(o); } catch (e) { } } }
    afterStep(events) {
      for (const e of events) {
        if (e.t === 'round') { this.pending = []; this.broadcast(this.roundMsg()); }
        else if (e.t === 'roster') this.rosterDirty = true;
        else this.pending.push(e);
      }
      if (++this.tick % 3) return;
      const snap = this.sim.snapshot(); snap.type = 'snap'; snap.e = this.pending; this.pending = [];
      if (this.rosterDirty) { snap.r = this.sim.roster(); this.rosterDirty = false; }
      if (this.conns.size) this.broadcast(snap);
    }
    close() { for (const c of this.conns) { try { c.close(); } catch (e) { } } try { this.peer.destroy(); } catch (e) { } }
  }
  let host = null;
  const CODE_CH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  async function startHost() {
    Snd.init();
    const name = playerName(), isPublic = $('pubRoom').checked;
    menuStatus('Opening your room…'); setBusy(true);
    let peer = null, code = '';
    try {
      if (isPublic) {
        for (let n = 1; n <= PUB_SLOTS && !peer; n++) {
          try { peer = await makePeer(PREFIX + 'pub' + n); code = 'PUB' + n; } catch (e) { if (e.type !== 'unavailable-id') throw e; }
        }
        if (!peer) throw { type: 'full-list' };
      } else {
        for (let k = 0; k < 4 && !peer; k++) {
          code = Array.from({ length: 5 }, () => CODE_CH[Math.floor(Math.random() * CODE_CH.length)]).join('');
          try { peer = await makePeer(PREFIX + code.toLowerCase()); } catch (e) { if (e.type !== 'unavailable-id') throw e; }
        }
        if (!peer) throw { type: 'timeout' };
      }
    } catch (e) {
      setBusy(false); menuStatus(e.type === 'full-list' ? 'All public room slots are busy. Host a private room instead.' : netErr(e), true); return;
    }
    setBusy(false); menuStatus('');
    leaveNet();
    sim = new S.Sim({ bots: +$('bots').value, map: +$('mapSel').value }); world = sim;
    myId = sim.addPlayer(name, false).id; mode = 'host'; acc = 0; hostLast = performance.now();
    host = new Host(sim, peer, code, isPublic, `${name}'s room`);
    setRoomChip(code);
    enterGame();
    banner(`Room ${code}`, 'Share the invite link so friends can join');
  }
  async function joinRoom(codeIn) {
    Snd.init();
    const code = String(codeIn || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!code) { menuStatus('Type a room code first.', true); $('code').focus(); return; }
    menuStatus(`Joining room ${code}…`); setBusy(true);
    let peer;
    try { peer = await makePeer(); } catch (e) { setBusy(false); menuStatus(netErr(e), true); return; }
    setBusy(false);
    leaveNet();
    const link = peerLink(peer, PREFIX + code.toLowerCase(), playerName());
    sim = null; net = new Net(playerName(), link); world = net.state; mode = 'online'; myId = 0;
    rebuildBlocks([]); setRoomChip(code);
    enterGame();
    banner('Connecting…', `Room ${code}`);
  }
  async function browseRooms() {
    const list = $('rooms'); $('bRefresh').disabled = true;
    list.innerHTML = '<p class="note">Looking for public rooms…</p>';
    let peer;
    try { peer = await makePeer(); } catch (e) { list.innerHTML = `<p class="note">${esc(netErr(e))}</p>`; $('bRefresh').disabled = false; return; }
    const found = new Map();
    const render = final => {
      const rows = [...found.values()].sort((a, b) => b.players - a.players);
      list.innerHTML = rows.length ? rows.map(r => `<div class="room"><div><b>${esc(r.name)}</b><small>${esc(r.map)} · ${r.players | 0}/${r.max | 0} players</small></div><button data-code="${esc(r.code)}"${r.players >= r.max ? ' disabled' : ''}>Join</button></div>`).join('')
        : `<p class="note">${final ? 'No public rooms right now. Host one and invite friends!' : 'Looking for public rooms…'}</p>`;
    };
    for (let n = 1; n <= PUB_SLOTS; n++) {
      const c = peer.connect(PREFIX + 'pub' + n, { metadata: { probe: true } });
      c.on('data', m => { if (m && m.type === 'info') { found.set(n, Object.assign(m, { code: 'PUB' + n })); render(false); } try { c.close(); } catch (e) { } });
    }
    setTimeout(() => { try { peer.destroy(); } catch (e) { } render(true); $('bRefresh').disabled = false; }, 6000);
  }
  function leaveNet() { if (net) { const n = net; net = null; n.close(); } if (host) { const h = host; host = null; h.close(); } setRoomChip(''); }
  function playerName() { const n = ($('nm').value.trim() || 'Player').slice(0, 16); saveName(n); return n; }
  function menuStatus(t, bad) { const el = $('status'); el.textContent = t; el.classList.toggle('bad', !!bad); }
  function setBusy(b) { for (const id of ['bSolo', 'bHost', 'bJoin']) $(id).disabled = b; }
  function inviteUrl(code) { return (location.href.startsWith('http') ? location.origin + location.pathname : SITE) + '?room=' + encodeURIComponent(code); }
  function setRoomChip(code) {
    $('roomChip').hidden = !code;
    if (code) { $('roomCode').textContent = code; $('bCopy').textContent = 'Copy invite link'; }
  }

  function lerpAng(a, b, k) { let d = b - a; while (d > Math.PI) d -= 6.2832; while (d < -Math.PI) d += 6.2832; return a + d * k; }

  // ---------------- events → effects ----------------
  function camDistTo(x, y, z) { return camera.position.distanceTo(new T.Vector3(x, y, z)); }
  const vol = (x, y, z) => clamp(1 - camDistTo(x, y, z) / 45, 0, 1);
  function handleEvent(e) {
    switch (e.t) {
      case 'round': rebuildBlocks(world.blocks); $('feed').innerHTML = '';
        for (const [, m] of itemMeshes) scene.remove(m); itemMeshes.clear();
        if (mode !== 'attract') banner(S.MAPS[world.mapIdx], 'Get ready to climb'); specIdx = 0; alignCam = true; break;
      case 'rm': { const m = blockMeshes.get(e.id); if (m) Snd.play('break', vol(m.position.x, m.position.y, m.position.z)); removeBlockMesh(e.id); break; }
      case 'add': if (!blockMeshes.has(e.b.id)) addBlockMesh(e.b); burst(e.b.x, e.b.y, e.b.z, 8, 0xf0c66b, 3, 0.15, 1); Snd.play('place', vol(e.b.x, e.b.y, e.b.z)); break;
      case 'crumble': shaking.set(e.id, 0.8); { const m = blockMeshes.get(e.id); if (m) Snd.play('crumble', vol(m.position.x, m.position.y, m.position.z)); } break;
      case 'boom': {
        const fl = new T.Mesh(new T.SphereGeometry(1, 16, 12), new T.MeshBasicMaterial({ color: 0xffa030, transparent: true, blending: T.AdditiveBlending, depthWrite: false }));
        fl.position.set(e.x, e.y, e.z); addFx(fl, 0.45, k => { fl.scale.setScalar(0.5 + (1 - k) * 4.5); fl.material.opacity = k; });
        burst(e.x, e.y, e.z, 50, 0xff7a20, 9, 0.35, 3); burst(e.x, e.y, e.z, 20, 0xffe080, 6, 0.25, 2); ring(e.x, e.y, e.z, 0xffb040, 0.5, 5, 0.5);
        const v = vol(e.x, e.y, e.z); Snd.play('boom', v); shake = Math.max(shake, v * 0.6); break;
      }
      case 'hit': burst(e.x, e.y, e.z, 10, 0xffffff, 4, 0.12, 2); ring(e.x, e.y, e.z, 0xffffff, 0.3, 1.6, 0.25); Snd.play('hit', vol(e.x, e.y, e.z)); if (e.id === myId) shake = Math.max(shake, 0.35); break;
      case 'use': {
        const av = avatars.get(e.id); if (av) av.swing = 1;
        const v = vol(e.x, e.y, e.z);
        if (e.tool === 'blaster') {
          const len = 13, m = new T.Mesh(new T.CylinderGeometry(0.15, 0.6, len, 10, 1, true), new T.MeshBasicMaterial({ color: 0x6cf5d0, transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }));
          const d = new T.Vector3(e.dx, e.dy, e.dz); m.position.set(e.x + e.dx * len / 2, e.y + e.dy * len / 2, e.z + e.dz * len / 2);
          m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize()); addFx(m, 0.3, k => { m.material.opacity = k * 0.8; });
          Snd.play('zap', v);
        } else if (e.tool === 'bomb' || e.tool === 'punch' || e.tool === 'hammer') Snd.play('whoosh', v);
        else if (e.tool === 'drill') { burst(e.x + e.dx * 1.2, e.y + e.dy * 1.2, e.z + e.dz * 1.2, 8, 0x9ad1ff, 3, 0.1, 1); }
        break;
      }
      case 'die': {
        burst(e.x, e.y, e.z, 40, 0xff6a10, 6, 0.3, 6); ring(e.x, e.y + 0.1, e.z, 0xff8a30, 0.5, 3, 0.6);
        Snd.play('die', Math.max(0.3, vol(e.x, e.y, e.z)));
        feed(e.by ? `<b style="color:${esc(colorOf(e.by))}">${esc(pName(e.by))}</b> sent <b style="color:${esc(colorOf(e.id))}">${esc(pName(e.id))}</b> into the lava` : `<b style="color:${esc(colorOf(e.id))}">${esc(pName(e.id))}</b> melted`);
        if (e.id === myId && mode !== 'attract') banner('You melted!', e.by ? `Knocked in by ${pName(e.by)} · click to spectate others` : 'Click to switch who you watch');
        break;
      }
      case 'pick': { const p = findP(e.id); if (p) { const x = p.rx ?? p.x, y = p.ry ?? p.y, z = p.rz ?? p.z; ring(x, y - 0.8, z, TOOL_COL[e.item], 0.4, 1.4, 0.4); } if (e.id === myId) Snd.play('pick'); break; }
      case 'go': if (mode !== 'attract') { banner('The floor is lava!', 'Climb!'); Snd.play('go'); } break;
      case 'end': if (mode !== 'attract') {
        const w = e.winner; if (w === myId) { banner('You win!', 'Last one standing'); Snd.play('win'); }
        else banner(w ? `${pName(w)} wins!` : 'Everybody melted', 'Next map in a few seconds');
      } break;
      case 'bounce': { const p = findP(e.id); if (p) Snd.play('boing', vol(p.x, p.y, p.z) * 0.8); break; }
      case 'fizz': burst(e.x, e.y, e.z, 12, 0xff6a10, 3, 0.2, 3); break;
    }
  }
  const colorOf = id => { const p = findP(id); return p ? p.color : '#fff'; };
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function feed(html) {
    const d = document.createElement('div'); d.innerHTML = html; const f = $('feed'); f.prepend(d);
    while (f.children.length > 5) f.lastChild.remove();
    setTimeout(() => { d.style.opacity = '0'; setTimeout(() => d.remove(), 700); }, 6000);
  }
  function banner(title, sub) { $('banner').innerHTML = esc(title) + (sub ? `<small>${esc(sub)}</small>` : ''); $('banner').style.opacity = '1'; bannerT = 2.6; }

  // ---------------- input ----------------
  function tryLock() { try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => { }); } catch (e) { } }
  addEventListener('keydown', e => {
    if (mode === 'attract' || document.activeElement && document.activeElement.tagName === 'INPUT') return;
    keys[e.code] = true;
    if (e.code === 'Space' || e.code === 'Tab' || e.code.startsWith('Arrow')) e.preventDefault();
    if (e.code === 'KeyF' || e.code === 'KeyE') { useHeld = true; useLatch = true; }
    if (e.code === 'Tab') $('scores').hidden = false;
    if (e.code === 'KeyM') toggleMute();
    if (e.code === 'Escape' && !locked) togglePause();
  });
  addEventListener('keyup', e => { keys[e.code] = false; if (e.code === 'KeyF' || e.code === 'KeyE') useHeld = false; if (e.code === 'Tab') $('scores').hidden = true; });
  document.addEventListener('pointerlockchange', () => {
    const was = locked; locked = document.pointerLockElement === canvas;
    if (was && !locked && mode !== 'attract' && $('menu').hidden) togglePause(true);
  });
  let drag = null;
  canvas.addEventListener('mousedown', e => {
    if (mode === 'attract') return;
    Snd.init();
    if (!locked) { drag = { x: e.clientX, y: e.clientY, moved: 0 }; if (!isTouch) tryLock(); }
    if (e.button === 0 && (locked || mode !== 'attract')) { useHeld = true; useLatch = true; }
    if (spectating() && e.button === 0) specIdx++;
  });
  addEventListener('mouseup', e => { if (e.button === 0) useHeld = false; drag = null; });
  addEventListener('mousemove', e => {
    if (mode === 'attract') return;
    if (Math.abs(e.movementX) > 250 || Math.abs(e.movementY) > 250) return;   // Chrome reports a bogus jump when pointer lock starts
    if (locked || drag) { camYaw -= e.movementX * 0.0024; camPitch = clamp(camPitch - e.movementY * 0.0024, -1.35, 1.2); }
  });
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  addEventListener('wheel', e => { if (mode !== 'attract') camDist = clamp(camDist + Math.sign(e.deltaY) * 0.6, 3, 12); }, { passive: true });
  // touch
  let stickId = null, lookId = null, stickO = null, lookP = null;
  canvas.addEventListener('touchstart', e => {
    Snd.init();
    for (const t of e.changedTouches) {
      if (t.clientX < innerWidth * 0.42 && stickId === null) { stickId = t.identifier; stickO = { x: t.clientX, y: t.clientY }; }
      else if (lookId === null) { lookId = t.identifier; lookP = { x: t.clientX, y: t.clientY }; if (spectating()) specIdx++; }
    }
    e.preventDefault();
  }, { passive: false });
  canvas.addEventListener('touchmove', e => {
    for (const t of e.changedTouches) {
      if (t.identifier === stickId) { const dx = t.clientX - stickO.x, dy = t.clientY - stickO.y, l = Math.max(50, Math.hypot(dx, dy)); touchMove.x = dx / l; touchMove.y = -dy / l; $('knob').style.transform = `translate(${touchMove.x * 40}px,${-touchMove.y * 40}px)`; }
      else if (t.identifier === lookId) { camYaw -= (t.clientX - lookP.x) * 0.006; camPitch = clamp(camPitch - (t.clientY - lookP.y) * 0.006, -1.35, 1.2); lookP = { x: t.clientX, y: t.clientY }; }
    }
    e.preventDefault();
  }, { passive: false });
  const tEnd = e => { for (const t of e.changedTouches) { if (t.identifier === stickId) { stickId = null; touchMove.x = touchMove.y = 0; $('knob').style.transform = ''; } if (t.identifier === lookId) lookId = null; } };
  canvas.addEventListener('touchend', tEnd); canvas.addEventListener('touchcancel', tEnd);
  const holdBtn = (el, on, off) => { el.addEventListener('touchstart', e => { e.preventDefault(); Snd.init(); on(); }, { passive: false }); el.addEventListener('touchend', e => { e.preventDefault(); off(); }); el.addEventListener('mousedown', on); el.addEventListener('mouseup', off); };
  holdBtn($('bJump'), () => { keys.TouchJump = true; }, () => { keys.TouchJump = false; });
  holdBtn($('bUse'), () => { useHeld = true; useLatch = true; }, () => { useHeld = false; });

  function spectating() { const m = me(); return mode !== 'attract' && (!m || !m.alive); }
  function toggleMute() { Snd.on = !Snd.on; $('bMute').textContent = Snd.on ? 'Sound on' : 'Sound off'; }
  function togglePause(force) {
    if (mode === 'attract') return;
    const show = force === true ? true : $('pause').hidden;
    $('pause').hidden = !show;
  }
  $('bSolo').onclick = startSolo;
  $('bOnline').onclick = startOnline;
  $('bHost').onclick = startHost;
  $('bJoin').onclick = () => joinRoom($('code').value);
  $('code').addEventListener('keydown', e => { if (e.key === 'Enter') joinRoom($('code').value); });
  $('bRefresh').onclick = browseRooms;
  $('rooms').addEventListener('click', e => { const b = e.target.closest('button[data-code]'); if (b) joinRoom(b.dataset.code); });
  $('bCopy').onclick = () => {
    const url = inviteUrl($('roomCode').textContent);
    const ok = () => { $('bCopy').textContent = 'Link copied!'; setTimeout(() => $('bCopy').textContent = 'Copy invite link', 2000); };
    try { navigator.clipboard.writeText(url).then(ok, () => prompt0(url)); } catch (e) { prompt0(url); }
  };
  const prompt0 = url => { $('bCopy').textContent = url; };
  { const q = new URLSearchParams(location.search).get('room');
    if (q) { $('code').value = q.toUpperCase(); menuStatus(`You're invited to room ${q.toUpperCase()}. Pick a name and press Join.`); $('bJoin').classList.add('go'); } }
  setTimeout(browseRooms, 600);
  $('bResume').onclick = () => { $('pause').hidden = true; if (!isTouch) tryLock(); };
  $('bQuit').onclick = () => { try { document.exitPointerLock(); } catch (e) { } startAttract(); };
  $('bLeave').onclick = () => { try { document.exitPointerLock(); } catch (e) { } startAttract(); };
  $('bMute').onclick = toggleMute;
  $('bScores').onclick = () => { $('scores').hidden = !$('scores').hidden; };
  canvas.addEventListener('click', () => { if (mode !== 'attract' && !locked && !isTouch) tryLock(); });

  // Online is offered only when this page is served by the game server.
  fetch('api/ping').then(r => r.ok ? r.json() : null).then(j => {
    if (j && j.lava) { $('bOnline').hidden = false; $('bOnline').disabled = false; $('onlineNote').hidden = false; $('onlineNote').textContent = `Server online · ${j.humans} player${j.humans === 1 ? '' : 's'} in the arena`; }
    else throw 0;
  }).catch(() => { });

  function readInput() {
    let kx = 0, kz = 0;
    if (keys.KeyW || keys.ArrowUp) kz += 1; if (keys.KeyS || keys.ArrowDown) kz -= 1;
    if (keys.KeyD || keys.ArrowRight) kx += 1; if (keys.KeyA || keys.ArrowLeft) kx -= 1;
    kx += touchMove.x; kz += touchMove.y;
    const l = Math.hypot(kx, kz); if (l > 1) { kx /= l; kz /= l; }
    // world-space wish from camera, then re-express relative to aim yaw
    const sy = Math.sin(camYaw), cy = Math.cos(camYaw);
    const wx = -sy * kz + cy * kx, wz = -cy * kz - sy * kx;
    const a = aim();
    const ay = Math.sin(a.yaw), ac = Math.cos(a.yaw);
    return { mx: wx * ac - wz * ay, mz: -wx * ay - wz * ac, yaw: a.yaw, pitch: a.pitch, jump: !!(keys.Space || keys.TouchJump), use: useHeld || useLatch };
  }
  const fwd = (y, p) => new T.Vector3(-Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p));
  let camActualDist = camDist;
  function aim() {
    const p = me(); if (!p) return { yaw: camYaw, pitch: camPitch };
    const f = fwd(camYaw, camPitch), o = camera.position.clone().addScaledVector(f, camActualDist);
    const h = S.raycast(world.blocks, o.x, o.y, o.z, f.x, f.y, f.z, 80);
    const P = o.addScaledVector(f, h ? h.t : 60);
    const px = p.rx ?? p.x, py = p.ry ?? p.y, pz = p.rz ?? p.z;
    const dx = P.x - px, dy = P.y - (py + 0.6), dz = P.z - pz;
    return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
  }

  // ---------------- per-frame sync ----------------
  function syncScene(dt, alpha) {
    const seen = new Set();
    for (const p of world.players) {
      let av = avatars.get(p.id);
      if (!av || av.name !== p.name || av.color !== p.color) { if (av) scene.remove(av.g); av = makeAvatar(p); av.name = p.name; av.color = p.color; avatars.set(p.id, av); }
      seen.add(p.id);
      av.g.visible = !!p.alive;
      if (!p.alive) continue;
      let x, y, z;
      if (mode === 'online') { x = p.rx; y = p.ry; z = p.rz; }
      else { x = p._px === undefined ? p.x : p._px + (p.x - p._px) * alpha; y = p._py === undefined ? p.y : p._py + (p.y - p._py) * alpha; z = p._pz === undefined ? p.z : p._pz + (p.z - p._pz) * alpha; }
      p.rx = x; p.ry = y; p.rz = z;
      av.g.position.set(x, y, z);
      av.g.rotation.y = lerpAng(av.g.rotation.y, p.yaw, Math.min(1, dt * 20));
      const grounded = mode === 'online' ? p.onGround : !!p.ground;
      if (grounded && !av.wasGround) av.land = 1;
      av.wasGround = grounded;
      const sp = Math.hypot(p.vx || 0, p.vz || 0);
      av.phase += dt * (6 + sp * 1.6);
      const walk = grounded ? Math.min(1, sp / 6) : 0;
      av.feet[0].position.z = -0.05 + Math.sin(av.phase) * 0.28 * walk; av.feet[1].position.z = -0.05 - Math.sin(av.phase) * 0.28 * walk;
      av.feet[0].position.y = av.feet[1].position.y = grounded ? -0.78 : -0.62;
      av.land = Math.max(0, av.land - dt * 5);
      const sq = 1 - av.land * 0.18 + (grounded ? Math.abs(Math.sin(av.phase)) * 0.04 * walk : 0.05);
      av.bodyG.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
      av.bodyG.rotation.x = clamp((p.pitch || 0) * 0.25, -0.3, 0.3);
      if (av.tool !== p.tool) { av.hand.clear(); if (p.tool) av.hand.add(toolMesh(p.tool)); av.tool = p.tool; }
      av.swing = Math.max(0, av.swing - dt * 5);
      av.hand.rotation.x = -Math.sin(av.swing * Math.PI) * 1.4;
      av.footMat.emissive.setHex(p.boots > 0 ? 0x8a3cff : 0x000000);
      av.tag.visible = p.id !== myId;
    }
    for (const [id, av] of avatars) if (!seen.has(id)) { scene.remove(av.g); avatars.delete(id); }
    // items
    const iseen = new Set(), t = performance.now() / 1000;
    for (const it of world.items) {
      let m = itemMeshes.get(it.id); if (!m) { m = makeItem(it); itemMeshes.set(it.id, m); }
      iseen.add(it.id); m.position.set(it.x, it.y + Math.sin(t * 2.5 + it.id) * 0.15, it.z); m.userData.spin.rotation.y = t * 2;
    }
    for (const [id, m] of itemMeshes) if (!iseen.has(id)) { scene.remove(m); itemMeshes.delete(id); }
    const bseen = new Set();
    for (const b of world.proj) {
      let m = bombMeshes.get(b.id); if (!m) { m = toolMesh('bomb'); scene.add(m); bombMeshes.set(b.id, m); }
      bseen.add(b.id); m.position.set(b.x, b.y, b.z); m.rotation.x += dt * 8;
      if (Math.random() < 0.5) sparks.spawn(b.x, b.y + 0.3, b.z, 0, 1, 0, 0.08, 0xffd060, 0.3, 0.1);
    }
    for (const [id, m] of bombMeshes) if (!bseen.has(id)) { scene.remove(m); bombMeshes.delete(id); }
    // crumbling blocks wobble
    for (const [id, tl] of shaking) {
      const m = blockMeshes.get(id); if (!m) { shaking.delete(id); continue; }
      const b = m.userData.b, k = Math.max(0, tl - dt); shaking.set(id, k);
      m.position.set(b.x + (Math.random() - 0.5) * 0.12, b.y + (Math.random() - 0.5) * 0.06, b.z + (Math.random() - 0.5) * 0.12);
    }
  }

  function camTarget() {
    if (mode === 'attract') return null;
    const m = me();
    if (m && m.alive) return m;
    const alive = world.players.filter(p => p.alive);
    return alive.length ? alive[((specIdx % alive.length) + alive.length) % alive.length] : null;
  }
  function updateCamera(dt) {
    const tp = camTarget();
    if (!tp) {
      // orbit the arena (menu background / nobody alive)
      const tt = performance.now() / 1000;
      const cy = Math.max(world.lava + 10, 12);
      camera.position.set(Math.cos(tt * 0.07) * 34, cy + 12, Math.sin(tt * 0.07) * 34);
      camera.lookAt(0, cy, 0); camActualDist = 30;
      return;
    }
    const goal = new T.Vector3(tp.rx ?? tp.x, (tp.ry ?? tp.y) + 0.9, tp.rz ?? tp.z);
    camT.lerp(goal, camT.distanceTo(goal) > 8 ? 1 : Math.min(1, dt * 18));
    const f = fwd(camYaw, camPitch), r = new T.Vector3(Math.cos(camYaw), 0, -Math.sin(camYaw));
    const piv = camT.clone().addScaledVector(r, 0.6);
    const h = S.raycast(world.blocks, piv.x, piv.y, piv.z, -f.x, -f.y, -f.z, camDist + 0.3);
    const d = h ? Math.max(0.9, h.t - 0.3) : camDist;
    camActualDist = camActualDist + (d - camActualDist) * (d < camActualDist ? 1 : Math.min(1, dt * 6));
    camera.position.copy(piv).addScaledVector(f, -camActualDist);
    if (shake > 0) { camera.position.x += (Math.random() - 0.5) * shake; camera.position.y += (Math.random() - 0.5) * shake; shake = Math.max(0, shake - dt * 2); }
    camera.rotation.set(camPitch, camYaw, 0);
  }

  // ---------------- HUD ----------------
  let hudT = 0;
  function updateHud(dt) {
    bannerT -= dt; if (bannerT <= 0) $('banner').style.opacity = '0';
    if (mode === 'attract') return;
    const ph = world.phase;
    if (ph === 'countdown') { const c = Math.ceil(world.timer); if (c !== lastCount && c > 0) { lastCount = c; banner(String(c), S.MAPS[world.mapIdx]); Snd.play('tick'); } }
    else lastCount = -1;
    lastPhase = ph;
    hudT -= dt; if (hudT > 0) return; hudT = 0.1;
    const part = world.players.filter(p => p.inRound !== false), alive = part.filter(p => p.alive);
    $('hMap').textContent = S.MAPS[world.mapIdx] || '';
    $('hAlive').textContent = `${alive.length} of ${part.length} still climbing`;
    const m = me();
    $('hLava').textContent = m && m.alive ? `${Math.max(0, (m.ry ?? m.y) - 0.9 - world.lava).toFixed(1)} m above the lava` : spectating() ? 'Spectating · click to switch' : '';
    // tool
    const tool = m && m.alive ? m.tool : null;
    $('tIc').style.background = '#' + (TOOL_COL[tool || 'punch']).toString(16).padStart(6, '0');
    $('tIc').textContent = tool ? TOOL_LET[tool] : 'P';
    $('tNm').textContent = tool ? S.TOOLS[tool].name : 'Fists';
    $('tTp').textContent = tool ? S.TOOLS[tool].tip : 'Punch to shove · grab glowing items';
    $('tPips').innerHTML = tool ? '<i></i>'.repeat(m.uses) : '';
    const bt = m && m.alive ? m.boots : 0;
    $('boots').hidden = !(bt > 0); if (bt > 0) $('boots').textContent = `Jump boots ${Math.ceil(bt)}s · double jump`;
    // height meter
    const lo = -3, hi = (world.top || 54) + 4, pct = v => clamp((v - lo) / (hi - lo) * 100, 0, 100);
    $('mLv').style.height = pct(world.lava) + '%';
    $('mDots').innerHTML = alive.map(p => `<div class="d${p.id === myId ? ' me' : ''}" style="bottom:${pct((p.ry ?? p.y) - 0.9).toFixed(1)}%;background:${esc(p.color)}"></div>`).join('');
    $('hint').hidden = locked || isTouch || !$('pause').hidden;
    $('cross').hidden = !(m && m.alive);
    if (!$('scores').hidden) {
      $('sBody').innerHTML = [...world.players].sort((a, b) => (b.wins - a.wins) || (b.kills - a.kills)).map(p =>
        `<tr><td><span class="sw" style="background:${esc(p.color)}"></span>${esc(p.name)}${p.bot ? ' <small>(bot)</small>' : ''}</td><td class="n">${p.wins | 0}</td><td class="n">${p.kills | 0}</td><td>${p.alive ? 'climbing' : 'out'}</td></tr>`).join('');
    }
  }
  function updateAimHelpers() {
    const m = me(); hl.visible = ghost.visible = false;
    if (!m || !m.alive || mode === 'attract') return;
    const x = m.rx ?? m.x, y = m.ry ?? m.y, z = m.rz ?? m.z, a = aim();
    const cp = Math.cos(a.pitch), d = { x: -Math.sin(a.yaw) * cp, y: Math.sin(a.pitch), z: -Math.cos(a.yaw) * cp };
    if (m.tool === 'drill') {
      const h = S.raycast(world.blocks, x, y + 0.6, z, d.x, d.y, d.z, 5.5);
      if (h) { hl.visible = true; hl.position.set(h.b.x, h.b.y, h.b.z); hl.scale.set(h.b.hx * 2 + 0.05, h.b.hy * 2 + 0.05, h.b.hz * 2 + 0.05); }
    } else if (m.tool === 'builder') {
      const grounded = mode === 'online' ? m.onGround : !!m.ground, feet = y - S.PH;
      ghost.visible = true; ghost.scale.set(2, 0.5, 2);
      if (grounded) ghost.position.set(x - Math.sin(a.yaw) * 2.3, feet + 0.9, z - Math.cos(a.yaw) * 2.3); else ghost.position.set(x, feet - 0.26, z);
    }
  }

  // ---------------- main loop ----------------
  let last = performance.now(), hostLast = 0;
  function stepLocal(dt) {
    acc += dt; const STEP = 1 / 60; let n = 0;
    const m = me();
    while (acc >= STEP && n < 12) {
      for (const p of sim.players) { p._px = p.x; p._py = p.y; p._pz = p.z; }
      if (m) { m.input = readInput(); useLatch = false; }
      sim.step(STEP); acc -= STEP; n++;
      if (m && m.jumped) Snd.play('jump', 0.7);
      const ev = sim.events.splice(0);
      if (host) host.afterStep(ev);
      for (const e of ev) handleEvent(e);
    }
    if (n === 12) acc = 0;
  }
  function hostStep() {
    if (mode !== 'host' || !sim) return;
    const now = performance.now(), dt = Math.min(0.2, (now - hostLast) / 1000); hostLast = now;
    stepLocal(dt);
  }
  try {   // browsers throttle timers in hidden tabs, but not in workers
    const w = new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),16)'], { type: 'text/javascript' })));
    w.onmessage = hostStep;
  } catch (e) { setInterval(hostStep, 16); }
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    const paused = mode === 'solo' && !$('pause').hidden;
    let alpha = 1;
    if (mode === 'online' && net) {
      net.update(dt, readInput());
      world = net.state;
      for (const e of net.evq.splice(0)) handleEvent(e);
    } else if (mode === 'host') {
      hostStep(); alpha = acc * 60;
    } else if (sim && !paused) {
      stepLocal(dt); alpha = acc * 60;
    }
    if (!world) return;
    syncScene(dt, alpha);
    if (alignCam && mode !== 'attract') { const m = me(); if (m && m.alive && (m.x !== undefined || m.sx !== undefined)) { camYaw = Math.atan2(m.sx ?? m.x, m.sz ?? m.z); camPitch = -0.2; alignCam = false; } }
    updateCamera(dt);
    updateAimHelpers();
    // lava, light, embers, sun follow the action
    const t = now / 1000; lavaMat.uniforms.t.value = t;
    lava.position.set(camera.position.x, world.lava, camera.position.z);
    const cx = camT.x, cz = camT.z;
    lavaLight.position.set(cx, world.lava + 3, cz);
    lavaLight.intensity = 2.6 + Math.sin(t * 3) * 0.3 + Math.sin(t * 7.3) * 0.2;
    sun.position.set(cx + 22, camT.y + 45, cz + 14); sun.target.position.set(cx, camT.y, cz);
    sky.position.copy(camera.position);
    for (let i = 0; i < EMB; i++) {
      const k = i * 3;
      embPos[k + 1] += embV[i] * dt; embPos[k] += Math.sin(t + i) * dt * 0.4;
      if (embPos[k + 1] > world.lava + 16 || embPos[k + 1] < world.lava - 1) {
        embPos[k] = camera.position.x + (Math.random() - 0.5) * 60; embPos[k + 2] = camera.position.z + (Math.random() - 0.5) * 60; embPos[k + 1] = world.lava + Math.random() * 2;
      }
    }
    embGeo.attributes.position.needsUpdate = true;
    debris.update(dt); sparks.update(dt);
    for (let i = fx.length - 1; i >= 0; i--) { const f = fx[i]; f.life -= dt; if (f.life <= 0) { scene.remove(f.mesh); f.mesh.geometry.dispose(); fx.splice(i, 1); } else f.fn(f.life / f.l0); }
    updateHud(dt);
    renderer.render(scene, camera);
  }
  function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
  addEventListener('resize', resize); resize();
  window.lavaDebug = { sim: () => sim, net: () => net, host: () => host, me, cam: () => ({ camYaw, camPitch, camActualDist, pos: camera.position.toArray().map(v => +v.toFixed(2)) }) };   // handy in the browser console
  startAttract();
  requestAnimationFrame(frame);
})();
