(function () {
  'use strict';

  var M = Matter;
  var CFG = window.GAME;
  var W = CFG.W, H = CFG.H, GY = CFG.GROUND_Y;
  var TICK = 1000 / 60;
  var TICK_ACC = 0.001 * CFG.GRAVITY * TICK * TICK;
  var ANCHOR = { x: CFG.SLING.x, y: CFG.SLING.y };
  var SC = CFG.SCORE;

  var PH = { AIM: 0, DRAG: 1, FLY: 2, SETTLE: 3, WON: 4, LOST: 5, HOP: 6 };
  var phase = PH.AIM;

  var PAL = {
    wood: { fill: '#d9a05b', edge: '#a9713a', dust: ['#d9a05b', '#b97f3f', '#f0c78a'] },
    ice: { fill: '#bfe9f7', edge: '#7fc8e8', dust: ['#bfe9f7', '#8fd4ee', '#ffffff'] },
    stone: { fill: '#a9b0b8', edge: '#7b838c', dust: ['#a9b0b8', '#868e96', '#c9cfd5'] },
    tnt: { fill: '#e2573f', edge: '#8f2c1f', dust: ['#e2573f', '#ffb347', '#ffe27a', '#ffffff'] },
    pig: { dust: ['#7fc243', '#a6de6f', '#e8f7d8'] },
    balloon: { dust: ['#ff6b81', '#ff9aa8', '#ffffff'] }
  };

  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var dpr = 1;
  function fit() {
    // 上限 1.5：高分屏上少渲染约一半像素，画面依旧清晰，但软件渲染更稳
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    invalidateCaches();
  }
  fit();
  window.addEventListener('resize', fit);

  var lvlLabel = document.getElementById('lvl-label');
  var scoreLabel = document.getElementById('score-label');
  var modal = document.getElementById('modal');
  var mTitle = document.getElementById('m-title');
  var mScore = document.getElementById('m-score');
  var mBest = document.getElementById('m-best');
  var mAgain = document.getElementById('m-again');
  var mNext = document.getElementById('m-next');
  var hintEl = document.getElementById('hint');
  var btnRestart = document.getElementById('btn-restart');
  var btnSound = document.getElementById('btn-sound');

  var stage = document.getElementById('stage');
  var btnMenu = document.getElementById('btn-menu');
  var mLevels = document.getElementById('m-levels');

  // ---------- 持久化数据（星星 / 最佳成绩 / 图鉴 / 皮肤） ----------
  var META_KEY = 'ab_meta_v2';
  function defaultMeta() {
    return { stars: 0, bestStars: {}, bestScore: {}, birds: {}, pigs: {}, skins: [], equip: { red: 'classic', yellow: 'classic_y', bomb: 'classic_b' } };
  }
  var meta = defaultMeta();
  (function loadMeta() {
    try {
      var raw = JSON.parse(localStorage.getItem(META_KEY) || 'null');
      if (raw && typeof raw === 'object') {
        meta.stars = raw.stars | 0;
        meta.bestStars = raw.bestStars || {};
        meta.bestScore = raw.bestScore || {};
        meta.birds = raw.birds || {};
        meta.pigs = raw.pigs || {};
        meta.skins = raw.skins || [];
        meta.equip = raw.equip || meta.equip;
        if (!meta.equip.red) meta.equip.red = 'classic';
        if (!meta.equip.yellow) meta.equip.yellow = 'classic_y';
        if (!meta.equip.bomb) meta.equip.bomb = 'classic_b';
      }
      var old = JSON.parse(localStorage.getItem('ab_sling_best_v1') || '{}') || {};
      for (var k in old) if (!(k in meta.bestScore) && old[k]) meta.bestScore[k] = old[k];
    } catch (e) {}
  })();
  function saveMeta() { try { localStorage.setItem(META_KEY, JSON.stringify(meta)); } catch (e) {} }

  var SKIN_MAP = {};
  for (var ski = 0; ski < CFG.SKINS.length; ski++) SKIN_MAP[CFG.SKINS[ski].id] = CFG.SKINS[ski];
  function lookFor(type) {
    var id = (meta.equip && meta.equip[type]) || '';
    var sk = SKIN_MAP[id];
    return sk && sk.look ? sk.look : '';
  }
  function skinLabel(id) { var s = SKIN_MAP[id]; return s ? s.name : '经典'; }
  (function sanitizeEquip() {
    var fallback = { red: 'classic', yellow: 'classic_y', bomb: 'classic_b' };
    for (var bk in fallback) {
      var sk = SKIN_MAP[meta.equip[bk]];
      if (!sk || sk.bird !== bk || (sk.cost > 0 && meta.skins.indexOf(sk.id) < 0)) meta.equip[bk] = fallback[bk];
    }
  })();

  // ---------- audio ----------
  var actx = null, muted = false, sfxLast = {};
  function audio() {
    if (muted) return null;
    if (!actx) {
      try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { actx = null; }
    }
    if (actx && actx.state === 'suspended') { try { actx.resume(); } catch (e) {} }
    return actx;
  }
  function blip(f0, f1, dur, type, vol, delay) {
    var ac = audio(); if (!ac) return;
    var t = ac.currentTime + (delay || 0);
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(Math.max(20, f0), t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(ac.destination);
    o.start(t); o.stop(t + dur + 0.03);
  }
  function noiseBurst(dur, vol, freq, q) {
    var ac = audio(); if (!ac) return;
    var t = ac.currentTime;
    var len = Math.max(1, Math.floor(ac.sampleRate * dur));
    var buf = ac.createBuffer(1, len, ac.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    var src = ac.createBufferSource(); src.buffer = buf;
    var f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q || 1;
    var g = ac.createGain(); g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(ac.destination);
    src.start(t);
  }
  var SFX_GAP = { thud: 55, wood: 70, ice: 70, stone: 80, pop: 40, boost: 120, boom: 90, boing: 130, balloon: 60, hop: 70, land: 70, bonus: 60 };
  function sfx(name) {
    var now = performance.now();
    if (sfxLast[name] && now - sfxLast[name] < (SFX_GAP[name] || 40)) return;
    sfxLast[name] = now;
    if (name === 'launch') blip(340, 90, 0.22, 'triangle', 0.16);
    else if (name === 'hop') blip(250, 640, 0.16, 'sine', 0.07);
    else if (name === 'land') { noiseBurst(0.06, 0.16, 240, 0.9); blip(320, 190, 0.09, 'triangle', 0.07); }
    else if (name === 'bonus') { blip(784, 1046, 0.1, 'triangle', 0.1); blip(1046, 1568, 0.12, 'triangle', 0.09, 0.08); }
    else if (name === 'thud') noiseBurst(0.07, 0.22, 190, 0.9);
    else if (name === 'wood') { noiseBurst(0.12, 0.28, 640, 1.3); blip(220, 120, 0.08, 'triangle', 0.06); }
    else if (name === 'ice') { noiseBurst(0.16, 0.22, 3400, 2.2); blip(2600, 1700, 0.12, 'sine', 0.05); }
    else if (name === 'stone') noiseBurst(0.18, 0.32, 150, 0.7);
    else if (name === 'pop') { blip(780, 240, 0.14, 'square', 0.1); noiseBurst(0.06, 0.2, 1000, 1); }
    else if (name === 'boost') blip(220, 980, 0.18, 'sawtooth', 0.08);
    else if (name === 'boom') { noiseBurst(0.32, 0.5, 120, 0.6); blip(140, 38, 0.34, 'sawtooth', 0.16); }
    else if (name === 'boing') { blip(230, 560, 0.16, 'triangle', 0.13); blip(230, 560, 0.12, 'sine', 0.07, 0.05); }
    else if (name === 'balloon') { noiseBurst(0.05, 0.3, 1800, 2.4); blip(1100, 300, 0.09, 'sine', 0.06); }
    else if (name === 'win') { [523, 659, 784, 1047].forEach(function (f, i) { blip(f, f, 0.16, 'triangle', 0.11, i * 0.11); }); }
    else if (name === 'buy') { blip(880, 1320, 0.1, 'triangle', 0.1); blip(1320, 1760, 0.12, 'triangle', 0.08, 0.09); }
    else if (name === 'lose') { [392, 330, 262].forEach(function (f, i) { blip(f, f * 0.94, 0.22, 'triangle', 0.1, i * 0.16); }); }
  }

  // ---------- 背景音乐（WebAudio 合成的轻松循环） ----------
  var bgmTimer = null, bgmStep = 0, bgmNext = 0;
  var BGM_STEP = 0.46;
  var BGM_PROG = [
    [261.63, 329.63, 392.00, 493.88],
    [220.00, 261.63, 329.63, 392.00],
    [174.61, 220.00, 261.63, 329.63],
    [196.00, 246.94, 293.66, 392.00],
    [261.63, 329.63, 392.00, 493.88],
    [220.00, 261.63, 329.63, 392.00],
    [174.61, 220.00, 261.63, 329.63],
    [196.00, 246.94, 293.66, 392.00]
  ];
  var BGM_PAT = [0, -1, 2, 1, -1, 3, 2, -1];
  function toneAt(freq, t, dur, type, vol, attack) {
    var ac = actx;
    if (!ac || muted) return;
    try {
      var o = ac.createOscillator(), g = ac.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol, t + (attack || 0.02));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(ac.destination);
      o.start(t); o.stop(t + dur + 0.06);
    } catch (e) {}
  }
  function shakerAt(t) {
    var ac = actx;
    if (!ac || muted) return;
    try {
      var len = Math.floor(ac.sampleRate * 0.05);
      var buf = ac.createBuffer(1, len, ac.sampleRate);
      var d = buf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      var src = ac.createBufferSource(); src.buffer = buf;
      var hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 5200;
      var g = ac.createGain(); g.gain.value = 0.012;
      src.connect(hp); hp.connect(g); g.connect(ac.destination);
      src.start(t);
    } catch (e) {}
  }
  function bgmPlayStep(step, t) {
    var bar = Math.floor(step / 8), beat = step % 8;
    var chord = BGM_PROG[bar % BGM_PROG.length];
    if (beat === 0) {
      toneAt(chord[0] / 2, t, 2.6, 'sine', 0.05, 0.06);
      toneAt(chord[0], t, 2.8, 'triangle', 0.02, 0.3);
      toneAt(chord[1], t + 0.05, 2.8, 'triangle', 0.017, 0.35);
      toneAt(chord[2], t + 0.1, 2.6, 'sine', 0.019, 0.35);
    }
    var idx = BGM_PAT[beat];
    if (idx >= 0) toneAt(chord[idx] * 2, t, 0.55, 'triangle', 0.03, 0.012);
    if (beat % 2 === 1) shakerAt(t);
  }
  function bgmSchedule() {
    var ac = audio();
    if (!ac) return;
    if (bgmNext < ac.currentTime - 0.4) bgmNext = ac.currentTime + 0.05;
    var guard = 0;
    while (bgmNext < ac.currentTime + 0.7 && guard++ < 8) {
      bgmPlayStep(bgmStep, bgmNext);
      bgmStep = (bgmStep + 1) % 64;
      bgmNext += BGM_STEP;
    }
  }
  function startBgm() {
    if (bgmTimer || muted) return;
    var ac = audio();
    if (!ac) return;
    bgmStep = 0;
    bgmNext = ac.currentTime + 0.2;
    bgmTimer = setInterval(bgmSchedule, 220);
    bgmSchedule();
  }
  function stopBgm() {
    if (bgmTimer) { clearInterval(bgmTimer); bgmTimer = null; }
  }

  // ---------- engine ----------
  var engine = M.Engine.create();
  engine.gravity.y = CFG.GRAVITY;
  var world = engine.world;
  var ground;

  M.Events.on(engine, 'beforeUpdate', function () {
    var bs = M.Composite.allBodies(world);
    for (var i = 0; i < bs.length; i++) {
      var b = bs[i];
      if (b.isStatic) continue;
      if (!b._pv) b._pv = { x: 0, y: 0 };
      b._pv.x = b.velocity.x; b._pv.y = b.velocity.y;
    }
  });

  var dmgQueue = [];
  M.Events.on(engine, 'collisionStart', function (ev) {
    var pairs = ev.pairs;
    for (var i = 0; i < pairs.length; i++) {
      var a = pairs[i].bodyA, b = pairs[i].bodyB;
      var ga = a.game, gb = b.game;
      if (!ga && !gb) continue;
      var va = a._pv || a.velocity, vb = b._pv || b.velocity;
      var rel = Math.hypot(va.x - vb.x, va.y - vb.y);
      if (rel < 2.4) continue;
      var trampHit = (ga && ga.kind === 'tramp') || (gb && gb.kind === 'tramp');
      if (trampHit) {
        if (rel > 3.5) {
          sfx('boing');
          burst((a.position.x + b.position.x) / 2, (a.position.y + b.position.y) / 2, ['#8be4f7', '#ffffff'], 6, 4, 5);
        }
        continue;
      }
      var birdHit = (ga && ga.kind === 'bird') || (gb && gb.kind === 'bird');
      if (birdHit && rel > 2.8) birdDazeT = Math.max(birdDazeT, 44);
      if (rel > 4.2) {
        sfx('thud');
        var mx = (a.position.x + b.position.x) / 2, my = (a.position.y + b.position.y) / 2;
        burst(mx, my, ['#ffffff', '#f2e6cf'], 4, 3.2, 4);
        if (birdHit) shake = Math.min(9, shake + rel * 0.24);
      }
      applyHit(a, b, rel);
      applyHit(b, a, rel);
    }
  });

  function applyHit(target, other, rel) {
    var g = target.game;
    if (!g || g.kind === 'bird' || g.kind === 'tramp' || g.kind === 'stake' || g.dead) return;
    var om = other.isStatic ? 8 : Math.min(other.mass, 8);
    var dmg = (rel - 2.4) * Math.sqrt(Math.max(om, 0.2)) * 2.7;
    // 被别的东西撞上 / 压到，对被撞的建筑来说属于“挤压”：按材质倍率结算（小鸟直接命中的伤害不变）
    var fromBird = other.game && other.game.kind === 'bird';
    var mm = g.kind === 'block' ? CFG.MAT[g.mat] : null;
    if (mm && !fromBird) dmg *= mm.crush;
    if (dmg <= 1.5) return;
    // kick：打中气球猪时让它荡起来的角速度脉冲（从哪边打就往哪边荡）
    var kick = 0;
    if (g.kind === 'pig' || g.kind === 'balloon') kick = (other.position.x <= target.position.x ? 1 : -1) * 0.0055 * Math.min(2, dmg / 20 + 0.4);
    dmgQueue.push({ body: target, dmg: dmg, kick: kick });
  }

  // ---------- 挤压（持续承重）伤害 ----------
  // 每 tick 按接触关系把上方物体的重量往下传，算出每个方块实际扛了多少倍的自身重量。
  // 超过阈值的部分持续扣血，再乘材质系数：冰最脆、木头一般、石头很硬、TNT 敏感。
  var CRUSH = { start: 2.6, rate: 0.16, cap: 18 };
  var squeezeInfo = [];
  // 复用缓冲，避免每个物理帧都新建一堆数组和对象（减少 GC 卡顿）
  var sqList = [], sqContacts = [], sqContactN = 0, sqLoad = {}, sqInfoPool = [];
  function sqCmp(p, q) { return p.position.y - q.position.y; }
  function sqTouch(a, b, ny) {
    var ct = sqContacts[sqContactN];
    if (!ct) { ct = { a: null, b: null, ny: 0 }; sqContacts[sqContactN] = ct; }
    ct.a = a; ct.b = b; ct.ny = ny;
    sqContactN++;
  }

  function applySqueeze() {
    var bodies = M.Composite.allBodies(world);
    var list = sqList, load = sqLoad, i, k;
    list.length = 0;
    for (i = 0; i < bodies.length; i++) {
      var b = bodies[i];
      if (b.isStatic || !b.game || b.game.dead) continue;
      if (b.game.kind === 'balloon' || b.game.kind === 'tramp' || b.game.kind === 'stake') continue;
      load[b.id] = b.mass;
      list.push(b);
    }
    var pairs = engine.pairs.list;
    sqContactN = 0;
    for (k = 0; k < pairs.length; k++) {
      var pr = pairs[k];
      if (!pr.isActive || !pr.collision || pr.collision.depth <= 0.02) continue;
      sqTouch(pr.bodyA, pr.bodyB, Math.abs(pr.collision.normal.y));
    }
    var contacts = sqContacts, nCt = sqContactN;
    // 上方物体先结算，再把自己的载荷分给下面的支撑（按受力方向和支撑“硬不硬”分摊）
    list.sort(sqCmp);
    for (i = 0; i < list.length; i++) {
      var u = list[i], uy = u.position.y, id = u.id, sw = 0;
      for (k = 0; k < nCt; k++) {
        var ct = contacts[k], v = null;
        if (ct.a === u) v = ct.b; else if (ct.b === u) v = ct.a; else continue;
        if (!(load[v.id] > 0) || v.position.y <= uy + 1 || ct.ny < 0.2) continue;
        sw += ct.ny * v.mass;             // 越沉、越硬的支撑扛得越多
      }
      if (!sw) continue;
      for (k = 0; k < nCt; k++) {
        var ct2 = contacts[k], v2 = null;
        if (ct2.a === u) v2 = ct2.b; else if (ct2.b === u) v2 = ct2.a; else continue;
        if (!(load[v2.id] > 0) || v2.position.y <= uy + 1 || ct2.ny < 0.2) continue;
        load[v2.id] += load[id] * (ct2.ny * v2.mass) / sw;
      }
    }
    var infoN = 0;
    for (i = 0; i < list.length; i++) {
      var bb = list[i], g = bb.game;
      if (g.kind !== 'block') continue;
      var ratio = load[bb.id] / bb.mass;
      var info = sqInfoPool[infoN];
      if (!info) { info = { mat: '', ratio: 0, dmg: 0 }; sqInfoPool[infoN] = info; }
      info.mat = g.mat; info.ratio = +ratio.toFixed(2); info.dmg = 0;
      squeezeInfo[infoN] = info;
      infoN++;
      var over = ratio - CRUSH.start;
      if (over <= 0) continue;
      if (over > CRUSH.cap) over = CRUSH.cap;
      var mat = CFG.MAT[g.mat] || { crush: 1 };
      var dmg = over * CRUSH.rate * mat.crush;
      info.dmg = +dmg.toFixed(3);
      dmgQueue.push({ body: bb, dmg: dmg, squeeze: true });
    }
    squeezeInfo.length = infoN;
  }

  // ---------- state ----------
  var levelIdx = 0, level = CFG.levels[0];
  var score = 0, birdsLeft = 0, pigsAlive = 0, birdQueue = [];
  var bird = null, dragging = false, pullPos = { x: ANCHOR.x, y: ANCHOR.y };
  var hop = null, winSeq = null;
  var ableUsed = false, launchTime = 0;
  var flyTicks = 0, slowTicks = 0, settleT = 0, winTimer = 55;
  var shake = 0, tickCount = 0;
  var birdDazeT = 0;   // 发射中的小鸟撞到东西后的眩晕帧数（翻白眼）
  var particles = [], popups = [], trail = [], shocks = [];
  var seedCounter = 1;
  var hintHidden = false;

  var clouds = [
    { x: 110, y: 76, s: 1.0, v: 0.05 },
    { x: 390, y: 46, s: 0.7, v: 0.035 },
    { x: 600, y: 104, s: 1.25, v: 0.075 },
    { x: 820, y: 60, s: 0.8, v: 0.045 },
    { x: -60, y: 120, s: 0.9, v: 0.06 }
  ];

  var groundDeco = (function () {
    var arr = [];
    var s = 12345;
    function rnd() { s = (s * 16807) % 2147483647; return s / 2147483647; }
    for (var i = 0; i < 46; i++) arr.push({ x: rnd() * W, y: GY + 26 + rnd() * 40, w: 4 + rnd() * 14, h: 2 + rnd() * 3, a: 0.1 + rnd() * 0.14 });
    for (var k = 0; k < 60; k++) arr.push({ x: rnd() * W, y: GY + 22, w: 2 + rnd() * 3, h: 6 + rnd() * 8, tuft: true });
    return arr;
  })();

  function rnd(seedObj) {
    seedObj.s = (seedObj.s * 16807) % 2147483647;
    return seedObj.s / 2147483647;
  }

  // ---------- level building ----------
  function buildLevel(idx) {
    levelIdx = idx;
    level = CFG.levels[idx];

    M.Composite.clear(world, false);
    ground = M.Bodies.rectangle(W / 2, GY + 80, 2600, 160, { isStatic: true, friction: 0.9, label: 'ground' });
    M.Composite.add(world, ground);

    var sd = { s: 1000 + idx * 777 };
    for (var i = 0; i < level.items.length; i++) {
      var it = level.items[i];
      var body;
      if (it.type === 'pig' || it.type === 'helmet' || it.type === 'big') {
        addPigBody(it.x, it.y, it.r, it.type);
        continue;
      } else if (it.type === 'balloon') {
        addBalloonPig(it);
        continue;
      } else if (it.type === 'tramp') {
        body = M.Bodies.rectangle(it.x, it.y, it.w, it.h, {
          isStatic: true, angle: (it.angle || 0) * Math.PI / 180, friction: 0.1, restitution: 0.985, label: 'tramp'
        });
        body.game = { kind: 'tramp', w: it.w, h: it.h, dead: false };
        M.Composite.add(world, body);
        continue;
      } else {
        var m = CFG.MAT[it.type];
        body = M.Bodies.rectangle(it.x, it.y, it.w, it.h, {
          density: m.density, friction: m.friction, frictionStatic: 0.9, restitution: m.restitution,
          angle: it.angle * Math.PI / 180, label: it.type
        });
        var cracks = makeCracks(it.w, it.h, sd);
        var specks = [];
        for (var k = 0; k < 6; k++) {
          specks.push({ x: (rnd(sd) - 0.5) * it.w * 0.76, y: (rnd(sd) - 0.5) * it.h * 0.66, r: 1 + rnd(sd) * 1.8 });
        }
        body.game = {
          kind: 'block', mat: it.type, hp: m.hp, maxHp: m.hp, w: it.w, h: it.h,
          cracks: cracks, specks: specks, dead: false
        };
        M.Composite.add(world, body);
      }
    }

    // 图鉴解锁：遇到即收录
    var seenPigs = {};
    for (i = 0; i < level.items.length; i++) {
      var ptp = level.items[i].type;
      if (ptp === 'pig' || ptp === 'helmet' || ptp === 'big') { seenPigs.pig = 1; if (ptp !== 'pig') seenPigs[ptp] = 1; }
      else if (ptp === 'balloon') { seenPigs.pig = 1; seenPigs.balloon = 1; }
    }
    var codexChanged = false;
    for (var pkey in seenPigs) if (!meta.pigs[pkey]) { meta.pigs[pkey] = 1; codexChanged = true; }
    if (codexChanged) saveMeta();

    score = 0;
    birdQueue = level.birds.slice();
    birdsLeft = birdQueue.length;
    particles = []; popups = []; trail = []; dmgQueue = []; shocks = [];
    balloonPigs.length = 0;
    shake = 0; winTimer = 55; pigsAlive = 0;
    hop = null; winSeq = null;
    spawnBird();
    updateHud();
    modal.classList.add('hidden');
    mAgain.textContent = '重玩本关';
    mNext.style.display = '';
    hintEl.textContent = level.tip || '按住小鸟往后拖，松手发射 · 飞行中点击 / 空格可以冲刺';
    hintEl.classList.remove('gone');
    hintHidden = false;
  }

  function addPigBody(x, y, r, ptype) {
    ptype = ptype || 'pig';
    var def = (CFG.PIGS && CFG.PIGS[ptype]) || CFG.PIG;
    var body = M.Bodies.circle(x, y, r, {
      density: def.density || CFG.PIG.density, friction: 0.55, restitution: 0.2, label: 'pig'
    });
    M.Body.setInertia(body, Infinity);
    body.game = { kind: 'pig', pigType: ptype, hp: def.hp, maxHp: def.hp, r: r, dead: false, daze: 0 };
    M.Composite.add(world, body);
    return body;
  }

  // ---------- 气球猪：运动学阻尼摆 ----------
  // 吊在气球下的猪和气球都是静态刚体，每帧按阻尼摆直接 setPosition 到真实位置。
  // 以前用 Constraint + 升力把两者吊住时，Matter 在“碰撞检测阶段”拿到的位置会被约束先拽高 40~60px，
  // 约束回弹后画面才回到原位，于是小鸟从画面上直接穿过猪/气球却不触发碰撞（第五关“打到没反应”）。
  // 现在画面位置与碰撞位置每帧完全同步，被撞时还能真实地荡起来；气球一破，猪转回动态刚体自由落下。
  var balloonPigs = [];
  function addBalloonPig(it) {
    var rope = it.rope || 80;
    var br = 24;
    var ay = GY + 4;
    var pigB = addPigBody(it.x, it.pigY, CFG.PIG.r, 'pig');
    var bal = M.Bodies.circle(it.x, it.pigY - rope, br, {
      density: 0.0005, frictionAir: 0.04, friction: 0.2, restitution: 0.1, label: 'balloon'
    });
    bal.game = { kind: 'balloon', hp: 1, maxHp: 1, r: br, dead: false, pig: pigB, anchorX: it.x, anchorY: ay, rig: null };
    M.Composite.add(world, bal);
    pigB.game.balloon = bal;
    var rig = { pig: pigB, bal: bal, ax: it.x, ay: ay, L1: Math.max(40, ay - it.pigY), L2: rope, ang: 0.05, vel: 0, phase: balloonPigs.length * 1.7, dead: false };
    pigB.game.rig = rig;
    bal.game.rig = rig;
    M.Body.setStatic(pigB, true);
    M.Body.setStatic(bal, true);
    balloonPigs.push(rig);
    updateBalloonPigs();
  }

  function updateBalloonPigs() {
    for (var i = 0; i < balloonPigs.length; i++) {
      var R = balloonPigs[i];
      if (!R || R.dead) continue;
      // 绕地钉的小幅阻尼摆：缓慢的微风流 + 弹簧回复；被撞时给角速度一个脉冲
      var target = 0.035 * Math.sin(tickCount * 0.02 + R.phase);
      R.vel += (target - R.ang) * 0.0009 - R.vel * 0.012;
      R.ang += R.vel;
      if (R.ang > 0.34) { R.ang = 0.34; R.vel = -Math.abs(R.vel) * 0.4; }
      else if (R.ang < -0.34) { R.ang = -0.34; R.vel = Math.abs(R.vel) * 0.4; }
      var s = Math.sin(R.ang), c = Math.cos(R.ang);
      var px = R.ax + s * R.L1, py = R.ay - c * R.L1;
      var sa = Math.sin(R.ang * 1.12), ca = Math.cos(R.ang * 1.12);
      // 先写切向速度再摆位置：静态刚体速度不参与动力学，只给“受惊”表情判断晃得快不快
      var tv = c * R.L1 * R.vel, wv = s * R.L1 * R.vel;
      R.pig.velocity.x = tv; R.pig.velocity.y = wv;
      R.bal.velocity.x = tv * 1.1; R.bal.velocity.y = wv * 1.1;
      M.Body.setPosition(R.pig, { x: px, y: py });
      M.Body.setPosition(R.bal, { x: px + sa * R.L2, y: py - ca * R.L2 });
      M.Body.setAngle(R.bal, R.ang * 1.2);
    }
  }

  function releaseBalloonPig(rig) {
    if (!rig || rig.dead) return;
    rig.dead = true;
    var pig = rig.pig;
    if (pig && pig.game && !pig.game.dead) {
      pig.game.balloon = null;
      pig.game.rig = null;
      M.Body.setStatic(pig, false);
      M.Body.setInertia(pig, Infinity);   // 保持“不会打转”的设定
      var tv = Math.cos(rig.ang) * rig.L1 * rig.vel;
      M.Body.setVelocity(pig, { x: tv, y: 0 });
    }
  }

  function makeCracks(w, h, sd) {
    var list = [];
    var n = 2 + Math.floor(rnd(sd) * 2);
    for (var i = 0; i < n; i++) {
      var x = (rnd(sd) - 0.5) * w * 0.6, y = (rnd(sd) - 0.5) * h * 0.6;
      var pts = [[x, y]];
      for (var k = 0; k < 3; k++) {
        x += (rnd(sd) - 0.5) * w * 0.55;
        y += (rnd(sd) - 0.35) * h * 0.55;
        x = Math.max(-w / 2 + 2, Math.min(w / 2 - 2, x));
        y = Math.max(-h / 2 + 2, Math.min(h / 2 - 2, y));
        pts.push([x, y]);
      }
      list.push(pts);
    }
    return list;
  }

  // ---------- 上弹弓动画（小鸟从草地队伍最前面蹦到弹弓上） ----------
  var SLOT_X = 46, SLOT_Y = GY - 12, SLOT_GAP = 31, SLOT_R = 12;
  var HOP_DUR = 34, HOP_ANT = 0.16, HOP_LAND = 0.82, HOP_ARC = 74;
  function easeInOut(k) { return k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; }
  function hopWaitT(e) {
    var k = (e - 0.24) / 0.74;
    if (k < 0) k = 0; else if (k > 1) k = 1;
    return easeInOut(k);
  }

  function spawnBird() {
    var b = CFG.BIRD;
    birdsLeft = birdQueue.length;
    if (!birdQueue.length) { bird = null; hop = null; return; }
    var type = birdQueue[0];
    var tc = CFG.BIRDS[type] || CFG.BIRDS.red;
    bird = M.Bodies.circle(SLOT_X, SLOT_Y, tc.r, {
      density: tc.density, frictionAir: b.frictionAir, restitution: b.restitution,
      friction: b.friction, label: 'bird'
    });
    bird.game = { kind: 'bird', type: type, ability: tc.ability };
    if (!meta.birds[type]) { meta.birds[type] = 1; saveMeta(); }
    ableUsed = false;
    birdDazeT = 0;
    M.Body.setStatic(bird, true);
    M.Composite.add(world, bird);
    pullPos = { x: ANCHOR.x, y: ANCHOR.y };
    flyTicks = 0; slowTicks = 0; dragging = false;
    hop = { t: 0, r0: SLOT_R, r1: tc.r, x0: SLOT_X, y0: SLOT_Y, x: SLOT_X, y: SLOT_Y, r: SLOT_R, ang: 0, sx: 1, sy: 1, off: false, landed: false };
    phase = PH.HOP;
  }

  function advanceHop() {
    var H = hop;
    if (!H || !bird) {
      hop = null;
      if (bird) M.Body.setPosition(bird, ANCHOR);
      pullPos.x = ANCHOR.x; pullPos.y = ANCHOR.y;
      phase = PH.AIM;
      return;
    }
    H.t++;
    var e = Math.min(1, H.t / HOP_DUR);
    if (e < HOP_ANT) {
      // 起跳前蹲一下蓄力
      var c = e / HOP_ANT;
      H.sx = 1 + 0.2 * c; H.sy = 1 - 0.26 * c;
      H.x = H.x0; H.y = H.y0 + 2.4 * c;
      H.ang = 0; H.r = H.r0;
    } else if (e < HOP_LAND) {
      if (!H.off) { H.off = true; burst(H.x0, SLOT_Y + 9, ['#ffffff', '#efe3cd'], 5, 2.6, 4); sfx('hop'); }
      var u = (e - HOP_ANT) / (HOP_LAND - HOP_ANT);
      H.x = H.x0 + (ANCHOR.x - H.x0) * u;
      H.y = H.y0 + (ANCHOR.y - H.y0) * u - HOP_ARC * Math.sin(Math.PI * u);
      var g = Math.min(1, u * 1.2);
      H.r = H.r0 + (H.r1 - H.r0) * (1 - Math.pow(1 - g, 3));
      var st = Math.sin(Math.PI * u);
      H.ang = -0.55 * st;
      H.sx = 1 - 0.08 * st; H.sy = 1 + 0.13 * st;
    } else {
      if (!H.landed) {
        H.landed = true;
        burst(ANCHOR.x, ANCHOR.y + 9, ['#ffffff', '#f2e2c6'], 7, 3.2, 4.5);
        sfx('land');
        shake = Math.min(4, shake + 1.6);
      }
      var k = (e - HOP_LAND) / (1 - HOP_LAND);
      var wob = Math.sin(k * Math.PI * 3) * (1 - k);
      H.x = ANCHOR.x; H.y = ANCHOR.y; H.ang = 0.16 * wob; H.r = H.r1;
      H.sx = 1 + 0.24 * wob; H.sy = 1 - 0.24 * wob;
    }
    M.Body.setPosition(bird, { x: H.x, y: H.y });
    if (e >= 1) {
      hop = null;
      M.Body.setPosition(bird, ANCHOR);
      M.Body.setAngle(bird, 0);
      pullPos.x = ANCHOR.x; pullPos.y = ANCHOR.y;
      phase = PH.AIM;
    }
  }

  // 过关结算时剩余小鸟起跳的姿态（lt 为相对起跳的帧数）
  function winJump(seq, idx) {
    var it = seq.list[idx];
    if (!it) return null;
    var lt = seq.t - it.t0;
    if (lt <= 0 || lt >= 26) return null;
    var u = lt / 26, dy = 0, ang = 0, sx = 1, sy = 1;
    if (u < 0.18) {
      var c = u / 0.18;
      sx = 1 + 0.18 * c; sy = 1 - 0.22 * c;
    } else if (u < 0.82) {
      var v = (u - 0.18) / 0.64;
      var s = Math.sin(Math.PI * v);
      dy = -40 * s; ang = -0.5 * s; sx = 1 - 0.07 * s; sy = 1 + 0.12 * s;
    } else {
      var k = (u - 0.82) / 0.18;
      var wob = Math.sin(k * Math.PI * 3) * (1 - k);
      sx = 1 + 0.2 * wob; sy = 1 - 0.2 * wob;
    }
    return { dy: dy, ang: ang, sx: sx, sy: sy };
  }

  function updateHud() {
    lvlLabel.textContent = '第 ' + (levelIdx + 1) + ' 关 · ' + level.name;
    scoreLabel.innerHTML = '分数 <b>' + Math.round(score) + '</b>';
  }

  // ---------- particles & popups ----------
  function burst(x, y, colors, n, power, size) {
    if (particles.length > 220) return;   // 粒子封顶，爆炸连爆时也不会越堆越卡
    for (var i = 0; i < n; i++) {
      particles.push({
        x: x + (Math.random() - 0.5) * 10, y: y + (Math.random() - 0.5) * 10,
        vx: (Math.random() - 0.5) * power,
        vy: -Math.random() * power * 0.9 - 0.6,
        size: size * (0.55 + Math.random() * 0.9),
        color: colors[i % colors.length],
        life: 0, max: 34 + Math.random() * 34,
        rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.45,
        shape: Math.random() < 0.55 ? 0 : 1, g: 0.3 + Math.random() * 0.16
      });
    }
  }
  function popup(x, y, text, color) {
    popups.push({ x: x, y: y, text: text, color: color || '#ffffff', life: 0, max: 70 });
  }

  function destroyBody(b, scored) {
    var g = b.game;
    if (!g || g.dead) return;
    g.dead = true;
    var x = b.position.x, y = b.position.y;
    var kind = g.kind;
    M.Composite.remove(world, b);
    if (kind === 'pig') {
      burst(x, y, PAL.pig.dust, 18, 4.2, 8);
      burst(x, y, ['#ffffff', '#d9f0c0'], 8, 3, 5);
      if (scored) { score += SC.pig; popup(x, y - 12, '+' + SC.pig, '#ffe27a'); updateHud(); }
      shake = Math.min(10, shake + 4);
      sfx('pop');
      if (g.balloon && g.balloon.game && !g.balloon.game.dead) destroyBody(g.balloon, false);
    } else if (kind === 'balloon') {
      burst(x, y, PAL.balloon.dust, 14, 4.2, 7);
      shake = Math.min(9, shake + 1.2);
      sfx('balloon');
      // 气球破了：还活着的猪失去悬吊，变成动态刚体摔下去
      if (g.rig) releaseBalloonPig(g.rig);
    } else if (kind === 'block') {
      var p = PAL[g.mat];
      burst(x, y, p.dust, g.w * g.h > 1500 ? 18 : 12, 3.6, 7);
      if (scored) { score += SC.block; popup(x, y - 8, '+' + SC.block, '#ffffff'); updateHud(); }
      shake = Math.min(9, shake + 1.6);
      if (g.mat === 'tnt') {
        explode(x, y, 170, 95);
      } else {
        sfx(g.mat);
      }
    }
  }

  function explode(x, y, radius, baseDmg) {
    var R = radius || 170;
    var BASE = baseDmg || 95;
    sfx('boom');
    burst(x, y, ['#ffe27a', '#ffb347', '#ff7a45', '#ffffff'], 38, 8, 11);
    burst(x, y, ['#e2573f', '#8f2c1f'], 12, 5, 8);
    shocks.push({ x: x, y: y, r: 16, max: R, life: 0 });
    shake = Math.min(15, shake + 11);
    var bodies = M.Composite.allBodies(world);
    for (var i = 0; i < bodies.length; i++) {
      var b = bodies[i];
      var g = b.game;
      if (!g || g.dead || g.kind === 'tramp' || g.kind === 'stake') continue;
      // 吊在气球下的猪/气球是静态刚体，但爆炸同样要能掀翻它们
      if (b.isStatic && g.kind !== 'pig' && g.kind !== 'balloon') continue;
      var dx = b.position.x - x, dy = b.position.y - y;
      var dist = Math.hypot(dx, dy);
      if (dist > R) continue;
      var fall = 1 - dist / R;
      dmgQueue.push({ body: b, dmg: BASE * fall, kick: (dx >= 0 ? 1 : -1) * 0.008 * Math.max(0.3, fall) });
      if (!b.isStatic && g.kind !== 'balloon') {
        var nx = dist > 1 ? dx / dist : 0, ny = dist > 1 ? dy / dist : -1;
        var push = 9 * fall;
        M.Body.setVelocity(b, { x: b.velocity.x + nx * push, y: b.velocity.y + ny * push - 2.2 * fall });
      }
    }
  }

  function processDamage() {
    for (var qi = 0; qi < dmgQueue.length; qi++) {
      var it = dmgQueue[qi];
      var b = it.body;
      if (!b.game || b.game.dead) continue;
      var bg = b.game;
      bg.hp -= it.dmg;
      if (bg.rig && !bg.rig.dead && it.kick) bg.rig.vel += it.kick;   // 被打中的气球猪荡起来
      if (bg.kind === 'pig' && bg.hp > 0) {
        // 被砸中先晕一会儿：翻白眼、头顶转星星
        b.game.daze = Math.max(b.game.daze || 0, 40 + Math.min(56, it.dmg * 2.2));
      }
      if (b.game.hp <= 0) {
        if (it.squeeze && b.game.kind === 'block') shake = Math.min(10, shake + 2.2);
        destroyBody(b, true);
      } else if (it.dmg > 6 && b.game.kind === 'block') {
        var p = PAL[b.game.mat];
        burst(b.position.x, b.position.y, p.dust, 3, 2.2, 4);
      } else if (it.squeeze && b.game.kind === 'block') {
        // 被挤压时零星掉渣，越接近碎裂掉得越勤
        b.game.sqFx = (b.game.sqFx || 0) + it.dmg;
        var step = 3.5 * (b.game.hp / b.game.maxHp) + 0.8;
        if (b.game.sqFx >= step) {
          b.game.sqFx = 0;
          var sp = PAL[b.game.mat];
          burst(b.position.x + (Math.random() - 0.5) * b.game.w * 0.5, b.position.y + (Math.random() - 0.5) * b.game.h * 0.5, sp.dust, 2, 1.6, 3);
        }
      }
    }
    dmgQueue.length = 0;
  }

  function settleBird() {
    if (phase !== PH.FLY) return;
    phase = PH.SETTLE;
    settleT = 20;
    birdDazeT = 40;
    trail = [];
  }

  function doWin() {
    if (phase === PH.WON || phase === PH.LOST) return;
    // 过关时还没弹出去的小鸟（还在上弓 / 停在弓上）也放回队伍，和地上的待发小鸟一起跳起计分
    if (bird && (phase === PH.HOP || phase === PH.AIM || phase === PH.DRAG)) {
      M.Composite.remove(world, bird);
      bird = null;
      hop = null;
      dragging = false;
      canvas.classList.remove('dragging');
    }
    phase = PH.WON;
    sfx('win');
    // 剩余小鸟（队列里的待发小鸟）按顺序依次跳起加分
    var list = [];
    for (var i = 0; i < birdQueue.length; i++) {
      list.push({ x: SLOT_X + i * SLOT_GAP, type: birdQueue[i], t0: 16 + i * 22, scored: false });
    }
    winSeq = {
      t: 0, list: list, done: false,
      finishAt: list.length ? list[list.length - 1].t0 + 26 + 18 : 24
    };
  }

  function finalizeWin() {
    if (phase !== PH.WON) return;
    var stars = 1 + (score >= level.star2 ? 1 : 0) + (score >= level.star3 ? 1 : 0);
    var isLast = levelIdx === CFG.levels.length - 1;
    var prevBest = meta.bestScore[levelIdx] || 0;
    var isRecord = score > prevBest;
    if (isRecord) meta.bestScore[levelIdx] = score;
    if (stars > (meta.bestStars[levelIdx] || 0)) meta.bestStars[levelIdx] = stars;
    meta.stars += stars;
    saveMeta();
    showModal(true, stars, isLast, isRecord);
  }

  function doLose() {
    if (phase === PH.WON || phase === PH.LOST) return;
    phase = PH.LOST;
    sfx('lose');
    setTimeout(function () {
      if (phase !== PH.LOST) return;
      showModal(false, 0, false, false);
    }, 380);
  }

  function showModal(win, stars, isLast, isRecord) {
    var spans = modal.querySelectorAll('.stars span');
    for (var i = 0; i < spans.length; i++) {
      spans[i].classList.remove('on');
      spans[i].style.animation = 'none';
    }
    void modal.offsetWidth;
    if (win) {
      for (var k = 0; k < spans.length; k++) {
        if (k < stars) {
          spans[k].style.animation = 'pop 0.4s cubic-bezier(0.2,1.6,0.4,1) ' + (0.16 + k * 0.16) + 's both';
          spans[k].classList.add('on');
        }
      }
    }
    if (win) {
      mTitle.textContent = isLast ? '全部通关！' : '漂亮，过关！';
      mScore.textContent = Math.round(score);
      mBest.textContent = '本局获得 ' + '★'.repeat(stars) + '☆'.repeat(3 - stars) + ' · 星星余额 ' + meta.stars + ' 颗' + (isRecord ? ' · 新纪录！' : '');
      mAgain.textContent = '重玩本关';
      mNext.style.display = '';
      mNext.textContent = isLast ? '回到第一关' : '下一关';
    } else {
      mTitle.textContent = '差一点点…';
      mScore.textContent = Math.round(score);
      mBest.textContent = '还剩 ' + pigsAlive + ' 只小猪没解决';
      mAgain.textContent = '再试一次';
      mNext.style.display = 'none';
    }
    modal.classList.remove('hidden');
  }

  // ---------- stepping ----------
  function step() {
    tickCount++;
    if (birdDazeT > 0) birdDazeT--;
    if (phase === PH.HOP) advanceHop();

    for (var c = 0; c < clouds.length; c++) {
      clouds[c].x += clouds[c].v;
      if (clouds[c].x - 110 * clouds[c].s > W) clouds[c].x = -110 * clouds[c].s;
    }

    // 气球猪：先按阻尼摆摆好位置（静态刚体），再做物理步进，保证碰撞位置和画面完全一致
    updateBalloonPigs();

    M.Engine.update(engine, TICK);
    applySqueeze();
    processDamage();

    var i;
    for (i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.vy += p.g; p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life++;
      if (p.life >= p.max || p.y > H + 60) particles.splice(i, 1);
    }
    for (i = popups.length - 1; i >= 0; i--) {
      var q = popups[i];
      q.y -= 0.75; q.life++;
      if (q.life >= q.max) popups.splice(i, 1);
    }
    for (i = trail.length - 1; i >= 0; i--) {
      trail[i].life++;
      if (trail[i].life > 30) trail.splice(i, 1);
    }
    if (shake > 0) shake = Math.max(0, shake - 0.5);

    for (i = shocks.length - 1; i >= 0; i--) {
      var sk = shocks[i];
      sk.r += (sk.max - sk.r) * 0.2;
      sk.life++;
      if (sk.life > 24) shocks.splice(i, 1);
    }

    // world bounds & pig census
    var bodies = M.Composite.allBodies(world);
    var pigs = 0;
    for (i = 0; i < bodies.length; i++) {
      var b = bodies[i];
      var g = b.game;
      if (!g || g.dead) continue;
      if (g.daze > 0) g.daze--;
      if (g.kind === 'pig') {
        if (b.position.y > H + 60) { destroyBody(b, true); continue; }
        pigs++;
      } else if (g.kind === 'block') {
        if (b.position.y > H + 90 || b.position.x < -140 || b.position.x > W + 160) destroyBody(b, false);
      } else if (g.kind === 'balloon') {
        if (b.position.y < -80) destroyBody(b, false);
      } else if (g.kind === 'bird') {
        if (b.position.y > H + 70 || b.position.x < -140 || b.position.x > W + 160) {
          if (phase === PH.FLY) settleBird();
        }
      }
    }
    pigsAlive = pigs;

    if (phase === PH.FLY && bird) {
      flyTicks++;
      var sp = bird.velocity.x * bird.velocity.x + bird.velocity.y * bird.velocity.y;
      if (sp < 0.5) slowTicks++; else slowTicks = 0;
      if (bird.position.y > H + 40) settleBird();
      else if (flyTicks > 26 && slowTicks > 42) settleBird();
      else if (flyTicks > 470) settleBird();
      if (sp > 16 && (flyTicks & 1) === 0) trail.push({ x: bird.position.x, y: bird.position.y, life: 0 });
    }

    if (phase === PH.SETTLE) {
      settleT--;
      if (settleT <= 0) {
        if (bird) {
          burst(bird.position.x, bird.position.y, ['#ffffff', '#ffe1d6'], 8, 2.6, 5);
          M.Composite.remove(world, bird);
          bird = null;
        }
        if (pigsAlive > 0) {
          if (birdsLeft > 0) spawnBird();
          else doLose();
        }
      }
    }

    if (phase !== PH.WON && phase !== PH.LOST) {
      if (pigsAlive === 0) {
        winTimer--;
        if (winTimer <= 0) doWin();
      } else {
        winTimer = 55;
      }
    }

    // 过关结算动画：剩余小鸟依次跳起来，跳到顶点时加分并在头顶飘出分数
    if (phase === PH.WON && winSeq && !winSeq.done) {
      winSeq.t++;
      for (i = 0; i < winSeq.list.length; i++) {
        var wb = winSeq.list[i];
        if (!wb.scored && winSeq.t >= wb.t0 + 12) {
          wb.scored = true;
          score += SC.birdLeft;
          popup(wb.x, GY - 68, '+' + SC.birdLeft, '#ffe27a');
          updateHud();
          sfx('bonus');
        }
      }
      if (winSeq.t >= winSeq.finishAt) {
        winSeq.done = true;
        finalizeWin();
      }
    }
  }

  // ---------- input ----------
  function pointerPos(e) {
    var r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height };
  }

  function updatePull(p) {
    var dx = p.x - ANCHOR.x, dy = p.y - ANCHOR.y;
    var len = Math.hypot(dx, dy);
    var maxPull = CFG.SLING.maxPull;
    if (len > maxPull) { dx = dx / len * maxPull; dy = dy / len * maxPull; len = maxPull; }
    if (dx > 26) { dx = 26; }
    pullPos.x = ANCHOR.x + dx;
    var br = (bird && bird.game && CFG.BIRDS[bird.game.type]) ? CFG.BIRDS[bird.game.type].r : CFG.BIRD.r;
    pullPos.y = Math.min(GY - br - 2, ANCHOR.y + dy);
    if (bird) M.Body.setPosition(bird, pullPos);
  }

  function birdPower(type) {
    var tc = CFG.BIRDS[type];
    var mul = (tc && tc.powerMul != null) ? tc.powerMul : 1;
    return CFG.SLING.power * mul;
  }

  function launch() {
    if (!bird) return;
    var pw = birdPower(bird.game && bird.game.type);
    var vx = (ANCHOR.x - pullPos.x) * pw;
    var vy = (ANCHOR.y - pullPos.y) * pw;
    var speed = Math.hypot(vx, vy);
    if (speed < 2.2) {
      M.Body.setPosition(bird, ANCHOR);
      pullPos.x = ANCHOR.x; pullPos.y = ANCHOR.y;
      dragging = false;
      phase = PH.AIM;
      return;
    }
    M.Body.setStatic(bird, false);
    M.Body.setVelocity(bird, { x: vx, y: vy });
    M.Body.setAngularVelocity(bird, 0.08);
    birdQueue.shift();
    birdsLeft = birdQueue.length;
    phase = PH.FLY;
    dragging = false;
    canvas.classList.remove('dragging');
    ableUsed = false;
    birdDazeT = 0;
    launchTime = performance.now();
    flyTicks = 0; slowTicks = 0; winTimer = 55;
    sfx('launch');
    shake = Math.min(6, shake + 2);
    burst(ANCHOR.x, ANCHOR.y, ['#ffffff', '#f4e9d8'], 6, 3, 5);
    if (!hintHidden) { hintHidden = true; hintEl.classList.add('gone'); }
  }

  function triggerAbility() {
    if (phase !== PH.FLY || !bird || ableUsed) return;
    var g = bird.game;
    if (!g || g.ability === 'none') return;
    if (flyTicks < 5) return;
    if (g.ability === 'dash') {
      var v = bird.velocity;
      var speed = Math.hypot(v.x, v.y);
      if (speed < 2.5) return;
      M.Body.setVelocity(bird, { x: v.x * 1.8, y: v.y * 1.8 });
      ableUsed = true;
      sfx('boost');
      shake = Math.min(8, shake + 3.5);
      burst(bird.position.x, bird.position.y, ['#ffe27a', '#ffffff', '#ffb347'], 14, 4.5, 7);
      popup(bird.position.x, bird.position.y - 26, '冲刺！', '#ffe27a');
    } else if (g.ability === 'boom') {
      ableUsed = true;
      var bx = bird.position.x, by = bird.position.y;
      M.Composite.remove(world, bird);
      bird = null;
      explode(bx, by, 205, 120);
      burst(bx, by, ['#3b3f46', '#ffb02e', '#ffffff'], 16, 5, 8);
      settleBird();
    }
  }

  canvas.addEventListener('pointerdown', function (e) {
    audio();
    if (e.button !== undefined && e.button !== 0) return;
    var p = pointerPos(e);
    if (phase === PH.AIM && bird) {
      var d = Math.hypot(p.x - bird.position.x, p.y - bird.position.y);
      if (d < 96) {
        dragging = true;
        phase = PH.DRAG;
        canvas.classList.add('dragging');
        try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
        updatePull(p);
      }
    } else if (phase === PH.FLY) {
      triggerAbility();
    }
  });
  canvas.addEventListener('pointermove', function (e) {
    if (phase !== PH.DRAG || !dragging) return;
    updatePull(pointerPos(e));
  });
  function endDrag(e) {
    if (phase !== PH.DRAG || !dragging) return;
    if (e) updatePull(pointerPos(e));
    launch();
  }
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', function () { if (dragging) { dragging = false; if (bird) M.Body.setPosition(bird, ANCHOR); pullPos.x = ANCHOR.x; pullPos.y = ANCHOR.y; phase = PH.AIM; canvas.classList.remove('dragging'); } });
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  window.addEventListener('keydown', function (e) {
    if (e.code === 'Space') {
      e.preventDefault();
      if (phase === PH.FLY) triggerAbility();
    } else if (e.key === 'r' || e.key === 'R') {
      if (playing) restart();
    } else if (e.key === 'Escape') {
      if (veilBusy) return;
      if (playing) { modal.classList.add('hidden'); veilGo(function () { showScreen('levels'); }, 'cool'); }
      else if (curScreen !== 'menu') { veilGo(function () { showScreen('menu'); }, 'cool'); }
    }
  });

  function restart() {
    if (phase === PH.WON || phase === PH.LOST) return;
    buildLevel(levelIdx);
  }

  btnRestart.addEventListener('click', restart);
  btnSound.addEventListener('click', function () {
    muted = !muted;
    applySoundState();
  });
  btnMenu.addEventListener('click', function () { modal.classList.add('hidden'); veilGo(function () { showScreen('levels'); }, 'cool'); });
  mLevels.addEventListener('click', function () { modal.classList.add('hidden'); veilGo(function () { showScreen('levels'); }, 'cool'); });
  mAgain.addEventListener('click', function () { modal.classList.add('hidden'); buildLevel(levelIdx); });
  mNext.addEventListener('click', function () {
    modal.classList.add('hidden');
    var next = levelIdx + 1;
    if (next >= CFG.levels.length) next = 0;
    veilGo(function () { buildLevel(next); }, 'warm');
  });

  // ---------- drawing helpers ----------
  function rrPath(x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }
  function tri(x1, y1, x2, y2, x3, y3) {
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.closePath(); ctx.fill();
  }
  function starPath(cx, cy, R, rr, n) {
    ctx.beginPath();
    for (var i = 0; i < n * 2; i++) {
      var rad = (i & 1) ? rr : R;
      var a = -Math.PI / 2 + i * Math.PI / n;
      var px = cx + Math.cos(a) * rad, py = cy + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  // ---------- 离屏缓存（静态背景只画一次，显著减少每帧绘制量） ----------
  var bgCache = null, groundCache = null, menuBackCache = null, menuBushCache = null;
  var sunSprite = null, sunGlowSprite = null, treeSprites = null;
  var menuGrad = null, menuVig = null;
  function invalidateCaches() {
    bgCache = null; groundCache = null; menuBackCache = null; menuBushCache = null;
    sunSprite = null; sunGlowSprite = null; treeSprites = null;
    menuGrad = null; menuVig = null;
  }
  function makeSprite(w, h, fn) {
    var c = document.createElement('canvas');
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    var g = c.getContext('2d');
    if (!g) return c;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    var real = ctx;
    ctx = g;
    try { fn(); } catch (e) {} finally { ctx = real; }
    return c;
  }
  var BUSH_X = 800, BUSH_Y = 458, BUSH_W = 160, BUSH_H = 82;
  function ensureLevelCaches() {
    if (bgCache && groundCache) return;
    bgCache = makeSprite(W, H, function () { drawSky(); drawHills(); });
    // 地面只缓存底部一条，避免每帧整屏透明贴图合成
    groundCache = makeSprite(W, H - GY, function () { ctx.translate(0, -GY); drawGround(); });
  }

  function drawSky() {
    var g = ctx.createLinearGradient(0, 0, 0, GY);
    g.addColorStop(0, '#74c9ee');
    g.addColorStop(0.55, '#b7e6f6');
    g.addColorStop(1, '#e9f7ef');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    var sg = ctx.createRadialGradient(826, 96, 28, 826, 96, 130);
    sg.addColorStop(0, 'rgba(255,246,190,0.7)');
    sg.addColorStop(0.45, 'rgba(255,246,190,0.25)');
    sg.addColorStop(1, 'rgba(255,246,190,0)');
    ctx.fillStyle = sg;
    ctx.beginPath(); ctx.arc(826, 96, 130, 0, 6.3); ctx.fill();
    ctx.fillStyle = '#fff2b0';
    ctx.beginPath(); ctx.arc(826, 96, 42, 0, 6.3); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath(); ctx.arc(814, 84, 12, 0, 6.3); ctx.fill();
  }

  function drawClouds() {
    for (var i = 0; i < clouds.length; i++) {
      var c = clouds[i], s = c.s;
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.beginPath();
      ctx.ellipse(c.x + 34 * s, c.y + 6 * s, 62 * s, 21 * s, 0, 0, 6.3);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(c.x, c.y + 2 * s, 24 * s, 0, 6.3);
      ctx.arc(c.x + 30 * s, c.y - 12 * s, 31 * s, 0, 6.3);
      ctx.arc(c.x + 68 * s, c.y - 2 * s, 25 * s, 0, 6.3);
      ctx.fill();
    }
  }

  function drawHills() {
    ctx.fillStyle = '#c2e6a6';
    ctx.beginPath(); ctx.arc(190, GY + 40, 170, Math.PI, 0); ctx.fill();
    ctx.fillStyle = '#b1df98';
    ctx.beginPath(); ctx.arc(520, GY + 34, 128, Math.PI, 0); ctx.fill();
    ctx.fillStyle = '#c2e6a6';
    ctx.beginPath(); ctx.arc(850, GY + 46, 190, Math.PI, 0); ctx.fill();
  }

  function drawGround() {
    ctx.fillStyle = '#8a5a35';
    ctx.fillRect(0, GY, W, H - GY);
    ctx.fillStyle = '#7cc35a';
    ctx.fillRect(0, GY, W, 22);
    ctx.fillStyle = '#9ada72';
    ctx.fillRect(0, GY, W, 5);
    ctx.fillStyle = '#5faa45';
    ctx.fillRect(0, GY + 19, W, 3);
    for (var i = 0; i < groundDeco.length; i++) {
      var d = groundDeco[i];
      if (d.tuft) {
        ctx.fillStyle = '#6fb84f';
        tri(d.x, GY + 20, d.x + d.w, GY + 20 - d.h, d.x + d.w * 2, GY + 20);
      } else if (d.y > GY + 24) {
        ctx.fillStyle = 'rgba(90,58,34,' + d.a.toFixed(3) + ')';
        ctx.fillRect(d.x, d.y, d.w, d.h);
      }
    }
  }

  function bandEnd(tx, ty, frac) {
    var px = ANCHOR.x, py = ANCHOR.y, r = CFG.BIRD.r;
    if (bird && bird.game && CFG.BIRDS[bird.game.type]) r = CFG.BIRDS[bird.game.type].r;
    if (bird && (phase === PH.AIM || phase === PH.DRAG)) { px = bird.position.x; py = bird.position.y; }
    var dx = px - tx, dy = py - ty;
    var len = Math.hypot(dx, dy) || 1;
    return { x: px - dx / len * r * frac, y: py - dy / len * r * frac };
  }
  function strap(x1, y1, x2, y2, w) {
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#3f2715'; ctx.lineWidth = w;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.strokeStyle = '#7a4a25'; ctx.lineWidth = w * 0.42;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }

  function drawPouch() {
    if (!bird || phase !== PH.DRAG) return;
    var bx = bird.position.x, by = bird.position.y;
    var dx = ANCHOR.x - bx, dy = ANCHOR.y - by;
    var len = Math.hypot(dx, dy);
    if (len < 7) return;
    var ang = Math.atan2(dy, dx);
    var r = (CFG.BIRDS[bird.game.type] || CFG.BIRD).r;
    ctx.save();
    ctx.translate(bx - Math.cos(ang) * r * 0.58, by - Math.sin(ang) * r * 0.58);
    ctx.rotate(ang);
    ctx.fillStyle = '#3a2414';
    rrPath(-r * 0.36, -r * 1.08, r * 0.72, r * 2.16, r * 0.28); ctx.fill();
    ctx.fillStyle = '#6b4423';
    rrPath(-r * 0.36 + 1.8, -r * 1.08 + 1.8, r * 0.72 - 4.6, r * 2.16 - 3.6, r * 0.2); ctx.fill();
    ctx.fillStyle = 'rgba(255,220,170,0.22)';
    rrPath(-r * 0.36 + 3.4, -r * 1.08 + 4, r * 0.72 - 8, r * 0.5, r * 0.12); ctx.fill();
    ctx.restore();
  }

  function drawSling() {
    var ax = ANCHOR.x;

    // bands (behind bird, ending at its edge)
    var eR = bandEnd(ax + 20, ANCHOR.y - 10, 1.0);
    strap(ax + 20, ANCHOR.y - 10, eR.x, eR.y, 8);
    var eL = bandEnd(ax - 19, ANCHOR.y - 8, 1.0);
    strap(ax - 19, ANCHOR.y - 8, eL.x, eL.y, 8);
    drawPouch();

    // trunk
    ctx.fillStyle = '#6d451f';
    rrPath(ax - 14, 398, 28, GY - 398 + 4, 10); ctx.fill();
    ctx.fillStyle = '#8b5a2b';
    rrPath(ax - 11, 400, 22, GY - 400 + 2, 8); ctx.fill();
    ctx.fillStyle = 'rgba(255,214,160,0.28)';
    rrPath(ax - 7, 404, 6, GY - 408, 3); ctx.fill();

    // fork arms
    ctx.strokeStyle = '#6d451f'; ctx.lineWidth = 20;
    ctx.beginPath(); ctx.moveTo(ax, 414); ctx.lineTo(ax - 19, ANCHOR.y - 8); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(ax + 2, 418); ctx.lineTo(ax + 21, ANCHOR.y - 6); ctx.stroke();
    ctx.strokeStyle = '#8b5a2b'; ctx.lineWidth = 14;
    ctx.beginPath(); ctx.moveTo(ax, 414); ctx.lineTo(ax - 19, ANCHOR.y - 8); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(ax + 2, 418); ctx.lineTo(ax + 21, ANCHOR.y - 6); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,214,160,0.3)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(ax - 2, 414); ctx.lineTo(ax - 19, ANCHOR.y - 12); ctx.stroke();
  }

  function drawTrajectory() {
    if (phase !== PH.DRAG || !bird) return;
    var pw = birdPower(bird.game && bird.game.type);
    var vx = (ANCHOR.x - bird.position.x) * pw;
    var vy = (ANCHOR.y - bird.position.y) * pw;
    if (Math.hypot(vx, vy) < 2.2) return;
    var x = bird.position.x, y = bird.position.y;
    var fa = 1 - CFG.BIRD.frictionAir;
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    for (var i = 0; i < 110; i++) {
      vx *= fa; vy = vy * fa + TICK_ACC;
      x += vx; y += vy;
      if (y > GY - 8) break;
      if (i % 4 === 0) {
        var r = Math.max(1.5, 4.2 - i * 0.024);
        ctx.fillStyle = 'rgba(60,40,20,0.3)';
        ctx.beginPath(); ctx.arc(x, y, r + 1.8, 0, 6.3); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.96)';
        ctx.beginPath(); ctx.arc(x, y, r, 0, 6.3); ctx.fill();
      }
    }
  }

  function drawBlock(b) {
    var g = b.game;
    if (!g || g.dead) return;
    var w = g.w, h = g.h, p = PAL[g.mat];
    ctx.save();
    ctx.translate(b.position.x, b.position.y);
    ctx.rotate(b.angle);
    var r = Math.min(6, w / 2, h / 2);

    if (g.mat === 'tnt') {
      rrPath(-w / 2, -h / 2, w, h, 5);
      ctx.fillStyle = '#e2573f'; ctx.fill();
      ctx.save(); rrPath(-w / 2, -h / 2, w, h, 5); ctx.clip();
      ctx.fillStyle = '#b23a2a';
      ctx.fillRect(-w / 2, -h / 2, w, h * 0.17);
      ctx.fillRect(-w / 2, h / 2 - h * 0.17, w, h * 0.17);
      ctx.fillStyle = '#f7d16b';
      ctx.fillRect(-w / 2, -h * 0.21, w, h * 0.42);
      ctx.restore();
      ctx.strokeStyle = '#8f2c1f'; ctx.lineWidth = 2; rrPath(-w / 2, -h / 2, w, h, 5); ctx.stroke();
      ctx.fillStyle = '#7a2418';
      ctx.font = '800 ' + Math.round(Math.min(h * 0.34, w * 0.3)) + 'px "Arial Black", Arial, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('TNT', 0, 1);
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.strokeStyle = '#5c3b1e'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(0, -h / 2); ctx.quadraticCurveTo(5, -h / 2 - 9, 11, -h / 2 - 6); ctx.stroke();
      ctx.fillStyle = '#ffd166';
      ctx.beginPath(); ctx.arc(12, -h / 2 - 6, 2.8, 0, 6.3); ctx.fill();
      ctx.restore();
      return;
    }

    if (g.mat === 'ice') {
      rrPath(-w / 2, -h / 2, w, h, r);
      ctx.fillStyle = 'rgba(186,231,247,0.86)'; ctx.fill();
      ctx.save(); rrPath(-w / 2, -h / 2, w, h, r); ctx.clip();
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath();
      ctx.moveTo(-w / 2 + w * 0.2, -h / 2); ctx.lineTo(-w / 2 + w * 0.46, -h / 2);
      ctx.lineTo(-w / 2 + w * 0.16, h / 2); ctx.lineTo(-w / 2 - w * 0.1, h / 2);
      ctx.closePath(); ctx.fill();
      var rr = Math.max(0, g.hp / g.maxHp);
      if (rr < 1) { ctx.fillStyle = 'rgba(40,90,120,' + (0.22 * (1 - rr)).toFixed(3) + ')'; ctx.fillRect(-w / 2, -h / 2, w, h); }
      ctx.restore();
      ctx.strokeStyle = p.edge; ctx.lineWidth = 2; rrPath(-w / 2, -h / 2, w, h, r); ctx.stroke();
    } else {
      rrPath(-w / 2, -h / 2, w, h, r);
      ctx.fillStyle = p.fill; ctx.fill();
      ctx.save(); rrPath(-w / 2, -h / 2, w, h, r); ctx.clip();
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.fillRect(-w / 2, -h / 2, w, Math.min(5, h * 0.24));
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.fillRect(-w / 2, h / 2 - Math.min(5, h * 0.22), w, Math.min(5, h * 0.22));
      if (g.mat === 'wood') {
        ctx.strokeStyle = 'rgba(140,90,45,0.3)'; ctx.lineWidth = 1.5;
        ctx.beginPath();
        if (w > h) {
          ctx.moveTo(-w / 2 + 7, -h * 0.14); ctx.lineTo(w / 2 - 7, -h * 0.14);
          ctx.moveTo(-w / 2 + 12, h * 0.2); ctx.lineTo(w / 2 - 14, h * 0.2);
        } else {
          ctx.moveTo(-w * 0.15, -h / 2 + 7); ctx.lineTo(-w * 0.15, h / 2 - 7);
          ctx.moveTo(w * 0.17, -h / 2 + 12); ctx.lineTo(w * 0.17, h / 2 - 14);
        }
        ctx.stroke();
      } else {
        ctx.fillStyle = 'rgba(90,98,106,0.32)';
        for (var s = 0; s < g.specks.length; s++) {
          var sp = g.specks[s];
          ctx.beginPath(); ctx.arc(sp.x, sp.y, sp.r, 0, 6.3); ctx.fill();
        }
      }
      var ratio = Math.max(0, g.hp / g.maxHp);
      if (ratio < 1) {
        ctx.fillStyle = 'rgba(0,0,0,' + (0.15 * (1 - ratio)).toFixed(3) + ')';
        ctx.fillRect(-w / 2, -h / 2, w, h);
      }
      var nCracks = ratio < 0.68 ? (ratio < 0.34 ? g.cracks.length : Math.ceil(g.cracks.length / 2)) : 0;
      if (nCracks > 0) {
        ctx.strokeStyle = 'rgba(35,25,15,0.6)'; ctx.lineWidth = 1.7; ctx.lineJoin = 'round';
        for (var ci = 0; ci < nCracks; ci++) {
          var pts = g.cracks[ci];
          ctx.beginPath();
          ctx.moveTo(pts[0][0], pts[0][1]);
          for (var k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
          ctx.stroke();
        }
      }
      ctx.restore();
      ctx.strokeStyle = p.edge; ctx.lineWidth = 2;
      rrPath(-w / 2, -h / 2, w, h, r); ctx.stroke();
    }
    ctx.restore();
  }

  function drawTramp(b) {
    var g = b.game, w = g.w, h = g.h;
    ctx.save();
    ctx.translate(b.position.x, b.position.y);
    ctx.rotate(b.angle);
    // 弹簧脚
    ctx.strokeStyle = '#8b959e'; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
    var step = (w - 34) / 3;
    for (var sx = -w / 2 + 17; sx <= w / 2 - 16; sx += step) {
      ctx.beginPath(); ctx.moveTo(sx, h / 2 - 2); ctx.lineTo(sx, h / 2 + 8); ctx.stroke();
    }
    // 木框
    ctx.fillStyle = '#6d451f'; rrPath(-w / 2, -h / 2, w, h, 8); ctx.fill();
    ctx.fillStyle = '#8b5a2b'; rrPath(-w / 2 + 2, -h / 2 + 1.5, w - 4, h - 4, 7); ctx.fill();
    // 蓝色弹力面
    ctx.fillStyle = '#3cc3ea'; rrPath(-w / 2 + 6, -h / 2 - 2, w - 12, 8, 4); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.55)'; rrPath(-w / 2 + 9, -h / 2 - 1, w - 18, 2.4, 1.2); ctx.fill();
    // 铆钉
    ctx.fillStyle = '#d9d2c2';
    ctx.beginPath(); ctx.arc(-w / 2 + 8, 3, 2.6, 0, 6.3); ctx.fill();
    ctx.beginPath(); ctx.arc(w / 2 - 8, 3, 2.6, 0, 6.3); ctx.fill();
    ctx.restore();
  }

  function drawBalloon(b) {
    var g = b.game;
    if (!g || g.dead) return;
    drawBalloonAt(b.position.x, b.position.y, g.r, b.angle * 0.6);
  }
  function drawBalloonAt(x, y, r, angle) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle || 0);
    // 结
    ctx.fillStyle = '#d94f66';
    tri(-4.5, r - 2, 4.5, r - 2, 0, r + 6);
    // 球体
    ctx.beginPath(); ctx.arc(0, 0, r, 0, 6.3);
    ctx.fillStyle = '#ff6b81'; ctx.fill();
    ctx.strokeStyle = '#d6485c'; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath(); ctx.ellipse(-6, -7, 4.6, 7.6, -0.5, 0, 6.3); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.beginPath(); ctx.ellipse(7, 5, 3.6, 5.6, 0.4, 0, 6.3); ctx.fill();
    ctx.restore();
  }

  function drawPig(b) {
    var g = b.game;
    if (!g || g.dead) return;
    var ratio = Math.max(0, g.hp / g.maxHp);
    var mood = 'idle';
    if (g.daze > 0) mood = 'daze';              // 被砸晕：翻白眼 + 头顶转星星
    else if (ratio < 0.5) mood = 'hurt';        // 受伤：皱眉苦脸
    else {
      var v = b.velocity;
      if (v.x * v.x + v.y * v.y > 11) mood = 'shock';   // 被撞飞 / 从气球上掉下来：瞪眼张嘴
    }
    drawPigAt(b.position.x, b.position.y, g.r, ratio, g.pigType || 'pig', mood);
  }

  // mood: 不传 = 静态（图鉴 / 商店头像）；idle 悠闲；shock 受惊；daze 翻白眼；hurt 受伤
  function drawPigAt(cx, cy, r, ratio, ptype, mood) {
    mood = mood || 'static';
    var tNow = performance.now() / 1000;
    var seed = (cx * 0.013 + cy * 0.019) % 6.283;
    ctx.save();
    ctx.translate(cx, cy);
    if (mood === 'idle') {
      // 悠闲待机：轻微呼吸起伏
      var br = Math.sin(tNow * 1.7 + seed) * 0.02;
      ctx.scale(1 + br, 1 - br);
    } else if (mood === 'daze') {
      // 晕乎乎地左右晃
      ctx.rotate(Math.sin(tNow * 20 + seed) * 0.085);
      var dq = Math.sin(tNow * 27 + seed) * 0.035;
      ctx.scale(1 + dq, 1 - dq);
    } else if (mood === 'shock') {
      var sq = Math.sin(tNow * 26 + seed) * 0.035;
      ctx.scale(1 + sq, 1 - sq);
    }

    // ears（悠闲时会轻轻抖耳朵）
    var earW = mood === 'idle' ? Math.sin(tNow * 2.3 + seed) * 0.06 * r : 0;
    ctx.fillStyle = '#69b23a';
    tri(-0.74 * r, -0.56 * r, -0.96 * r + earW, -1.16 * r, -0.2 * r, -0.86 * r);
    tri(0.74 * r, -0.56 * r, 0.96 * r - earW, -1.16 * r, 0.2 * r, -0.86 * r);

    // head
    ctx.beginPath(); ctx.arc(0, 0, r, 0, 6.3);
    ctx.fillStyle = '#7fc243'; ctx.fill();
    ctx.strokeStyle = '#4f8f2c'; ctx.lineWidth = 1.8; ctx.stroke();

    // top light
    ctx.save();
    ctx.beginPath(); ctx.arc(0, 0, r - 1, 0, 6.3); ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath(); ctx.ellipse(-r * 0.18, -r * 0.42, r * 0.62, r * 0.36, -0.3, 0, 6.3); ctx.fill();
    if (ratio < 1) {
      ctx.fillStyle = 'rgba(30,60,20,' + (0.16 * (1 - ratio)).toFixed(3) + ')';
      ctx.fillRect(-r, -r, r * 2, r * 2);
    }
    ctx.restore();

    // 钢盔
    if (ptype === 'helmet') {
      ctx.beginPath(); ctx.arc(0, -0.44 * r, r * 1.0, Math.PI * 1.03, Math.PI * 1.97); ctx.closePath();
      ctx.fillStyle = '#97a3af'; ctx.fill();
      ctx.strokeStyle = '#5d6a77'; ctx.lineWidth = 1.8; ctx.stroke();
      rrPath(-r * 1.08, -0.56 * r, r * 2.16, r * 0.16, r * 0.08);
      ctx.fillStyle = '#7b8896'; ctx.fill();
      ctx.strokeStyle = '#5d6a77'; ctx.lineWidth = 1.4; ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.4)';
      ctx.beginPath(); ctx.ellipse(-r * 0.34, -r * 0.9, r * 0.3, r * 0.12, -0.45, 0, 6.3); ctx.fill();
      ctx.fillStyle = '#d7dee5';
      ctx.beginPath(); ctx.arc(-r * 0.72, -0.48 * r, r * 0.07, 0, 6.3); ctx.fill();
      ctx.beginPath(); ctx.arc(r * 0.72, -0.48 * r, r * 0.07, 0, 6.3); ctx.fill();
    }

    // blush
    ctx.fillStyle = 'rgba(255,130,130,0.32)';
    ctx.beginPath(); ctx.ellipse(-0.62 * r, 0.22 * r, 0.17 * r, 0.12 * r, 0, 0, 6.3); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0.62 * r, 0.22 * r, 0.17 * r, 0.12 * r, 0, 0, 6.3); ctx.fill();

    // snout
    ctx.beginPath(); ctx.ellipse(0, 0.18 * r, 0.4 * r, 0.29 * r, 0, 0, 6.3);
    ctx.fillStyle = '#a9de74'; ctx.fill();
    ctx.strokeStyle = '#5fa336'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = '#4f8f2c';
    ctx.beginPath(); ctx.ellipse(-0.15 * r, 0.18 * r, 0.07 * r, 0.1 * r, 0, 0, 6.3); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0.15 * r, 0.18 * r, 0.07 * r, 0.1 * r, 0, 0, 6.3); ctx.fill();

    // eyes
    var ey = -0.24 * r;
    var blink = mood === 'idle' && ((tNow * 0.68 + seed * 0.41) % 1) < 0.065;
    if (mood === 'daze') {
      // 翻白眼：眼白放大，瞳孔缩成小点翻到上缘打转
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(-0.34 * r, ey, 0.255 * r, 0, 6.3); ctx.fill();
      ctx.beginPath(); ctx.arc(0.34 * r, ey, 0.255 * r, 0, 6.3); ctx.fill();
      ctx.strokeStyle = 'rgba(60,105,40,0.65)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(-0.34 * r, ey, 0.255 * r, 0, 6.3); ctx.stroke();
      ctx.beginPath(); ctx.arc(0.34 * r, ey, 0.255 * r, 0, 6.3); ctx.stroke();
      ctx.fillStyle = '#20301a';
      var rl = Math.sin(tNow * 9 + seed) * 0.07 * r;
      ctx.beginPath(); ctx.arc(-0.34 * r + rl, ey - 0.175 * r, 0.055 * r, 0, 6.3); ctx.fill();
      ctx.beginPath(); ctx.arc(0.34 * r - rl, ey - 0.175 * r, 0.055 * r, 0, 6.3); ctx.fill();
      ctx.strokeStyle = 'rgba(60,105,40,0.35)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(-0.34 * r, ey, 0.19 * r, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
      ctx.beginPath(); ctx.arc(0.34 * r, ey, 0.19 * r, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    } else if (blink) {
      // 悠闲时偶尔眨眼
      ctx.strokeStyle = '#2f5a1b'; ctx.lineWidth = Math.max(1.6, r * 0.085); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(-0.34 * r, ey + 0.02 * r, 0.2 * r, 0.12 * Math.PI, 0.88 * Math.PI); ctx.stroke();
      ctx.beginPath(); ctx.arc(0.34 * r, ey + 0.02 * r, 0.2 * r, 0.12 * Math.PI, 0.88 * Math.PI); ctx.stroke();
    } else {
      var shock = mood === 'shock';
      var er = shock ? 0.27 * r : 0.23 * r;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(-0.34 * r, ey, er, 0, 6.3); ctx.fill();
      ctx.beginPath(); ctx.arc(0.34 * r, ey, er, 0, 6.3); ctx.fill();
      ctx.strokeStyle = 'rgba(70,120,45,0.55)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(-0.34 * r, ey, er, 0, 6.3); ctx.stroke();
      ctx.beginPath(); ctx.arc(0.34 * r, ey, er, 0, 6.3); ctx.stroke();

      ctx.fillStyle = '#20301a';
      if (ratio < 0.5 || mood === 'hurt') {
        ctx.beginPath(); ctx.arc(-0.30 * r, ey + 0.03 * r, 0.1 * r, 0, 6.3); ctx.fill();
        ctx.beginPath(); ctx.arc(0.38 * r, ey + 0.03 * r, 0.1 * r, 0, 6.3); ctx.fill();
        ctx.strokeStyle = '#2f5a1b'; ctx.lineWidth = Math.max(2, r * 0.12); ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(-0.6 * r, ey - 0.34 * r); ctx.lineTo(-0.2 * r, ey - 0.12 * r); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0.6 * r, ey - 0.34 * r); ctx.lineTo(0.2 * r, ey - 0.12 * r); ctx.stroke();
      } else if (shock) {
        // 受惊：瞳孔缩小、眉毛抬高
        ctx.beginPath(); ctx.arc(-0.33 * r, ey, 0.075 * r, 0, 6.3); ctx.fill();
        ctx.beginPath(); ctx.arc(0.35 * r, ey, 0.075 * r, 0, 6.3); ctx.fill();
        ctx.strokeStyle = '#2f5a1b'; ctx.lineWidth = Math.max(1.6, r * 0.08); ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(-0.56 * r, ey - 0.4 * r); ctx.lineTo(-0.2 * r, ey - 0.46 * r); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0.56 * r, ey - 0.4 * r); ctx.lineTo(0.2 * r, ey - 0.46 * r); ctx.stroke();
      } else {
        // 悠闲 / 静态：眼珠会慢慢左右瞟
        var gx = mood === 'idle' ? Math.sin(tNow * 0.9 + seed) * 0.075 * r : 0;
        var gy = mood === 'idle' ? Math.cos(tNow * 0.7 + seed) * 0.03 * r : 0;
        ctx.beginPath(); ctx.arc(-0.3 * r + gx, ey + gy, 0.105 * r, 0, 6.3); ctx.fill();
        ctx.beginPath(); ctx.arc(0.38 * r + gx, ey + gy, 0.105 * r, 0, 6.3); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        ctx.beginPath(); ctx.arc(-0.27 * r + gx, ey - 0.04 * r + gy, 0.04 * r, 0, 6.3); ctx.fill();
        ctx.beginPath(); ctx.arc(0.41 * r + gx, ey - 0.04 * r + gy, 0.04 * r, 0, 6.3); ctx.fill();
      }
    }

    // mouth
    if (mood === 'daze' || mood === 'shock') {
      ctx.fillStyle = '#35591f';
      ctx.beginPath();
      if (mood === 'daze') ctx.ellipse(0.04 * r, 0.58 * r, 0.17 * r, 0.12 * r, 0.2, 0, 6.3);
      else ctx.ellipse(0, 0.58 * r, 0.1 * r, 0.13 * r, 0, 0, 6.3);
      ctx.fill();
    } else {
      ctx.strokeStyle = '#356b1e'; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
      ctx.beginPath();
      if (ratio < 0.5 || mood === 'hurt') ctx.arc(0, 0.6 * r, 0.2 * r, 1.2 * Math.PI, 1.8 * Math.PI);
      else ctx.arc(0, 0.5 * r, 0.2 * r, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    }

    // 创可贴（钢盔猪有头盔就不贴了）
    if (ratio < 0.62 && ptype !== 'helmet') {
      ctx.save();
      ctx.translate(-0.55 * r, -0.62 * r);
      ctx.rotate(0.5);
      ctx.fillStyle = '#f6dfb8';
      rrPath(-0.32 * r, -0.13 * r, 0.64 * r, 0.26 * r, 0.08 * r); ctx.fill();
      ctx.fillStyle = '#e6c48e';
      ctx.fillRect(-0.09 * r, -0.13 * r, 0.18 * r, 0.26 * r);
      ctx.restore();
    }

    // 晕眩时头顶转圈的小星星
    if (mood === 'daze') {
      for (var st = 0; st < 3; st++) {
        var sa = tNow * 4.4 + st * 2.094 + seed;
        var stx = Math.cos(sa) * r * 0.86;
        var sty = -r * 1.26 + Math.sin(sa) * r * 0.24;
        starPath(stx, sty, r * 0.21, r * 0.09, 5);
        ctx.fillStyle = '#ffe066'; ctx.fill();
        ctx.strokeStyle = 'rgba(180,120,10,0.75)'; ctx.lineWidth = 0.9; ctx.stroke();
      }
    }
    ctx.restore();
  }

  var BIRD_PAL = {
    red: { body: '#e8453c', edge: '#a8261f', belly: '#fbe3c2', tail: '#b32d26', tuft: '#e8453c', brow: '#5c1a14', beak: '#ffc93c', beakEdge: '#d99a1e', beakDark: '#c9861a' },
    yellow: { body: '#ffd23c', edge: '#d99b17', belly: '#fff3c4', tail: '#e0a51e', tuft: '#ffd23c', brow: '#6b4a0a', beak: '#ff9f1c', beakEdge: '#d67c0a', beakDark: '#b86605' },
    bomb: { body: '#3b3f46', edge: '#1d2024', belly: '#666d78', tail: '#24272c', tuft: '#ffb02e', brow: '#0b0c0e', beak: '#ffb02e', beakEdge: '#c97f12', beakDark: '#a3640c' },
  };

  // mood: 不传 = 静态（图鉴 / 商店头像）；idle 悠闲待机；drag 拉弓蓄力；hop 上弓 / 跳跃；fly 飞行；daze 撞晕翻白眼
  function drawBirdShape(x, y, r, angle, alpha, asleep, type, skin, mood) {
    var p = BIRD_PAL[type] || BIRD_PAL.red;
    mood = mood || '';
    var tNow = performance.now() / 1000;
    var seed = (x * 0.017 + y * 0.011) % 6.283;
    var blink = !asleep && mood !== 'daze' && mood !== 'fly' && ((tNow * 0.72 + seed * 0.37) % 1) < 0.065;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(r / 18, r / 18);
    if (mood === 'idle') {
      // 悠闲待机：轻轻呼吸，身子一鼓一鼓
      var br = Math.sin(tNow * 2.0 + seed) * 0.024;
      ctx.scale(1 + br, 1 - br);
    } else if (mood === 'daze') {
      // 撞晕：左右晃 + 翻白眼
      ctx.rotate(Math.sin(tNow * 19 + seed) * 0.075);
      var dq = Math.sin(tNow * 26 + seed) * 0.03;
      ctx.scale(1 + dq, 1 - dq);
    }

    // tail
    ctx.fillStyle = p.tail;
    tri(-14, -4, -27, -10, -22, 0);
    tri(-14, 0, -28, 2, -21, 7);
    tri(-13, 4, -24, 10, -17, 10);

    // 超级英雄的小披风（画在身体后面）
    if (skin === 'hero') {
      ctx.fillStyle = '#2f6fd6'; ctx.strokeStyle = '#1e4da3'; ctx.lineWidth = 1.4; ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-9, -13);
      ctx.quadraticCurveTo(-23, -10.5, -31, -1);
      ctx.quadraticCurveTo(-36, 6.5, -34.5, 15);
      ctx.quadraticCurveTo(-28.5, 9.5, -24, 12.5);
      ctx.quadraticCurveTo(-21, 9.5, -16.5, 14.5);
      ctx.quadraticCurveTo(-15.5, 8, -10.5, 4);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.lineWidth = 1.3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-14, -7.5); ctx.quadraticCurveTo(-23.5, -2, -27.5, 8.5); ctx.stroke();
      ctx.strokeStyle = 'rgba(10,30,80,0.3)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(-13, -1.5); ctx.quadraticCurveTo(-20.5, 4.5, -21.5, 12.5); ctx.stroke();
    }

    // body
    ctx.fillStyle = p.body;
    ctx.beginPath(); ctx.arc(0, 0, 18, 0, 6.3); ctx.fill();
    ctx.strokeStyle = p.edge; ctx.lineWidth = 1.6; ctx.stroke();

    // belly
    ctx.save();
    ctx.beginPath(); ctx.arc(0, 0, 18, 0, 6.3); ctx.clip();
    ctx.fillStyle = p.belly;
    ctx.beginPath(); ctx.ellipse(3, 12, 12, 9, 0, 0, 6.3); ctx.fill();
    if (type === 'bomb') {
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.beginPath(); ctx.ellipse(-6, -8, 6, 4, -0.5, 0, 6.3); ctx.fill();
    }
    ctx.restore();

    if (type !== 'bomb' && skin !== 'bolt') {
      ctx.fillStyle = p.tuft;
      if (type === 'yellow') {
        // 尖头羽
        tri(-5, -16, -11, -29, -1, -18);
        tri(3, -17, 7, -30, 10, -16);
      } else {
        tri(-5, -16, -9, -26, -1, -18);
        tri(3, -17, 6, -28, 9, -16);
      }
    }

    // ---------- 皮肤配饰 ----------
    if (skin === 'pirate') {
      // 头巾包住头顶 + 白点 + 脑后的结
      ctx.save();
      ctx.beginPath(); ctx.arc(0, 0, 18, 0, 6.3); ctx.clip();
      ctx.fillStyle = '#22364f';
      ctx.beginPath();
      ctx.moveTo(-20, -3.2);
      ctx.quadraticCurveTo(0, -17.6, 20, -12);
      ctx.lineTo(20, -30); ctx.lineTo(-20, -30);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      var pdot = [[-12.6, -12.4], [-6.4, -15.8], [0.6, -17], [7.8, -16.2], [13.8, -13.6], [-10.2, -7.4]];
      for (var pi2 = 0; pi2 < pdot.length; pi2++) { ctx.beginPath(); ctx.arc(pdot[pi2][0], pdot[pi2][1], 1.45, 0, 6.3); ctx.fill(); }
      ctx.strokeStyle = '#152437'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-19.5, -3.2); ctx.quadraticCurveTo(0, -17.6, 20, -12); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.15)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(-12, -12.2); ctx.quadraticCurveTo(0, -21.4, 12, -15.4); ctx.stroke();
      ctx.restore();
      // 脑后的结与飘带
      ctx.fillStyle = '#22364f'; ctx.strokeStyle = '#152437'; ctx.lineWidth = 1; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(-14, -8.6); ctx.lineTo(-27.5, -12.6); ctx.lineTo(-23, -4.6); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-14, -6.4); ctx.lineTo(-26.5, -1.6); ctx.lineTo(-18.5, 1.6); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#2c4563';
      ctx.beginPath(); ctx.arc(-14.4, -7.8, 3.7, 0, 6.3); ctx.fill(); ctx.stroke();
    } else if (skin === 'chef') {
      // 厨师高帽：帽筒 + 蓬起的帽顶 + 红色帽带
      ctx.save();
      ctx.translate(0, -14.5); ctx.rotate(-0.08);
      ctx.fillStyle = '#fffdf6'; ctx.strokeStyle = '#d3c8b3'; ctx.lineWidth = 1.4; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(-9.2, 0.4); ctx.lineTo(-10.6, -9); ctx.lineTo(10.6, -9); ctx.lineTo(9.2, 0.4); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(-9.4, -14, 6.8, 0, 6.3); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(9.4, -13.6, 6.6, 0, 6.3); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, -19.4, 9.4, 0, 6.3); ctx.fill(); ctx.stroke();
      // 盖掉内部接缝，只留下外轮廓
      ctx.fillStyle = '#fffdf6';
      ctx.beginPath(); ctx.arc(0, -14, 8.6, 0, 6.3); ctx.fill();
      ctx.fillRect(-10.4, -15.5, 20.8, 6.5);
      ctx.strokeStyle = '#e2d8c4'; ctx.lineWidth = 1.2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-9.8, -9.2); ctx.quadraticCurveTo(0, -11.6, 9.8, -9.2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-4, -9.6); ctx.lineTo(-3.7, -2.2); ctx.moveTo(3.6, -9.8); ctx.lineTo(3.6, -2.2); ctx.stroke();
      // 红色帽带
      ctx.fillStyle = '#e2534a';
      ctx.beginPath(); ctx.moveTo(-9.4, 0.2); ctx.lineTo(-9.7, -3); ctx.lineTo(9.7, -3); ctx.lineTo(9.4, 0.2); ctx.closePath(); ctx.fill();
      ctx.restore();
    } else if (skin === 'bolt') {
      // 闪电羽冠：头顶两道小闪电（替换掉原本的尖头羽）
      ctx.fillStyle = '#ff9a1f'; ctx.strokeStyle = '#c56a08'; ctx.lineWidth = 1.3; ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-9.5, -14.2); ctx.lineTo(-14.5, -26); ctx.lineTo(-8.5, -25.2); ctx.lineTo(-12.5, -37);
      ctx.lineTo(0.5, -23); ctx.lineTo(-5.5, -23.4); ctx.lineTo(-1.5, -14.2);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(5, -15.2); ctx.lineTo(8, -24.5); ctx.lineTo(12, -23.4); ctx.lineTo(15.5, -33);
      ctx.lineTo(19, -20.5); ctx.lineTo(14.5, -21.8); ctx.lineTo(12, -14.2);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,246,180,0.95)'; ctx.lineWidth = 1.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(-10.6, -18); ctx.lineTo(-11.6, -24); ctx.lineTo(-7, -23.8); ctx.lineTo(-8.6, -31); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(7.4, -18.6); ctx.lineTo(8.8, -23.4); ctx.lineTo(13, -22.6); ctx.lineTo(14.6, -28.6); ctx.stroke();
    } else if (skin === 'scarf') {
      // 飘在脑后的围巾尾
      ctx.fillStyle = '#e2453c'; ctx.strokeStyle = '#a82b24'; ctx.lineWidth = 1.2; ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-13, 5.6);
      ctx.quadraticCurveTo(-24, 2.6, -33, 8.6);
      ctx.quadraticCurveTo(-34.5, 12.2, -30, 13.8);
      ctx.quadraticCurveTo(-23, 8.2, -14.6, 12.2);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      // 围在身上的部分
      ctx.save();
      ctx.beginPath(); ctx.arc(0, 0, 18, 0, 6.3); ctx.clip();
      ctx.fillStyle = '#e2453c';
      ctx.beginPath();
      ctx.moveTo(-19, 1.2);
      ctx.quadraticCurveTo(-1, 12.4, 19, 0.2);
      ctx.lineTo(19, 8.4);
      ctx.quadraticCurveTo(-1, 21, -19, 11.2);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#a82b24'; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(-19, 1.2); ctx.quadraticCurveTo(-1, 12.4, 19, 0.2); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,220,205,0.55)'; ctx.lineWidth = 1.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-17, 6.8); ctx.quadraticCurveTo(-1, 16, 18, 4.8); ctx.stroke();
      ctx.restore();
      // 侧边的结
      ctx.fillStyle = '#d63a32'; ctx.strokeStyle = '#a82b24'; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.ellipse(-14.2, 8, 4.2, 3.6, 0.3, 0, 6.3); ctx.fill(); ctx.stroke();
    } else if (skin === 'crown') {
      // 小皇冠
      ctx.save();
      ctx.translate(-0.5, -15.5); ctx.rotate(-0.12);
      ctx.fillStyle = '#ffd23f'; ctx.strokeStyle = '#c98a12'; ctx.lineWidth = 1.3; ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-10.5, -3.5); ctx.lineTo(-12.5, -13.5); ctx.lineTo(-5.2, -8.2); ctx.lineTo(0, -17.5);
      ctx.lineTo(5.2, -8.2); ctx.lineTo(12.5, -13.5); ctx.lineTo(10.5, -3.5);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffdd5c';
      rrPath(-10.8, -6.2, 21.6, 6.4, 2.4); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff3b0';
      ctx.beginPath(); ctx.arc(-12.5, -13.8, 2.1, 0, 6.3); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, -17.8, 2.3, 0, 6.3); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(12.5, -13.8, 2.1, 0, 6.3); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#e2453c';
      ctx.beginPath(); ctx.arc(0, -3, 2, 0, 6.3); ctx.fill();
      ctx.fillStyle = '#3fa9f5';
      ctx.beginPath(); ctx.arc(-6.4, -3, 1.6, 0, 6.3); ctx.fill();
      ctx.beginPath(); ctx.arc(6.4, -3, 1.6, 0, 6.3); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1.3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-8.4, -5.2); ctx.lineTo(-5, -5.2); ctx.stroke();
      ctx.restore();
    } else if (skin === 'bolts') {
      // 科学怪人螺栓：脑袋两侧各铆一根
      ctx.fillStyle = '#c3cad2'; ctx.strokeStyle = '#76808a'; ctx.lineWidth = 1.3; ctx.lineJoin = 'round';
      rrPath(-30.5, -8.4, 14.5, 7, 2.4); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#dde3ea';
      rrPath(-21, -11, 5.8, 12.2, 2.4); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#c3cad2';
      ctx.save(); ctx.translate(15.2, -11); ctx.rotate(-0.34);
      rrPath(0, -3.5, 13.5, 7, 2.4); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#dde3ea';
      rrPath(-4.4, -6.1, 5.6, 12.2, 2.4); ctx.fill(); ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-27.6, -5.8); ctx.lineTo(-23, -5.8); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-19.4, -8.6); ctx.lineTo(-19.4, -1.6); ctx.stroke();
    } else if (skin === 'hardhat') {
      // 工程安全帽
      ctx.save();
      ctx.translate(-3.5, -14.5); ctx.rotate(-0.13);
      ctx.fillStyle = '#f0b41c'; ctx.strokeStyle = '#b88112'; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.ellipse(0, -0.6, 18.4, 4.6, 0, 0, 6.3); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffcb2e';
      ctx.beginPath();
      ctx.moveTo(-12, -1.6);
      ctx.bezierCurveTo(-14, -13, -8, -18.6, 0, -18.6);
      ctx.bezierCurveTo(8, -18.6, 14, -13, 12, -1.6);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffe07a';
      rrPath(-2.6, -20.4, 5.2, 18.8, 2.6); ctx.fill();
      ctx.strokeStyle = 'rgba(184,129,18,0.6)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(-2.6, -18.4); ctx.lineTo(-2.6, -1.8); ctx.moveTo(2.6, -18.4); ctx.lineTo(2.6, -1.8); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.38)';
      ctx.beginPath(); ctx.ellipse(-7.4, -11.6, 2.1, 4.4, 0.35, 0, 6.3); ctx.fill();
      ctx.restore();
    } else if (skin === 'monocle') {
      // 红领结
      ctx.fillStyle = '#d83a31'; ctx.strokeStyle = '#8f1e17'; ctx.lineWidth = 1.2; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(2.4, 9.4); ctx.lineTo(9, 12.6); ctx.lineTo(2.4, 16.2); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(16, 9.8); ctx.lineTo(9.2, 12.8); ctx.lineTo(16, 16.4); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#b82a22';
      rrPath(7.2, 10.8, 4, 4.2, 1.4); ctx.fill(); ctx.stroke();
    }

    // 炸弹鸟的引线 + 火花（画在配饰之上，戴帽子也能露出来）
    if (type === 'bomb') {
      ctx.strokeStyle = '#9aa0a8'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(1, -17); ctx.quadraticCurveTo(3, -26, 9, -27); ctx.stroke();
      ctx.fillStyle = '#ff7a45';
      ctx.beginPath(); ctx.arc(10, -27, 3.4, 0, 6.3); ctx.fill();
      ctx.fillStyle = '#ffe27a';
      ctx.beginPath(); ctx.arc(10, -27, 1.8, 0, 6.3); ctx.fill();
    }

    // 面罩 / 眼罩的底衬（先铺底，再画眼睛）
    if (skin === 'hero') {
      ctx.fillStyle = '#2f6fd6'; ctx.strokeStyle = '#1e4da3'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.ellipse(4, -4.6, 7.4, 6.4, -0.08, 0, 6.3); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(12.6, -5.2, 6.8, 6.0, 0.06, 0, 6.3); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#2f6fd6';
      ctx.fillRect(8.2, -8, 3.8, 6);
      ctx.strokeStyle = 'rgba(255,255,255,0.32)'; ctx.lineWidth = 1.2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-1.4, -9.4); ctx.quadraticCurveTo(2, -11.2, 5.6, -10.4); ctx.stroke();
    } else if (skin === 'pirate') {
      // 眼罩绑带 + 眼罩（盖住左边那只眼）
      ctx.strokeStyle = '#1b1f26'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-18, -7.6); ctx.lineTo(1.6, -10.2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(10.4, -1.6); ctx.lineTo(18, 0.2); ctx.stroke();
      ctx.fillStyle = '#1b1f26';
      ctx.beginPath(); ctx.ellipse(4, -5, 6.9, 6.3, -0.1, 0, 6.3); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.24)'; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.arc(4, -5, 4.4, Math.PI * 1.05, Math.PI * 1.55); ctx.stroke();
    }

    // 眼睛
    if (asleep) {
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
      if (skin === 'pirate') {
        // 独眼海盗只露右边那只眼
        ctx.beginPath(); ctx.arc(12.2, -5, 3.6, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
      } else {
        ctx.beginPath(); ctx.arc(4, -5, 4, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
        ctx.beginPath(); ctx.arc(12, -5, 3.6, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
      }
    } else if (mood === 'daze') {
      // 撞晕后的白眼：眼白放大，瞳孔缩成小点翻到上缘打转
      var wob = Math.sin(tNow * 10 + seed) * 0.7;
      if (skin === 'pirate') {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(12.5, -5.6, 5.0, 0, 6.3); ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 1.1;
        ctx.beginPath(); ctx.arc(12.5, -5.6, 5.0, 0, 6.3); ctx.stroke();
        ctx.fillStyle = '#222222';
        ctx.beginPath(); ctx.arc(13.1 + wob, -8.6, 1.15, 0, 6.3); ctx.fill();
      } else {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(4, -5, 5.2, 0, 6.3); ctx.fill();
        ctx.beginPath(); ctx.arc(12.5, -5.6, 4.8, 0, 6.3); ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 1.1;
        ctx.beginPath(); ctx.arc(4, -5, 5.2, 0, 6.3); ctx.stroke();
        ctx.beginPath(); ctx.arc(12.5, -5.6, 4.8, 0, 6.3); ctx.stroke();
        ctx.fillStyle = '#222222';
        ctx.beginPath(); ctx.arc(4.2 + wob, -8.2, 1.2, 0, 6.3); ctx.fill();
        ctx.beginPath(); ctx.arc(12.8 - wob, -8.6, 1.15, 0, 6.3); ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.22)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(4, -5, 4.1, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
        ctx.beginPath(); ctx.arc(12.5, -5.6, 3.7, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
      }
    } else if (skin === 'pirate') {
      if (blink) {
        ctx.strokeStyle = p.brow; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(12.5, -4.8, 3.8, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
      } else {
        // 只画右眼 + 眉毛
        var ppx = mood === 'idle' ? Math.sin(tNow * 0.85 + seed) * 0.9 : 0.6;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(12.5, -5.6, 4.4, 0, 6.3); ctx.fill();
        ctx.fillStyle = '#222222';
        ctx.beginPath(); ctx.arc(13.8 + ppx, -5.6 + (mood === 'idle' ? Math.cos(tNow * 0.6 + seed) * 0.3 : 0), 2.0, 0, 6.3); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(14.4 + ppx, -6.4, 0.7, 0, 6.3); ctx.fill();
        ctx.strokeStyle = p.brow; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
        if (mood === 'fly' || mood === 'hop' || mood === 'drag') {
          ctx.beginPath(); ctx.moveTo(-0.5, -13.4); ctx.lineTo(6.2, -9.6); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(17.2, -13.4); ctx.lineTo(10, -8.4); ctx.stroke();
        } else {
          ctx.beginPath(); ctx.moveTo(-0.5, -12.6); ctx.lineTo(6.2, -10.6); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(17.2, -12.6); ctx.lineTo(10, -10); ctx.stroke();
        }
      }
    } else if (blink) {
      // 悠闲眨眼：两道弯弯的闭眼线
      ctx.strokeStyle = p.brow; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(4, -4.6, 3.6, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
      ctx.beginPath(); ctx.arc(12.5, -5.2, 3.3, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    } else {
      // 拉弓蓄力、上弓、飞行时眼神更专注；悠闲时眼珠会左右瞟
      var fierce = (mood === 'fly' || mood === 'hop');
      var er0 = 4.8, er1 = 4.4, pr0 = 2.1, pr1 = 2.0;
      var lookX = 1.6, lookY = 0;
      if (mood === 'idle') {
        lookX = 1.6 + Math.sin(tNow * 0.85 + seed) * 1.1;
        lookY = Math.cos(tNow * 0.6 + seed) * 0.35;
      } else if (mood === 'fly') {
        lookX = 2.0; lookY = -0.3; er0 = 4.4; er1 = 4.0; pr0 = 1.75; pr1 = 1.65;
      } else if (mood === 'drag') {
        lookX = 1.9; lookY = 0.1; er0 = 4.5; er1 = 4.1; pr0 = 1.85; pr1 = 1.8;
      } else if (mood === 'hop') {
        lookX = 1.8; lookY = -0.2;
      }
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(4, -5, er0, 0, 6.3); ctx.fill();
      ctx.beginPath(); ctx.arc(12.5, -5.6, er1, 0, 6.3); ctx.fill();
      ctx.fillStyle = '#222222';
      ctx.beginPath(); ctx.arc(4 + lookX, -5 + lookY, pr0, 0, 6.3); ctx.fill();
      ctx.beginPath(); ctx.arc(12.5 + lookX, -5.6 + lookY, pr1, 0, 6.3); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(4 + lookX + 0.8, -5 + lookY - 0.9, 0.8, 0, 6.3); ctx.fill();
      ctx.beginPath(); ctx.arc(12.5 + lookX + 0.6, -5.6 + lookY - 0.8, 0.7, 0, 6.3); ctx.fill();
      ctx.strokeStyle = p.brow; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
      if (fierce) {
        // 飞行 / 冲刺：眉毛压低、眼神发狠
        ctx.beginPath(); ctx.moveTo(-1.2, -13.2); ctx.lineTo(7.8, -8.2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(17.6, -13.4); ctx.lineTo(10.2, -8.4); ctx.stroke();
      } else if (mood === 'drag') {
        ctx.beginPath(); ctx.moveTo(-0.8, -12.8); ctx.lineTo(7.4, -8.8); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(17.4, -12.8); ctx.lineTo(10, -8.8); ctx.stroke();
      } else if (mood === 'idle') {
        // 悠闲时眉毛放松
        ctx.beginPath(); ctx.moveTo(-0.6, -12.9); ctx.lineTo(7.4, -10.2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(17.3, -12.9); ctx.lineTo(10.2, -10.4); ctx.stroke();
      } else {
        ctx.beginPath(); ctx.moveTo(-0.5, -12.5); ctx.lineTo(7.4, -8.6); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(17.2, -12.6); ctx.lineTo(10, -9.2); ctx.stroke();
      }
      if (skin === 'monocle') {
        // 金丝单片镜 + 链子
        ctx.fillStyle = 'rgba(190,232,255,0.24)';
        ctx.beginPath(); ctx.arc(12.6, -5.6, 5.6, 0, 6.3); ctx.fill();
        ctx.strokeStyle = '#d9a02a'; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.arc(12.6, -5.6, 6.6, 0, 6.3); ctx.stroke();
        ctx.strokeStyle = '#ffe08a'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(12.6, -5.6, 6.6, Math.PI * 1.08, Math.PI * 1.5); ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        ctx.beginPath(); ctx.ellipse(9.8, -9, 1.9, 1.0, -0.6, 0, 6.3); ctx.fill();
        ctx.strokeStyle = '#d9a02a'; ctx.lineWidth = 1.4; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(16.8, 0.8); ctx.quadraticCurveTo(17.4, 8.2, 8.8, 11.8); ctx.stroke();
      }
    }

    // beak
    if (mood === 'fly' || mood === 'daze') {
      // 飞行时张嘴呐喊；撞晕时嘴也合不拢
      ctx.fillStyle = '#7a2a1c';
      ctx.beginPath(); ctx.moveTo(13, 1); ctx.lineTo(27, 3.2); ctx.lineTo(15, 12); ctx.closePath(); ctx.fill();
      ctx.fillStyle = p.beak; ctx.strokeStyle = p.beakEdge; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(12.6, -1.4); ctx.lineTo(29, 1.6); ctx.lineTo(13.6, 3); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(13.4, 5.4); ctx.lineTo(24, 9.6); ctx.lineTo(13.2, 10.6); ctx.closePath(); ctx.fill(); ctx.stroke();
    } else {
      ctx.fillStyle = p.beak; ctx.strokeStyle = p.beakEdge; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(13, -1); ctx.lineTo(29, 2.4); ctx.lineTo(13.6, 6); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = p.beakDark; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(14, 4.4); ctx.lineTo(27, 3.6); ctx.stroke();
    }

    ctx.restore();
  }

  function drawTrail() {
    if (!trail.length) return;
    for (var i = 0; i < trail.length; i++) {
      var t = trail[i];
      var a = Math.max(0, 1 - t.life / 30);
      ctx.fillStyle = 'rgba(255,255,255,' + (a * 0.65).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(t.x, t.y, 2.2 + t.life * 0.05, 0, 6.3); ctx.fill();
    }
  }

  // 黄鸟飞行中、冲刺还没用掉时，在速度方向画一条淡淡的虚线箭头，提示冲刺会往哪飞
  function drawDashHint() {
    if (!bird || !bird.game || phase !== PH.FLY || ableUsed) return;
    if (bird.game.ability !== 'dash') return;
    var v = bird.velocity;
    var sp = Math.hypot(v.x, v.y);
    if (sp < 3 || flyTicks < 5) return;
    var ux = v.x / sp, uy = v.y / sp;
    var r = (CFG.BIRDS.yellow && CFG.BIRDS.yellow.r) || CFG.BIRD.r;
    var x0 = bird.position.x + ux * (r + 7), y0 = bird.position.y + uy * (r + 7);
    var len = 18 + Math.min(14, sp * 1.1);
    var x1 = x0 + ux * len, y1 = y0 + uy * len;
    var a = Math.atan2(uy, ux);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,240,170,0.42)';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 6]);
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,240,170,0.5)';
    ctx.beginPath();
    ctx.moveTo(x1 + Math.cos(a) * 7, y1 + Math.sin(a) * 7);
    ctx.lineTo(x1 + Math.cos(a + 2.45) * 5.5, y1 + Math.sin(a + 2.45) * 5.5);
    ctx.lineTo(x1 + Math.cos(a - 2.45) * 5.5, y1 + Math.sin(a - 2.45) * 5.5);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function drawParticles() {
    if (!particles.length) return;
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      var a = Math.max(0, 1 - p.life / p.max);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      if (p.shape === 0) ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
      else { ctx.beginPath(); ctx.arc(0, 0, p.size / 2, 0, 6.3); ctx.fill(); }
      ctx.restore();
    }
  }

  function drawPopups() {
    if (!popups.length) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = '700 20px "PingFang SC", "Microsoft YaHei", sans-serif';
    for (var i = 0; i < popups.length; i++) {
      var q = popups[i];
      var a = q.life < 10 ? q.life / 10 : Math.max(0, 1 - (q.life - 10) / (q.max - 10));
      ctx.globalAlpha = a;
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(40,30,20,0.55)';
      ctx.strokeText(q.text, q.x, q.y);
      ctx.fillStyle = q.color;
      ctx.fillText(q.text, q.x, q.y);
    }
    ctx.restore();
  }

  function drawShocks() {
    if (!shocks.length) return;
    for (var i = 0; i < shocks.length; i++) {
      var s = shocks[i];
      var a = Math.max(0, 1 - s.life / 24);
      ctx.strokeStyle = 'rgba(255,214,120,' + (a * 0.85).toFixed(3) + ')';
      ctx.lineWidth = 3 + 5 * a;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.3); ctx.stroke();
      ctx.fillStyle = 'rgba(255,190,90,' + (a * 0.26).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.3); ctx.fill();
      ctx.fillStyle = 'rgba(255,250,220,' + (a * 0.45).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r * 0.5 * (1 - a * 0.4), 0, 6.3); ctx.fill();
    }
  }

  // ---------- 主界面待机背景（独立场景，不复用任何关卡的建筑） ----------
  var menuT = 0;
  var menuClouds = [
    { x: 70, y: 84, s: 0.95, v: 0.11, a: 0.88 },
    { x: 350, y: 138, s: 0.6, v: 0.055, a: 0.72 },
    { x: 580, y: 62, s: 1.18, v: 0.14, a: 0.92 },
    { x: 880, y: 208, s: 0.5, v: 0.04, a: 0.62 },
    { x: -130, y: 176, s: 0.8, v: 0.08, a: 0.8 }
  ];
  var menuPollen = (function () {
    var arr = [], s = 4321;
    function rr() { s = (s * 16807) % 2147483647; return s / 2147483647; }
    for (var i = 0; i < 22; i++) {
      arr.push({
        x: rr() * W, y: rr() * H, r: 1.3 + rr() * 2.1, vy: 0.12 + rr() * 0.3, vx: 0.18 + rr() * 0.32,
        ph: rr() * 6.28, f: 0.6 + rr() * 0.9, a: 0.26 + rr() * 0.5, leaf: i % 5 === 0,
        rot: rr() * 6.28, vr: (rr() - 0.5) * 0.05
      });
    }
    return arr;
  })();
  var menuBirds = [
    { x: 250, y: 132, v: 0.3, ph: 0 },
    { x: 286, y: 148, v: 0.3, ph: 0.7 },
    { x: 222, y: 152, v: 0.3, ph: 1.3 }
  ];
  var menuTrees = [
    { x: 232, y: 443, s: 0.9, ph: 0.4 },
    { x: 280, y: 447, s: 0.7, ph: 1.8 },
    { x: 600, y: 429, s: 1.0, ph: 1.1 },
    { x: 648, y: 436, s: 0.78, ph: 2.6 },
    { x: 698, y: 442, s: 0.9, ph: 0.9 }
  ];
  var menuFlowers = (function () {
    var arr = [], s = 9871;
    function rr() { s = (s * 16807) % 2147483647; return s / 2147483647; }
    var cols = ['#fff9e6', '#ffe27a', '#ffb9c6', '#ffffff'];
    for (var i = 0; i < 18; i++) {
      var side = i % 2 === 0;
      arr.push({ x: side ? 16 + rr() * 360 : 540 + rr() * 400, y: 490 + rr() * 40, r: 2.2 + rr() * 1.8, c: cols[i % cols.length], ph: rr() * 6.28 });
    }
    return arr;
  })();

  function drawMenuCloud(x, y, s, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(x + 40 * s, y + 8 * s, 74 * s, 25 * s, 0, 0, 6.3);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y + 4 * s, 28 * s, 0, 6.3);
    ctx.arc(x + 36 * s, y - 14 * s, 36 * s, 0, 6.3);
    ctx.arc(x + 80 * s, y - 2 * s, 30 * s, 0, 6.3);
    ctx.fill();
    ctx.fillStyle = 'rgba(168,212,236,0.34)';
    ctx.beginPath();
    ctx.ellipse(x + 42 * s, y + 17 * s, 62 * s, 12 * s, 0, 0, 6.3);
    ctx.fill();
    ctx.restore();
  }

  function drawMenuTree(x, y, s, sway) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.fillStyle = '#8a5a35';
    rrPath(-4, -26, 8, 30, 3); ctx.fill();
    ctx.fillStyle = '#4f9f4a';
    ctx.beginPath(); ctx.arc(-13 + sway, -36, 18, 0, 6.3); ctx.arc(13 + sway, -36, 18, 0, 6.3); ctx.fill();
    ctx.fillStyle = '#63b658';
    ctx.beginPath(); ctx.arc(sway, -50, 22, 0, 6.3); ctx.fill();
    ctx.fillStyle = 'rgba(180,235,150,0.55)';
    ctx.beginPath(); ctx.arc(-7 + sway, -56, 9, 0, 6.3); ctx.fill();
    ctx.restore();
  }

  function drawMenuSling(bx, by, s) {
    ctx.save();
    ctx.translate(bx, by);
    ctx.scale(s, s);
    // 树干
    ctx.fillStyle = '#6d451f';
    rrPath(-13, -80, 26, 84, 10); ctx.fill();
    ctx.fillStyle = '#8b5a2b';
    rrPath(-10, -78, 20, 78, 8); ctx.fill();
    ctx.fillStyle = 'rgba(255,214,160,0.28)';
    rrPath(-6, -74, 6, 60, 3); ctx.fill();
    // 叉臂
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#6d451f'; ctx.lineWidth = 18;
    ctx.beginPath(); ctx.moveTo(0, -70); ctx.lineTo(-22, -106); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(2, -68); ctx.lineTo(24, -104); ctx.stroke();
    ctx.strokeStyle = '#8b5a2b'; ctx.lineWidth = 12;
    ctx.beginPath(); ctx.moveTo(0, -70); ctx.lineTo(-22, -106); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(2, -68); ctx.lineTo(24, -104); ctx.stroke();
    // 皮筋垂在叉口
    ctx.strokeStyle = '#3f2715'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(-22, -106); ctx.quadraticCurveTo(-4, -84, 10, -96); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(24, -104); ctx.quadraticCurveTo(18, -88, 10, -96); ctx.stroke();
    ctx.strokeStyle = '#7a4a25'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(-22, -106); ctx.quadraticCurveTo(-4, -84, 10, -96); ctx.stroke();
    ctx.restore();
  }

  // 主界面静态底图（天空 / 远山 / 近山 / 草坡 / 弹弓 / 暗角），只在 dpr 变化时重建一次
  function drawMenuBackStatic() {
    if (!menuGrad) {
      menuGrad = ctx.createLinearGradient(0, 0, 0, H);
      menuGrad.addColorStop(0, '#3d90d6');
      menuGrad.addColorStop(0.34, '#78c5ee');
      menuGrad.addColorStop(0.62, '#c9edf4');
      menuGrad.addColorStop(0.82, '#fff0cf');
      menuGrad.addColorStop(1, '#ffe3b6');
    }
    ctx.fillStyle = menuGrad;
    ctx.fillRect(0, 0, W, H);

    // 远山 + 雪顶
    ctx.fillStyle = '#a6cde8';
    ctx.beginPath();
    ctx.moveTo(-10, 396);
    ctx.lineTo(96, 300); ctx.lineTo(158, 336); ctx.lineTo(268, 250); ctx.lineTo(352, 322);
    ctx.lineTo(452, 272); ctx.lineTo(540, 334); ctx.lineTo(648, 262); ctx.lineTo(742, 332);
    ctx.lineTo(836, 284); ctx.lineTo(970, 358); ctx.lineTo(970, 440); ctx.lineTo(-10, 440);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    tri(268, 250, 244, 272, 258, 268); tri(268, 250, 292, 273, 276, 266);
    tri(648, 262, 626, 283, 640, 278); tri(648, 262, 670, 282, 656, 276);
    tri(96, 300, 76, 320, 90, 314); tri(96, 300, 116, 319, 102, 314);
    tri(452, 272, 434, 291, 446, 286); tri(452, 272, 470, 290, 458, 285);

    // 近山（青绿）
    ctx.fillStyle = '#8ecbaa';
    ctx.beginPath();
    ctx.moveTo(-10, 424);
    ctx.quadraticCurveTo(80, 332, 200, 390);
    ctx.quadraticCurveTo(300, 318, 430, 388);
    ctx.quadraticCurveTo(560, 342, 690, 394);
    ctx.quadraticCurveTo(820, 332, 970, 400);
    ctx.lineTo(970, 470); ctx.lineTo(-10, 470);
    ctx.closePath(); ctx.fill();

    // 中景山坡
    ctx.fillStyle = '#9ad877';
    ctx.beginPath();
    ctx.moveTo(-10, 476);
    ctx.quadraticCurveTo(140, 388, 330, 448);
    ctx.quadraticCurveTo(520, 390, 720, 448);
    ctx.quadraticCurveTo(860, 406, 970, 450);
    ctx.lineTo(970, 560); ctx.lineTo(-10, 560);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#84cb63';
    ctx.beginPath();
    ctx.moveTo(-10, 522);
    ctx.quadraticCurveTo(180, 444, 420, 502);
    ctx.quadraticCurveTo(640, 440, 970, 506);
    ctx.lineTo(970, 560); ctx.lineTo(-10, 560);
    ctx.closePath(); ctx.fill();

    // 前景小山坡（弹弓待机处）
    ctx.fillStyle = '#79c25c';
    ctx.beginPath();
    ctx.moveTo(-10, 560);
    ctx.lineTo(-10, 474);
    ctx.quadraticCurveTo(118, 430, 258, 502);
    ctx.quadraticCurveTo(332, 546, 424, 560);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(-10, 474); ctx.quadraticCurveTo(118, 430, 258, 502); ctx.stroke();

    // 待机的小弹弓
    drawMenuSling(106, 470, 0.86);

    // 底部柔和的暗角，让主界面文字更清晰
    if (!menuVig) {
      menuVig = ctx.createLinearGradient(0, 380, 0, H);
      menuVig.addColorStop(0, 'rgba(20,52,70,0)');
      menuVig.addColorStop(1, 'rgba(20,52,70,0.26)');
    }
    ctx.fillStyle = menuVig;
    ctx.fillRect(0, 380, W, H - 380);
  }

  // 草丛前景（要盖在小猪下半身前面，所以单独缓存一小块）
  function drawMenuBush() {
    ctx.translate(-BUSH_X, -BUSH_Y);
    ctx.fillStyle = '#4f9c40';
    ctx.beginPath();
    ctx.arc(832, 502, 26, 0, 6.3); ctx.arc(866, 496, 33, 0, 6.3); ctx.arc(900, 500, 28, 0, 6.3); ctx.arc(930, 506, 20, 0, 6.3); ctx.fill();
    ctx.fillStyle = '#63b450';
    ctx.beginPath();
    ctx.arc(842, 492, 15, 0, 6.3); ctx.arc(880, 484, 18, 0, 6.3); ctx.arc(914, 492, 14, 0, 6.3); ctx.fill();
  }

  function ensureMenuCaches() {
    if (menuBackCache) return;
    menuBackCache = makeSprite(W, H, drawMenuBackStatic);
    menuBushCache = makeSprite(BUSH_W, BUSH_H, drawMenuBush);
    // 太阳光晕
    sunGlowSprite = makeSprite(420, 420, function () {
      var gg = ctx.createRadialGradient(210, 210, 18, 210, 210, 190);
      gg.addColorStop(0, 'rgba(255,247,205,0.9)');
      gg.addColorStop(0.42, 'rgba(255,228,158,0.34)');
      gg.addColorStop(1, 'rgba(255,228,158,0)');
      ctx.fillStyle = gg;
      ctx.beginPath(); ctx.arc(210, 210, 190, 0, 6.3); ctx.fill();
    });
    // 太阳本体 + 12 道光束（整张旋转）
    sunSprite = makeSprite(360, 360, function () {
      ctx.save();
      ctx.translate(180, 180);
      ctx.fillStyle = 'rgba(255,248,208,0.2)';
      for (var i = 0; i < 12; i++) {
        var longRay = i % 2 === 0;
        tri(0, longRay ? -58 : -54, longRay ? 10 : 8, longRay ? -148 : -120, longRay ? -10 : -8, longRay ? -148 : -120);
        ctx.rotate(Math.PI / 6);
      }
      ctx.restore();
      ctx.fillStyle = '#fff4bd';
      ctx.beginPath(); ctx.arc(180, 180, 44, 0, 6.3); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.62)';
      ctx.beginPath(); ctx.arc(167, 168, 13, 0, 6.3); ctx.fill();
    });
    // 一棵小树（五棵共用一张）
    treeSprites = makeSprite(110, 110, function () {
      ctx.save();
      ctx.translate(55, 94);
      drawMenuTree(0, 0, 1, 0);
      ctx.restore();
    });
  }

  function drawMenuScene() {
    var t = menuT, i;
    ensureMenuCaches();
    ctx.drawImage(menuBackCache, 0, 0, W, H);

    // 太阳：呼吸光晕 + 缓慢旋转的光束
    var sunX = 792, sunY = 122 + Math.sin(t * 0.55) * 5;
    var pulse = 1 + Math.sin(t * 1.25) * 0.07;
    ctx.drawImage(sunGlowSprite, sunX - 210 * pulse, sunY - 210 * pulse, 420 * pulse, 420 * pulse);
    ctx.save();
    ctx.translate(sunX, sunY);
    ctx.rotate(t * 0.07);
    ctx.drawImage(sunSprite, -180, -180, 360, 360);
    ctx.restore();

    // 远处飞鸟剪影
    ctx.strokeStyle = 'rgba(56,96,132,0.5)';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    for (i = 0; i < menuBirds.length; i++) {
      var mb = menuBirds[i];
      var flap = Math.sin(t * 5.2 + mb.ph) * 3.2;
      var bx = mb.x, by = mb.y + Math.sin(t * 0.9 + mb.ph) * 2.5;
      ctx.beginPath();
      ctx.moveTo(bx - 9, by + flap);
      ctx.quadraticCurveTo(bx - 4, by - 3, bx, by);
      ctx.quadraticCurveTo(bx + 4, by - 3, bx + 9, by + flap);
      ctx.stroke();
    }

    // 云
    for (i = 0; i < menuClouds.length; i++) {
      var mc = menuClouds[i];
      drawMenuCloud(mc.x, mc.y, mc.s, mc.a);
    }

    // 山坡上的小树（整棵轻轻摇摆）
    for (i = 0; i < menuTrees.length; i++) {
      var tr = menuTrees[i];
      var trSway = Math.sin(t * 0.8 + tr.ph) * 1.6;
      ctx.drawImage(treeSprites, tr.x - 55 * tr.s + trSway, tr.y - 94 * tr.s, 110 * tr.s, 110 * tr.s);
    }

    // 小草与野花
    for (i = 0; i < menuFlowers.length; i++) {
      var fl = menuFlowers[i];
      var sway2 = Math.sin(t * 1.6 + fl.ph) * 1.4;
      ctx.strokeStyle = '#5da648'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(fl.x, fl.y + 9); ctx.quadraticCurveTo(fl.x + sway2 * 0.5, fl.y + 4, fl.x + sway2, fl.y); ctx.stroke();
      ctx.fillStyle = fl.c;
      ctx.beginPath(); ctx.arc(fl.x + sway2, fl.y - 2, fl.r, 0, 6.3); ctx.arc(fl.x + sway2 - 4, fl.y, fl.r * 0.8, 0, 6.3); ctx.arc(fl.x + sway2 + 4, fl.y, fl.r * 0.8, 0, 6.3); ctx.fill();
      ctx.fillStyle = '#ffcf4d';
      ctx.beginPath(); ctx.arc(fl.x + sway2, fl.y, fl.r * 0.6, 0, 6.3); ctx.fill();
    }

    // 打瞌睡的红鸟 + 飘起来的 Zzz
    drawBirdShape(112, 368 + Math.sin(t * 1.5) * 1.6, 16.5, -0.05, 1, true, 'red', lookFor('red'));
    for (i = 0; i < 3; i++) {
      var zp = (t * 0.3 + i * 0.32) % 1;
      ctx.save();
      ctx.globalAlpha = (1 - zp) * 0.6;
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 ' + (10 + zp * 10).toFixed(1) + 'px "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('z', 142 + zp * 26 + Math.sin(zp * 6.28) * 3, 345 - zp * 36);
      ctx.restore();
    }

    // 右侧草丛里探头的小猪（悠闲待机：呼吸、眨眼、抖耳朵）
    var pigBob = Math.sin(t * 1.15) * 2.2;
    drawPigAt(874, 450 + pigBob, 23, 1, 'pig', 'idle');
    ctx.drawImage(menuBushCache, BUSH_X, BUSH_Y, BUSH_W, BUSH_H);

    // 飘浮的光点与落叶
    for (i = 0; i < menuPollen.length; i++) {
      var p = menuPollen[i];
      ctx.save();
      ctx.globalAlpha = p.a * (0.72 + 0.28 * Math.sin(t * 2 + p.ph));
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot + t * p.vr * 8);
      if (p.leaf) {
        ctx.fillStyle = '#a8dd7a';
        ctx.beginPath(); ctx.ellipse(0, 0, p.r * 2.7, p.r * 1.15, 0, 0, 6.3); ctx.fill();
      } else {
        ctx.fillStyle = '#fff7d6';
        ctx.beginPath(); ctx.arc(0, 0, p.r, 0, 6.3); ctx.fill();
      }
      ctx.restore();
    }
  }

  function render() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // 不在关卡里时画独立的主界面待机背景（两层画面都会整屏覆盖，无需先 clearRect）
    if (!playing) { drawMenuScene(); return; }

    ensureLevelCaches();
    ctx.drawImage(bgCache, 0, 0, W, H);
    drawClouds();

    var sx = 0, sy = 0;
    if (shake > 0.1) {
      sx = (Math.random() - 0.5) * shake * 1.9;
      sy = (Math.random() - 0.5) * shake * 1.4;
    }
    ctx.save();
    ctx.translate(sx, sy);

    ctx.drawImage(groundCache, 0, GY, W, H - GY);
    drawSling();
    drawTrajectory();

    var bodies = M.Composite.allBodies(world);
    var i, b;
    // 气球绳与地钉
    for (i = 0; i < bodies.length; i++) {
      b = bodies[i];
      if (b.game && b.game.kind === 'balloon' && !b.game.dead) {
        var pg = b.game.pig;
        if (pg && pg.game && !pg.game.dead) {
          var px = pg.position.x, py = pg.position.y;
          var axx = b.game.anchorX != null ? b.game.anchorX : px;
          ctx.strokeStyle = '#efe3c8'; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(b.position.x, b.position.y + 20); ctx.lineTo(px, py - 12); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(px, py + 12); ctx.lineTo(axx, GY - 1); ctx.stroke();
          ctx.fillStyle = '#7a4a25'; rrPath(axx - 8, GY - 6, 16, 8, 3); ctx.fill();
          ctx.fillStyle = '#a9713a'; rrPath(axx - 6, GY - 6, 12, 3, 1.5); ctx.fill();
        }
      }
    }
    for (i = 0; i < bodies.length; i++) {
      b = bodies[i];
      if (!b.game) continue;
      if (b.game.kind === 'block') drawBlock(b);
      else if (b.game.kind === 'tramp') drawTramp(b);
      else if (b.game.kind === 'balloon') drawBalloon(b);
    }
    for (i = 0; i < bodies.length; i++) {
      b = bodies[i];
      if (b.game && b.game.kind === 'pig') drawPig(b);
    }

    // waiting birds on the ground
    // 拉弓时队列第 0 只是弓上的当前小鸟，其余依次排在草地；上弓动画期间后面的小鸟往前挪一格；发射后队列里剩下的全是待发小鸟
    var hopping = (phase === PH.HOP && hop);
    var onSling = (phase === PH.AIM || phase === PH.DRAG || hopping) ? 1 : 0;
    var waitT = hopping ? hopWaitT(hop.t / HOP_DUR) : 1;
    for (i = onSling; i < birdQueue.length; i++) {
      var wt = birdQueue[i];
      var wx = SLOT_X + ((i - onSling) + (hopping ? 1 - waitT : 0)) * SLOT_GAP;
      var wy = SLOT_Y, wang = 0, wsx = 1, wsy = 1, wmood = 'idle';
      // 过关结算：剩余小鸟依次跳起（跳起时换上一副干劲十足的表情）
      if (phase === PH.WON && winSeq) {
        var wjp = winJump(winSeq, i);
        if (wjp) { wy += wjp.dy; wang = wjp.ang; wsx = wjp.sx; wsy = wjp.sy; wmood = 'hop'; }
      }
      ctx.save();
      ctx.translate(wx, wy); ctx.scale(wsx, wsy); ctx.translate(-wx, -wy);
      drawBirdShape(wx, wy, SLOT_R, wang, 1, false, wt, lookFor(wt), wmood);
      ctx.restore();
    }

    drawTrail();

    if (bird && bird.game) {
      var alpha = 1;
      if (phase === PH.SETTLE) alpha = Math.max(0, settleT / 20);
      var baseR = CFG.BIRDS[bird.game.type] ? CFG.BIRDS[bird.game.type].r : CFG.BIRD.r;
      if (hopping) {
        var hbx = bird.position.x, hby = bird.position.y;
        ctx.save();
        ctx.translate(hbx, hby); ctx.scale(hop.sx, hop.sy); ctx.translate(-hbx, -hby);
        drawBirdShape(hbx, hby, hop.r, hop.ang, 1, false, bird.game.type, lookFor(bird.game.type), 'hop');
        ctx.restore();
      } else {
        // 表情：平时悠闲、拉弓认真、飞行发狠张嘴、撞晕后翻白眼
        var bmood = 'idle';
        if (phase === PH.DRAG) bmood = 'drag';
        else if (phase === PH.FLY) bmood = birdDazeT > 0 ? 'daze' : 'fly';
        else if (phase === PH.SETTLE) bmood = 'daze';
        var br = baseR * (phase === PH.SETTLE ? (0.55 + 0.45 * settleT / 20) : 1);
        drawBirdShape(bird.position.x, bird.position.y, br, bird.angle, alpha, false, bird.game.type, lookFor(bird.game.type), bmood);
      }
      drawDashHint();
    }

    drawShocks();
    drawParticles();
    drawPopups();
    ctx.restore();
  }

  // ---------- main loop ----------
  var last = performance.now(), acc = 0, lastMenuDraw = 0;
  var perfStat = { fps: 0, frameMs: 0, renderMs: 0, stepMs: 0, frames: 0, lastNow: 0 };
  function frame(now) {
    var tFrame = performance.now();
    var dt = Math.min(now - last, 100);
    last = now;
    acc += dt;
    var steps = 0;
    // 容差 1.5ms：60Hz 屏幕上 rAF 时间戳常在 16.6 / 16.7ms 之间抖动，
    // 不留容差会出现“一帧不走、下一帧走两步”的抖动
    while (acc >= TICK - 1.5 && steps < 2) {
      if (playing) step(); else stepAmbient();
      acc -= TICK;
      steps++;
    }
    // 真卡了一帧时不追帧：丢掉积压的时间，避免紧接着连跑好几步、画面一抖一抖
    if (acc > TICK) acc = 0;
    var tAfterStep = performance.now();
    var doDraw = playing || (now - lastMenuDraw >= 32);   // 主界面 / 选关 / 图鉴 / 商店 30fps 足够，省一半绘制
    if (doDraw) {
      lastMenuDraw = now;
      render();
    }
    var tEnd = performance.now();
    // 轻量性能采样，供 __game.perf() 查看
    var ps = perfStat;
    ps.frames++;
    var gap = now - ps.lastNow;
    ps.lastNow = now;
    if (gap > 0 && gap < 500) {
      ps.frameMs = ps.frameMs ? ps.frameMs * 0.9 + gap * 0.1 : gap;
      ps.fps = 1000 / ps.frameMs;
    }
    ps.stepMs = ps.stepMs ? ps.stepMs * 0.9 + (tAfterStep - tFrame) * 0.1 : (tAfterStep - tFrame);
    if (doDraw) ps.renderMs = ps.renderMs ? ps.renderMs * 0.9 + (tEnd - tAfterStep) * 0.1 : (tEnd - tAfterStep);
    requestAnimationFrame(frame);
  }

  // ---------- 主界面 / 选关 / 图鉴 / 商店 ----------
  var screenEls = {
    menu: document.getElementById('screen-menu'),
    levels: document.getElementById('screen-levels'),
    codex: document.getElementById('screen-codex'),
    shop: document.getElementById('screen-shop'),
    exit: document.getElementById('screen-exit')
  };
  var curScreen = 'game', playing = false;
  var BIRD_NAMES = { red: '红鸟', yellow: '黄鸟', bomb: '炸弹鸟' };

  function showScreen(name) {
    playing = (name === 'game');
    curScreen = name;
    if (playing) stage.classList.add('playing'); else stage.classList.remove('playing');
    for (var k in screenEls) {
      if (screenEls[k]) screenEls[k].classList.toggle('hidden', k !== name);
    }
    if (name === 'menu') refreshMenu();
    else if (name === 'levels') renderLevels();
    else if (name === 'codex') renderCodex();
    else if (name === 'shop') renderShop();
  }

  function startLevel(idx) {
    showScreen('game');
    buildLevel(idx);
    if (!muted) { audio(); startBgm(); }
  }

  function starPill(el, n) { if (el) el.innerHTML = '★ 星星 <b>' + n + '</b>'; }

  function clearedCount() {
    var n = 0;
    for (var i = 0; i < CFG.levels.length; i++) if ((meta.bestStars[i] || 0) > 0) n++;
    return n;
  }

  function refreshMenu() {
    starPill(document.getElementById('menu-stars'), meta.stars);
    var p = document.getElementById('menu-progress');
    if (p) p.innerHTML = '通关进度 <b>' + clearedCount() + '/' + CFG.levels.length + '</b>';
  }

  // 把游戏里的绘制函数临时切到小画布上，生成图鉴 / 商店用的头像
  function makePortrait(kind, opt, scale) {
    var cv = document.createElement('canvas');
    cv.className = 'portrait';
    var pw = 200, ph = 230, cy = ph * 0.58;
    var pd = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(pw * pd); cv.height = Math.round(ph * pd);
    var pctx = cv.getContext('2d');
    if (!pctx) return cv;
    pctx.setTransform(pd, 0, 0, pd, 0, 0);
    var real = ctx;
    ctx = pctx;
    try {
      if (kind === 'bird') drawBirdShape(pw / 2, cy, scale || 46, 0, 1, false, opt.type, opt.skin || '');
      else if (kind === 'pig') drawPigAt(pw / 2, cy + 4, scale || 46, 1, opt.ptype);
      else if (kind === 'balloon') drawBalloonPortrait(pw / 2, cy, scale || 1);
    } catch (e) {}
    ctx = real;
    return cv;
  }
  function drawBalloonPortrait(cx, cy, s) {
    drawBalloonAt(cx, cy - 28 * s, 30 * s, 0);
    ctx.strokeStyle = '#efe3c8'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(cx, cy - 28 * s + 36 * s); ctx.lineTo(cx, cy + 14 * s); ctx.stroke();
    drawPigAt(cx, cy + 38 * s, 24 * s, 1, 'pig');
  }

  function renderLevels() {
    var grid = document.getElementById('level-grid');
    if (!grid) return;
    starPill(document.getElementById('lv-stars'), meta.stars);
    grid.innerHTML = '';
    for (var i = 0; i < CFG.levels.length; i++) {
      (function (i) {
        var lv = CFG.levels[i];
        var stars = meta.bestStars[i] || 0;
        var best = meta.bestScore[i] || 0;
        var card = document.createElement('button');
        card.className = 'level-card';
        card.setAttribute('data-level', i);
        var h = '<span class="lv-no">第 ' + (i + 1) + ' 关</span>';
        h += '<span class="lv-name">' + lv.name + '</span>';
        h += '<span class="lv-stars">';
        for (var s = 0; s < 3; s++) h += s < stars ? '<span class="on">★</span>' : '<span>☆</span>';
        h += '</span>';
        h += '<span class="lv-score">' + (best ? ('最佳 ' + Math.round(best) + ' 分') : '还没通关') + '</span>';
        h += '<span class="lv-birds">';
        for (var k = 0; k < lv.birds.length; k++) h += '<span class="dot b-' + lv.birds[k] + '"></span>';
        h += '</span>';
        card.innerHTML = h;
        card.addEventListener('click', function () { veilGo(function () { startLevel(i); }, 'warm'); });
        grid.appendChild(card);
      })(i);
    }
  }

  function renderCodex() {
    var birdsEl = document.getElementById('codex-birds');
    var pigsEl = document.getElementById('codex-pigs');
    if (!birdsEl || !pigsEl) return;
    birdsEl.innerHTML = ''; pigsEl.innerHTML = '';
    var total = CFG.CODEX_BIRDS.length + CFG.CODEX_PIGS.length;
    var got = 0, i;
    for (i = 0; i < CFG.CODEX_BIRDS.length; i++) {
      var b = CFG.CODEX_BIRDS[i];
      var has = !!meta.birds[b.id];
      if (has) got++;
      var card = document.createElement('div');
      card.className = 'codex-card' + (has ? '' : ' locked');
      card.setAttribute('data-codex', b.id);
      card.appendChild(makePortrait('bird', { type: b.id, skin: lookFor(b.id) }, 42));
      var nm = document.createElement('div'); nm.className = 'cx-name'; nm.textContent = has ? b.name : '？？？';
      var ds = document.createElement('div'); ds.className = 'cx-desc'; ds.textContent = has ? b.desc : '还没在关卡里遇到过它';
      card.appendChild(nm); card.appendChild(ds);
      birdsEl.appendChild(card);
    }
    for (i = 0; i < CFG.CODEX_PIGS.length; i++) {
      var p = CFG.CODEX_PIGS[i];
      var hasP = !!meta.pigs[p.id];
      if (hasP) got++;
      var pc = document.createElement('div');
      pc.className = 'codex-card' + (hasP ? '' : ' locked');
      pc.setAttribute('data-codex', p.id);
      if (p.id === 'balloon') pc.appendChild(makePortrait('balloon', {}, 1.12));
      else pc.appendChild(makePortrait('pig', { ptype: p.id }, 44));
      var pn = document.createElement('div'); pn.className = 'cx-name'; pn.textContent = hasP ? p.name : '？？？';
      var pd2 = document.createElement('div'); pd2.className = 'cx-desc'; pd2.textContent = hasP ? p.desc : '还没在关卡里遇到过它';
      pc.appendChild(pn); pc.appendChild(pd2);
      pigsEl.appendChild(pc);
    }
    var prog = document.getElementById('cx-progress');
    if (prog) prog.innerHTML = '已收集 <b>' + got + '/' + total + '</b>';
    // 建筑材质：静态说明，展示各材质受挤压时的表现
    var matsEl = document.getElementById('codex-mats');
    if (matsEl && CFG.CODEX_MATS) {
      matsEl.innerHTML = '';
      for (i = 0; i < CFG.CODEX_MATS.length; i++) {
        var mt = CFG.CODEX_MATS[i];
        var def = CFG.MAT[mt.id] || {};
        var mc = document.createElement('div');
        mc.className = 'codex-card mat-card';
        mc.setAttribute('data-codex', 'mat-' + mt.id);
        var ic = document.createElement('div');
        ic.className = 'mat-icon m-' + mt.id;
        var mn = document.createElement('div'); mn.className = 'cx-name'; mn.textContent = mt.name;
        var mtg = document.createElement('span');
        mtg.className = 'mat-tag t-' + mt.id;
        mtg.textContent = (def.crushName || '一般') + ' · 挤压 ×' + (def.crush != null ? def.crush : 1).toFixed(1);
        var md = document.createElement('div'); md.className = 'cx-desc'; md.textContent = mt.desc;
        mc.appendChild(ic); mc.appendChild(mn); mc.appendChild(mtg); mc.appendChild(md);
        matsEl.appendChild(mc);
      }
    }
  }

  function renderShop() {
    var grid = document.getElementById('shop-grid');
    if (!grid) return;
    starPill(document.getElementById('sh-stars'), meta.stars);
    grid.innerHTML = '';
    for (var i = 0; i < CFG.SKINS.length; i++) {
      (function (sk) {
        var owned = sk.cost === 0 || meta.skins.indexOf(sk.id) >= 0;
        var equipped = meta.equip[sk.bird] === sk.id;
        var card = document.createElement('div');
        card.className = 'shop-card';
        card.setAttribute('data-skin', sk.id);
        card.appendChild(makePortrait('bird', { type: sk.bird, skin: sk.look }, 46));
        var nm = document.createElement('div'); nm.className = 'sk-name';
        nm.innerHTML = sk.name + '<span class="sk-bird">' + BIRD_NAMES[sk.bird] + '</span>';
        card.appendChild(nm);
        var ds = document.createElement('div'); ds.className = 'sk-desc'; ds.textContent = sk.desc;
        card.appendChild(ds);
        var btn = document.createElement('button');
        btn.className = 'sk-btn';
        if (equipped) { btn.className += ' equipped'; btn.textContent = '使用中'; btn.disabled = true; }
        else if (owned) { btn.className += ' owned'; btn.textContent = '装备'; btn.addEventListener('click', function () { equipSkin(sk.id); }); }
        else if (meta.stars >= sk.cost) { btn.textContent = '★ ' + sk.cost + ' 购买'; btn.addEventListener('click', function () { buySkin(sk.id); }); }
        else { btn.disabled = true; btn.textContent = '★ ' + sk.cost + ' · 还差 ' + (sk.cost - meta.stars); }
        card.appendChild(btn);
        grid.appendChild(card);
      })(CFG.SKINS[i]);
    }
  }

  function buySkin(id) {
    var sk = SKIN_MAP[id];
    if (!sk) return false;
    if (meta.skins.indexOf(id) >= 0 || sk.cost === 0) return equipSkin(id);
    if (meta.stars < sk.cost) return false;
    meta.stars -= sk.cost;
    meta.skins.push(id);
    meta.equip[sk.bird] = id;
    saveMeta();
    sfx('buy');
    renderShop();
    return true;
  }
  function equipSkin(id) {
    var sk = SKIN_MAP[id];
    if (!sk) return false;
    if (sk.cost > 0 && meta.skins.indexOf(id) < 0) return false;
    meta.equip[sk.bird] = id;
    saveMeta();
    renderShop();
    return true;
  }

  function stepAmbient() {
    var i;
    menuT += 1 / 60;
    for (i = 0; i < menuClouds.length; i++) {
      var mc = menuClouds[i];
      mc.x += mc.v;
      if (mc.x - 175 * mc.s > W) mc.x = -185 * mc.s;
    }
    for (i = 0; i < menuPollen.length; i++) {
      var p = menuPollen[i];
      p.x += p.vx + Math.sin(menuT * p.f + p.ph) * 0.22;
      p.y -= p.vy;
      if (p.y < -16) { p.y = H + 14; p.x = Math.random() * W * 1.1; }
      if (p.x > W + 26) p.x -= W + 52;
    }
    for (i = 0; i < menuBirds.length; i++) {
      var b = menuBirds[i];
      b.x -= b.v;
      if (b.x < -30) b.x = W + 40 + Math.random() * 140;
    }
    for (i = 0; i < clouds.length; i++) {
      clouds[i].x += clouds[i].v;
      if (clouds[i].x - 110 * clouds[i].s > W) clouds[i].x = -110 * clouds[i].s;
    }
  }

  // ---------- 界面切换的渐变动画（开始游戏 / 退出关卡 / 退出游戏） ----------
  var veilEl = document.getElementById('veil');
  var veilBusy = false;
  function veilGo(fn, tone) {
    if (veilBusy) return;
    var base = 'veil' + (tone === 'cool' ? ' cool' : '');
    if (!veilEl) { fn(); return; }
    veilBusy = true;
    veilEl.className = base + ' show';
    setTimeout(function () {
      try { fn(); } catch (e) {}
      veilEl.className = base;
      setTimeout(function () { veilBusy = false; }, 380);
    }, 340);
  }
  function doExit() {
    showScreen('exit');
  }

  // 第一次交互时才允许出声：解锁 AudioContext 并开始播放背景音乐
  function firstGesture() {
    if (!muted) { audio(); startBgm(); }
    window.removeEventListener('pointerdown', firstGesture, true);
    window.removeEventListener('keydown', firstGesture, true);
  }
  window.addEventListener('pointerdown', firstGesture, true);
  window.addEventListener('keydown', firstGesture, true);

  function applySoundState() {
    btnSound.textContent = muted ? '声音 关' : '声音 开';
    if (muted) stopBgm();
    else { audio(); startBgm(); }
  }

  document.getElementById('go-play').addEventListener('click', function () { veilGo(function () { showScreen('levels'); }, 'warm'); });
  document.getElementById('go-codex').addEventListener('click', function () { veilGo(function () { showScreen('codex'); }, 'warm'); });
  document.getElementById('go-shop').addEventListener('click', function () { veilGo(function () { showScreen('shop'); }, 'warm'); });
  document.getElementById('go-exit').addEventListener('click', function () { veilGo(doExit, 'cool'); });
  document.getElementById('lv-back').addEventListener('click', function () { veilGo(function () { showScreen('menu'); }, 'cool'); });
  document.getElementById('cx-back').addEventListener('click', function () { veilGo(function () { showScreen('menu'); }, 'cool'); });
  document.getElementById('sh-back').addEventListener('click', function () { veilGo(function () { showScreen('menu'); }, 'cool'); });
  document.getElementById('ex-back').addEventListener('click', function () { veilGo(function () { showScreen('menu'); }, 'warm'); });

  window.__game = {
    state: function () { return { phase: phase, score: score, birdsLeft: birdsLeft, pigs: pigsAlive, level: levelIdx, queue: birdQueue.slice(), ableUsed: ableUsed, bird: bird ? { type: bird.game.type, ability: bird.game.ability, x: Math.round(bird.position.x), y: Math.round(bird.position.y), vx: +bird.velocity.x.toFixed(2), vy: +bird.velocity.y.toFixed(2) } : null, pull: { x: Math.round(pullPos.x), y: Math.round(pullPos.y) } }; },
    tick: function (n) { for (var i = 0; i < (n || 1); i++) step(); render(); },
    ambient: function (n) { for (var i = 0; i < (n || 1); i++) stepAmbient(); render(); },
    load: function (i) { showScreen('game'); buildLevel(i); render(); },
    screen: function () { return curScreen; },
    open: function (n) { showScreen(n); },
    meta: function () { return JSON.parse(JSON.stringify(meta)); },
    addStars: function (n) { meta.stars += n; saveMeta(); if (curScreen === 'shop') renderShop(); if (curScreen === 'menu') refreshMenu(); },
    buy: function (id) { return buySkin(id); },
    equip: function (id) { return equipSkin(id); },
    list: function () { return M.Composite.allBodies(world).filter(function (b) { return b.game && !b.game.dead && b.game.kind !== 'stake'; }).map(function (b) { return b.game.kind + (b.game.mat ? ':' + b.game.mat : '') + '@' + Math.round(b.position.x) + ',' + Math.round(b.position.y); }); },
    crush: function () { return squeezeInfo.slice().map(function (x) { return { mat: x.mat, ratio: x.ratio, dmg: x.dmg }; }); },
    // 测试用：直接按角度（度，0=向右，90=向上）与拉距发射，不经过鼠标拖拽
    fire: function (angleDeg, pull) {
      if (phase === PH.HOP) { hop = null; phase = PH.AIM; if (bird) M.Body.setPosition(bird, ANCHOR); }
      if (phase !== PH.AIM || !bird) return false;
      var a = (angleDeg || 0) * Math.PI / 180;
      var p = pull == null ? CFG.SLING.maxPull : pull;
      var br = (CFG.BIRDS[bird.game.type] || CFG.BIRD).r;
      pullPos.x = ANCHOR.x - Math.cos(a) * p;
      pullPos.y = Math.min(GY - br - 2, ANCHOR.y + Math.sin(a) * p);
      M.Body.setPosition(bird, pullPos);
      launch();
      return phase === PH.FLY;
    },
    ability: function () { triggerAbility(); },
    speedOf: function (type) { return birdPower(type); },
    perf: function () { return { fps: +perfStat.fps.toFixed(1), frameMs: +perfStat.frameMs.toFixed(2), renderMs: +perfStat.renderMs.toFixed(2), stepMs: +perfStat.stepMs.toFixed(2), frames: perfStat.frames, dpr: dpr, birdDazeT: birdDazeT }; },
    pigs: function () { return M.Composite.allBodies(world).filter(function (b) { return b.game && b.game.kind === 'pig' && !b.game.dead; }).map(function (b) { return { hp: +b.game.hp.toFixed(1), daze: b.game.daze || 0, ptype: b.game.pigType, x: Math.round(b.position.x), y: Math.round(b.position.y) }; }); },
    blocks: function () { return M.Composite.allBodies(world).filter(function (b) { return b.game && b.game.kind === 'block'; }).map(function (b) { return { id: b.id, mat: b.game.mat, hp: +b.game.hp.toFixed(1), maxHp: b.game.maxHp, x: Math.round(b.position.x), y: Math.round(b.position.y) }; }); }
  };

  buildLevel(0);
  showScreen('menu');
  requestAnimationFrame(frame);
})();
