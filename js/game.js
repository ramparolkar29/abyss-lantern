/* ABYSS LANTERN — boot, input, state machine, HUD, main loop. */
window.AL = window.AL || {};

(function (AL) {
  'use strict';
  var clamp = AL.clamp, lerp = AL.lerp, approach = AL.approach, rand = AL.rand;

  /* metres of water visible vertically. recomputed on resize: a portrait phone has
   * the same canyon to show in a third of the aspect, so the column widens until the
   * sideways field clears SIDE_M. desktop aspect never reaches the ceiling. */
  var VIEW_M = 30, VIEW_MIN = 30, VIEW_MAX = 52, SIDE_M = 27;
  var BEST_KEY = 'abyss-lantern.best.v1';

  var G = {
    mode: 'boot',                      /* boot | title | play | pause | dead | win */
    time: 0, elapsed: 0,
    shake: 0, hurtFx: 0,
    quality: 1, frameAvg: 16, slow: 0,
    best: 0, score: 0, zoneId: null,
    lowWarned: false, ventWarned: false,
    postfx: false
  };

  var el = {}, world, p, cam, inp, dpr = 1, W = 0, H = 0, ppm = 20;
  var last = 0, glFallback = null, comboTimer = 0, zoneTimer = 0;

  /* ---------------------------------------------------------------- boot */
  AL.boot = function () {
    [
      'screen', 'hud', 'title', 'over', 'pause', 'lamp', 'lamp-fill', 'lamp-state',
      'depth-num', 'depth-zone', 'depth-marker', 'ticker', 'ticker-text', 'combo',
      'combo-num', 'zone-card', 'zone-name', 'zone-note', 'mute', 'start', 'again',
      'resume', 'st-depth', 'st-motes', 'st-best', 'st-score', 'st-record',
      'over-eyebrow', 'over-title', 'best-num', 'pausebtn'
    ].forEach(function (id) { el[id.replace(/-(\w)/g, function (m, c) { return c.toUpperCase(); })] = document.getElementById(id); });
    el.rail = document.querySelector('.rail-line');

    AL.Render.init();
    try { G.postfx = AL.PostFX.init(el.screen); } catch (e) { G.postfx = false; }
    if (!G.postfx) {
      console.warn('[abyss] WebGL2 not available — running the flat canvas path');
      glFallback = el.screen.getContext('2d');
    }
    try { G.best = parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0; } catch (e) { G.best = 0; }
    el.bestNum.textContent = G.best > 0 ? G.best : '—';

    resize();
    window.addEventListener('resize', resize);
    bindInput();
    reset();
    setMode('title');
    last = performance.now();
    requestAnimationFrame(tick);
  };

  function resize() {
    var cw = window.innerWidth, ch = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, G.quality < 1 ? 1 : 1.7);
    W = Math.max(320, Math.round(cw * dpr));
    H = Math.max(240, Math.round(ch * dpr));
    el.screen.width = W; el.screen.height = H;
    el.screen.style.width = cw + 'px';
    el.screen.style.height = ch + 'px';
    AL.Render.resize(W, H);
    if (G.postfx) AL.PostFX.resize(W, H);
    VIEW_M = clamp(Math.max(VIEW_MIN, SIDE_M * ch / cw), VIEW_MIN, VIEW_MAX);
    G.viewM = VIEW_M;
    ppm = H / VIEW_M;
  }

  /* ---------------------------------------------------------------- input */
  function bindInput() {
    inp = { keys: {}, ax: 0, ay: 0, down: false, mouse: false, aimX: 0, aimY: -1, mx: 0, my: 0, hasPointer: false, fingers: 0 };

    window.addEventListener('keydown', function (e) {
      var k = e.key.toLowerCase();
      if (k === ' ' || k.indexOf('arrow') === 0) e.preventDefault();
      inp.keys[k] = true;
      if (k === 'p' || k === 'escape') {
        if (G.mode === 'play') setMode('pause');
        else if (G.mode === 'pause') setMode('play');
      }
      if (k === 'r' && G.mode !== 'title' && G.mode !== 'play') start();
      if (k === 'enter' && G.mode !== 'play') start();
      if (k === 'm') toggleMute();
    });
    window.addEventListener('keyup', function (e) { inp.keys[e.key.toLowerCase()] = false; });
    window.addEventListener('blur', function () { inp.keys = {}; inp.mouse = false; inp.fingers = 0; });

    el.screen.addEventListener('pointermove', function (e) {
      if (e.pointerType === 'touch') return;
      inp.mx = e.clientX * dpr; inp.my = e.clientY * dpr; inp.hasPointer = true;
    });
    el.screen.addEventListener('pointerdown', function (e) {
      AL.Audio.init();
      if (e.pointerType === 'touch') { inp.mx = e.clientX * dpr; inp.my = e.clientY * dpr; inp.hasPointer = true; }
      else { inp.mouse = true; inp.mx = e.clientX * dpr; inp.my = e.clientY * dpr; inp.hasPointer = true; }
    });
    window.addEventListener('pointerup', function (e) { if (e.pointerType !== 'touch') inp.mouse = false; });

    el.screen.addEventListener('touchstart', touchCount, { passive: true });
    el.screen.addEventListener('touchmove', function (e) {
      if (e.touches.length) {
        inp.mx = e.touches[0].clientX * dpr; inp.my = e.touches[0].clientY * dpr; inp.hasPointer = true;
      }
      touchCount(e);
    }, { passive: true });
    el.screen.addEventListener('touchend', touchCount, { passive: true });
    function touchCount(e) { inp.fingers = e.touches ? e.touches.length : 0; }

    el.start.addEventListener('click', function () { AL.Audio.init(); AL.Audio.ui(); start(); });
    el.again.addEventListener('click', function () { AL.Audio.ui(); start(); });
    el.resume.addEventListener('click', function () { AL.Audio.ui(); setMode('play'); });
    el.mute.addEventListener('click', toggleMute);
    el.pausebtn.addEventListener('click', function () {
      AL.Audio.ui();
      /* the finger that lands here never fires touchend on the canvas */
      inp.fingers = 0; inp.mouse = false;
      if (G.mode === 'play') setMode('pause');
    });
    el.screen.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && G.mode === 'play') setMode('pause');
    });
  }

  function toggleMute() {
    AL.Audio.init();
    var m = AL.Audio.toggleMute();
    el.mute.textContent = m ? 'SOUND OFF' : 'SOUND ON';
    el.mute.classList.toggle('off', m);
  }

  function readInput() {
    var k = inp.keys;
    var ax = (k.d || k.arrowright ? 1 : 0) - (k.a || k.arrowleft ? 1 : 0);
    var ay = (k.s || k.arrowdown ? 1 : 0) - (k.w || k.arrowup ? 1 : 0);
    if (ax && ay) { ax *= 0.7071; ay *= 0.7071; }

    var psx = W / 2 + (p.x - cam.x) * ppm;
    var psy = H / 2 + (p.y - cam.y) * ppm;

    if (inp.hasPointer) {
      inp.aimX = inp.mx - psx;
      inp.aimY = inp.my - psy;
      if (inp.fingers === 1) {
        /* touch: one finger steers toward itself */
        var l = Math.hypot(inp.aimX, inp.aimY);
        if (l > 26 * dpr) { ax = inp.aimX / l; ay = inp.aimY / l; }
        else { ax = 0; ay = 0; }
      }
    } else if (ax || ay) {
      inp.aimX = ax; inp.aimY = ay;
    }
    inp.down = inp.mouse || k[' '] === true || inp.fingers >= 2;
    inp.ax = ax; inp.ay = ay;
  }

  /* ---------------------------------------------------------------- states */
  /* the first 40 seconds teach the one trade the whole game is built on:
   * light feeds you and light summons them. */
  var BEATS = [
    [0.3, 'CLIMB — THE SURFACE IS ' + AL.DEPTH.FLOOR + ' M ABOVE', 4.2],
    [7, 'THE GREEN BLOOM IS YOUR FUEL — SWIM THROUGH IT', 3.6],
    [17, 'HOLD CLICK TO FLARE: MORE LIGHT, MORE PLANKTON, MORE HUNTERS', 4],
    [30, 'RIDE A VENT PLUME TO REFILL FAST. DO NOT LINGER IN IT', 3.8],
    [46, 'YOUR LAMP IS THEIR EYES TOO. BURN BRIGHT AND THEY FIND YOU', 4]
  ];
  var beat = 0;
  if (window.matchMedia && matchMedia('(hover:none) and (pointer:coarse)').matches) {
    BEATS[2][1] = 'HOLD TWO FINGERS TO FLARE: MORE LIGHT, MORE PLANKTON, MORE HUNTERS';
  }

  function reset() {
    world = new AL.World((Math.random() * 1e6) | 0);
    p = AL.E.makePlayer(AL.DEPTH.FLOOR);
    p.x = world.centerAt(p.y);
    p.ev = { mote: null, bite: null, jelly: null, urchin: null, burned: 0 };
    cam = { x: p.x, y: p.y };
    G.elapsed = 0; G.shake = 0; G.hurtFx = 0; G.zoneId = 'midnight';
    G.lowWarned = false; G.ventWarned = false;
    beat = 0;
  }

  function setMode(m) {
    G.mode = m;
    el.title.classList.toggle('hidden', m !== 'title');
    el.over.classList.toggle('hidden', m !== 'dead' && m !== 'win');
    el.pause.classList.toggle('hidden', m !== 'pause');
    el.hud.classList.toggle('hidden', m === 'title' || m === 'boot');
    document.body.style.cursor = m === 'play' ? 'none' : 'crosshair';
    if (m !== 'play') AL.Audio.vent(0);
  }

  function start() {
    AL.Audio.init();
    reset();
    setMode('play');
  }

  function say(text, time) { world.say(text, time || 2.8); }

  function showZone(z) {
    el.zoneName.textContent = z.name;
    el.zoneNote.textContent = z.note;
    el.zoneCard.classList.remove('hidden');
    el.zoneCard.style.animation = 'none';
    void el.zoneCard.offsetWidth;
    el.zoneCard.style.animation = '';
    clearTimeout(zoneTimer);
    zoneTimer = setTimeout(function () { el.zoneCard.classList.add('hidden'); }, 3100);
    AL.Audio.zone();
  }

  function finish(win) {
    var climbed = Math.max(0, Math.round(AL.DEPTH.FLOOR - p.y));
    G.score = Math.round(climbed * 10 + p.motes * 25 + p.bestCombo * 40 +
      (win ? Math.max(0, 420 - G.elapsed) * 26 : 0));
    el.stDepth.textContent = climbed;
    el.stMotes.textContent = p.motes;
    el.stBest.textContent = p.bestCombo;
    el.stScore.textContent = G.score.toLocaleString();
    el.overEyebrow.textContent = win ? 'YOU BROKE INTO THE LIGHT' : 'THE LAMP DIED AT ' + climbed + ' M';
    el.overTitle.textContent = win ? 'SURFACE' : 'CONSUMED';
    el.over.classList.toggle('win', !!win);
    var rec = climbed > G.best;
    if (rec) {
      G.best = climbed;
      el.bestNum.textContent = climbed;
      try { localStorage.setItem(BEST_KEY, String(climbed)); } catch (e) { /* storage blocked */ }
    }
    el.stRecord.classList.toggle('hidden', !rec);
    setMode(win ? 'win' : 'dead');
    if (win) AL.Audio.win(); else AL.Audio.die();
  }

  /* ---------------------------------------------------------------- world events */
  function handleEvents() {
    var ev = p.ev;

    if (ev.mote) {
      var pan = clamp((ev.mote.x - p.x) / 18, -1, 1);
      if (ev.mote.rich) { AL.Audio.bigCollect(pan); say('RICH BLOOM — LAMP TOPPED', 1.3); }
      else AL.Audio.collect(p.combo, pan);
      el.combo.classList.add('show');
      el.combo.classList.add('pop');
      el.comboNum.textContent = p.combo;
      clearTimeout(comboTimer);
      comboTimer = setTimeout(function () { el.combo.classList.remove('pop'); }, 300);
    }

    if (ev.bite) {
      var b = ev.bite;
      p.fuel = Math.max(0, p.fuel - b.sp.dmg);
      p.hurt = 1; G.hurtFx = 1; G.shake = Math.min(1.15, G.shake + 0.8);
      var n = AL.norm(p.x - b.x, p.y - b.y);
      p.vx += n[0] * 17; p.vy += n[1] * 17;
      p.combo = 0; p.comboT = 0;
      AL.E.spark(world.parts, b.x, b.y, 32, { c: [255, 90, 110], smax: 15, lmax: 1.3, rmax: 0.34 });
      AL.E.ring(world.parts, p.x, p.y, { max: 0.6, r: 1.2, grow: 36, c: [255, 110, 120] });
      /* a bite scatters the plankton you were about to harvest */
      for (var i = 0; i < world.motes.length; i++) {
        var m = world.motes[i];
        if (Math.hypot(m.x - p.x, m.y - p.y) < 9) {
          var mn = AL.norm(m.x - p.x, m.y - p.y);
          m.vx += mn[0] * 13; m.vy += mn[1] * 13;
        }
      }
      AL.Audio.hurt(0);
      say(b.kind === 'sifter' ? 'SIFTER TOOK THE LIGHT' : 'BITTEN — LAMP DOWN', 1.6);
    }

    if (ev.jelly) {
      AL.Audio.hurt(clamp((ev.jelly.x - p.x) / 14, -1, 1));
      G.shake = Math.min(1, G.shake + 0.4);
      p.combo = 0;
      say('STINGER', 1.2);
    }
    if (ev.urchin) { AL.Audio.bump(0); G.shake = Math.min(1, G.shake + 0.3); say('SPINE FIELD', 1.1); }
    if (ev.burned) { AL.Audio.burn(); ev.burned = 0; }
  }

  /* ---------------------------------------------------------------- HUD */
  function hud() {
    var fuel01 = p.fuel / p.fuelMax;
    el.lampFill.style.width = (fuel01 * 100).toFixed(1) + '%';
    el.lamp.classList.toggle('low', fuel01 < 0.26);
    el.lamp.classList.toggle('hot', p.ventHeat > 1.7);

    var st = 'STABLE';
    if (p.ventHeat > 1.7) st = 'OVERHEATING';
    else if (p.inVent) st = 'THERMAL +';
    else if (p.flare > 0.5) st = 'FLARING';
    else if (fuel01 < 0.26) st = 'FAILING';
    else if (p.heat > 1.1) st = 'TRACKED';
    el.lampState.textContent = st;

    el.depthNum.textContent = Math.max(0, Math.round(p.y));
    el.depthZone.textContent = world.zoneAt(p.y).name.replace(' ZONE', '');
    if (el.rail) {
      var h = el.rail.clientHeight || 1;
      el.depthMarker.style.top = (el.rail.offsetTop + clamp(p.y / AL.DEPTH.FLOOR, 0, 1) * h - 3.5) + 'px';
    }
    if (p.comboT <= 0) el.combo.classList.remove('show');

    if (world.hintT > 0) {
      el.tickerText.textContent = world.hint;
      el.ticker.classList.add('show');
    } else el.ticker.classList.remove('show');
  }

  /* ---------------------------------------------------------------- loop */
  function tick(now) {
    requestAnimationFrame(tick);
    var dt = (now - last) / 1000;
    last = now;
    if (!(dt > 0)) return;
    if (dt > 0.05) dt = 0.05;

    G.frameAvg = G.frameAvg * 0.9 + dt * 1000 * 0.1;
    if (G.frameAvg > 27) { if (++G.slow > 50) { G.slow = 0; G.quality = 0.4; resize(); } }
    else if (G.frameAvg < 13) { if (++G.slow > 200 && G.quality < 1) { G.slow = 0; G.quality = 1; resize(); } }
    else G.slow = 0;
    G.time += dt;

    if (G.mode === 'title') titleStep(dt);
    else if (G.mode === 'play') step(dt);
    else if (G.mode === 'dead' || G.mode === 'win') endStep(dt);

    draw();
  }

  /* attract mode: the camera drifts up through live water, diver not shown */
  function titleStep(dt) {
    world.t += dt;
    cam.y -= dt * 2.2;
    if (cam.y < -30) { cam.y = AL.DEPTH.FLOOR; world.genY = AL.DEPTH.FLOOR + 60; }
    cam.x = approach(cam.x, world.centerAt(cam.y), 1.2, dt);
    p.x = cam.x; p.y = cam.y - 4;
    p.lampR = 16; p.flare = 0; p.fuel = 100; p.trail.length = 0;

    var i;
    AL.E.updParticles(world.parts, dt, true);
    world.generate(cam.y - VIEW_M);
    var lo = cam.y + VIEW_M / 2 + 10, hi = cam.y - VIEW_M / 2 - 10;
    for (i = world.motes.length - 1; i >= 0; i--) {
      if (AL.E.updMote(world.motes[i], p, dt, world) || world.motes[i].y > lo || world.motes[i].y < hi) world.motes.splice(i, 1);
    }
    for (i = world.jellies.length - 1; i >= 0; i--) {
      AL.E.updJelly(world.jellies[i], p, dt, world);
      if (world.jellies[i].y > lo || world.jellies[i].y < hi - 40) world.jellies.splice(i, 1);
    }
    for (i = world.schools.length - 1; i >= 0; i--) {
      AL.E.updSchool(world.schools[i], p, dt, world);
      if (world.schools[i].y > lo) world.schools.splice(i, 1);
    }
    prune(world.urchins, lo, hi);
    prune(world.kelps, lo, hi - 40);
    prune(world.vents, lo, hi - 70);
    if (world.motes.length < 40) {
      for (var c = 0; c < 6; c++) {
        var my = rand(hi, lo);
        world.motes.push(AL.E.makeMote(rand(world.leftAt(my) + 1, world.rightAt(my) - 1), my, Math.random() < 0.12));
      }
    }
    AL.Audio.vent(0);
  }

  function prune(arr, lo, hi) {
    for (var i = arr.length - 1; i >= 0; i--) if (arr[i].y > lo || arr[i].y < hi) arr.splice(i, 1);
  }

  function step(dt) {
    G.elapsed += dt;
    readInput();

    var viewH = H / ppm;
    var dying = AL.E.updPlayer(p, dt, inp, world, function (kind) {
      if (kind === 'flare') AL.Audio.flare();
      else if (kind === 'bump') AL.Audio.bump(0);
    });

    cam.y = approach(cam.y, p.y - viewH * 0.14, 7.5, dt);
    cam.x = approach(cam.x, clamp(lerp(world.centerAt(p.y), p.x, 0.7), 8, 52), 4.2, dt);
    world.step(dt, p, { top: cam.y - viewH / 2, bottom: cam.y + viewH / 2 });
    handleEvents();

    AL.Audio.vent(p.inVent ? clamp(p.ventHeat / 1.7, 0.25, 1) : 0);

    var z = world.zoneAt(p.y);
    while (beat < BEATS.length && G.elapsed >= BEATS[beat][0]) {
      say(BEATS[beat][1], BEATS[beat][2]);
      beat++;
    }
    if (z.id !== G.zoneId) { G.zoneId = z.id; showZone(z); p.heat = Math.max(0, p.heat - 0.7); }
    if (p.fuel > 45) G.lowWarned = false;
    if (p.fuel < 22 && !G.lowWarned) { G.lowWarned = true; say('THE LAMP IS FAILING — HARVEST PLANKTON', 3.4); }
    if (p.ventHeat < 1) G.ventWarned = false;
    if (p.ventHeat > 1.7 && !G.ventWarned) { G.ventWarned = true; say('THE ROCK IS COOKING YOU — LEAVE THE PLUME', 2.4); }

    AL.Audio.setLevel(p.fuel / p.fuelMax, dt, G.time);
    G.hurtFx = Math.max(0, G.hurtFx - dt * 1.5);
    G.shake = approach(G.shake, 0, 5.5, dt);
    hud();

    if (p.y <= AL.DEPTH.SURFACE) { p.y = 0; finish(true); return; }
    if (dying) { p.alive = false; finish(false); }
  }

  function endStep(dt) {
    AL.E.updParticles(world.parts, dt, true);
    var i;
    for (i = world.preds.length - 1; i >= 0; i--) AL.E.updPredator(world.preds[i], p, dt, world, function () { return 0; });
    for (i = world.motes.length - 1; i >= 0; i--) AL.E.updMote(world.motes[i], p, dt, world);
    for (i = world.jellies.length - 1; i >= 0; i--) AL.E.updJelly(world.jellies[i], p, dt, world);
    if (G.mode === 'dead') {
      p.vy = approach(p.vy, 3.4, 1.3, dt);
      p.y += p.vy * dt;
      cam.y = approach(cam.y, p.y - 2, 2, dt);
      p.lampR = approach(p.lampR, 0.4, 1.5, dt);
      p.flare = 0;
    }
    G.shake = approach(G.shake, 0, 3, dt);
    G.hurtFx = approach(G.hurtFx, G.mode === 'dead' ? 0.55 : 0, 2, dt);
    hud();
  }

  /* ---------------------------------------------------------------- draw */
  function draw() {
    var sh = G.shake * 9 * dpr / ppm;
    var camDraw = { x: cam.x + (Math.random() - 0.5) * sh, y: cam.y + (Math.random() - 0.5) * sh };
    var src = AL.Render.frame(world, p, camDraw, ppm, W, H, { showPlayer: G.mode !== 'title' });

    if (!G.postfx) {
      if (glFallback) {
        glFallback.setTransform(1, 0, 0, 1, 0, 0);
        glFallback.drawImage(src, 0, 0);
      }
      return;
    }

    var z = world.zoneAt(p.y);
    var zm = world.zoneMix(p.y);
    var fuel01 = p.fuel / p.fuelMax;
    var danger = clamp(Math.max(
      G.hurtFx,
      fuel01 < 0.26 ? (1 - fuel01 / 0.26) * 0.6 : 0,
      p.stun > 0 ? 0.45 : 0
    ), 0, 1);

    AL.PostFX.render(src, {
      time: G.time,
      threshold: 0.5 - p.flare * 0.03,
      lampX: W / 2 + (p.x - camDraw.x) * ppm,
      lampY: H / 2 + (p.y - camDraw.y) * ppm,
      lampR: p.lampR * ppm,
      zone: zm,
      danger: danger,
      heat: (p.inVent ? 1 : 0.35) * clamp(p.ventHeat / 2.4, 0, 1),
      flare: p.flare,
      exposure: 1.12 + zm * 0.34 + p.flare * 0.12,
      god: z.god * (G.mode === 'title' ? 0.7 : 1) * (p.y < 160 ? 1.35 : 1),
      caustic: z.caustic,
      quality: G.quality,
      speed: clamp(Math.hypot(p.vx, p.vy) / 14, 0, 1)
    });
  }

  AL.G = G;
})(window.AL);
