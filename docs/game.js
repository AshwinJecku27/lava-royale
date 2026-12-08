// Lava Royale — client: rendering, input, effects, sound, solo and online play.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const S = window.LavaSim, T = window.THREE;
  if (!T || !S) { $('loading').textContent = 'Could not load the 3D engine. Check your connection and reload.'; return; }
  $('loading').hidden = true;

  const TOOL_COL = { drill: 0x9ad1ff, bomb: 0xff5a3c, hammer: 0xffc23d, blaster: 0x6cf5d0, builder: 0xf0c66b, swap: 0xc77dff, banana: 0xffe14d, spring: 0xff4fa3, boots: 0xb388ff, rocket: 0xff7a2a, punch: 0xffffff };
  const TOOL_LET = { drill: 'D', bomb: 'B', hammer: 'H', blaster: 'Z', builder: '+', swap: 'S', banana: 'b', spring: '^', rocket: 'R' };
  const BLOCK_COL = { ground: 0x2f2328, stone: 0x6f7890, wood: 0xa2602e, ice: 0xa5e6ff, crumble: 0xc98a3f, bounce: 0xff4fa3, placed: 0xf0c66b, gold: 0xffc23d, lift: 0x56d6c4 };
  const EMOTES = ['', 'HI!', 'HAHA', 'GG', 'NOOO'];
  const EMOTE_COL = ['', '#7fd0ff', '#ffd23f', '#5fd38d', '#ff7a7a'];
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const isTouch = matchMedia('(pointer:coarse)').matches;

  // ---------------- settings ----------------
  const SET = Object.assign({ sens: 1, invert: false, autoCam: true, assist: true, quality: 'auto', net: 'auto', server: '', music: 0.5, sfx: 0.8, color: '', hat: 'none' },
    (() => { try { return JSON.parse(localStorage.getItem('lavaSettings')) || {}; } catch (e) { return {}; } })());
  if (SET.qv !== 2) { SET.quality = 'auto'; SET.qv = 2; }    // everyone moves to the auto graphics setting once
  const saveSet = () => { try { localStorage.setItem('lavaSettings', JSON.stringify(SET)); } catch (e) { } };

  // ---------------- renderer & scene ----------------
  const canvas = $('c');
  const renderer = new T.WebGLRenderer({ canvas, antialias: !isTouch, powerPreference: 'high-performance' });
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.outputEncoding = T.sRGBEncoding; renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
  const scene = new T.Scene();
  scene.fog = new T.FogExp2(0x2a0c10, 0.011);
  const camera = new T.PerspectiveCamera(68, 1, 0.1, 600);
  camera.rotation.order = 'YXZ';
  // ---- graphics tiers. 'auto' starts from a guess based on the GPU, then watches the frame rate and backs off ----
  const TIERS = {
    high:   { pr: 2,    shadow: 2048, soft: true,  post: true,  msaa: true,  oct: 5, seg: 220, fx: 1 },
    medium: { pr: 1,    shadow: 1024, soft: false, post: true,  msaa: false, oct: 4, seg: 120, fx: 0.8 },
    low:    { pr: 0.85, shadow: 0,    soft: false, post: false, msaa: false, oct: 3, seg: 64,  fx: 0.5 },
  };
  const TIER_ORDER = ['low', 'medium', 'high'];
  const GPU = (() => { try { const gl = renderer.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info'); return x ? String(gl.getParameter(x.UNMASKED_RENDERER_WEBGL)) : ''; } catch (e) { return ''; } })();
  const guessTier = () => isTouch || /swiftshader|llvmpipe|software|mali|adreno|powervr|gma|hd graphics [2-5]\d{2}\b|hd graphics$/i.test(GPU) ? 'low'
    : /intel|iris|uhd|radeon\(tm\) graphics|vega [3-8]\b/i.test(GPU) ? 'medium' : 'high';
  let tierName = 'high', dyn = 1, fxScale = 1, appliedKey = '';
  function applyQuality(fromAuto) {
    if (!fromAuto) { tierName = SET.quality === 'auto' ? guessTier() : SET.quality === 'low' ? 'low' : SET.quality === 'medium' ? 'medium' : 'high'; dyn = 1; perf.reset(); }
    const Q = TIERS[tierName]; fxScale = Q.fx;
    renderer.setPixelRatio(Math.max(0.5, Math.min(devicePixelRatio, Q.pr) * dyn));
    const key = tierName;
    if (key !== appliedKey) {
      appliedKey = key;
      renderer.shadowMap.enabled = Q.shadow > 0; sun.castShadow = Q.shadow > 0;
      renderer.shadowMap.type = Q.soft ? T.PCFSoftShadowMap : T.PCFShadowMap;
      if (Q.shadow && sun.shadow.mapSize.x !== Q.shadow) { sun.shadow.mapSize.set(Q.shadow, Q.shadow); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
      Post.on = Q.post && Post.ok; Post.useMsaa(Q.msaa);
      lavaMat.defines.OCT = Q.oct; sky.material.defines.OCT = Q.oct;
      if (lava.geometry.parameters.widthSegments !== Q.seg) { lava.geometry.dispose(); lava.geometry = new T.PlaneGeometry(900, 900, Q.seg, Q.seg); }
      scene.traverse(o => { if (o.material && !Array.isArray(o.material)) o.material.needsUpdate = true; });
      for (const k in batches) batches[k].mat.needsUpdate = true;
      document.querySelectorAll('[data-k=quality] option[value=auto]').forEach(o => o.textContent = `Auto · ${{ high: 'High', medium: 'Balanced', low: 'Fast' }[tierName]}`);
    }
    resize();
  }
  // frame-time watcher: drops resolution first, then the tier, when frames get slow; creeps resolution back up when there's room
  const perf = {
    acc: 0, n: 0, hold: 0, good: 0,
    reset() { this.acc = 0; this.n = 0; this.hold = 3; this.good = 0; },
    sample(dt) {
      if (SET.quality !== 'auto' || dt > 0.25 || document.hidden) return;
      this.hold -= dt; if (this.hold > 0) return;
      this.acc += dt; this.n++;
      if (this.acc < 2) return;
      const avg = this.acc / this.n; this.acc = 0; this.n = 0;
      if (avg > 1 / 42) {
        this.good = 0;
        if (dyn > 0.72) { dyn = Math.max(0.6, dyn - 0.14); applyQuality(true); this.hold = 1.5; }
        else if (tierName !== 'low') { tierName = TIER_ORDER[TIER_ORDER.indexOf(tierName) - 1]; dyn = 1; applyQuality(true); this.hold = 3; }
      } else if (avg < 1 / 56 && dyn < 1) {
        if (++this.good >= 3) { this.good = 0; dyn = Math.min(1, dyn + 0.08); applyQuality(true); this.hold = 1.5; }
      } else this.good = 0;
    }
  };

  const sphere = (r, a = 16, b = 12) => new T.SphereGeometry(r, a, b);
  const NOISE = '\n#ifndef OCT\n#define OCT 5\n#endif\nfloat h3(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h3(i),h3(i+vec2(1,0)),f.x),mix(h3(i+vec2(0,1)),h3(i+vec2(1,1)),f.x),f.y);}float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<OCT;i++){v+=a*n2(p);p*=2.03;a*=.5;}return v;}';
  const sky = new T.Mesh(new T.SphereGeometry(400, 48, 24), new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, fog: false, defines: { OCT: 5 },
    uniforms: { t: { value: 0 }, surge: { value: 0 }, cTop: { value: new T.Color(.03, .012, .05) }, cMid: { value: new T.Color(.2, .04, .09) }, cHor: { value: new T.Color(1, .36, .1) } },
    vertexShader: 'varying vec3 vD;void main(){vD=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'uniform float t,surge;uniform vec3 cTop,cMid,cHor;varying vec3 vD;' + NOISE + `void main(){float y=vD.y;
      vec3 top=cTop,mid=cMid,hor=cHor;
      vec3 c=mix(hor,mid,smoothstep(-.04,.3,y));c=mix(c,top,smoothstep(.3,.9,y));c=mix(c,vec3(.4,.07,.02),smoothstep(0.,-.3,y));
      float s=fract(sin(dot(floor(vD*320.),vec3(12.9,78.2,37.7)))*43758.5);c+=step(.9982,s)*smoothstep(.25,.7,y)*(.6+.4*sin(t*2.+s*99.));
      vec3 sd=normalize(vec3(.55,.16,-.82));float sg=max(dot(vD,sd),0.);c+=vec3(1.,.5,.2)*pow(sg,60.)*1.6+vec3(1.,.3,.1)*pow(sg,6.)*.25;
      if(y>-.02){vec2 q=vD.xz/(y+.12);float cl=fbm(q*1.4+vec2(t*.012,t*.006));float cl2=fbm(q*3.1-vec2(t*.02,0.)+cl);float d=smoothstep(.55,.95,cl*.6+cl2*.5);
        vec3 cc=mix(vec3(.08,.02,.03),vec3(.9,.28,.08)*(1.+surge),smoothstep(.55,.25,y)*.8+.15*cl2);c=mix(c,cc,d*smoothstep(.06,.3,y)*smoothstep(.95,.4,y)*.75);}
      gl_FragColor=vec4(c,1.);}`
  }));
  scene.add(sky);
  const hemi = new T.HemisphereLight(0xffd8c0, 0x7a1e08, 0.62); scene.add(hemi);
  const sun = new T.DirectionalLight(0xffeedd, 0.95);
  sun.shadow.mapSize.set(isTouch ? 1024 : 2048, isTouch ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -32, right: 32, top: 32, bottom: -32, near: 1, far: 160 });
  sun.shadow.bias = -0.0006; scene.add(sun, sun.target);
  const lavaLight = new T.PointLight(0xff5a1a, 3.2, 34, 1.4); scene.add(lavaLight);

  const lavaMat = new T.ShaderMaterial({
    defines: { OCT: 5 },
    uniforms: { t: { value: 0 }, surge: { value: 0 } }, fog: false,
    vertexShader: 'uniform float t;varying vec3 vW;varying float vH;void main(){vec4 w=modelMatrix*vec4(position,1.);float h=(sin(w.x*.35+t*1.3)+sin(w.z*.28-t*1.1))*.16+sin((w.x+w.z)*.9+t*2.2)*.05;w.y+=h;vH=h;vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}',
    fragmentShader: 'uniform float t,surge;varying vec3 vW;varying float vH;' + NOISE + `
      void main(){vec2 p=vW.xz*.07;float sp=1.+surge*2.;float q=fbm(p+vec2(t*.05,t*.03)*sp);float r=fbm(p*1.7+q*2.6-vec2(t*.07,t*.02)*sp);
        float cr=smoothstep(.02,.0,abs(fbm(p*4.+q*1.5+t*.02)-.5));
        vec3 c=mix(vec3(.18,.01,0.),vec3(1.,.28,.02),smoothstep(.3,.8,r));c=mix(c,vec3(1.,.86,.35),smoothstep(.66,.95,r));
        c+=vec3(1.,.55,.1)*cr*.8;c*=1.+vH*1.2;
        c+=vec3(.6,.15,0.)*surge*(.5+.5*sin(t*8.+r*12.));
        float d=length(vW.xz-cameraPosition.xz);c=mix(c,vec3(.5,.08,.03),smoothstep(90.,320.,d));gl_FragColor=vec4(c*1.4,1.);}`
  });
  const lava = new T.Mesh(new T.PlaneGeometry(900, 900, 220, 220), lavaMat); lava.rotation.x = -Math.PI / 2; scene.add(lava);

  // ---------------- backdrop: a ring of erupting volcanoes ----------------
  const backdrop = new T.Group(); scene.add(backdrop);
  const craters = [];
  { const r = (a, b) => a + Math.random() * (b - a);
    for (let i = 0; i < 9; i++) {
      const ang = i / 9 * 6.283 + r(-0.2, 0.2), R = r(170, 260), H = r(55, 120), W = H * r(0.65, 0.95);
      const geo = new T.CylinderGeometry(W * 0.13, W, H, 40, 10, true); const pos = geo.attributes.position, col = [];
      for (let k = 0; k < pos.count; k++) {
        const y = pos.getY(k) / H + 0.5; let x = pos.getX(k), z = pos.getZ(k);
        const j = 1 + (Math.sin(x * 0.3 + i) + Math.sin(z * 0.27)) * 0.06 * (1 - y); pos.setX(k, x * j); pos.setZ(k, z * j);
        const lit = Math.pow(1 - y, 6), rim = Math.pow(y, 8);
        col.push(0.045 + lit * 0.4 + rim * 0.5, 0.018 + lit * 0.08 + rim * 0.12, 0.025 + lit * 0.02);
      }
      geo.setAttribute('color', new T.Float32BufferAttribute(col, 3));
      const m = new T.Mesh(geo, new T.MeshBasicMaterial({ vertexColors: true, fog: false }));
      m.position.set(Math.cos(ang) * R, H / 2 - 8, Math.sin(ang) * R); backdrop.add(m);
      const glow = new T.Mesh(sphere(W * 0.16, 16, 8), new T.MeshBasicMaterial({ color: 0xff6a1a, transparent: true, opacity: 0.85, blending: T.AdditiveBlending, depthWrite: false, fog: false }));
      glow.position.set(m.position.x, H - 8, m.position.z); glow.scale.y = 0.35; backdrop.add(glow);
      craters.push({ x: m.position.x, y: H - 8, z: m.position.z, w: W * 0.14, next: r(0, 4), glow });
    }
  }
  // far-off sparks thrown out of the craters, and ash drifting down
  const VSP = 700, vspGeo = new T.BufferGeometry(), vspPos = new Float32Array(VSP * 3), vspVel = new Float32Array(VSP * 3), vspLife = new Float32Array(VSP);
  vspGeo.setAttribute('position', new T.BufferAttribute(vspPos, 3));
  const vsparks = new T.Points(vspGeo, new T.PointsMaterial({ color: 0xffa040, size: 2.2, transparent: true, opacity: 0.9, blending: T.AdditiveBlending, depthWrite: false, fog: false }));
  vsparks.frustumCulled = false; backdrop.add(vsparks); let vspI = 0;
  for (let i = 0; i < VSP; i++) vspPos[i * 3 + 1] = -999;
  function updateBackdrop(dt, t) {
    backdrop.position.set(camera.position.x, 0, camera.position.z);
    for (const c of craters) {
      c.glow.material.opacity = 0.6 + 0.3 * Math.sin(t * 3 + c.x);
      c.next -= dt;
      const erupt = c.next < 0 && c.next > -2.5;
      if (c.next < -2.5) c.next = 3 + Math.random() * 7;
      const n = erupt ? 6 : Math.random() < 0.2 ? 1 : 0;
      for (let k = 0; k < n; k++) {
        const i = vspI++ % VSP, a = Math.random() * 6.283, s = Math.random() * (erupt ? 22 : 8);
        vspPos[i * 3] = c.x + Math.cos(a) * c.w * 0.5; vspPos[i * 3 + 1] = c.y; vspPos[i * 3 + 2] = c.z + Math.sin(a) * c.w * 0.5;
        vspVel[i * 3] = Math.cos(a) * s; vspVel[i * 3 + 1] = (erupt ? 35 : 15) + Math.random() * 20; vspVel[i * 3 + 2] = Math.sin(a) * s; vspLife[i] = 2.5 + Math.random() * 2;
      }
    }
    for (let i = 0; i < VSP; i++) {
      if (vspLife[i] <= 0) continue;
      vspLife[i] -= dt; vspVel[i * 3 + 1] -= 20 * dt;
      vspPos[i * 3] += vspVel[i * 3] * dt; vspPos[i * 3 + 1] += vspVel[i * 3 + 1] * dt; vspPos[i * 3 + 2] += vspVel[i * 3 + 2] * dt;
      if (vspLife[i] <= 0) vspPos[i * 3 + 1] = -999;
    }
    vspGeo.attributes.position.needsUpdate = true;
  }
  const ASH = 220, ashGeo = new T.BufferGeometry(), ashPos = new Float32Array(ASH * 3);
  ashGeo.setAttribute('position', new T.BufferAttribute(ashPos, 3));
  const ash = new T.Points(ashGeo, new T.PointsMaterial({ color: 0x3a2a2c, size: 0.12, transparent: true, opacity: 0.7, depthWrite: false }));
  ash.frustumCulled = false; scene.add(ash);
  for (let i = 0; i < ASH; i++) ashPos[i * 3 + 1] = -999;

  // ---------------- post-processing: bloom, colour grade, vignette, heat haze ----------------
  const Post = {
    on: false, ok: false, heat: 0,
    init() {
      try {
        const gl2 = renderer.capabilities.isWebGL2;
        const type = gl2 || renderer.extensions.get('OES_texture_half_float') ? T.HalfFloatType : T.UnsignedByteType;
        const opt = { type, minFilter: T.LinearFilter, magFilter: T.LinearFilter };
        this.mainP = new T.WebGLRenderTarget(4, 4, opt);
        this.mainMS = gl2 && T.WebGLMultisampleRenderTarget ? new T.WebGLMultisampleRenderTarget(4, 4, opt) : this.mainP;
        if (this.mainMS.samples !== undefined) this.mainMS.samples = 4;
        this.main = this.mainMS;
        const rt = () => new T.WebGLRenderTarget(4, 4, Object.assign({ depthBuffer: false }, opt));
        this.a = [rt(), rt()]; this.b = [rt(), rt()];
        this.cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.qs = new T.Scene();
        this.quad = new T.Mesh(new T.PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.qs.add(this.quad);
        const V = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
        const mk = (u, f) => new T.ShaderMaterial({ uniforms: u, vertexShader: V, fragmentShader: f, depthTest: false, depthWrite: false });
        this.bright = mk({ t: { value: null } }, 'uniform sampler2D t;varying vec2 vUv;void main(){vec3 c=texture2D(t,vUv).rgb;float l=max(c.r,max(c.g,c.b));gl_FragColor=vec4(c*smoothstep(.98,1.7,l),1.);}');
        this.blur = mk({ t: { value: null }, d: { value: new T.Vector2() } }, 'uniform sampler2D t;uniform vec2 d;varying vec2 vUv;void main(){vec3 c=texture2D(t,vUv).rgb*.227;c+=(texture2D(t,vUv+d*1.385).rgb+texture2D(t,vUv-d*1.385).rgb)*.316;c+=(texture2D(t,vUv+d*3.23).rgb+texture2D(t,vUv-d*3.23).rgb)*.07;gl_FragColor=vec4(c,1.);}');
        this.comp = mk({ s: { value: null }, b1: { value: null }, b2: { value: null }, tm: { value: 0 }, heat: { value: 0 }, hit: { value: 0 } }, `uniform sampler2D s,b1,b2;uniform float tm,heat,hit;varying vec2 vUv;
          void main(){vec2 uv=vUv;uv.x+=sin(uv.y*38.+tm*7.)*.0025*heat;uv.y+=cos(uv.x*31.+tm*5.)*.0018*heat;
            vec2 cc=uv-.5;float ca=.0012+heat*.004+hit*.012;
            vec3 c=vec3(texture2D(s,uv+cc*ca).r,texture2D(s,uv).g,texture2D(s,uv-cc*ca).b);
            c+=texture2D(b1,uv).rgb*.55+texture2D(b2,uv).rgb*.6;
            float l=dot(c,vec3(.299,.587,.114));c=mix(vec3(l),c,1.18);c*=vec3(1.03,.99,.95);
            c=c/(1.+max(0.,l-1.)*.25);
            float v=smoothstep(1.,.32,length(cc*vec2(1.,.85)));c*=mix(.5,1.,v);c=mix(c,vec3(1.,.25,.05)*l,heat*.25*(1.-v));
            c=pow(max(c,0.),vec3(1./2.2));
            c+=(fract(sin(dot(uv*(tm+1.),vec2(12.9898,78.233)))*43758.5)-.5)*.025;
            gl_FragColor=vec4(c,1.);}`);
        this.ok = true;
      } catch (e) { this.ok = false; }
    },
    useMsaa(on) { if (!this.ok) return; this.main = on ? this.mainMS : this.mainP; },
    setSize(w, h) {
      if (!this.ok) return;
      const pr = renderer.getPixelRatio(), W = Math.max(4, Math.floor(w * pr)), H = Math.max(4, Math.floor(h * pr));
      this.main.setSize(W, H); this.a.forEach(r => r.setSize(W >> 1, H >> 1)); this.b.forEach(r => r.setSize(W >> 3, H >> 3));
    },
    pass(mat, out) { this.quad.material = mat; renderer.setRenderTarget(out); renderer.render(this.qs, this.cam); },
    render(t) {
      renderer.setRenderTarget(this.main); renderer.render(scene, camera);
      const a = this.a, b = this.b, B = this.blur.uniforms;
      this.bright.uniforms.t.value = this.main.texture; this.pass(this.bright, a[0]);
      for (let k = 0; k < 2; k++) {
        B.t.value = a[0].texture; B.d.value.set(1 / a[0].width, 0); this.pass(this.blur, a[1]);
        B.t.value = a[1].texture; B.d.value.set(0, 1 / a[0].height); this.pass(this.blur, a[0]);
      }
      B.t.value = a[0].texture; B.d.value.set(1 / b[0].width, 0); this.pass(this.blur, b[1]);
      for (let k = 0; k < 2; k++) {
        B.t.value = b[1].texture; B.d.value.set(0, 1 / b[0].height); this.pass(this.blur, b[0]);
        B.t.value = b[0].texture; B.d.value.set(1 / b[0].width, 0); this.pass(this.blur, b[1]);
      }
      const C = this.comp.uniforms; C.s.value = this.main.texture; C.b1.value = a[0].texture; C.b2.value = b[1].texture; C.tm.value = t % 100; C.heat.value = this.heat; C.hit.value = Math.min(1, shake * 1.5);
      this.pass(this.comp, null);
    }
  };
  Post.init();

  // embers
  const EMB = 300, embGeo = new T.BufferGeometry(), embPos = new Float32Array(EMB * 3), embV = new Float32Array(EMB);
  embGeo.setAttribute('position', new T.BufferAttribute(embPos, 3));
  const embers = new T.Points(embGeo, new T.PointsMaterial({ color: 0xffa040, size: 0.22, transparent: true, opacity: 0.85, blending: T.AdditiveBlending, depthWrite: false }));
  embers.frustumCulled = false; scene.add(embers);
  for (let i = 0; i < EMB; i++) { embPos[i * 3 + 1] = -999; embV[i] = 1 + Math.random() * 2; }

  // ---------------- blocks ----------------
  const boxGeo = new T.BoxGeometry(1, 1, 1);
  { const pos = boxGeo.attributes.position, nor = boxGeo.attributes.normal, c = [];
    for (let i = 0; i < pos.count; i++) { const ny = nor.getY(i), y = pos.getY(i); const v = ny > 0.5 ? 1.08 : ny < -0.5 ? 0.38 : 0.55 + (y + 0.5) * 0.35; c.push(v, v, v); }
    boxGeo.setAttribute('color', new T.Float32BufferAttribute(c, 3)); }
  const glowU = { lavaY: { value: -4 }, tm: { value: 0 } };
  // Block shader: bevelled light edges plus a hot glow on faces close to the lava.
  function blockShader(sh) {
    sh.uniforms.lavaY = glowU.lavaY; sh.uniforms.tm = glowU.tm;
    sh.vertexShader = 'varying vec2 vE;varying vec2 vF;varying vec3 vWp;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      mat4 mm=modelMatrix;
      #ifdef USE_INSTANCING
        mm=modelMatrix*instanceMatrix;
      #endif
      vec3 sc=vec3(length(mm[0].xyz),length(mm[1].xyz),length(mm[2].xyz));vec3 an=abs(normal);
      vF=an.x>.5?sc.zy:an.y>.5?sc.xz:sc.xy;vE=uv*vF;vWp=(mm*vec4(transformed,1.)).xyz;`);
    sh.fragmentShader = 'uniform float lavaY,tm;varying vec2 vE;varying vec2 vF;varying vec3 vWp;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        float ed=min(min(vE.x,vF.x-vE.x),min(vE.y,vF.y-vE.y));diffuseColor.rgb*=mix(1.32,1.,smoothstep(.03,.13,ed));
        float gr=fract(sin(dot(floor(vWp*2.),vec3(12.9,78.2,37.7)))*43758.5);diffuseColor.rgb*=.93+.1*gr;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float hl=vWp.y-lavaY;totalEmissiveRadiance+=vec3(.9,.22,.03)*clamp(exp(-hl*.9)*(.8+.2*sin(tm*3.+vWp.x)),0.,.55);`);
  }
  const blockMats = {};
  for (const k in BLOCK_COL) blockMats[k] = [0.9, 1, 1.08].map(m => {
    const col = new T.Color(BLOCK_COL[k]).multiplyScalar(m);
    const mat = new T.MeshStandardMaterial({ color: col, vertexColors: true, roughness: k === 'ice' ? 0.15 : k === 'gold' ? 0.35 : 0.85, metalness: k === 'ice' ? 0.1 : k === 'gold' ? 0.5 : 0 });
    if (k === 'ice') { mat.transparent = true; mat.opacity = 0.82; }
    if (k === 'bounce') mat.emissive = new T.Color(0x6a0a38);
    if (k === 'placed') mat.emissive = new T.Color(0x2a1a00);
    if (k === 'gold') mat.emissive = new T.Color(0x402800);
    if (k === 'lift') mat.emissive = new T.Color(0x0a4a40);
    if (k === 'crumble') mat.emissive = new T.Color(0x1a0800);
    mat.onBeforeCompile = blockShader;
    return mat;
  });
  const blockGroup = new T.Group(); scene.add(blockGroup);
  // Blocks are drawn as one InstancedMesh per material: a few draw calls instead of hundreds.
  const _bm = new T.Matrix4(), _bq = new T.Quaternion(), _bs = new T.Vector3();
  class Batch {
    constructor(mat, shadow) { this.mat = mat; this.shadow = shadow; this.list = []; this.cap = 0; this.mesh = null; }
    grow(n) {
      if (n <= this.cap) return;
      this.cap = Math.max(64, n * 1.5 | 0);
      if (this.mesh) { blockGroup.remove(this.mesh); this.mesh.dispose && this.mesh.dispose(); }
      const m = new T.InstancedMesh(boxGeo, this.mat, this.cap);
      m.castShadow = this.shadow; m.receiveShadow = true; m.frustumCulled = false; m.instanceMatrix.setUsage(T.DynamicDrawUsage);
      this.mesh = m; blockGroup.add(m);
      this.list.forEach((h, i) => this.write(h, i));
    }
    write(h, i) {
      const b = h.userData.b;
      _bm.compose(h.position, _bq, _bs.set(b.hx * 2, b.hy * 2, b.hz * 2));
      this.mesh.setMatrixAt(i, _bm); this.dirty = true;
    }
    add(h) { this.grow(this.list.length + 1); h.idx = this.list.length; this.list.push(h); this.write(h, h.idx); this.mesh.count = this.list.length; }
    remove(h) {
      const i = h.idx, last = this.list.pop();
      if (last !== h) { this.list[i] = last; last.idx = i; this.write(last, i); }
      this.mesh.count = this.list.length; this.dirty = true;
    }
    clear() { this.list = []; if (this.mesh) this.mesh.count = 0; }
    flush() { if (this.dirty && this.mesh) { this.mesh.instanceMatrix.needsUpdate = true; this.dirty = false; } }
  }
  const batches = {};
  function batchFor(t, v) { const k = t + v; return batches[k] || (batches[k] = new Batch(blockMats[t][v], t !== 'ground')); }
  const blockMeshes = new Map(); const shaking = new Map(); let lifts = [];
  function addBlockMesh(b) {
    const t = blockMats[b.t] ? b.t : 'stone';
    const h = { position: new T.Vector3(b.x, b.y, b.z), userData: { b }, batch: batchFor(t, b.id % 3), idx: -1, pad: null };
    h.batch.add(h); blockMeshes.set(b.id, h);
    if (b.amp) lifts.push(h);
    if (b.t === 'bounce') { const pad = new T.Mesh(padGeo, padMat); pad.scale.set(b.hx * 2, 1, b.hz * 2); blockGroup.add(pad); h.pad = pad; }
    moveBlock(h);
  }
  function moveBlock(h) {
    h.batch.write(h, h.idx);
    if (h.pad) h.pad.position.set(h.position.x, h.position.y + h.userData.b.hy + 0.03, h.position.z);
  }
  const padGeo = new T.CylinderGeometry(0.35, 0.4, 0.06, 18), padMat = new T.MeshBasicMaterial({ color: 0xffb3dd });
  function rebuildBlocks(blocks) {
    for (const h of blockMeshes.values()) if (h.pad) blockGroup.remove(h.pad);
    for (const k in batches) batches[k].clear();
    blockMeshes.clear(); shaking.clear(); lifts = [];
    for (const b of blocks) if (!b.dead) addBlockMesh(b);
  }
  function removeBlockMesh(id) {
    const m = blockMeshes.get(id); if (!m) return;
    const b = m.userData.b; m.batch.remove(m); if (m.pad) blockGroup.remove(m.pad); blockMeshes.delete(id); shaking.delete(id);
    lifts = lifts.filter(q => q !== m);
    const n = Math.min(26, 6 + Math.round(b.hx * b.hz * 5));
    for (let i = 0; i < n; i++) debris.spawn(b.x + (Math.random() - 0.5) * b.hx * 2, m.position.y + (Math.random() - 0.5) * b.hy * 2, b.z + (Math.random() - 0.5) * b.hz * 2,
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
        if (a.grav <= 0.05) { a.vx *= 1 - dt * 3; a.vz *= 1 - dt * 3; }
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
  const debris = new Parts(new T.MeshStandardMaterial({ roughness: 0.8 }), 700);
  const sparks = new Parts(new T.MeshBasicMaterial({ transparent: true, opacity: 0.95, blending: T.AdditiveBlending, depthWrite: false }), 900);
  const puffs = new Parts(new T.MeshBasicMaterial({ transparent: true, opacity: 0.5, depthWrite: false }), 300);
  const fx = [];
  function addFx(mesh, life, fn) { scene.add(mesh); fx.push({ mesh, life, l0: life, fn }); }
  function burst(x, y, z, n, color, speed, size, up = 2) {
    n = Math.ceil(n * fxScale);
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, s = Math.random() * speed; sparks.spawn(x, y, z, Math.cos(a) * s, Math.random() * speed * 0.6 + up, Math.sin(a) * s, size * (0.5 + Math.random()), color, 0.4 + Math.random() * 0.5, 0.6); }
  }
  function dust(x, y, z, n, spread = 3, color = 0xd8c8c0) {
    n = Math.ceil(n * fxScale);
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, s = spread * (0.5 + Math.random() * 0.5); puffs.spawn(x + Math.cos(a) * 0.3, y + 0.1, z + Math.sin(a) * 0.3, Math.cos(a) * s, 0.4 + Math.random() * 0.8, Math.sin(a) * s, 0.18 + Math.random() * 0.18, color, 0.45 + Math.random() * 0.3, -0.02); }
  }
  const torusGeo = new T.TorusGeometry(1, 0.08, 6, 32);
  function ring(x, y, z, color, r0, r1, life, thick = 1) {
    const m = new T.Mesh(torusGeo, new T.MeshBasicMaterial({ color, transparent: true, blending: T.AdditiveBlending, depthWrite: false }));
    m.position.set(x, y, z); m.rotation.x = Math.PI / 2;
    addFx(m, life, (k) => { const r = r0 + (r1 - r0) * (1 - k); m.scale.set(r, r, r * thick); m.material.opacity = k; });
    m.userData.keepGeo = true;
  }
  function textPop(x, y, z, text, color, size = 1) {
    const s = textSprite(text, color, 48); s.position.set(x, y, z); s.material.depthTest = false; s.renderOrder = 12; s.userData.keepGeo = true;
    const w = s.userData.w * size;
    addFx(s, 1.1, k => { const e = 1 - k; s.position.y = y + e * 1.6; const sc = e < 0.15 ? e / 0.15 * 1.2 : 1.2 - Math.min(0.2, (e - 0.15)); s.scale.set(w * sc, 0.62 * size * sc, 1); s.material.opacity = Math.min(1, k * 3); });
  }
  let shake = 0, fovKick = 0;

  // ---------------- avatars, items, bombs ----------------
  const M = (c, e, r = 0.4, mt = 0.35) => new T.MeshStandardMaterial({ color: c, roughness: r, metalness: mt, emissive: e || 0 });
  function toolMesh(t) {
    const g = new T.Group();
    const add = (geo, mat, x, y, z, rx, rz) => { const m = new T.Mesh(geo, mat); m.position.set(x || 0, y || 0, z || 0); if (rx) m.rotation.x = rx; if (rz) m.rotation.z = rz; m.castShadow = true; g.add(m); return m; };
    if (t === 'drill') { add(new T.ConeGeometry(0.15, 0.5, 10), M(0xc7d6e8), 0, 0, -0.35, -Math.PI / 2); add(new T.CylinderGeometry(0.13, 0.13, 0.3, 10), M(0x3a7bd5), 0, 0, 0, Math.PI / 2); }
    else if (t === 'bomb') { add(new T.SphereGeometry(0.22, 14, 10), M(0x1c1c22)); add(new T.CylinderGeometry(0.03, 0.03, 0.15), M(0x886644), 0, 0.27, 0); add(new T.SphereGeometry(0.06, 6, 6), new T.MeshBasicMaterial({ color: 0xffd060 }), 0, 0.36, 0); }
    else if (t === 'hammer') { add(new T.CylinderGeometry(0.04, 0.04, 0.7, 8), M(0x7a4b25), 0, 0.15, 0); add(new T.BoxGeometry(0.42, 0.22, 0.22), M(0xffc23d, 0x332200), 0, 0.5, 0); }
    else if (t === 'blaster') { add(new T.CylinderGeometry(0.1, 0.13, 0.55, 12), M(0x2b3a40), 0, 0, -0.1, Math.PI / 2); add(new T.TorusGeometry(0.13, 0.04, 6, 16), new T.MeshBasicMaterial({ color: 0x6cf5d0 }), 0, 0, -0.38); }
    else if (t === 'builder') { add(new T.BoxGeometry(0.34, 0.34, 0.34), M(0xf0c66b, 0x302000)); }
    else if (t === 'swap') { add(new T.TorusGeometry(0.18, 0.05, 8, 20), new T.MeshBasicMaterial({ color: 0xc77dff }), 0, 0, 0); add(new T.SphereGeometry(0.1, 10, 8), M(0xffffff, 0x6020a0), 0, 0, 0); }
    else if (t === 'banana') { add(new T.TorusGeometry(0.22, 0.07, 8, 14, Math.PI * 0.9), M(0xffe14d, 0x2a2000, 0.6, 0), 0, 0, 0, 0, 0.3); }
    else if (t === 'spring') { for (let i = 0; i < 4; i++) add(new T.TorusGeometry(0.15, 0.035, 6, 16), M(0xff4fa3, 0x300018), 0, i * 0.09 - 0.12, 0, Math.PI / 2); add(new T.CylinderGeometry(0.2, 0.2, 0.05, 14), M(0xdddddd), 0, 0.24, 0); }
    else if (t === 'rocket') {
      add(new T.CylinderGeometry(0.11, 0.11, 0.42, 12), M(0xf4f0e6, 0x201008, 0.4, 0.2), 0, 0, 0);
      add(new T.ConeGeometry(0.11, 0.2, 12), M(0xff4a2a, 0x300800), 0, 0.31, 0);
      for (let i = 0; i < 3; i++) { const f = add(new T.BoxGeometry(0.02, 0.14, 0.12), M(0xff4a2a, 0x300800), Math.cos(i * 2.094) * 0.12, -0.16, Math.sin(i * 2.094) * 0.12); f.rotation.y = -i * 2.094; }
      add(new T.CylinderGeometry(0.06, 0.12, 0.08, 10), M(0x333338), 0, -0.25, 0);
      const fl = add(new T.ConeGeometry(0.08, 0.26, 10), new T.MeshBasicMaterial({ color: 0xffb040, transparent: true, opacity: 0.85, blending: T.AdditiveBlending, depthWrite: false }), 0, -0.4, 0, Math.PI);
      fl.castShadow = false; g.userData.flame = fl;
    }
    else if (t === 'boots') { add(new T.BoxGeometry(0.16, 0.18, 0.3), M(0xb388ff, 0x301050), -0.12, 0, 0); add(new T.BoxGeometry(0.16, 0.18, 0.3), M(0xb388ff, 0x301050), 0.12, 0, 0); }
    return g;
  }
  function hatMesh(h) {
    const g = new T.Group();
    const add = (geo, mat, x, y, z, rx, rz) => { const m = new T.Mesh(geo, mat); m.position.set(x || 0, y || 0, z || 0); if (rx) m.rotation.x = rx; if (rz) m.rotation.z = rz; m.castShadow = true; g.add(m); return m; };
    if (h === 'party') { add(new T.ConeGeometry(0.22, 0.5, 14), M(0xff4fa3, 0x200010, 0.6, 0), 0, 0.25, 0); add(new T.SphereGeometry(0.07, 8, 6), M(0xffe14d, 0, 0.6, 0), 0, 0.52, 0); }
    else if (h === 'top') { add(new T.CylinderGeometry(0.42, 0.42, 0.04, 18), M(0x161616, 0, 0.6, 0), 0, 0.02, 0); add(new T.CylinderGeometry(0.26, 0.26, 0.42, 18), M(0x161616, 0, 0.6, 0), 0, 0.23, 0); add(new T.CylinderGeometry(0.265, 0.265, 0.07, 18), M(0xd62828, 0, 0.6, 0), 0, 0.08, 0); }
    else if (h === 'propeller') { add(new T.SphereGeometry(0.3, 14, 8, 0, 6.283, 0, 1.4), M(0x3aa0ff, 0, 0.6, 0), 0, -0.05, 0); add(new T.CylinderGeometry(0.02, 0.02, 0.18), M(0x999999), 0, 0.3, 0); const b = add(new T.BoxGeometry(0.7, 0.02, 0.09), M(0xffd23f, 0, 0.6, 0), 0, 0.39, 0); g.userData.spin = b; }
    else if (h === 'horns') { for (const s of [-1, 1]) add(new T.ConeGeometry(0.08, 0.32, 10), M(0xf4f0e6, 0, 0.5, 0), s * 0.26, 0.05, 0, 0, -s * 0.5); }
    else if (h === 'chef') { add(new T.CylinderGeometry(0.26, 0.24, 0.24, 16), M(0xffffff, 0, 0.8, 0), 0, 0.1, 0); add(new T.SphereGeometry(0.32, 14, 10), M(0xffffff, 0, 0.8, 0), 0, 0.32, 0); }
    else if (h === 'beanie') { add(new T.SphereGeometry(0.36, 16, 10, 0, 6.283, 0, 1.5), M(0x5fd38d, 0, 0.9, 0), 0, -0.12, 0); add(new T.SphereGeometry(0.1, 8, 6), M(0xffffff, 0, 0.9, 0), 0, 0.26, 0); }
    else if (h === 'halo') { const m = add(new T.TorusGeometry(0.26, 0.035, 8, 24), new T.MeshBasicMaterial({ color: 0xfff1a0 }), 0, 0.32, 0, Math.PI / 2); m.castShadow = false; }
    return g;
  }
  function crownMesh() {
    const g = new T.Group(), mat = M(0xffc23d, 0x553300, 0.3, 0.7);
    const band = new T.Mesh(new T.CylinderGeometry(0.25, 0.27, 0.12, 16, 1, true), mat); band.material.side = T.DoubleSide; g.add(band);
    for (let i = 0; i < 5; i++) { const s = new T.Mesh(new T.ConeGeometry(0.06, 0.16, 6), mat); const a = i / 5 * 6.283; s.position.set(Math.cos(a) * 0.24, 0.13, Math.sin(a) * 0.24); g.add(s); }
    const gem = new T.Mesh(new T.SphereGeometry(0.05, 8, 6), new T.MeshBasicMaterial({ color: 0xff3366 })); gem.position.set(0, 0, -0.26); g.add(gem);
    return g;
  }
  function textSprite(text, color, px = 32, bg) {
    const c = document.createElement('canvas'), x = c.getContext('2d');
    x.font = `900 ${px}px Nunito, sans-serif`; const w = Math.ceil(x.measureText(text).width) + px;
    c.width = w; c.height = px * 2;
    x.font = `900 ${px}px Nunito, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
    if (bg) { x.fillStyle = bg; const r = px * 0.55; x.beginPath(); x.moveTo(r, 4); x.arcTo(w - 2, 4, w - 2, c.height - 4, r); x.arcTo(w - 2, c.height - 4, 2, c.height - 4, r); x.arcTo(2, c.height - 4, 2, 4, r); x.arcTo(2, 4, w - 2, 4, r); x.fill(); }
    x.lineWidth = px * 0.2; x.strokeStyle = 'rgba(0,0,0,.7)'; if (!bg) x.strokeText(text, w / 2, px); x.fillStyle = color; x.fillText(text, w / 2, px);
    const s = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(c), depthTest: false, transparent: true }));
    s.userData.w = w / (px * 2) * 0.62; s.scale.set(s.userData.w, 0.62, 1); s.renderOrder = 10; return s;
  }
  const avatars = new Map();
  // Cel-shaded bean characters with ink outlines and expressive faces.
  const toonRamp = (() => { const d = new Uint8Array([90, 90, 90, 255, 170, 170, 170, 255, 255, 255, 255, 255]); const t = new T.DataTexture(d, 3, 1, T.RGBAFormat); t.minFilter = t.magFilter = T.NearestFilter; t.needsUpdate = true; return t; })();
  const toon = (c, extra) => new T.MeshToonMaterial(Object.assign({ color: c, gradientMap: toonRamp }, extra || {}));
  const inkMat = new T.MeshBasicMaterial({ color: 0x1a0709, side: T.BackSide });
  function inked(mesh, k = 1.07) { const o = new T.Mesh(mesh.geometry, inkMat); o.scale.setScalar(k); o.userData.ink = true; mesh.add(o); return mesh; }
  function makeAvatar(p, into) {
    const g = new T.Group(), col = new T.Color(p.color);
    const mat = toon(col, { transparent: true });
    const body = inked(new T.Mesh(sphere(0.55, 28, 20), mat), 1.06); body.scale.set(1, 1.22, 0.95); body.castShadow = true;
    const bellyMat = toon(col.clone().lerp(new T.Color(0xffffff), 0.5), { transparent: true });
    const belly = new T.Mesh(sphere(0.4, 20, 14), bellyMat); belly.position.set(0, -0.17, -0.25); belly.scale.set(1, 1.1, 0.7);
    const shine = new T.Mesh(sphere(0.09, 10, 8), new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 })); shine.position.set(-0.27, 0.42, -0.3); shine.scale.set(1, 1.6, 0.5);
    const bodyG = new T.Group(); bodyG.add(body, belly, shine); g.add(bodyG);
    const white = new T.MeshBasicMaterial({ color: 0xffffff }), black = new T.MeshBasicMaterial({ color: 0x111111 });
    const eyes = [], pupils = [];
    for (const sx of [-0.19, 0.19]) {
      const eg = new T.Group(); eg.position.set(sx, 0.3, -0.43); bodyG.add(eg);
      const e = inked(new T.Mesh(sphere(0.17, 14, 12), white), 1.12); e.scale.set(1, 1.15, 0.8); eg.add(e);
      const pu = new T.Group(); pu.position.set(0, 0, -0.12); eg.add(pu);
      const pm = new T.Mesh(sphere(0.09, 10, 8), black); pm.scale.set(1, 1.15, 0.6); pu.add(pm);
      const gl = new T.Mesh(sphere(0.03, 6, 6), white); gl.position.set(-0.03, 0.04, -0.05); pu.add(gl);
      eyes.push(eg); pupils.push(pu);
    }
    const brows = [-1, 1].map(s => { const b = new T.Mesh(new T.BoxGeometry(0.2, 0.045, 0.05), black); b.position.set(s * 0.19, 0.53, -0.44); bodyG.add(b); return b; });
    const cheekMat = new T.MeshBasicMaterial({ color: 0xff6f91, transparent: true, opacity: 0.55 });
    for (const s of [-1, 1]) { const c = new T.Mesh(sphere(0.075, 10, 6), cheekMat); c.position.set(s * 0.34, 0.09, -0.4); c.scale.set(1, 0.55, 0.3); c.rotation.y = s * 0.6; bodyG.add(c); }
    const mouth = new T.Mesh(sphere(0.1, 12, 8), new T.MeshBasicMaterial({ color: 0x3a0a10 })); mouth.position.set(0, 0.04, -0.52); mouth.scale.set(1.1, 0.35, 0.5); bodyG.add(mouth);
    const tongue = new T.Mesh(sphere(0.05, 8, 6), new T.MeshBasicMaterial({ color: 0xff6f7f })); tongue.position.set(0, -0.03, -0.02); mouth.add(tongue);
    const footMat = toon(col.clone().multiplyScalar(0.45));
    const feet = [-0.22, 0.22].map(sx => { const f = inked(new T.Mesh(sphere(0.2, 12, 8), footMat), 1.12); f.scale.set(1, 0.6, 1.35); f.position.set(sx, -0.78, -0.05); f.castShadow = true; g.add(f); return f; });
    const handMat = toon(col.clone().multiplyScalar(0.85));
    const hands = [-1, 1].map(s => { const h = new T.Group(); h.position.set(s * 0.6, -0.1, -0.05); const ball = inked(new T.Mesh(sphere(0.13, 12, 8), handMat), 1.14); ball.castShadow = true; h.add(ball); bodyG.add(h); return h; });
    const tool = new T.Group(); tool.position.set(0, 0.05, -0.12); hands[1].add(tool);
    const hatG = new T.Group(); hatG.position.set(0, 0.62, 0); bodyG.add(hatG); hatG.add(hatMesh(p.hat));
    const crown = crownMesh(); crown.position.set(0, 0.72, 0); crown.visible = false; bodyG.add(crown);
    const tag = textSprite(p.name, p.color, 32); tag.position.y = 1.6; g.add(tag);
    (into || scene).add(g);
    return { g, bodyG, body, mat, bellyMat, feet, footMat, hands, tool, hatG, crown, mouth, eyes, pupils, brows, shine, tag, toolName: undefined, swing: 0, land: 0, wasGround: true, phase: Math.random() * 6, blink: 2 + Math.random() * 3, spin: 0, bubble: null, bubbleT: 0, ghost: false,
      lean: 0, pyaw: 0, look: 0, lookT: 0, pop: 1, wasVis: false, hop: 0 };
  }
  const itemMeshes = new Map(), bombMeshes = new Map(), trapMeshes = new Map();
  const beamGeo = new T.CylinderGeometry(0.08, 0.3, 4, 8, 1, true);
  function makeItem(it) {
    const g = new T.Group(); const t = toolMesh(it.t); t.scale.setScalar(1.6); g.add(t);
    const r = new T.Mesh(new T.TorusGeometry(0.6, 0.06, 6, 24), new T.MeshBasicMaterial({ color: TOOL_COL[it.t], transparent: true, opacity: 0.9 })); r.rotation.x = Math.PI / 2; r.position.y = -0.45; g.add(r);
    const beam = new T.Mesh(beamGeo, new T.MeshBasicMaterial({ color: TOOL_COL[it.t], transparent: true, opacity: 0.22, blending: T.AdditiveBlending, depthWrite: false }));
    beam.position.y = 1.6; g.add(beam);
    g.userData.spin = t;
    if (it.fall) {     // supply drop: crate under a striped parachute
      const crate = new T.Mesh(boxGeo, M(0x8a5a2b, 0x1a0c00, 0.8, 0)); crate.scale.set(0.8, 0.8, 0.8); crate.position.y = -0.1; crate.castShadow = true;
      const band = new T.Mesh(boxGeo, M(0xffc23d, 0x302000, 0.6, 0.1)); band.scale.set(0.84, 0.16, 0.84); crate.add(band); band.scale.divideScalar(0.8);
      const chute = new T.Group();
      const canopy = new T.Mesh(new T.SphereGeometry(1.5, 16, 8, 0, 6.283, 0, 1.2), new T.MeshStandardMaterial({ color: 0xffffff, vertexColors: false, roughness: 0.8, side: T.DoubleSide, map: chuteTex() }));
      canopy.position.y = 2.2; chute.add(canopy);
      const lineMat = new T.LineBasicMaterial({ color: 0x333333 }), pts = [];
      for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283; pts.push(new T.Vector3(0, 0.25, 0), new T.Vector3(Math.cos(a) * 1.4, 2.2 + 0.55, Math.sin(a) * 1.4)); }
      chute.add(new T.LineSegments(new T.BufferGeometry().setFromPoints(pts), lineMat));
      g.add(crate, chute); g.userData.chute = chute; g.userData.crate = crate; t.visible = false; beam.visible = false; r.visible = false;
      g.userData.parts = [t, beam, r];
    }
    scene.add(g); return g;
  }
  let _chuteTex = null;
  function chuteTex() {
    if (_chuteTex) return _chuteTex;
    const c = document.createElement('canvas'); c.width = 128; c.height = 8; const x = c.getContext('2d');
    for (let i = 0; i < 8; i++) { x.fillStyle = i % 2 ? '#ffffff' : '#ff5a3c'; x.fillRect(i * 16, 0, 16, 8); }
    return (_chuteTex = new T.CanvasTexture(c));
  }
  function makeMeteor() {
    const g = new T.Group();
    const rock = new T.Mesh(new T.DodecahedronGeometry(0.7), new T.MeshStandardMaterial({ color: 0x3a1a10, emissive: 0xff4a10, emissiveIntensity: 0.8, roughness: 0.9 }));
    const glow = new T.Mesh(sphere(1.1, 12, 8), new T.MeshBasicMaterial({ color: 0xff7a20, transparent: true, opacity: 0.35, blending: T.AdditiveBlending, depthWrite: false }));
    g.add(rock, glow); g.userData.rock = rock; return g;
  }
  const hl = new T.LineSegments(new T.EdgesGeometry(boxGeo), new T.LineBasicMaterial({ color: 0x9ad1ff })); hl.visible = false; scene.add(hl);
  const ghostBox = new T.Mesh(boxGeo, new T.MeshBasicMaterial({ color: 0xf0c66b, transparent: true, opacity: 0.35, depthWrite: false })); ghostBox.visible = false; scene.add(ghostBox);
  const shadowDisc = new T.Mesh(new T.CircleGeometry(0.45, 20), new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }));
  shadowDisc.rotation.x = -Math.PI / 2; shadowDisc.renderOrder = 2; scene.add(shadowDisc);   // drop shadow under you, helps judge jumps

  // ---------------- sound ----------------
  const Snd = {
    ac: null, on: true,
    init() {
      try {
        if (!this.ac) {
          this.ac = new (window.AudioContext || window.webkitAudioContext)();
          this.master = this.ac.createGain(); this.master.connect(this.ac.destination);
          this.g = this.ac.createGain(); this.g.connect(this.master);
          this.mg = this.ac.createGain(); this.mg.connect(this.master);
          this.applyVol();
        } else if (this.ac.state === 'suspended') this.ac.resume();
      } catch (e) { this.ac = null; }
    },
    applyVol() { if (!this.ac) return; this.master.gain.value = this.on ? 1 : 0; this.g.gain.value = 0.5 * SET.sfx; this.mg.gain.value = 0.22 * SET.music; },
    tone(f0, f1, dur, type, vol, delay = 0, out) {
      const a = this.ac, t = a.currentTime + delay, o = a.createOscillator(), g = a.createGain();
      o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(g); g.connect(out || this.g); o.start(t); o.stop(t + dur + 0.02);
      return o;
    },
    noise(dur, vol, freq, type = 'lowpass', delay = 0, out) {
      const a = this.ac, len = Math.max(1, Math.floor(a.sampleRate * dur)), buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
      s.buffer = buf; f.type = type; f.frequency.value = freq; g.gain.value = vol; s.connect(f); f.connect(g); g.connect(out || this.g); s.start(a.currentTime + delay);
    },
    play(n, v = 1) {
      if (!this.ac || !this.on || v <= 0.02) return;
      try {
        switch (n) {
          case 'jump': this.tone(260, 520, 0.12, 'square', 0.05 * v); break;
          case 'djump': this.tone(400, 900, 0.14, 'square', 0.05 * v); break;
          case 'dash': this.noise(0.18, 0.35 * v, 3000, 'highpass'); this.tone(300, 600, 0.1, 'triangle', 0.08 * v); break;
          case 'dive': this.noise(0.25, 0.3 * v, 1800, 'bandpass'); this.tone(500, 250, 0.22, 'triangle', 0.1 * v); break;
          case 'poundgo': this.tone(900, 1400, 0.1, 'sine', 0.1 * v); break;
          case 'pound': this.noise(0.4, 0.8 * v, 300); this.tone(110, 40, 0.35, 'sine', 0.5 * v); break;
          case 'land': this.noise(0.08, 0.2 * v, 500); break;
          case 'boing': this.tone(180, 720, 0.25, 'sine', 0.2 * v); break;
          case 'hit': this.noise(0.15, 0.5 * v, 900); this.tone(160, 60, 0.15, 'sine', 0.35 * v); break;
          case 'bonk': this.tone(700, 180, 0.18, 'square', 0.12 * v); this.noise(0.1, 0.4 * v, 1200); break;
          case 'boom': this.noise(0.8, 0.9 * v, 500); this.tone(90, 30, 0.6, 'sine', 0.6 * v); break;
          case 'break': this.noise(0.25, 0.35 * v, 1800, 'bandpass'); break;
          case 'whoosh': this.noise(0.12, 0.25 * v, 2500, 'highpass'); break;
          case 'zap': this.tone(900, 120, 0.25, 'sawtooth', 0.12 * v); break;
          case 'save': this.noise(0.6, 0.6 * v, 700, 'bandpass'); [330, 494, 659, 988].forEach((f, i) => this.tone(f, f * 1.5, 0.18, 'triangle', 0.12 * v, i * 0.05)); break;
          case 'mantle': this.tone(300, 520, 0.09, 'triangle', 0.09 * v); this.noise(0.06, 0.15 * v, 900); break;
          case 'rocket': this.noise(0.5, 0.5 * v, 900, 'bandpass'); this.tone(120, 520, 0.35, 'sawtooth', 0.07 * v); break;
          case 'drop': this.tone(1200, 500, 0.5, 'sine', 0.08 * v); this.tone(600, 600, 0.12, 'triangle', 0.1 * v, 0.5); this.tone(900, 900, 0.16, 'triangle', 0.1 * v, 0.62); break;
          case 'streak': [392, 523, 659, 880].forEach((f, i) => this.tone(f, f * 1.02, 0.14, 'square', 0.07 * v, i * 0.06)); break;
          case 'final': this.tone(220, 55, 1.4, 'sawtooth', 0.12 * v); this.noise(1.2, 0.5 * v, 300); break;
          case 'place': this.tone(320, 300, 0.08, 'triangle', 0.25 * v); break;
          case 'pick': this.tone(660, 990, 0.1, 'triangle', 0.2 * v); this.tone(990, 1320, 0.12, 'triangle', 0.18 * v, 0.08); break;
          case 'die': this.tone(500, 60, 0.7, 'sawtooth', 0.15 * v); this.noise(0.5, 0.3 * v, 700); break;
          case 'go': [523, 659, 784].forEach((f, i) => this.tone(f, f, 0.18, 'square', 0.08, i * 0.1)); break;
          case 'tick': this.tone(880, 880, 0.08, 'square', 0.06); break;
          case 'win': [523, 659, 784, 1047].forEach((f, i) => this.tone(f, f * 1.01, 0.3, 'triangle', 0.18, i * 0.13)); break;
          case 'crumble': this.noise(0.4, 0.2 * v, 400); break;
          case 'slip': this.tone(300, 1500, 0.45, 'sine', 0.18 * v); this.tone(1500, 400, 0.3, 'sine', 0.12 * v, 0.45); break;
          case 'swap': this.tone(300, 1200, 0.15, 'sawtooth', 0.08 * v); this.tone(1200, 300, 0.15, 'sawtooth', 0.08 * v, 0.15); break;
          case 'boo': { const o = this.tone(320, 260, 0.7, 'sine', 0.2 * v); const l = this.ac.createOscillator(), lg = this.ac.createGain(); l.frequency.value = 7; lg.gain.value = 25; l.connect(lg); lg.connect(o.frequency); l.start(); l.stop(this.ac.currentTime + 0.75); break; }
          case 'warn': this.tone(1400, 500, 1.2, 'sine', 0.06 * v); break;
          case 'surge': this.noise(1.5, 0.5, 160); this.tone(60, 40, 1.4, 'sawtooth', 0.12); break;
          case 'e1': this.tone(600, 900, 0.09, 'sine', 0.18 * v); this.tone(900, 1200, 0.1, 'sine', 0.16 * v, 0.1); break;
          case 'e2': [0, 0.11, 0.22].forEach((d, i) => this.tone(700 - i * 40, 500 - i * 40, 0.09, 'square', 0.06 * v, d)); break;
          case 'e3': this.tone(523, 523, 0.12, 'triangle', 0.16 * v); this.tone(784, 784, 0.2, 'triangle', 0.16 * v, 0.12); break;
          case 'e4': this.tone(700, 160, 0.8, 'sawtooth', 0.07 * v); break;
          case 'final': [392, 466, 523, 622].forEach((f, i) => this.tone(f, f, 0.16, 'sawtooth', 0.07, i * 0.09)); break;
        }
      } catch (e) { /* audio is optional */ }
    }
  };
  // Procedural music: a looping bass and arpeggio that speed up and thicken as the lava closes in.
  const Music = {
    next: 0, step: 0, intensity: 0,
    bass: [45, 45, 48, 45, 43, 43, 40, 43], arp: [0, 3, 7, 10, 12, 10, 7, 3],
    tick() {
      const A = Snd.ac; if (!A || !Snd.on || SET.music <= 0.01 || A.state !== 'running') return;
      const bpm = 108 + this.intensity * 46, dt = 60 / bpm / 2;
      if (this.next < A.currentTime) this.next = A.currentTime + 0.05;
      while (this.next < A.currentTime + 0.25) {
        const s = this.step++ % 16, i = s % 8, bar = Math.floor(this.step / 16) % 4, when = this.next - A.currentTime;
        const root = this.bass[(i + bar * 2) % 8], f = n => 440 * Math.pow(2, (n - 69) / 12);
        if (s % 2 === 0) Snd.tone(f(root), f(root) * 0.98, dt * 1.6, 'triangle', 0.5, when, Snd.mg);
        if (this.intensity > 0.15) Snd.tone(f(root + 24 + this.arp[(s + bar) % 8]), f(root + 24 + this.arp[(s + bar) % 8]), dt * 0.8, 'square', 0.06 + this.intensity * 0.06, when, Snd.mg);
        if (s % 4 === 0) Snd.noise(0.12, 0.6, 120, 'lowpass', when, Snd.mg);
        if (this.intensity > 0.45 && s % 2 === 1) Snd.noise(0.04, 0.25, 7000, 'highpass', when, Snd.mg);
        if (this.intensity > 0.75 && s % 4 === 2) Snd.noise(0.1, 0.35, 1800, 'bandpass', when, Snd.mg);
        this.next += dt;
      }
    }
  };
  setInterval(() => { try { Music.tick(); } catch (e) { } }, 80);

  // ---------------- state ----------------
  let mode = 'attract';       // attract | solo | host | online
  let sim = null, net = null, myId = 0;
  let world = null;           // the object the renderer reads: a Sim, or net.state
  let acc = 0, specIdx = 0, lastCount = -1, bannerT = 0, alignCam = true;
  let camYaw = 0, camPitch = -0.2, camDist = 6.5, lastMouseT = 0;
  const camT = new T.Vector3(0, 5, 0);
  const keys = {}; let useHeld = false, useLatch = false, dashLatch = false, poundLatch = false, emoteLatch = 0, rmb = false, locked = false;
  const touchMove = { x: 0, y: 0 };
  const lastKind = {};       // last way each player got hit, for the kill feed
  let finalShown = false, resultsT = -1, assistOn = false;

  const findP = id => world && world.players.find(p => p.id === id);
  const me = () => findP(myId);
  const pName = id => { const p = findP(id); return p ? p.name : 'Someone'; };
  const look = () => ({ color: SET.color || '', hat: SET.hat || 'none' });
  // unified per-player flags for sim players and network players
  function F(p) {
    if (p.flags !== undefined) { const f = p.flags; return { alive: !!(f & 1), gr: !!(f & 2), kb: !!(f & 8), ghost: !!(f & 16), dash: !!(f & 32), dive: !!(f & 64), pound: !!(f & 128), slip: !!(f & 256) }; }
    return { alive: p.alive, gr: !!p.ground, kb: p.kb > 0, ghost: !!p.ghost, dash: p.dashT > 0, dive: !!p.dive, pound: !!p.pound, slip: p.slipT > 0 };
  }

  function startAttract() {
    mode = 'attract'; myId = 0; leaveNet();
    sim = new S.Sim({ bots: 8 }); world = sim; acc = 0;
    $('menu').hidden = false; $('hud').hidden = true; $('touch').hidden = true; $('pause').hidden = true; $('results').hidden = true;
  }
  function newSim() { return new S.Sim({ bots: +$('bots').value, map: +$('mapSel').value, mods: $('mods').checked }); }
  function startSolo() {
    Snd.init();
    const name = playerName();
    leaveNet();
    sim = newSim(); world = sim;
    myId = sim.addPlayer(name, false, look()).id; mode = 'solo'; acc = 0;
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
    $('menu').hidden = true; $('hud').hidden = false; $('touch').hidden = !isTouch; $('pause').hidden = true; $('results').hidden = true;
    $('feed').innerHTML = ''; specIdx = 0; camPitch = -0.2; finalShown = false;
    if (!isTouch) tryLock();
  }
  function saveName(n) { try { localStorage.setItem('lavaName', n); } catch (e) { } }
  try { const n = localStorage.getItem('lavaName'); if (n) $('nm').value = n; } catch (e) { }

  // ---------------- online client ----------------
  class Net {
    constructor(name, link) {
      this.state = { phase: 'wait', timer: 0, lava: -4, mapIdx: 0, top: 54, winner: 0, lw: 0, mod: 'none', surge: 0, blocks: [], items: [], proj: [], traps: [], players: [] };
      this.pm = new Map(); this.evq = []; this.rtt = 80; this.sendT = 0; this.pingT = 0; this.snapMe = true; this.lastHitN = -1; this.liftT = 0; this.liftSrv = 0;
      this.pred = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, ground: null, input: {}, boots: 0, kb: 0, dbl: false, jumpHeld: false };
      this.link = link; this.opened = false;
      link.onopen = () => { this.opened = true; this.send({ type: 'join', name, look: look() }); };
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
      if (m.type === 'welcome') { myId = m.id; this.roster(m.roster); if (m.room) setRoomChip(m.room); if (m.phase === 'play') banner('Round in progress', 'You join next round · fly around as a ghost meanwhile'); }
      else if (m.type === 'full') { this.opened = false; this.link.onclose('That room is full.'); }
      else if (m.type === 'round') {
        st.blocks = m.blocks; st.mapIdx = m.map; st.top = m.top; st.mod = m.mod || 'none'; st.items = []; st.proj = []; st.traps = [];
        this.liftT = this.liftSrv = 0; this.snapMe = true; this.evq.push({ t: 'round' });
      } else if (m.type === 'pong') this.rtt = this.rtt * 0.7 + (performance.now() - m.t) * 0.3;
      else if (m.type === 'snap') {
        Object.assign(st, { phase: m.phase, timer: m.timer, lava: m.lava, mapIdx: m.map, top: m.top, winner: m.winner, lw: m.lw, mod: m.mod, surge: m.surge });
        this.liftSrv = m.lt || 0; if (Math.abs(this.liftT - this.liftSrv) > 0.25) this.liftT = this.liftSrv;
        if (m.r) this.roster(m.r);
        const seen = new Set(), now = performance.now();
        for (const a of m.p) {
          let p = this.pm.get(a[0]);
          if (!p) { p = { id: a[0], name: 'Player', color: '#ffffff', kills: 0, wins: 0, rx: a[1], ry: a[2], rz: a[3] }; this.pm.set(a[0], p); }
          const f = a[9];
          Object.assign(p, { sx: a[1], sy: a[2], sz: a[3], vx: a[4], vy: a[5], vz: a[6], syaw: a[7], pitch: a[8], flags: f, alive: !!(f & 1), ghost: !!(f & 16), inRound: !!(f & 4),
            tool: S.TOOL_IDX[a[10]] || null, uses: a[11], boots: a[12], hitN: a[13], dashCd: a[14], saves: a[15] | 0, st: now });
          if (p.yaw === undefined) p.yaw = p.syaw;
          seen.add(a[0]);
        }
        for (const id of [...this.pm.keys()]) if (!seen.has(id)) this.pm.delete(id);
        st.players = [...this.pm.values()];
        st.items = m.i.map(a => ({ id: a[0], t: S.ITEMS[a[1]], x: a[2], y: a[3], z: a[4], fall: a[5] ? 1 : 0 }));
        st.proj = m.b.map(a => ({ id: a[0], x: a[1], y: a[2], z: a[3], k: a[4] ? 'meteor' : 'bomb' }));
        st.traps = (m.tr || []).map(a => ({ id: a[0], x: a[1], y: a[2], z: a[3] }));
        for (const e of m.e || []) {
          if (e.t === 'rm') { const i = st.blocks.findIndex(b => b.id === e.id); if (i >= 0) { st.blocks[i].dead = true; st.blocks.splice(i, 1); } }
          else if (e.t === 'add') st.blocks.push(e.b);
          else if (e.t === 'swap' && (e.a === myId || e.b === myId)) this.snapMe = true;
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
      if (this.sendT <= 0) { this.sendT = 1 / 30; this.send(Object.assign({ type: 'in' }, inp)); useLatch = dashLatch = poundLatch = false; emoteLatch = 0; }
      if (this.pingT <= 0) { this.pingT = 2; this.send({ type: 'ping', t: performance.now() }); }
      this.liftT += dt;
      for (const b of this.state.blocks) if (b.amp) { const ny = S.liftY(b, this.liftT); b.dy = ny - b.y; b.y = ny; }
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
      if (this.snapMe) { Object.assign(P, { x: s.sx, y: s.sy, z: s.sz, vx: 0, vy: 0, vz: 0, pound: false, dive: false, dashT: 0 }); this.snapMe = false; this.lastHitN = s.hitN; }
      if (s.hitN !== this.lastHitN) { this.lastHitN = s.hitN; P.vx = s.vx; P.vy = s.vy; P.vz = s.vz; P.kb = 0.5; P.ground = null; P.pound = P.dive = false; P.dashT = 0; if (s.flags & 256) P.slipT = 1.1; }
      P.input = inp; P.yaw = inp.yaw; P.pitch = inp.pitch; P.boots = s.boots;
      if (P.ground && P.ground.dy) P.y += P.ground.dy;
      this.acc = (this.acc || 0) + dt;
      const env = S.envFor(this.state.mod);
      while (this.acc >= 1 / 60) {
        this.acc -= 1 / 60; S.movePlayer(P, 1 / 60, this.state.blocks, env); if (P.kb > 0) P.kb -= 1 / 60;
        localMoveFx(P, s);
      }
      const lead = Math.min(0.2, this.rtt / 2000 + 0.03);
      const tx = s.sx + s.vx * lead, ty = s.sy + Math.max(0, s.vy) * lead, tz = s.sz + s.vz * lead;
      const err = Math.hypot(tx - P.x, ty - P.y, tz - P.z);
      if (err > 4) { P.x = tx; P.y = ty; P.z = tz; }
      else { const k = Math.min(1, dt * (P.kb > 0 ? 8 : 2.5)); P.x += (tx - P.x) * k; P.z += (tz - P.z) * k; if (err > 0.6) P.y = Math.max(P.y + (ty - P.y) * k, Math.min(P.y, s.sy)); }
      s.rx = P.x; s.ry = P.y; s.rz = P.z; s.yaw = P.yaw; s.vx = P.vx; s.vy = P.vy; s.vz = P.vz;
      s.flags = (s.flags & ~(2 | 32 | 64 | 128)) | (P.ground ? 2 : 0) | (P.dashT > 0 ? 32 : 0) | (P.dive ? 64 : 0) | (P.pound ? 128 : 0);
      s.dashCd = Math.max(0, P.dashCd || 0);
    }
  }
  // effects for our own predicted movement (online), so they happen with no delay
  function localMoveFx(P, s) {
    const ev = P.ev || 0; if (!ev) return;
    const x = P.x, y = P.y - S.PH, z = P.z;
    if (ev & 1) { Snd.play(P.ground || P.coy > 0 ? 'jump' : 'djump', 0.7); dust(x, y, z, 5, 2); }
    if (ev & 2) { Snd.play('dash'); fovKick = 1; dust(x, y, z, 8, 3); }
    if (ev & 4) { Snd.play('dive'); fovKick = 1; }
    if (ev & 8) Snd.play('poundgo');
    if (ev & 16) { Snd.play('pound'); shake = Math.max(shake, 0.4); ring(x, y + 0.1, z, 0xffffff, 0.4, 3.2, 0.35); dust(x, y, z, 16, 6); }
    if (ev & 32) { Snd.play('land', 0.6); dust(x, y, z, 6, 2.5); }
    if (ev & 64) { Snd.play('mantle', 0.8); dust(x, y, z, 4, 1.5); }
    const av = avatars.get(s.id); if (av && (ev & 32 || ev & 16)) av.land = 1;
  }
  // ---------------- transports ----------------
  function wsLink() {
    const ws = new WebSocket(wsBase() + '/ws');
    const L = { send: o => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); }, close: () => { try { ws.close(); } catch (e) { } } };
    ws.onopen = () => L.onopen && L.onopen();
    ws.onmessage = e => { try { L.onmsg(JSON.parse(e.data)); } catch (err) { } };
    ws.onclose = () => L.onclose && L.onclose();
    return L;
  }
  // Peer-to-peer rooms: the host's browser runs the arena; PeerJS's free public service only introduces players.
  const PREFIX = 'lavaroyale-v2-', PUB_SLOTS = 16, MAX_HUMANS = 12;
  const SITE = 'https://ashwinjecku27.github.io/lava-royale/';
  const PEER_OPTS = Object.assign({ debug: 0, config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }, { urls: 'stun:global.stun.twilio.com:3478' }] } }, window.LAVA_PEER_OPTS || {});
  function makePeer(id) {
    return new Promise((res, rej) => {
      if (!window.Peer) return rej({ type: 'no-lib' });
      let p; try { p = id ? new Peer(id, PEER_OPTS) : new Peer(PEER_OPTS); } catch (e) { return rej(e); }
      const to = setTimeout(() => { rej({ type: 'timeout' }); p.destroy(); }, 9000);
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
    const to = setTimeout(() => !conn.open && fail("Couldn't connect to that room: a network is blocking direct connections. Set a relay server in Settings to get around it."), 15000);
    conn.on('open', () => { clearTimeout(to); L.onopen && L.onopen(); });
    conn.on('data', m => L.onmsg && L.onmsg(m));
    conn.on('close', () => fail());
    conn.on('error', () => fail());
    peer.on('error', e => { if (e.type === 'peer-unavailable') fail(netErr(e)); });
    return L;
  }
  // ---------------- relay fallback ----------------
  // School and office networks often block the direct browser-to-browser (WebRTC) connections rooms normally use.
  // A deployed copy of server.js can forward room traffic instead, over the same HTTPS port as any website.
  const QS = new URLSearchParams(location.search);
  let serverBase = '', serverState = 'none', findT = 0;      // serverState: none | checking | ok | down
  const normBase = u => { u = String(u || '').trim().replace(/\/+$/, ''); if (!u) return ''; if (!/^https?:\/\//i.test(u)) u = 'https://' + u; try { const x = new URL(u); return x.origin; } catch (e) { return ''; } };
  function serverCandidates() {
    const c = [QS.get('server'), SET.server, window.LAVA_SERVER].map(normBase).filter(Boolean);
    if (/^https?:$/.test(location.protocol) && !location.href.startsWith(SITE)) c.push(location.origin);    // the page itself may be served by server.js
    return [...new Set(c)];
  }
  const wsBase = () => (serverBase || location.origin).replace(/^http/, 'ws');
  let serverReady = Promise.resolve();
  function findServer() { serverReady = doFindServer(); return serverReady; }
  const relayAvail = async () => { if (serverState === 'checking') await serverReady; return canRelay() && SET.net !== 'direct'; };
  async function doFindServer() {
    const cands = serverCandidates();
    serverState = cands.length ? 'checking' : 'none'; showRelayNote();
    for (const base of cands) {
      for (let attempt = 0; attempt < 2; attempt++) {     // free hosts can take up to a minute to wake up
        try {
          const ac = new AbortController(), to = setTimeout(() => ac.abort(), base === location.origin ? 4000 : 35000);
          const r = await fetch(base + '/api/ping', { cache: 'no-store', signal: ac.signal }); clearTimeout(to);
          const j = r.ok ? await r.json() : null;
          if (j && j.lava) {
            serverBase = base; serverState = j.relay ? 'ok' : 'old'; showRelayNote();
            $('bOnline').hidden = false; $('bOnline').disabled = false; $('onlineNote').hidden = false;
            $('onlineNote').textContent = `Server online · ${j.humans} player${j.humans === 1 ? '' : 's'} in the arena`;
            return;
          }
          break;
        } catch (e) { if (base === location.origin) break; }
      }
    }
    serverBase = ''; serverState = cands.length ? 'down' : 'none'; showRelayNote();
  }
  const canRelay = () => !!serverBase && serverState === 'ok';
  function showRelayNote() {
    const el = $('relayNote'); if (!el) return;
    const host = serverBase ? new URL(serverBase).host : '';
    el.textContent = serverState === 'ok' ? (SET.net === 'relay' ? `Relay only: all room traffic goes through ${host}` : `Relay ready (${host}): if your network blocks direct connections, rooms switch to it automatically`)
      : serverState === 'checking' ? 'Waking up the relay server… (free servers can take up to a minute)'
      : serverState === 'down' ? "Couldn't reach the relay server. Rooms will try direct connections only."
      : serverState === 'old' ? 'That server is running an old version without the relay.' : 'No relay server set: on networks that block direct connections, add one in Settings.';
  }
  const ctlMsg = o => '!' + JSON.stringify(o);
  // a joiner's link to a room through the relay; same shape as peerLink's
  function relayLink(code) {
    const ws = new WebSocket(wsBase() + '/relay');
    const L = { via: 'relay', send: o => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); }, close: () => { done = true; try { ws.close(); } catch (e) { } } };
    let opened = false, done = false;
    const fail = why => { if (done) return; done = true; try { ws.close(); } catch (e) { } L.onclose && L.onclose(why); };
    const to = setTimeout(() => !opened && fail("Couldn't reach the relay server."), 40000);
    ws.onopen = () => ws.send(ctlMsg({ type: 'join', code }));
    ws.onmessage = e => {
      const d = String(e.data);
      if (d[0] === '!') {
        let m; try { m = JSON.parse(d.slice(1)); } catch (err) { return; }
        if (m.type === 'joined') { opened = true; clearTimeout(to); L.onopen && L.onopen(); }
        else if (m.type === 'nohost') fail('No room with that code. Check the code, or the host may have left.');
        else if (m.type === 'hostgone') fail('The host left the room');
        else if (m.type === 'error') fail(m.why === 'full' ? 'That room is full.' : 'The relay refused the connection.');
        return;
      }
      let m; try { m = JSON.parse(d); } catch (err) { return; }
      L.onmsg && L.onmsg(m);
    };
    ws.onclose = () => { clearTimeout(to); fail(opened ? undefined : "Couldn't reach the relay server."); };
    return L;
  }
  // try a direct connection first; if the network blocks it, quietly switch to the relay
  function autoLink(code, name) {
    const L = { send: o => cur && cur.send(o), close: () => { closed = true; clearTimeout(to); if (cur) cur.close(); if (peerP) peerP.then(p => p && p.destroy && !cur && p.destroy()).catch(() => { }); } };
    let cur = null, closed = false, opened = false, onRelay = false, to = 0, peerP = null;
    const attach = (link, relay) => {
      cur = link;
      link.onopen = () => { if (closed) return; opened = true; clearTimeout(to); L.via = relay ? 'relay' : 'direct'; L.onopen && L.onopen(); };
      link.onmsg = m => L.onmsg && L.onmsg(m);
      link.onclose = async why => { if (closed || cur !== link) return; if (!opened && !relay && await relayAvail()) return toRelay(); if (!closed) L.onclose && L.onclose(why); };
    };
    const toRelay = () => {
      if (onRelay || closed) return; onRelay = true; clearTimeout(to);
      const old = cur; cur = null; if (old) { old.onclose = null; old.close(); }
      menuStatus(''); banner('Connecting…', 'Direct connection blocked: switching to the relay');
      attach(relayLink(code), true);
      to = setTimeout(() => { if (!opened && cur) cur.close(); }, 45000);
    };
    if (SET.net === 'relay' && canRelay()) { onRelay = true; attach(relayLink(code), true); return L; }
    peerP = makePeer().then(peer => {
      if (closed || onRelay) { peer.destroy(); return null; }
      attach(peerLink(peer, PREFIX + code.toLowerCase(), name), false); return peer;
    }, async e => { if (closed || onRelay) return null; if (await relayAvail()) toRelay(); else if (!closed && !opened) L.onclose && L.onclose(netErr(e)); return null; });
    if (SET.net !== 'direct') to = setTimeout(async () => { if (!opened && !closed && await relayAvail() && !opened) toRelay(); }, 8000);
    return L;
  }
  // the host's side of the relay: each relay client looks like a PeerJS DataConnection to the Host class
  function relayHost(code, isPublic) {
    return new Promise((res, rej) => {
      const ws = new WebSocket(wsBase() + '/relay');
      const RH = { ws, conns: new Map(), onconn: null, alive: true,
        sendTo(ids, str) { if (ws.readyState === 1 && ids.length) ws.send(ids.join(',') + '|' + str); },
        ctl(o) { if (ws.readyState === 1) ws.send(ctlMsg(o)); },
        close() { this.alive = false; try { ws.close(); } catch (e) { } } };
      let ok = false;
      const to = setTimeout(() => { if (!ok) { rej({ type: 'relay-down' }); try { ws.close(); } catch (e) { } } }, 30000);
      ws.onopen = () => ws.send(ctlMsg({ type: 'host', code, pub: isPublic }));
      ws.onmessage = e => {
        const d = String(e.data);
        if (d[0] === '!') {
          let m; try { m = JSON.parse(d.slice(1)); } catch (err) { return; }
          if (m.type === 'hosted') { ok = true; clearTimeout(to); res(RH); }
          else if (m.type === 'taken') { clearTimeout(to); rej({ type: 'unavailable-id' }); ws.close(); }
          else if (m.type === 'error') { clearTimeout(to); rej({ type: 'relay-' + m.why }); ws.close(); }
          else if (m.type === 'open') {
            const c = { rh: RH, cid: m.cid, open: true, metadata: {}, h: {},
              on(ev, fn) { (this.h[ev] = this.h[ev] || []).push(fn); },
              emit(ev, a) { (this.h[ev] || []).forEach(f => f(a)); },
              send(o) { if (this.open) RH.sendTo([this.cid], JSON.stringify(o)); },
              close() { if (!this.open) return; this.open = false; RH.ctl({ type: 'kick', cid: this.cid }); this.emit('close'); } };
            RH.conns.set(m.cid, c); RH.onconn && RH.onconn(c); c.emit('open');
          } else if (m.type === 'gone') { const c = RH.conns.get(m.cid); if (c) { RH.conns.delete(m.cid); if (c.open) { c.open = false; c.emit('close'); } } }
          return;
        }
        const bar = d.indexOf('|'); if (bar < 1) return;
        const c = RH.conns.get(+d.slice(0, bar)); if (!c) return;
        let m; try { m = JSON.parse(d.slice(bar + 1)); } catch (err) { return; }
        c.emit('data', m);
      };
      ws.onclose = () => {
        clearTimeout(to); if (!ok) return rej({ type: 'relay-down' });
        for (const c of RH.conns.values()) if (c.open) { c.open = false; c.emit('close'); }
        RH.conns.clear(); if (RH.alive && RH.ondown) RH.ondown();
      };
    });
  }
  const cleanName = n => String(n || 'Player').replace(/[^\p{L}\p{N} _\-.]/gu, '').trim().slice(0, 16) || 'Player';
  class Host {
    constructor(sim, peer, code, isPublic, roomName, rh) {
      Object.assign(this, { sim, peer, rh, code, isPublic, roomName, conns: new Set(), pending: [], rosterDirty: true, tick: 0 });
      if (peer) {
        peer.on('connection', c => this.accept(c));
        peer.on('disconnected', () => { if (host === this) setTimeout(() => { try { peer.reconnect(); } catch (e) { } }, 1500); });
      }
      if (rh) this.attachRelay(rh);
    }
    attachRelay(rh) {
      this.rh = rh;
      {
        rh.onconn = c => this.accept(c);
        rh.ondown = () => { if (host === this) toast('Lost the relay server: friends on blocked networks were disconnected'); };
        this.infoT = setInterval(() => rh.ctl({ type: 'info', info: this.info() }), 3000); rh.ctl({ type: 'info', info: this.info() });
      }
    }
    info() { return { type: 'info', name: this.roomName, players: this.sim.players.filter(p => !p.bot).length, max: MAX_HUMANS, map: S.MAPS[this.sim.mapIdx], phase: this.sim.phase }; }
    roundMsg() { return { type: 'round', map: this.sim.mapIdx, top: this.sim.top, mod: this.sim.mod, blocks: this.sim.blocks.filter(b => !b.dead).map(S.blockData) }; }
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
        const name = cleanName(m.name), lk = m.look && typeof m.look === 'object' ? { color: String(m.look.color || ''), hat: String(m.look.hat || '') } : {};
        c.player = sim.addPlayer(name, false, lk); this.conns.add(c);
        const bot = sim.players.find(p => p.bot && !p.alive);
        if (bot && sim.players.length > Math.max(sim.botTarget, 2)) sim.removePlayer(bot.id);
        c.send({ type: 'welcome', id: c.player.id, roster: sim.roster(), room: this.code, phase: sim.phase });
        c.send(this.roundMsg());
        feed(`<b style="color:${esc(c.player.color)}">${esc(name)}</b> joined the room`);
      } else if (m.type === 'in' && c.player) applyInput(c.player.input, m);
      else if (m.type === 'ping') c.send({ type: 'pong', t: m.t });
    }
    drop(c) {
      if (!this.conns.has(c)) return;
      this.conns.delete(c);
      if (c.player) { this.sim.removePlayer(c.player.id); feed(`<b>${esc(c.player.name)}</b> left the room`); }
    }
    broadcast(o) {
      let ids = null;
      for (const c of this.conns) {
        if (!c.open) continue;
        if (c.rh) (ids || (ids = [])).push(c.cid);         // relay clients: serialise once, the server fans it out
        else { try { c.send(o); } catch (e) { } }
      }
      if (ids) this.rh.sendTo(ids, JSON.stringify(o));
    }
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
    close() {
      clearInterval(this.infoT);
      for (const c of this.conns) { try { c.close(); } catch (e) { } }
      try { this.peer && this.peer.destroy(); } catch (e) { } try { this.rh && this.rh.close(); } catch (e) { }
    }
  }
  function applyInput(i, m) {
    const num = (v, lo, hi) => { v = +v; return Number.isFinite(v) ? clamp(v, lo, hi) : 0; };
    i.mx = num(m.mx, -1, 1); i.mz = num(m.mz, -1, 1); i.yaw = num(m.yaw, -1e4, 1e4); i.pitch = num(m.pitch, -1.6, 1.6);
    i.jump = !!m.jump; i.use = !!m.use; i.dash = !!m.dash; i.pound = !!m.pound;
    if (m.emote) i.emote = num(m.emote, 0, 4) | 0;
  }
  let host = null;
  const CODE_CH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  async function startHost() {
    Snd.init();
    const name = playerName(), isPublic = $('pubRoom').checked;
    menuStatus('Opening your room…'); setBusy(true);
    let peer = null, rh = null, code = '', lastErr = null;
    const direct = SET.net !== 'relay' || !canRelay(); let relay = SET.net !== 'direct' && canRelay();
    // open the room both ways at once (direct and relay) under the same code, so anyone can get in
    for (let n = 1, k = 0; isPublic ? n <= PUB_SLOTS : k < 4; n++, k++) {
      code = isPublic ? 'PUB' + n : Array.from({ length: 5 }, () => CODE_CH[Math.floor(Math.random() * CODE_CH.length)]).join('');
      const [pr, rr] = await Promise.allSettled([direct ? makePeer(PREFIX + code.toLowerCase()) : Promise.reject({ type: 'skip' }), relay ? relayHost(code, isPublic) : Promise.reject({ type: 'skip' })]);
      peer = pr.status === 'fulfilled' ? pr.value : null; rh = rr.status === 'fulfilled' ? rr.value : null;
      const taken = (pr.reason && pr.reason.type === 'unavailable-id') || (rr.reason && rr.reason.type === 'unavailable-id');
      if (taken) { if (peer) peer.destroy(); if (rh) rh.close(); peer = rh = null; continue; }
      if (peer || rh) break;
      if (!relay && serverState === 'checking' && SET.net !== 'direct') {      // direct failed and the relay is still waking up: wait for it, then retry
        menuStatus('Direct connections look blocked. Waking up the relay server…');
        await serverReady; if (canRelay()) { relay = true; k--; n--; continue; }
      }
      lastErr = pr.reason && pr.reason.type !== 'skip' ? pr.reason : rr.reason; break;
    }
    if (!peer && !rh) {
      setBusy(false);
      menuStatus(isPublic && !lastErr ? 'All public room slots are busy. Host a private room instead.' : lastErr && lastErr.type === 'relay-down' ? "Couldn't reach the relay server." : netErr(lastErr), true); return;
    }
    setBusy(false); menuStatus('');
    leaveNet();
    sim = newSim(); world = sim;
    myId = sim.addPlayer(name, false, look()).id; mode = 'host'; acc = 0; hostLast = performance.now();
    host = new Host(sim, peer, code, isPublic, `${name}'s room`, rh);
    if (!peer) toast('Direct connections are blocked here, so your room runs through the relay server');
    if (!rh && SET.net !== 'direct' && serverState === 'checking') {      // relay still waking up: add it to the room once it answers
      const h = host;
      serverReady.then(() => canRelay() && host === h ? relayHost(code, isPublic) : null).then(r => { if (r) { if (host === h) h.attachRelay(r); else r.close(); } }).catch(() => { });
    }
    setRoomChip(code);
    enterGame();
    banner(`Room ${code}`, 'Share the invite link so friends can join');
  }
  async function joinRoom(codeIn) {
    Snd.init();
    const code = String(codeIn || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!code) { menuStatus('Type a room code first.', true); $('code').focus(); return; }
    menuStatus('');
    leaveNet();
    const link = autoLink(code, playerName());
    sim = null; net = new Net(playerName(), link); world = net.state; mode = 'online'; myId = 0;
    rebuildBlocks([]); setRoomChip(code);
    enterGame();
    banner('Connecting…', `Room ${code}`);
  }
  async function browseRooms() {
    const list = $('rooms'); $('bRefresh').disabled = true;
    list.innerHTML = '<p class="note">Looking for public rooms…</p>';
    let peer = null;
    if (!(SET.net === 'relay' && canRelay())) { try { peer = await makePeer(); } catch (e) { if (!canRelay()) { list.innerHTML = `<p class="note">${esc(netErr(e))}</p>`; $('bRefresh').disabled = false; return; } } }
    const found = new Map();
    const render = final => {
      const rows = [...found.values()].sort((a, b) => b.players - a.players);
      list.innerHTML = rows.length ? rows.map(r => `<div class="room"><div><b>${esc(r.name)}</b><small>${esc(r.map)} · ${r.players | 0}/${r.max | 0} players</small></div><button data-code="${esc(r.code)}"${r.players >= r.max ? ' disabled' : ''}>Join</button></div>`).join('')
        : `<p class="note">${final ? 'No public rooms right now. Host one and invite friends!' : 'Looking for public rooms…'}</p>`;
    };
    if (peer) for (let n = 1; n <= PUB_SLOTS; n++) {
      const c = peer.connect(PREFIX + 'pub' + n, { metadata: { probe: true } });
      c.on('data', m => { if (m && m.type === 'info') { found.set('PUB' + n, Object.assign(m, { code: 'PUB' + n })); render(false); } try { c.close(); } catch (e) { } });
    }
    if (canRelay()) {        // rooms reachable through the relay
      try {
        const ws = new WebSocket(wsBase() + '/relay');
        ws.onopen = () => ws.send(ctlMsg({ type: 'list' }));
        ws.onmessage = e => { try { const m = JSON.parse(String(e.data).slice(1)); if (m.type === 'list') { for (const r of m.rooms) if (r && r.code && !found.has(r.code)) found.set(r.code, r); render(false); } } catch (err) { } ws.close(); };
      } catch (e) { }
    }
    setTimeout(() => { try { peer && peer.destroy(); } catch (e) { } render(true); $('bRefresh').disabled = false; }, 6000);
  }
  function leaveNet() { if (net) { const n = net; net = null; n.close(); } if (host) { const h = host; host = null; h.close(); } setRoomChip(''); }
  function playerName() { const n = ($('nm').value.trim() || 'Player').slice(0, 16); saveName(n); return n; }
  function menuStatus(t, bad) { const el = $('status'); el.textContent = t; el.classList.toggle('bad', !!bad); }
  function setBusy(b) { for (const id of ['bSolo', 'bHost', 'bJoin']) $(id).disabled = b; }
  function inviteUrl(code) {
    const extra = serverBase && serverBase !== location.origin && serverBase !== normBase(window.LAVA_SERVER) ? '&server=' + encodeURIComponent(serverBase) : '';    // friends get your relay too
    return (location.href.startsWith('http') ? location.origin + location.pathname : SITE) + '?room=' + encodeURIComponent(code) + extra;
  }
  function setRoomChip(code) {
    $('roomChip').hidden = !code;
    if (code) { $('roomCode').textContent = code; $('bCopy').textContent = 'Copy invite link'; }
  }

  function lerpAng(a, b, k) { let d = b - a; while (d > Math.PI) d -= 6.2832; while (d < -Math.PI) d += 6.2832; return a + d * k; }
  const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= 6.2832; while (d < -Math.PI) d += 6.2832; return d; };

  // ---------------- events → effects ----------------
  const _v = new T.Vector3();
  const vol = (x, y, z) => clamp(1 - camera.position.distanceTo(_v.set(x, y, z)) / 45, 0, 1);
  const posOf = id => { const p = findP(id); return p ? { x: p.rx ?? p.x, y: p.ry ?? p.y, z: p.rz ?? p.z, p } : null; };
  const nameTag = id => `<b style="color:${esc(colorOf(id))}">${esc(pName(id))}</b>`;
  const KO_VERB = { tackle: ['bulldozed', 'body-slammed', 'tackled'], hammer: ['bonked', 'hammered', 'flattened'], blast: ['yeeted', 'blasted', 'blew away'], boom: ['launched', 'exploded', 'sent flying'],
    punch: ['shoved', 'booped', 'pushed'], pound: ['squashed', 'pancaked', 'stomped'], slip: ['banana-peeled', 'slipped up'], boo: ['spooked', 'scared off'], swap: ['swapped', 'switcheroo-ed'] };
  function handleEvent(e) {
    const att = mode !== 'attract';
    switch (e.t) {
      case 'round': rebuildBlocks(world.blocks); makeBeacons(world.blocks); slowT = 0; palIdx = world.mapIdx | 0; $('feed').innerHTML = ''; $('results').hidden = true; resultsT = -1; finalShown = false;
        for (const [, m] of itemMeshes) scene.remove(m); itemMeshes.clear();
        for (const [, m] of trapMeshes) scene.remove(m); trapMeshes.clear();
        if (att) { const md = S.MODS[world.mod] || S.MODS.none; banner(S.MAPS[world.mapIdx], world.mod && world.mod !== 'none' ? `Modifier: ${md.name} · ${md.tip}` : 'Get ready to climb'); }
        specIdx = 0; alignCam = true; break;
      case 'rm': { const m = blockMeshes.get(e.id); if (m) Snd.play('break', vol(m.position.x, m.position.y, m.position.z)); removeBlockMesh(e.id); break; }
      case 'add': if (!blockMeshes.has(e.b.id)) addBlockMesh(e.b); burst(e.b.x, e.b.y, e.b.z, 8, e.b.t === 'bounce' ? 0xff4fa3 : 0xf0c66b, 3, 0.15, 1); Snd.play('place', vol(e.b.x, e.b.y, e.b.z)); break;
      case 'crumble': shaking.set(e.id, 0.9); { const m = blockMeshes.get(e.id); if (m) Snd.play('crumble', vol(m.position.x, m.position.y, m.position.z)); } break;
      case 'boom': {
        const fl = new T.Mesh(sphere(1, 16, 12), new T.MeshBasicMaterial({ color: 0xffa030, transparent: true, blending: T.AdditiveBlending, depthWrite: false }));
        fl.position.set(e.x, e.y, e.z); addFx(fl, 0.45, k => { fl.scale.setScalar(0.5 + (1 - k) * 4.5); fl.material.opacity = k; });
        burst(e.x, e.y, e.z, 50, 0xff7a20, 9, 0.35, 3); burst(e.x, e.y, e.z, 20, 0xffe080, 6, 0.25, 2); ring(e.x, e.y, e.z, 0xffb040, 0.5, 5, 0.5);
        dust(e.x, e.y, e.z, 14, 7, 0x5a4a48);
        const v = vol(e.x, e.y, e.z); Snd.play('boom', v); shake = Math.max(shake, v * 0.7); break;
      }
      case 'hit': {
        lastKind[e.id] = e.k;
        const big = e.k === 'hammer' || e.k === 'tackle' || e.k === 'boom' || e.k === 'pound';
        burst(e.x, e.y, e.z, big ? 18 : 10, 0xffffff, big ? 6 : 4, 0.12, 2); ring(e.x, e.y, e.z, 0xffffff, 0.3, big ? 2.4 : 1.6, 0.25);
        Snd.play(e.k === 'tackle' || e.k === 'hammer' ? 'bonk' : 'hit', vol(e.x, e.y, e.z));
        if (big && e.k !== 'boom') textPop(e.x, e.y + 1.2, e.z, e.k === 'hammer' ? 'BONK!' : e.k === 'tackle' ? 'WHAM!' : 'SPLAT!', '#ffe14d', 1.2);
        if (e.k === 'boo') textPop(e.x, e.y + 1.2, e.z, 'BOO!', '#e8e8ff');
        if (e.id === myId) shake = Math.max(shake, 0.4);
        const av = avatars.get(e.id); if (av) av.spin = 1;
        break;
      }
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
        else if (e.tool === 'banana') Snd.play('place', v);
        else if (e.tool === 'rocket') {
          Snd.play('rocket', e.id === myId ? 1 : v);
          ring(e.x, e.y - 1.4, e.z, 0xff7a2a, 0.3, 2.2, 0.4);
          for (let i = 0; i < 26; i++) sparks.spawn(e.x + (Math.random() - 0.5) * 0.3, e.y - 1.2, e.z + (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 3, -4 - Math.random() * 6, (Math.random() - 0.5) * 3, 0.15 + Math.random() * 0.2, Math.random() < 0.5 ? 0xffb040 : 0xff5a20, 0.5, 0.3);
          dust(e.x, e.y - 1.5, e.z, 10, 3, 0x9a8a88);
          if (av) av.rocketT = 0.9;
          if (e.id === myId) { fovKick = 1.2; shake = Math.max(shake, 0.15); if (mode === 'online' && net && net.pred) { const P = net.pred; P.vy = Math.max(P.vy, 0) * 0.3 + 15.5; P.ground = null; P.cut = true; P.pound = P.dive = false; P.airDash = false; P.coy = 0; } }
        }
        break;
      }
      case 'die': {
        burst(e.x, e.y, e.z, 40, 0xff6a10, 6, 0.3, 6); ring(e.x, e.y + 0.1, e.z, 0xff8a30, 0.5, 3, 0.6);
        const col = colorOf(e.id); burst(e.x, e.y + 0.5, e.z, 16, new T.Color(col).getHex(), 5, 0.25, 5);
        { const av = avatars.get(e.id);   // the body melts into the lava while the ghost floats up
          if (av && av.g.visible) {
            const c = av.g.clone(true); c.traverse(o => { if (o.isSprite) o.visible = false; else if (o.material && !o.userData.ink) { o.material = o.material.clone(); o.material.transparent = true; } });
            const y0 = av.g.position.y, sx = c.scale.x;
            addFx(c, 1.1, k => { const e2 = 1 - k; c.scale.set(sx * (1 + e2 * 0.9), sx * Math.max(0.05, 1 - e2 * 1.1), sx * (1 + e2 * 0.9)); c.position.y = y0 - e2 * 1.2; c.rotation.y += 0.02;
              c.traverse(o => { if (o.material && o.material.opacity !== undefined && !o.userData.ink) o.material.opacity = Math.min(1, k * 1.6); });
              if (Math.random() < 0.5) puffs.spawn(c.position.x + (Math.random() - 0.5), e.y + 0.3, c.position.z + (Math.random() - 0.5), 0, 2.5, 0, 0.35, 0x2a2224, 0.9, -0.03); });
            c.userData.keepGeo = true;
          } }
        Snd.play('die', Math.max(0.3, vol(e.x, e.y, e.z)));
        const k = lastKind[e.id], verbs = KO_VERB[k] || ['knocked'], verb = verbs[Math.floor(Math.random() * verbs.length)];
        feed(e.by ? `${nameTag(e.by)} ${verb} ${nameTag(e.id)} into the lava` : `${nameTag(e.id)} ${['melted', 'took a lava bath', 'became soup', 'got toasted'][e.id % 4]}`);
        if (e.by === myId && att) textPop(e.x, e.y + 3, e.z, 'KO!', '#ff5b14', 1.6);
        if (e.s >= 2 && att) {
          const w = ['', '', 'DOUBLE KO!', 'TRIPLE KO!', 'MEGA KO!'][Math.min(4, e.s)] || 'UNSTOPPABLE!';
          announce(w, `${pName(e.by)} is on a roll`, '#ffc23d'); Snd.play('streak');
        }
        if (e.last && att) { slowT = 1.6; Snd.play('final'); shake = Math.max(shake, 0.6); announce('FINAL KO', '', '#ff5b14'); }
        if (e.id === myId && att) setTimeout(() => toast(TIPS[Math.floor(Math.random() * TIPS.length)] + (mode === 'solo' ? '  ·  Press N to skip to the next round' : '')), 1800);
        if (e.id === myId && att) banner('You melted!', `${e.by ? `${verb[0].toUpperCase() + verb.slice(1)} by ${pName(e.by)}. ` : ''}You're a ghost now: fly around and click to BOO people`);
        delete lastKind[e.id];
        break;
      }
      case 'pick': { const q = posOf(e.id); if (q) ring(q.x, q.y - 0.8, q.z, TOOL_COL[e.item], 0.4, 1.4, 0.4); if (e.id === myId) { Snd.play('pick'); const t = S.TOOLS[e.item]; toast(t ? `${t.name}: ${t.tip}` : 'Jump boots: double jump for 12 s'); } break; }
      case 'save': {
        burst(e.x, e.y + 0.2, e.z, 50, 0xffb040, 8, 0.3, 9); ring(e.x, e.y + 0.1, e.z, 0xff8a30, 0.4, 4, 0.6); ring(e.x, e.y + 0.1, e.z, 0x6cf5d0, 0.3, 2.4, 0.5);
        for (let i = 0; i < 12; i++) puffs.spawn(e.x + (Math.random() - 0.5), e.y + 0.3, e.z + (Math.random() - 0.5), (Math.random() - 0.5) * 3, 3 + Math.random() * 3, (Math.random() - 0.5) * 3, 0.4, 0x3a2a2c, 1.2, -0.03);
        Snd.play('save', e.id === myId ? 1 : vol(e.x, e.y, e.z));
        const av = avatars.get(e.id); if (av) { av.rocketT = 0.7; av.spin = 1; }
        if (e.id === myId) {
          shake = Math.max(shake, 0.5); fovKick = 1.4;
          if (att) announce('LAVA BOUNCE!', 'That was your one free save this round', '#6cf5d0');
          if (mode === 'online' && net && net.pred) { const P = net.pred; Object.assign(P, { x: e.x, y: e.y + S.PH + 0.05, z: e.z, vx: e.vx, vy: e.vy, vz: e.vz, kb: e.kb, saveT: e.st, cut: true, ground: null, pound: false, dive: false, dashT: 0, airDash: false, dbl: true }); }
        } else if (att) textPop(e.x, e.y + 2.5, e.z, 'SAVED!', '#6cf5d0', 1.1);
        break;
      }
      case 'mantle': { if (mode === 'online' && e.id === myId) break; const q = posOf(e.id); if (q && (e.id === myId || vol(q.x, q.y, q.z) > 0.5)) { Snd.play('mantle', e.id === myId ? 0.8 : 0.3); dust(q.x, q.y - S.PH, q.z, 4, 1.5); } const av = avatars.get(e.id); if (av) av.land = 0.6; break; }
      case 'drop': {
        const mine = e.id === myId;
        if (att) {
          if (mine) { toast(`Supply drop incoming: a ${S.TOOLS[e.item].name}! It's reserved for you for 6 s`); Snd.play('drop'); }
          else feed(`Supply drop for ${nameTag(e.id)}`);
          ring(e.x, e.y - 0.65, e.z, mine ? 0x6cf5d0 : 0xffc23d, 1.4, 0.6, 2.5);
          if (mine) ring(e.x, e.y - 0.65, e.z, 0x6cf5d0, 0.5, 1.4, 1.2);
        }
        break;
      }
      case 'go': if (att) { banner('The floor is lava!', 'Climb! Shift to dash, C to ground-pound'); Snd.play('go'); } break;
      case 'end': if (att) {
        const w = e.winner; if (w === myId) { banner('You win!', 'Last one standing'); Snd.play('win'); }
        else banner(w ? `${pName(w)} wins!` : 'Everybody melted', 'Next map in a few seconds');
        const q = posOf(w); if (q) { for (let i = 0; i < 4; i++) setTimeout(() => burst(q.x, q.y + 1, q.z, 30, [0xffc23d, 0xff4fa3, 0x6cf5d0, 0xc77dff][i], 7, 0.22, 6), i * 250); }
        resultsT = 1.6;
      } break;
      case 'bounce': { const q = posOf(e.id); if (q) { Snd.play('boing', vol(q.x, q.y, q.z) * 0.8); ring(q.x, q.y - 0.85, q.z, 0xff4fa3, 0.3, 1.2, 0.3); } break; }
      case 'fizz': burst(e.x, e.y, e.z, 12, 0xff6a10, 3, 0.2, 3); break;
      case 'jump': if (!(mode === 'online' && e.id === myId)) { const q = posOf(e.id); if (q) { const v = e.id === myId ? 0.7 : vol(q.x, q.y, q.z) > 0.6 ? 0.25 : 0; Snd.play('jump', v); dust(q.x, q.y - S.PH, q.z, 4, 2); } } break;
      case 'dash': case 'dive': if (!(mode === 'online' && e.id === myId)) { const q = posOf(e.id); if (q) { Snd.play(e.t, e.id === myId ? 1 : vol(q.x, q.y, q.z)); dust(q.x, q.y - S.PH, q.z, 8, 3); if (e.id === myId) fovKick = 1; } } break;
      case 'poundgo': if (!(mode === 'online' && e.id === myId)) { const q = posOf(e.id); if (q) Snd.play('poundgo', e.id === myId ? 1 : vol(q.x, q.y, q.z)); } break;
      case 'pound': {
        if (!(mode === 'online' && e.id === myId)) { const v = vol(e.x, e.y, e.z); Snd.play('pound', v); shake = Math.max(shake, v * 0.4); dust(e.x, e.y, e.z, 16, 6); ring(e.x, e.y + 0.1, e.z, 0xffffff, 0.4, 3.2, 0.35); const av = avatars.get(e.id); if (av) av.land = 1; }
        break;
      }
      case 'land': if (!(mode === 'online' && e.id === myId)) { const v = vol(e.x, e.y, e.z); if (v > 0.1) { Snd.play('land', v * 0.6); dust(e.x, e.y, e.z, 5, 2.5); } } break;
      case 'tackle': textPop(e.x, e.y + 1.4, e.z, 'WHAM!', '#ffe14d', 1.2); shake = Math.max(shake, vol(e.x, e.y, e.z) * 0.35); break;
      case 'slip': lastKind[e.id] = 'slip'; Snd.play('slip', vol(e.x, e.y, e.z)); textPop(e.x, e.y + 1.8, e.z, 'WHOOPS!', '#ffe14d'); burst(e.x, e.y + 0.2, e.z, 10, 0xffe14d, 3, 0.15, 2); { const av = avatars.get(e.id); if (av) av.spin = 1.5; } break;
      case 'swap': lastKind[e.b] = 'swap'; Snd.play('swap', Math.max(vol(e.ax, e.ay, e.az), vol(e.bx, e.by, e.bz)));
        for (const [x, y, z] of [[e.ax, e.ay, e.az], [e.bx, e.by, e.bz]]) { burst(x, y, z, 24, 0xc77dff, 5, 0.18, 2); ring(x, y - 0.5, z, 0xc77dff, 0.3, 2, 0.4); }
        break;
      case 'boo': Snd.play('boo', vol(e.x, e.y, e.z)); ring(e.x, e.y, e.z, 0xe8e8ff, 0.4, 3, 0.4); break;
      case 'emote': { const q = posOf(e.id); if (q) { Snd.play('e' + e.e, e.id === myId ? 1 : Math.max(0.25, vol(q.x, q.y, q.z))); } const av = avatars.get(e.id); if (av) showBubble(av, e.e); break; }
      case 'warn': { Snd.play('warn', vol(e.x, e.y, e.z)); const m = new T.Mesh(torusGeo, new T.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, depthWrite: false })); m.position.set(e.x, e.y + 0.08, e.z); m.rotation.x = Math.PI / 2; m.userData.keepGeo = true;
        addFx(m, 1.4, k => { const s = 2.1 * (0.6 + 0.4 * k); m.scale.set(s, s, 1); m.material.opacity = 0.5 + 0.5 * Math.sin(k * 40); }); break; }
      case 'surge': if (att) { banner('LAVA SURGE!', 'Climb faster!'); Snd.play('surge'); shake = Math.max(shake, 0.3); } break;
    }
  }
  function showBubble(av, n) {
    if (av.bubble) { av.g.remove(av.bubble); av.bubble.material.map.dispose(); av.bubble.material.dispose(); }
    const s = textSprite(EMOTES[n] || '!', '#170b10', 40, EMOTE_COL[n] || '#fff'); s.position.y = 2.1; av.g.add(s); av.bubble = s; av.bubbleT = 2;
  }
  const colorOf = id => { const p = findP(id); return p ? p.color : '#fff'; };
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // each map gets its own sky: sunset, violet dusk, red night, pink dawn, ash storm, teal twilight
  const PAL = [
    { top: [.03, .012, .05], mid: [.2, .04, .09], hor: [1, .36, .1], fog: 0x2a0c10, sun: 0xffeedd, hemi: 0xffd8c0 },
    { top: [.02, .01, .09], mid: [.2, .05, .25], hor: [1, .45, .38], fog: 0x26102c, sun: 0xffdcea, hemi: 0xe8d0ff },
    { top: [.004, .004, .02], mid: [.07, .02, .07], hor: [.85, .2, .07], fog: 0x170710, sun: 0xffc8a0, hemi: 0xffb8a0 },
    { top: [.07, .05, .16], mid: [.42, .14, .3], hor: [1, .6, .4], fog: 0x361624, sun: 0xfff0e8, hemi: 0xffe0f0 },
    { top: [.05, .02, .02], mid: [.28, .06, .03], hor: [.95, .28, .06], fog: 0x2e0c06, sun: 0xffe0c0, hemi: 0xffc8a8 },
    { top: [.01, .03, .08], mid: [.08, .08, .22], hor: [1, .42, .3], fog: 0x161228, sun: 0xe8f0ff, hemi: 0xd0e0ff },
  ];
  const palNow = { top: new T.Color(), mid: new T.Color(), hor: new T.Color(), fog: new T.Color(0x2a0c10), sun: new T.Color(0xffeedd), hemi: new T.Color(0xffd8c0) };
  let palIdx = 0;
  const _pc = new T.Color();
  function updatePalette(dt) {
    const P = PAL[palIdx] || PAL[0], k = Math.min(1, dt * 1.5), U = sky.material.uniforms;
    U.cTop.value.lerp(_pc.setRGB(...P.top), k); U.cMid.value.lerp(_pc.setRGB(...P.mid), k); U.cHor.value.lerp(_pc.setRGB(...P.hor), k);
    scene.fog.color.lerp(_pc.set(P.fog), k); sun.color.lerp(_pc.set(P.sun), k); hemi.color.lerp(_pc.set(P.hemi), k);
  }
  // summit beacons: tall light shafts over the gold blocks, so you always know where "up" ends
  const beacons = [];
  const beaconMat = new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, uniforms: { t: { value: 0 } },
    vertexShader: 'varying vec2 vU;void main(){vU=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'uniform float t;varying vec2 vU;void main(){float a=(1.-vU.y)*(1.-vU.y)*(.55+.15*sin(vU.y*30.-t*4.));gl_FragColor=vec4(vec3(1.,.78,.3)*a,a);}' });
  const beaconGeo = new T.CylinderGeometry(0.6, 1.4, 40, 16, 1, true); beaconGeo.translate(0, 20, 0);
  function makeBeacons(blocks) {
    for (const b of beacons) scene.remove(b); beacons.length = 0;
    const golds = blocks.filter(b => b.t === 'gold').sort((a, b) => (b.y + b.hy) - (a.y + a.hy)).slice(0, 16);
    for (const b of golds) { const m = new T.Mesh(beaconGeo, beaconMat); m.position.set(b.x, b.y + b.hy, b.z); m.scale.set(b.hx * 0.8, 1, b.hz * 0.8); m.renderOrder = 3; m.userData.b = b; scene.add(m); beacons.push(m); }
  }
  let slowT = 0, timeScale = 1;
  function announce(title, sub, color) {
    const a = $('announce'); if (!a) return;
    a.innerHTML = `<b style="color:${color}">${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}`;
    a.classList.remove('go'); void a.offsetWidth; a.classList.add('go');
  }
  const TIPS = ['Tip: Shift in mid-air is a dive. It covers big gaps', 'Tip: hold Space for a high jump, tap it for a short hop',
    'Tip: stuck? Wait a few seconds and a supply crate parachutes down to you', 'Tip: you get one free lava bounce per round',
    'Tip: grab a ledge with your belly and you pull yourself up', 'Tip: C ground-pounds. Land on someone to bonk them off',
    'Tip: dash into people to tackle them', 'Tip: gold beams mark the summit', 'Tip: a Rocket works mid-air. Save it for a bad fall'];
  function feed(html) {
    const d = document.createElement('div'); d.innerHTML = html; const f = $('feed'); f.prepend(d);
    while (f.children.length > 5) f.lastChild.remove();
    setTimeout(() => { d.style.opacity = '0'; setTimeout(() => d.remove(), 700); }, 6000);
  }
  function banner(title, sub) { $('banner').innerHTML = esc(title) + (sub ? `<small>${esc(sub)}</small>` : ''); $('banner').style.opacity = '1'; $('banner').classList.remove('pop'); void $('banner').offsetWidth; $('banner').classList.add('pop'); bannerT = 2.8; }
  let toastT = 0;
  function toast(t) { $('toast').textContent = t; $('toast').style.opacity = '1'; toastT = 3; }

  // ---------------- input ----------------
  function tryLock() { try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => { }); } catch (e) { } }
  const typing = () => document.activeElement && (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'SELECT');
  addEventListener('keydown', e => {
    if (mode === 'attract' || typing()) return;
    keys[e.code] = true;
    if (e.code === 'Space' || e.code === 'Tab' || e.code.startsWith('Arrow')) e.preventDefault();
    if (e.code === 'KeyF') { useHeld = true; useLatch = true; }
    if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && !e.repeat) dashLatch = true;
    if (e.code === 'KeyC' && !e.repeat) poundLatch = true;
    if (/^Digit[1-4]$/.test(e.code) && !e.repeat) emoteLatch = +e.code.slice(5);
    if (e.code === 'Tab') $('scores').hidden = false;
    if (e.code === 'KeyM') toggleMute();
    if (e.code === 'KeyN' && !e.repeat) skipRound();
    if (e.code === 'Escape' && !locked) togglePause();
  });
  addEventListener('keyup', e => { keys[e.code] = false; if (e.code === 'KeyF') useHeld = false; if (e.code === 'Tab') $('scores').hidden = true; });
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; useHeld = rmb = false; });
  document.addEventListener('pointerlockchange', () => {
    const was = locked; locked = document.pointerLockElement === canvas;
    if (was && !locked && mode !== 'attract' && $('menu').hidden) togglePause(true);
  });
  let drag = null;
  canvas.addEventListener('mousedown', e => {
    if (mode === 'attract') return;
    Snd.init();
    if (!locked) { drag = { x: e.clientX, y: e.clientY }; if (!isTouch) tryLock(); }
    if (e.button === 0) { useHeld = true; useLatch = true; if (spectating()) specIdx++; }
    if (e.button === 2) { rmb = true; dashLatch = true; }
  });
  addEventListener('mouseup', e => { if (e.button === 0) useHeld = false; if (e.button === 2) rmb = false; drag = null; });
  addEventListener('mousemove', e => {
    if (mode === 'attract') return;
    if (Math.abs(e.movementX) > 250 || Math.abs(e.movementY) > 250) return;   // Chrome reports a bogus jump when pointer lock starts
    if (locked || drag) {
      const s = 0.0024 * SET.sens;
      camYaw -= e.movementX * s; camPitch = clamp(camPitch - e.movementY * s * (SET.invert ? -1 : 1), -1.35, 1.2);
      if (e.movementX || e.movementY) lastMouseT = performance.now();
    }
  });
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  addEventListener('wheel', e => { if (mode !== 'attract' && $('menu').hidden) camDist = clamp(camDist + Math.sign(e.deltaY) * 0.6, 3, 12); }, { passive: true });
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
      else if (t.identifier === lookId) { const s = 0.006 * SET.sens; camYaw -= (t.clientX - lookP.x) * s; camPitch = clamp(camPitch - (t.clientY - lookP.y) * s * (SET.invert ? -1 : 1), -1.35, 1.2); lookP = { x: t.clientX, y: t.clientY }; lastMouseT = performance.now(); }
    }
    e.preventDefault();
  }, { passive: false });
  const tEnd = e => { for (const t of e.changedTouches) { if (t.identifier === stickId) { stickId = null; touchMove.x = touchMove.y = 0; $('knob').style.transform = ''; } if (t.identifier === lookId) lookId = null; } };
  canvas.addEventListener('touchend', tEnd); canvas.addEventListener('touchcancel', tEnd);
  const holdBtn = (el, on, off) => { el.addEventListener('touchstart', e => { e.preventDefault(); Snd.init(); on(); }, { passive: false }); el.addEventListener('touchend', e => { e.preventDefault(); off(); }); el.addEventListener('mousedown', on); el.addEventListener('mouseup', off); };
  holdBtn($('bJump'), () => { keys.TouchJump = true; }, () => { keys.TouchJump = false; });
  holdBtn($('bUse'), () => { useHeld = true; useLatch = true; }, () => { useHeld = false; });
  holdBtn($('bDash'), () => { dashLatch = true; }, () => { });
  holdBtn($('bPound'), () => { poundLatch = true; keys.TouchDown = true; }, () => { keys.TouchDown = false; });
  holdBtn($('bEmote'), () => { emoteLatch = 1 + Math.floor(Math.random() * 4); }, () => { });

  function spectating() { const m = me(); return mode !== 'attract' && (!m || (!m.alive && !m.ghost)); }
  function toggleMute() { Snd.on = !Snd.on; Snd.applyVol(); $('bMute').textContent = Snd.on ? 'Sound on' : 'Sound off'; }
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
  canvas.addEventListener('click', () => { if (mode !== 'attract' && !locked && !isTouch && $('pause').hidden) tryLock(); });

  // settings and looks
  function bindSettings(root) {
    const q = s => root.querySelector(s);
    q('[data-k=sens]').value = SET.sens; q('[data-k=invert]').checked = SET.invert; q('[data-k=autoCam]').checked = SET.autoCam; q('[data-k=assist]').checked = SET.assist;
    q('[data-k=quality]').value = SET.quality; q('[data-k=music]').value = SET.music; q('[data-k=sfx]').value = SET.sfx;
    q('[data-k=net]').value = SET.net || 'auto'; q('[data-k=server]').value = SET.server || '';
    root.addEventListener('input', e => {
      const k = e.target.dataset.k; if (!k) return;
      SET[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'range' ? +e.target.value : e.target.value;
      saveSet(); Snd.applyVol(); if (k === 'quality') applyQuality();
      if (k === 'server') { clearTimeout(findT); findT = setTimeout(findServer, 700); }
      if (k === 'net') showRelayNote();
      for (const el of document.querySelectorAll(`[data-k=${k}]`)) if (el !== e.target) { if (el.type === 'checkbox') el.checked = SET[k]; else el.value = SET[k]; }
    });
  }
  document.querySelectorAll('.settings').forEach(bindSettings);
  $('bSettings').onclick = () => { $('setOv').hidden = false; };
  $('bSetClose').onclick = () => { $('setOv').hidden = true; };
  { const sw = $('swatches');
    sw.innerHTML = '<button class="sw0" data-c="" title="Random" aria-label="Random colour">?</button>' + S.COLORS.map(c => `<button data-c="${c}" style="background:${c}" aria-label="Colour ${c}"></button>`).join('');
    const mark = () => sw.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.c === (SET.color || '')));
    sw.onclick = e => { const b = e.target.closest('button'); if (!b) return; SET.color = b.dataset.c; saveSet(); mark(); Preview.refresh(true); };
    mark();
    const hats = $('hats'), HAT_N = { none: 'None', party: 'Party', top: 'Top hat', propeller: 'Propeller', horns: 'Horns', chef: 'Chef', beanie: 'Beanie', halo: 'Halo' };
    hats.innerHTML = S.HATS.map(h => `<button data-h="${h}">${HAT_N[h] || h}</button>`).join('');
    const markH = () => hats.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.h === (SET.hat || 'none')));
    hats.onclick = e => { const b = e.target.closest('button'); if (!b) return; SET.hat = b.dataset.h; saveSet(); markH(); Preview.refresh(true); };
    markH();
    $('mapSel').innerHTML = '<option value="-1">Rotate all</option>' + S.MAPS.map((m, i) => `<option value="${i}">${m}</option>`).join('');
    const MAP_D = ['A new map every round, all six in turn.', 'Three spiral stairways around a stone tower with a gold summit.', 'Floating islands that hop ever upward. Easy to fall, easy to shove.',
      'Steel towers with ladders of platforms and wooden bridges between them.', 'A cloud of crates stacked high. Lots of routes, lots of ambushes.', 'One spiral of columns, each a step higher. A king-of-the-hill brawl.', 'Rings of stepping stones. In on one side, out on the other.'];
    const md = () => { $('mapDesc').textContent = MAP_D[+$('mapSel').value + 1] || ''; }; $('mapSel').onchange = md; md();
    $('bHow').onclick = () => { $('howOv').hidden = false; }; $('bHowClose').onclick = () => { $('howOv').hidden = true; };
    $('nm').addEventListener('input', () => Preview.refresh(false));
  }

  // ---------------- menu character preview ----------------
  const Preview = {
    init() {
      try {
        this.cv = $('prev'); this.r = new T.WebGLRenderer({ canvas: this.cv, antialias: true, alpha: true });
        this.r.outputEncoding = T.sRGBEncoding; this.r.setPixelRatio(Math.min(devicePixelRatio, 1.5));
        this.sc = new T.Scene(); this.cam = new T.PerspectiveCamera(32, 1, 0.1, 50); this.cam.position.set(0, 1.0, 4.6); this.cam.lookAt(0, 0.15, 0);
        this.sc.add(new T.HemisphereLight(0xffe6d0, 0x7a1e08, 0.9));
        const d = new T.DirectionalLight(0xffffff, 0.9); d.position.set(-2, 4, 3); this.sc.add(d);
        const rim = new T.PointLight(0xff6a1a, 2.2, 8); rim.position.set(0, -0.6, -1.5); this.sc.add(rim);
        const ped = new T.Mesh(new T.CylinderGeometry(1.05, 1.2, 0.35, 40), new T.MeshStandardMaterial({ color: 0x2a1a1e, roughness: 0.8 })); ped.position.y = -1.1; this.sc.add(ped);
        const glow = new T.Mesh(new T.TorusGeometry(1.08, 0.035, 8, 64), new T.MeshBasicMaterial({ color: 0xff7a20 })); glow.rotation.x = Math.PI / 2; glow.position.y = -0.93; this.sc.add(glow); this.glow = glow;
        this.root = new T.Group(); this.sc.add(this.root); this.rot = 0.4; this.vel = 0; this.hop = 0; this.colI = 0; this.colT = 0;
        let dx = null;
        this.cv.addEventListener('pointerdown', e => { dx = e.clientX; this.cv.setPointerCapture(e.pointerId); });
        this.cv.addEventListener('pointermove', e => { if (dx === null) return; this.vel = (e.clientX - dx) * 0.012; this.rot += this.vel; dx = e.clientX; });
        this.cv.addEventListener('pointerup', () => { dx = null; });
        this.ok = true; this.refresh(false);
      } catch (e) { this.ok = false; }
    },
    refresh(hop) {
      if (!this.ok) return;
      if (this.av) this.root.remove(this.av.g);
      const color = SET.color || S.COLORS[this.colI % S.COLORS.length];
      this.av = makeAvatar({ name: $('nm').value || 'Player', color, hat: SET.hat || 'none' }, this.root); this.av.tag.visible = false;
      if (hop) this.hop = 0.6;
    },
    frame(dt, t) {
      if (!this.ok || $('menu').hidden) return;
      const w = this.cv.clientWidth, h = this.cv.clientHeight; if (!w || !h) return;
      if (this.cv.width !== Math.floor(w * this.r.getPixelRatio())) { this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
      if (!SET.color) { this.colT += dt; if (this.colT > 1.4) { this.colT = 0; this.colI++; this.refresh(false); } }
      const av = this.av; this.vel *= 0.95; this.rot += dt * 0.35 + this.vel * 0.1;
      this.hop = Math.max(0, this.hop - dt);
      const hy = Math.sin((0.6 - this.hop) / 0.6 * Math.PI) * (this.hop > 0 ? 0.55 : 0);
      av.g.rotation.y = this.rot; av.g.position.y = -0.04 + hy;
      const br = Math.sin(t * 2.6) * 0.03, sq = this.hop > 0.45 ? 0.82 : 1 + br;
      av.bodyG.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
      av.blink -= dt; av.eyes.forEach(e => e.scale.y = av.blink < 0.12 ? 0.12 : 1); if (av.blink < 0) av.blink = 2 + Math.random() * 3;
      const wave = (t % 6) < 1.4;
      av.hands[1].position.set(0.62 + (wave ? 0.05 : 0), wave ? 0.5 + Math.sin(t * 14) * 0.08 : -0.12 + br, wave ? -0.1 : -0.05);
      av.hands[0].position.set(-0.6, -0.12 + br, -0.05);
      av.mouth.scale.set(wave || this.hop > 0 ? 1.6 : 1.1, wave || this.hop > 0 ? 0.65 : 0.35, 0.5); av.mouth.children[0].visible = wave || this.hop > 0;
      av.pupils.forEach(p => { p.position.x = Math.sin(t * 0.7) * 0.04; });
      const hs = av.hatG.children[0]; if (hs && hs.userData.spin) hs.userData.spin.rotation.y += dt * 8;
      this.glow.material.color.setHSL(0.06, 1, 0.5 + Math.sin(t * 3) * 0.1);
      this.r.render(this.sc, this.cam);
    }
  };
  Preview.init();

  // Online is offered only when this page is served by the game server.
  findServer();

  function readInput() {
    let kx = 0, kz = 0;
    if (keys.KeyW) kz += 1; if (keys.KeyS) kz -= 1;
    if (keys.KeyD) kx += 1; if (keys.KeyA) kx -= 1;
    kx += touchMove.x; kz += touchMove.y;
    const l = Math.hypot(kx, kz); if (l > 1) { kx /= l; kz /= l; }
    // world-space wish from camera, then re-express relative to aim yaw
    const sy = Math.sin(camYaw), cy = Math.cos(camYaw);
    const wx = -sy * kz + cy * kx, wz = -cy * kz - sy * kx;
    const a = aim();
    const ay = Math.sin(a.yaw), ac = Math.cos(a.yaw);
    return { mx: wx * ac - wz * ay, mz: -wx * ay - wz * ac, yaw: a.yaw, pitch: a.pitch, jump: !!(keys.Space || keys.TouchJump), use: useHeld || useLatch,
      dash: !!(keys.ShiftLeft || keys.ShiftRight || rmb || dashLatch), pound: !!(keys.KeyC || keys.TouchDown || poundLatch), emote: emoteLatch };
  }
  const fwd = (y, p) => new T.Vector3(-Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p));
  let camActualDist = camDist;
  const ASSIST_R = { punch: 3.2, hammer: 3.8, blaster: 13, swap: 28, bomb: 14 };
  let frameNo = 0, aimFrame = -1, aimVal = null;
  function aim() { if (aimFrame !== frameNo || !aimVal) { aimVal = aimRaw(); aimFrame = frameNo; } return aimVal; }    // one raycast per frame, not per sim step
  function aimRaw() {
    const p = me(); if (!p) return { yaw: camYaw, pitch: camPitch };
    const f = fwd(camYaw, camPitch), o = camera.position.clone().addScaledVector(f, camActualDist);
    const h = S.raycast(world.blocks, o.x, o.y, o.z, f.x, f.y, f.z, 80);
    const P = o.addScaledVector(f, h ? h.t : 60);
    const px = p.rx ?? p.x, py = p.ry ?? p.y, pz = p.rz ?? p.z;
    const dx = P.x - px, dy = P.y - (py + 0.6), dz = P.z - pz;
    let yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz));
    assistOn = false;
    const R = ASSIST_R[p.tool || 'punch'];
    if (SET.assist && R && !p.ghost) {   // aim assist: lean toward a nearby target close to the crosshair
      let best = null, bs = 0.2;
      for (const q of world.players) {
        if (q === p || !q.alive) continue;
        const qx = (q.rx ?? q.x) - px, qy = (q.ry ?? q.y) - (py + 0.6), qz = (q.rz ?? q.z) - pz, d = Math.hypot(qx, qy, qz);
        if (d > R) continue;
        const qy2 = Math.atan2(-qx, -qz), qp = Math.atan2(qy, Math.hypot(qx, qz));
        const s = Math.hypot(angDiff(yaw, qy2), (qp - pitch) * 0.7) - (d < 2.5 ? 0.1 : 0);
        if (s < bs) { bs = s; best = [qy2, qp]; }
      }
      if (best) { yaw = yaw + angDiff(yaw, best[0]) * 0.75; pitch = pitch + (best[1] - pitch) * 0.6; assistOn = true; }
    }
    return { yaw, pitch };
  }

  // ---------------- per-frame sync ----------------
  function syncScene(dt, alpha) {
    const seen = new Set(), t = performance.now() / 1000, lw = world.lastWinner ?? world.lw;
    for (const p of world.players) {
      let av = avatars.get(p.id);
      if (!av || av.name !== p.name || av.color !== p.color || av.hat !== p.hat) { if (av) scene.remove(av.g); av = makeAvatar(p); av.name = p.name; av.color = p.color; av.hat = p.hat; avatars.set(p.id, av); }
      seen.add(p.id);
      const f = F(p);
      const vis = f.alive || f.ghost;
      av.g.visible = vis;
      if (!vis) { av.wasVis = false; continue; }
      let x, y, z;
      if (mode === 'online') { x = p.rx; y = p.ry; z = p.rz; }
      else { x = p._px === undefined ? p.x : p._px + (p.x - p._px) * alpha; y = p._py === undefined ? p.y : p._py + (p.y - p._py) * alpha; z = p._pz === undefined ? p.z : p._pz + (p.z - p._pz) * alpha; }
      p.rx = x; p.ry = y; p.rz = z;
      // spawn pop-in
      if (!av.wasVis) { av.pop = 0; if (!f.ghost) burst(x, y, z, 14, new T.Color(p.color).getHex(), 4, 0.14, 2); }
      av.wasVis = true;
      av.pop = Math.min(1, av.pop + dt * 2.6);
      const pe = av.pop >= 1 ? 1 : 1 + Math.sin(av.pop * Math.PI * 2.2) * (1 - av.pop) * 0.6 - (1 - av.pop) * 0.9;
      av.g.scale.setScalar(Math.max(0.05, pe));
      // ghost look
      if (av.ghost !== f.ghost) {
        av.ghost = f.ghost;
        for (const m of [av.mat, av.bellyMat]) { m.opacity = f.ghost ? 0.38 : 1; m.depthWrite = !f.ghost; }
        av.feet.forEach(q => q.visible = !f.ghost); av.tool.visible = !f.ghost; av.body.castShadow = !f.ghost;
        av.g.traverse(o => { if (o.userData.ink) o.visible = !f.ghost; });
        av.tag.material.opacity = f.ghost ? 0.55 : 1;
      }
      const grounded = f.gr;
      const sp = Math.hypot(p.vx || 0, p.vz || 0), vy = p.vy || 0;
      const won = world.phase === 'end' && world.winner === p.id;
      // a happy hop for the winner
      if (won && grounded && av.hop <= 0) av.hop = 0.55;
      av.hop = Math.max(0, av.hop - dt);
      const hopY = won ? Math.sin((0.55 - av.hop) / 0.55 * Math.PI) * 0.5 : 0;
      const idle = grounded && sp < 0.5 && !f.ghost;
      av.g.position.set(x, y + (f.ghost ? Math.sin(t * 3 + p.id) * 0.15 : 0) + hopY, z);
      av.g.rotation.y = lerpAng(av.g.rotation.y, p.yaw, Math.min(1, dt * 20));
      // turning lean
      const yr = angDiff(av.pyaw, p.yaw) / Math.max(dt, 1e-3); av.pyaw = p.yaw;
      av.lean += (clamp(-yr * 0.05 * Math.min(1, sp / 5), -0.4, 0.4) - av.lean) * Math.min(1, dt * 8);
      if (grounded && !av.wasGround && !f.ghost) { av.land = Math.max(av.land, clamp(-(av.lvy || 0) / 18, 0.35, 1)); }
      av.wasGround = grounded; av.lvy = vy;
      av.phase += dt * (6 + sp * 1.7);
      const walk = grounded ? Math.min(1, sp / 6) : 0;
      const s0 = Math.sin(av.phase), c0 = Math.cos(av.phase);
      av.feet[0].position.z = -0.05 + s0 * 0.3 * walk; av.feet[1].position.z = -0.05 - s0 * 0.3 * walk;
      const fy = grounded ? -0.78 : -0.6 - (vy > 0 ? 0.04 : 0);
      av.feet[0].position.y = fy + Math.max(0, c0) * 0.18 * walk; av.feet[1].position.y = fy + Math.max(0, -c0) * 0.18 * walk;
      av.feet[0].rotation.x = -s0 * 0.5 * walk; av.feet[1].rotation.x = s0 * 0.5 * walk;
      av.land = Math.max(0, av.land - dt * 4.5);
      // squash and stretch
      let sq = 1 - av.land * 0.3 + (grounded ? Math.abs(c0) * 0.06 * walk : clamp(vy * 0.012, -0.08, 0.14));
      if (idle) sq += Math.sin(t * 2.6 + p.id) * 0.025;
      if (f.pound) sq = 0.85;
      av.bodyG.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
      av.bodyG.position.y = (grounded ? Math.abs(s0) * 0.07 * walk : 0) - av.land * 0.12;
      // poses
      let rx = clamp((p.pitch || 0) * 0.2, -0.3, 0.3) - Math.min(sp, 9) * 0.025, rz = av.lean;
      if (f.dive) rx = -1.3; else if (f.dash) rx = -0.55; else if (f.pound) { rx = 0.15; av.spin = Math.max(av.spin, 0.01); }
      if (won) rx = -0.1;
      av.spin = Math.max(0, av.spin - dt * 1.4);
      const spinA = f.slip ? t * 14 : f.pound ? t * 18 : won ? t * 5 : av.spin > 0 ? av.spin * 9 : 0;
      if (f.kb) rz += Math.sin(t * 22) * 0.3;
      av.bodyG.rotation.set(av.bodyG.rotation.x + (rx - av.bodyG.rotation.x) * Math.min(1, dt * 14), f.slip || f.pound || av.spin > 0 || won ? spinA : 0, rz);
      // arms: swing while walking, up and flailing in the air, wild when knocked, cheering when you win
      const air = !grounded && !f.ghost, flail = f.kb || f.slip ? 1 : 0;
      for (let k = 0; k < 2; k++) {
        const sg = k ? 1 : -1, hd = av.hands[k];
        let hy = -0.12 + (air ? 0.42 + Math.sin(t * 9 + k * 3) * 0.06 : 0) + (f.ghost ? 0.2 + Math.sin(t * 4 + k) * 0.15 : 0) + (idle ? Math.sin(t * 2.6 + p.id) * 0.03 : 0);
        let hz = -0.05 + (grounded ? -s0 * sg * 0.28 * walk : 0), hx = sg * (0.6 + (air ? 0.14 : 0) - walk * 0.04);
        if (flail) { hy += Math.sin(t * 30 + k * 2) * 0.35; hx += sg * 0.18; hz += Math.cos(t * 26 + k) * 0.2; }
        if (f.dive) { hy = 0.15; hz = -0.6; hx = sg * 0.32; }
        if (f.dash) { hz = 0.25; hy = -0.05; }
        if (f.pound) { hy = 0.55; hx = sg * 0.42; }
        if (won) { hy = 0.6 + Math.sin(t * 12 + k * 3) * 0.12; hx = sg * 0.55; }
        if (k === 1 && av.swing > 0) { hz = -0.05 - Math.sin(av.swing * Math.PI) * 0.7; hy = 0.08; }
        const kk = Math.min(1, dt * 18);
        hd.position.x += (hx - hd.position.x) * kk; hd.position.y += (hy - hd.position.y) * kk; hd.position.z += (hz - hd.position.z) * kk;
      }
      // face: blink, darting eyes, brows and mouth by mood
      av.blink -= dt; const bl = av.blink < 0.12 ? 0.12 : 1; if (av.blink < 0) av.blink = 2 + Math.random() * 3;
      av.eyes.forEach(e => e.scale.y = bl);
      av.lookT -= dt; if (av.lookT < 0) { av.lookT = 0.6 + Math.random() * 2; av.look = idle ? (Math.random() - 0.5) * 0.12 : 0; }
      const lx = clamp(av.look + av.lean * 0.15, -0.07, 0.07), ly = clamp((p.pitch || 0) * 0.08 + (air && vy < -8 ? -0.04 : 0), -0.06, 0.06);
      av.pupils.forEach(pp => { pp.position.x += (lx - pp.position.x) * Math.min(1, dt * 12); pp.position.y += (ly - pp.position.y) * Math.min(1, dt * 12); });
      const nearLava = (y - S.PH - world.lava) < 2.5 && f.alive;
      const scared = f.kb || f.slip || (!grounded && vy < -14) || nearLava;
      const angry = av.swing > 0 || f.dash || f.dive || f.pound;
      const happy = won || av.bubbleT > 0;
      av.brows.forEach((b, k) => { const sg = k ? 1 : -1; const rot = angry ? sg * 0.45 : scared ? -sg * 0.4 : happy ? -sg * 0.15 : 0; b.rotation.z += (rot - b.rotation.z) * Math.min(1, dt * 12); b.position.y = 0.53 + (scared ? 0.05 : angry ? -0.03 : 0); });
      const ms = scared ? [0.75, 1.15] : happy ? [1.7, 0.7] : angry ? [1.3, 0.28] : [1.1, 0.35];
      av.mouth.scale.x += (ms[0] - av.mouth.scale.x) * Math.min(1, dt * 14); av.mouth.scale.y += (ms[1] - av.mouth.scale.y) * Math.min(1, dt * 14);
      av.mouth.children[0].visible = happy || scared;
      if (av.toolName !== p.tool) { av.tool.clear(); if (p.tool) av.tool.add(toolMesh(p.tool)); av.toolName = p.tool; }
      av.swing = Math.max(0, av.swing - dt * 5);
      av.tool.rotation.x = -Math.sin(av.swing * Math.PI) * 1.4;
      av.footMat.emissive.setHex(p.boots > 0 ? 0x8a3cff : 0x000000);
      av.crown.visible = !!lw && lw === p.id && !f.ghost;
      const hs = av.hatG.children[0]; if (hs && hs.userData.spin) hs.userData.spin.rotation.y += dt * (8 + sp * 2);
      av.tag.visible = p.id !== myId;
      if (av.bubble) { av.bubbleT -= dt; const k = av.bubbleT; const sc = k > 1.8 ? (2 - k) / 0.2 : k < 0.3 ? k / 0.3 : 1; av.bubble.scale.set(av.bubble.userData.w * 1.3 * sc, 0.8 * sc, 1); if (k <= 0) { av.g.remove(av.bubble); av.bubble = null; } }
      // trails
      if (f.dash || f.dive) { const c = new T.Color(p.color).getHex(); for (let i = 0; i < 2; i++) sparks.spawn(x + (Math.random() - 0.5) * 0.5, y - 0.3 + Math.random() * 0.8, z + (Math.random() - 0.5) * 0.5, 0, 0.3, 0, 0.16, c, 0.35, 0); }
      if (f.pound) sparks.spawn(x, y + 0.6, z, 0, 2, 0, 0.14, 0xffffff, 0.25, 0);
      if (av.rocketT > 0) {    // rocket exhaust
        av.rocketT -= dt;
        for (let i = 0; i < 3; i++) sparks.spawn(x + (Math.random() - 0.5) * 0.3, y - 0.9, z + (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 1.5, -3 - Math.random() * 3, (Math.random() - 0.5) * 1.5, 0.12 + Math.random() * 0.14, Math.random() < 0.4 ? 0xffe080 : 0xff6a20, 0.35, 0.2);
        if (Math.random() < 0.5) puffs.spawn(x, y - 1, z, (Math.random() - 0.5), -1, (Math.random() - 0.5), 0.3, 0x8a7a78, 0.8, -0.03);
      }
      { const fl = av.tool.children[0] && av.tool.children[0].userData.flame; if (fl) { const k = av.rocketT > 0 ? 2.6 : 0.6 + Math.random() * 0.3; fl.scale.set(1, k, 1); } }
      if (grounded && sp > 6.5 && Math.random() < 0.3) dust(x, y - S.PH, z, 1, 1);
    }
    for (const [id, av] of avatars) if (!seen.has(id)) { scene.remove(av.g); avatars.delete(id); }
    // items
    const iseen = new Set();
    for (const it of world.items) {
      let m = itemMeshes.get(it.id); if (!m) { m = makeItem(it); itemMeshes.set(it.id, m); }
      iseen.add(it.id);
      const U = m.userData;
      if (U.chute) {
        if (it.fall) {
          U.sy = U.sy === undefined ? it.y : U.sy + (it.y - U.sy) * Math.min(1, dt * 10);
          m.position.set(it.x + Math.sin(t * 1.3 + it.id) * 0.15, U.sy, it.z); m.rotation.z = Math.sin(t * 1.7 + it.id) * 0.1; m.rotation.y += dt * 0.4;
        } else if (!U.landed) {    // touchdown: the chute folds away and the tool pops out
          U.landed = true; m.rotation.set(0, 0, 0); U.parts.forEach(o => o.visible = true);
          const ch = U.chute, cr = U.crate; burst(it.x, it.y - 0.5, it.z, 14, 0xf0c66b, 4, 0.18, 2); dust(it.x, it.y - 0.7, it.z, 10, 3);
          Snd.play('place', vol(it.x, it.y, it.z));
          let k0 = 1; U.fold = () => { k0 -= dt * 2.5; ch.scale.setScalar(Math.max(0.01, k0)); ch.position.y = (1 - k0) * 1.5; cr.scale.setScalar(Math.max(0.01, k0) * 0.8); if (k0 <= 0) { ch.visible = cr.visible = false; U.fold = null; } };
        }
        if (U.fold) U.fold();
        if (!it.fall) { m.position.set(it.x, it.y + Math.sin(t * 2.5 + it.id) * 0.15, it.z); }
      } else m.position.set(it.x, it.y + Math.sin(t * 2.5 + it.id) * 0.15, it.z);
      U.spin.rotation.y = t * 2;
    }
    for (const [id, m] of itemMeshes) if (!iseen.has(id)) { scene.remove(m); itemMeshes.delete(id); }
    const bseen = new Set();
    for (const b of world.proj) {
      let m = bombMeshes.get(b.id); if (!m) { m = b.k === 'meteor' ? makeMeteor() : toolMesh('bomb'); scene.add(m); bombMeshes.set(b.id, m); }
      bseen.add(b.id); m.position.set(b.x, b.y, b.z); m.rotation.x += dt * 8;
      if (b.k === 'meteor') { for (let i = 0; i < 3; i++) sparks.spawn(b.x + (Math.random() - 0.5), b.y + 1 + Math.random(), b.z + (Math.random() - 0.5), 0, 4, 0, 0.35, i ? 0xff7a20 : 0xffe080, 0.5, 0); }
      else if (Math.random() < 0.5) sparks.spawn(b.x, b.y + 0.3, b.z, 0, 1, 0, 0.08, 0xffd060, 0.3, 0.1);
    }
    for (const [id, m] of bombMeshes) if (!bseen.has(id)) { scene.remove(m); bombMeshes.delete(id); }
    const tseen = new Set();
    for (const tr of world.traps || []) {
      let m = trapMeshes.get(tr.id); if (!m) { m = toolMesh('banana'); m.scale.setScalar(1.5); m.rotation.x = Math.PI / 2; scene.add(m); trapMeshes.set(tr.id, m); }
      tseen.add(tr.id); m.position.set(tr.x, tr.y + 0.08, tr.z);
    }
    for (const [id, m] of trapMeshes) if (!tseen.has(id)) { scene.remove(m); trapMeshes.delete(id); }
    // moving lifts
    for (const m of lifts) { m.position.y = m.userData.b.y; moveBlock(m); }
    // crumbling blocks wobble
    for (const [id, tl] of shaking) {
      const m = blockMeshes.get(id); if (!m) { shaking.delete(id); continue; }
      const b = m.userData.b, k = Math.max(0, tl - dt); shaking.set(id, k);
      m.position.set(b.x + (Math.random() - 0.5) * 0.12, b.y + (Math.random() - 0.5) * 0.06, b.z + (Math.random() - 0.5) * 0.12);
      moveBlock(m);
    }
    for (const k in batches) batches[k].flush();
  }

  function camTarget() {
    if (mode === 'attract') return null;
    const m = me();
    if (m && (m.alive || m.ghost)) return m;
    const alive = world.players.filter(p => p.alive);
    return alive.length ? alive[((specIdx % alive.length) + alive.length) % alive.length] : null;
  }
  const camLook = new T.Vector3();
  function updateCamera(dt) {
    const tp = camTarget();
    // keyboard camera turning (Q/E or arrow keys), for trackpads
    const turn = ((keys.KeyQ || keys.ArrowLeft) ? 1 : 0) - ((keys.KeyE || keys.ArrowRight) ? 1 : 0);
    if (turn) { camYaw += turn * 2.6 * dt * Math.min(1.6, SET.sens); lastMouseT = performance.now(); }
    const tilt = (keys.ArrowUp ? 1 : 0) - (keys.ArrowDown ? 1 : 0);
    if (tilt) { camPitch = clamp(camPitch + tilt * 1.6 * dt, -1.35, 1.2); lastMouseT = performance.now(); }
    if (!tp) {
      // orbit the arena (menu background / nobody alive)
      const tt = performance.now() / 1000;
      const cy = Math.max(world.lava + 10, 12);
      camera.position.set(Math.cos(tt * 0.07) * 34, cy + 12, Math.sin(tt * 0.07) * 34);
      camera.lookAt(0, cy, 0); camActualDist = 30;
      return;
    }
    // auto camera: when the mouse is idle, swing gently behind the way you're running
    const f0 = F(tp);
    if (SET.autoCam && tp === me() && performance.now() - lastMouseT > 900 && f0.alive) {
      const vx = tp.vx || 0, vz = tp.vz || 0, sp = Math.hypot(vx, vz);
      if (sp > 2.5) {
        const want = Math.atan2(-vx, -vz), d = angDiff(camYaw, want);
        if (Math.abs(d) < 2.3) camYaw += d * Math.min(1, dt * 1.1 * Math.min(1, sp / 7));
      }
      if (f0.gr) camPitch += (-0.22 - camPitch) * Math.min(1, dt * 0.6);
    }
    const goal = new T.Vector3(tp.rx ?? tp.x, (tp.ry ?? tp.y) + 0.9, tp.rz ?? tp.z);
    const dy = goal.y - camT.y;
    camT.x += (goal.x - camT.x) * Math.min(1, dt * 20); camT.z += (goal.z - camT.z) * Math.min(1, dt * 20);
    camT.y += dy * Math.min(1, dt * (Math.abs(dy) > 3 ? 14 : 8));
    if (camT.distanceTo(goal) > 8) camT.copy(goal);
    const f = fwd(camYaw, camPitch), r = new T.Vector3(Math.cos(camYaw), 0, -Math.sin(camYaw));
    const piv = camT.clone().addScaledVector(r, 0.6);
    const h = S.raycast(world.blocks, piv.x, piv.y, piv.z, -f.x, -f.y, -f.z, camDist + 0.3);
    const d = h ? Math.max(0.9, h.t - 0.3) : camDist;
    camActualDist = camActualDist + (d - camActualDist) * (d < camActualDist ? 1 : Math.min(1, dt * 6));
    camera.position.copy(piv).addScaledVector(f, -camActualDist);
    if (shake > 0) { camera.position.x += (Math.random() - 0.5) * shake; camera.position.y += (Math.random() - 0.5) * shake; shake = Math.max(0, shake - dt * 2.2); }
    camera.rotation.set(camPitch, camYaw, 0);
    fovKick = Math.max(0, fovKick - dt * 3);
    const tf = 68 + fovKick * 9 + (f0.dash || f0.dive ? 4 : 0);
    if (Math.abs(camera.fov - tf) > 0.05) { camera.fov += (tf - camera.fov) * Math.min(1, dt * 10); camera.updateProjectionMatrix(); }
    camLook.copy(camT);
  }

  // ---------------- HUD ----------------
  let hudT = 0, lastAliveN = 0;
  function skipRound() { if (mode === 'solo' && sim && sim.phase === 'play') { const m = me(); if (m && !m.alive) sim.skipRound(); } }
  $('bSkip').onclick = () => { skipRound(); canvas.focus && canvas.focus(); };
  function updateHud(dt) {
    bannerT -= dt; if (bannerT <= 0) $('banner').style.opacity = '0';
    toastT -= dt; if (toastT <= 0) $('toast').style.opacity = '0';
    if (mode === 'attract') return;
    const ph = world.phase;
    if (ph === 'countdown') { const c = Math.ceil(world.timer); if (c !== lastCount && c > 0 && c <= 3) { lastCount = c; banner(String(c), S.MAPS[world.mapIdx]); Snd.play('tick'); } }
    else lastCount = -1;
    if (resultsT > 0) { resultsT -= dt; if (resultsT <= 0) showResults(); }
    const m = me(), mf = m ? F(m) : null;
    // dash cooldown ring and the hot-feet vignette
    const cd = m && mf.alive ? clamp((m.dashCd || 0) / S.DASH_CD, 0, 1) : 0;
    $('dashR').style.setProperty('--p', ((1 - cd) * 100).toFixed(0) + '%'); $('dashR').classList.toggle('ready', cd <= 0);
    $('dashR').hidden = !(m && mf.alive);
    const heat = m && mf.alive ? clamp(1 - ((m.ry ?? m.y) - S.PH - world.lava) / 4, 0, 1) : 0;
    $('vig').style.opacity = (heat * 0.85 + (world.surge > 0 ? 0.25 : 0)).toFixed(2); Post.heat += (heat - Post.heat) * 0.1;
    $('cross').classList.toggle('lock', assistOn);
    const intensity = m && mf.alive ? clamp(1 - ((m.ry ?? m.y) - world.lava) / 14, 0, 1) : ph === 'play' ? 0.4 : 0.1;
    Music.intensity += (Math.max(intensity, ph === 'play' && lastAliveN <= 2 ? 0.8 : 0) - Music.intensity) * Math.min(1, dt * 0.8);
    hudT -= dt; if (hudT > 0) return; hudT = 0.1;
    const part = world.players.filter(p => p.inRound !== false), alive = part.filter(p => p.alive);
    if (ph === 'play' && alive.length === 2 && part.length > 2 && !finalShown) { finalShown = true; banner('FINAL TWO!', alive.map(p => p.name).join(' vs ')); Snd.play('final'); }
    lastAliveN = alive.length;
    $('hMap').textContent = S.MAPS[world.mapIdx] || '';
    const md = world.mod && world.mod !== 'none' ? S.MODS[world.mod] : null;
    $('hMod').hidden = !md; if (md) $('hMod').textContent = md.name;
    $('hAlive').textContent = `${alive.length} of ${part.length} still climbing`;
    const sv = m && mf.alive && ph === 'play' ? (m.saves | 0) : -1;
    $('hSave').hidden = sv < 0; if (sv >= 0) { $('hSave').textContent = sv > 0 ? 'Lava bounce ready' : 'Lava bounce used'; $('hSave').classList.toggle('used', sv <= 0); }
    $('bSkip').hidden = !(mode === 'solo' && ph === 'play' && m && !mf.alive);
    $('hLava').textContent = m && mf.alive ? `${Math.max(0, (m.ry ?? m.y) - 0.9 - world.lava).toFixed(1)} m above the lava` : m && mf.ghost ? 'Ghost · fly with WASD, Space/C · click to BOO' : spectating() ? 'Spectating · click to switch' : '';
    // tool
    const tool = m && mf.alive ? m.tool : null;
    $('tIc').style.background = '#' + (TOOL_COL[tool || 'punch']).toString(16).padStart(6, '0');
    $('tIc').textContent = tool ? TOOL_LET[tool] : mf && mf.ghost ? '?' : 'P';
    $('tNm').textContent = tool ? S.TOOLS[tool].name : mf && mf.ghost ? 'Boo!' : 'Fists';
    $('tTp').textContent = tool ? S.TOOLS[tool].tip : mf && mf.ghost ? 'Click near someone to spook them' : 'Shove people · grab glowing items';
    $('tPips').innerHTML = tool ? '<i></i>'.repeat(m.uses) : '';
    const bt = m && mf.alive ? m.boots : 0;
    $('boots').hidden = !(bt > 0); if (bt > 0) $('boots').textContent = `Jump boots ${Math.ceil(bt)}s · double jump`;
    // height meter
    const lo = -4, hi = (world.top || 54) + 4, pct = v => clamp((v - lo) / (hi - lo) * 100, 0, 100);
    $('mLv').style.height = pct(world.lava) + '%';
    $('mDots').innerHTML = alive.map(p => `<div class="d${p.id === myId ? ' me' : ''}" style="bottom:${pct((p.ry ?? p.y) - 0.9).toFixed(1)}%;background:${esc(p.color)}"></div>`).join('');
    $('hint').hidden = locked || isTouch || !$('pause').hidden || !$('results').hidden;
    $('cross').hidden = !(m && mf.alive);
    if (!$('scores').hidden) {
      $('sBody').innerHTML = [...world.players].sort((a, b) => (b.wins - a.wins) || (b.kills - a.kills)).map(p =>
        `<tr><td><span class="sw" style="background:${esc(p.color)}"></span>${esc(p.name)}${p.bot ? ' <small>(bot)</small>' : ''}</td><td class="n">${p.wins | 0}</td><td class="n">${p.kills | 0}</td><td>${p.alive ? 'climbing' : p.ghost ? 'ghost' : 'out'}</td></tr>`).join('');
    }
  }
  function showResults() {
    const ps = world.players.filter(p => p.inRound !== false && p.place).map(p => p.rs ? Object.assign({}, p, { ko: p.rs.ko, tk: p.rs.tk, bh: Math.round(p.rs.bh) }) : p);
    if (!ps.length) return;
    ps.sort((a, b) => a.place - b.place);
    const top = (k) => { let b = null; for (const p of ps) if ((p[k] || 0) > 0 && (!b || p[k] > b[k])) b = p; return b; };
    const ko = top('ko'), tk = top('tk'), bh = top('bh');
    const award = (p, label) => p ? `<div class="aw"><span class="sw" style="background:${esc(p.color)}"></span><b>${label}</b> ${esc(p.name)}</div>` : '';
    $('resBody').innerHTML = ps.slice(0, 8).map(p => `<tr class="${p.id === myId ? 'me' : ''}"><td class="n">${p.place === 1 ? '👑' : '#' + p.place}</td><td><span class="sw" style="background:${esc(p.color)}"></span>${esc(p.name)}</td><td class="n">${p.ko | 0}</td><td class="n">${p.tk | 0}</td><td class="n">${p.bh | 0} m</td></tr>`).join('');
    $('resAw').innerHTML = award(ko, 'Most KOs') + award(tk, 'Tackle champ') + award(bh, 'Best climber');
    $('results').hidden = false;
  }
  function updateAimHelpers() {
    const m = me(); hl.visible = ghostBox.visible = shadowDisc.visible = false;
    if (!m || !m.alive || mode === 'attract') return;
    const x = m.rx ?? m.x, y = m.ry ?? m.y, z = m.rz ?? m.z, a = aim();
    // drop shadow straight down
    const h0 = S.raycast(world.blocks, x, y - S.PH + 0.05, z, 0, -1, 0, 40);
    if (h0 && h0.t > 0.15) { shadowDisc.visible = true; shadowDisc.position.set(x, y - S.PH + 0.05 - h0.t + 0.02, z); const s = clamp(1 - h0.t / 25, 0.4, 1); shadowDisc.scale.set(s, s, s); shadowDisc.material.opacity = 0.4 * s; }
    const cp = Math.cos(a.pitch), d = { x: -Math.sin(a.yaw) * cp, y: Math.sin(a.pitch), z: -Math.cos(a.yaw) * cp };
    const grounded = F(m).gr, feet = y - S.PH, fx = -Math.sin(a.yaw), fz = -Math.cos(a.yaw);
    if (m.tool === 'drill') {
      const h = S.raycast(world.blocks, x, y + 0.6, z, d.x, d.y, d.z, 5.5);
      if (h) { hl.visible = true; hl.position.set(h.b.x, h.b.y, h.b.z); hl.scale.set(h.b.hx * 2 + 0.05, h.b.hy * 2 + 0.05, h.b.hz * 2 + 0.05); }
    } else if (m.tool === 'builder' || m.tool === 'spring') {
      const sp = m.tool === 'spring', hx = sp ? 0.9 : 1, hy = sp ? 0.2 : 0.25;
      ghostBox.visible = true; ghostBox.scale.set(hx * 2, hy * 2, hx * 2); ghostBox.material.color.setHex(sp ? 0xff4fa3 : 0xf0c66b);
      if (grounded) ghostBox.position.set(x + fx * 2.3, feet + 0.65 + hy, z + fz * 2.3); else ghostBox.position.set(x, feet - hy - 0.01, z);
    }
  }

  // ---------------- main loop ----------------
  let last = performance.now(), hostLast = 0;
  function stepLocal(dt) {
    acc += dt * timeScale; const STEP = 1 / 60; let n = 0;
    const m = me();
    while (acc >= STEP && n < 12) {
      for (const p of sim.players) { p._px = p.x; p._py = p.y; p._pz = p.z; }
      if (m) { m.input = readInput(); useLatch = dashLatch = poundLatch = false; emoteLatch = 0; }
      sim.step(STEP); acc -= STEP; n++;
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
    perf.sample(dt); frameNo++;
    slowT = Math.max(0, slowT - dt); timeScale += ((slowT > 0.35 ? 0.28 : 1) - timeScale) * Math.min(1, dt * (slowT > 0.35 ? 12 : 3));
    beaconMat.uniforms.t.value = now / 1000; updatePalette(dt);
    for (const b of beacons) { const bb = b.userData.b; b.visible = !bb.dead && (world && world.lava < bb.y + 2); }
    const paused = mode === 'solo' && (!$('pause').hidden || !$('setOv').hidden);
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
    const t = now / 1000; lavaMat.uniforms.t.value = t; sky.material.uniforms.t.value = t;
    lavaMat.uniforms.surge.value += ((world.surge > 0 ? 1 : 0) - lavaMat.uniforms.surge.value) * Math.min(1, dt * 3);
    glowU.lavaY.value = world.lava; glowU.tm.value = t;
    lava.position.set(camera.position.x, world.lava, camera.position.z);
    const cx = camT.x, cz = camT.z;
    lavaLight.position.set(cx, world.lava + 3, cz);
    lavaLight.intensity = 2.6 + Math.sin(t * 3) * 0.3 + Math.sin(t * 7.3) * 0.2 + lavaMat.uniforms.surge.value * 1.5;
    sun.position.set(cx + 22, camT.y + 45, cz + 14); sun.target.position.set(cx, camT.y, cz);
    sky.position.copy(camera.position);
    for (let i = 0; i < EMB; i++) {
      const k = i * 3;
      embPos[k + 1] += embV[i] * dt * (1 + lavaMat.uniforms.surge.value * 2); embPos[k] += Math.sin(t + i) * dt * 0.4;
      if (embPos[k + 1] > world.lava + 16 || embPos[k + 1] < world.lava - 1) {
        embPos[k] = camera.position.x + (Math.random() - 0.5) * 60; embPos[k + 2] = camera.position.z + (Math.random() - 0.5) * 60; embPos[k + 1] = world.lava + Math.random() * 2;
      }
    }
    embGeo.attributes.position.needsUpdate = true;
    updateBackdrop(dt, t);
    sky.material.uniforms.surge.value = lavaMat.uniforms.surge.value;
    for (let i = 0; i < ASH; i++) {
      const k = i * 3; ashPos[k + 1] -= dt * (0.6 + (i % 5) * 0.15); ashPos[k] += Math.sin(t * 0.7 + i) * dt * 0.5; ashPos[k + 2] += Math.cos(t * 0.5 + i) * dt * 0.4;
      if (ashPos[k + 1] < camera.position.y - 12 || ashPos[k + 1] < world.lava) { ashPos[k] = camera.position.x + (Math.random() - 0.5) * 50; ashPos[k + 2] = camera.position.z + (Math.random() - 0.5) * 50; ashPos[k + 1] = camera.position.y + 6 + Math.random() * 14; }
    }
    ashGeo.attributes.position.needsUpdate = true;
    // lava bubbles popping near the action
    if (Math.random() < dt * 6) {
      const a = Math.random() * 6.283, R = 4 + Math.random() * 26, bx = camT.x + Math.cos(a) * R, bz = camT.z + Math.sin(a) * R, by = world.lava + 0.1;
      if (camera.position.y - world.lava < 40) { burst(bx, by, bz, 7, 0xff8a20, 2.5, 0.22, 3); ring(bx, by + 0.05, bz, 0xffb040, 0.2, 1.1, 0.5); }
    }
    debris.update(dt); sparks.update(dt); puffs.update(dt);
    for (let i = fx.length - 1; i >= 0; i--) {
      const f = fx[i]; f.life -= dt;
      if (f.life <= 0) { scene.remove(f.mesh); if (!f.mesh.userData.keepGeo && f.mesh.geometry) f.mesh.geometry.dispose(); if (f.mesh.material) { if (f.mesh.material.map) f.mesh.material.map.dispose(); f.mesh.material.dispose(); } fx.splice(i, 1); }
      else f.fn(f.life / f.l0);
    }
    updateHud(dt);
    Preview.frame(dt, t);
    if (Post.on) Post.render(t); else renderer.render(scene, camera);
  }
  function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); Post.setSize(innerWidth, innerHeight); }
  addEventListener('resize', resize);
  applyQuality();
  window.lavaDebug = { sim: () => sim, renderer, net: () => net, host: () => host, me, cam: () => ({ camYaw, camPitch, camActualDist, pos: camera.position.toArray().map(v => +v.toFixed(2)) }) };   // handy in the browser console
  startAttract();
  requestAnimationFrame(frame);
})();
