/* ABYSS LANTERN — entity factories + per-entity behaviour. */
window.AL = window.AL || {};

(function (AL) {
  'use strict';
  var clamp = AL.clamp, lerp = AL.lerp, rand = AL.rand, approach = AL.approach,
    norm = AL.norm, TAU = AL.TAU, smoothstep = AL.smoothstep;

  var E = {};

  /* ------------------------------------------------ player */
  E.makePlayer = function (y) {
    return {
      x: 30, y: y, vx: 0, vy: 0,
      r: 1.15,
      aim: -Math.PI / 2, aimT: -Math.PI / 2,
      fuel: 100, fuelMax: 100,
      flare: 0, flaring: false, heat: 0,
      ventHeat: 0, inVent: false,
      stun: 0, hurt: 0, hurtDir: 0,
      lampR: 14, body: 0, trail: [],
      combo: 0, comboT: 0, bestCombo: 0,
      motes: 0, alive: true
    };
  };

  E.updPlayer = function (p, dt, inp, world, fx) {
    /* aim follows the pointer, smoothed so the beam feels heavy in water */
    p.aimT = Math.atan2(inp.aimY, inp.aimX);
    p.aim = AL.angleLerp(p.aim, p.aimT, 1 - Math.exp(-11 * dt));

    /* flare: lamp is bait. bright = harvest + repel, but it calls hunters */
    p.flaring = inp.down && p.fuel > 1;
    p.flare = approach(p.flare, p.flaring ? 1 : 0, p.flaring ? 16 : 4.2, dt);
    if (p.flaring && !p.prevFlare) fx('flare');
    p.prevFlare = p.flaring;
    p.heat = clamp(p.heat + (p.flaring ? dt * 0.85 : -dt * 0.34), 0, 2.2);

    var fuel01 = p.fuel / p.fuelMax;
    p.lampR = (5.2 + 11.5 * Math.pow(fuel01, 0.72)) * (1 + 0.62 * p.flare);

    /* thrust along WASD, biased by the beam (throwing light pushes you back a hair) */
    var ax = inp.ax, ay = inp.ay;
    var thrust = 27 * (p.stun > 0 ? 0.25 : 1);
    p.vx += ax * thrust * dt;
    p.vy += ay * thrust * dt;
    if (p.flare > 0.2) { p.vx -= Math.cos(p.aim) * 6 * p.flare * dt; p.vy -= Math.sin(p.aim) * 6 * p.flare * dt; }

    /* water drag + gentle buoyancy; the dark pulls you down when the lamp fails */
    p.vx = approach(p.vx, 0, 2.35, dt);
    p.vy = approach(p.vy, 0, 2.35, dt);
    p.vy += (fuel01 < 0.28 ? 5.4 * (1 - fuel01 / 0.28) : -1.1) * dt;

    /* currents */
    var cur = world.currentAt(p.y);
    p.vx += cur * 8 * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;

    /* canyon walls */
    var l = world.leftAt(p.y), rt = world.rightAt(p.y);
    if (p.x < l + p.r) { p.x = l + p.r; if (p.vx < -3) { fx('bump', p); p.fuel -= 1.5; p.hurt = Math.max(p.hurt, 0.25); } p.vx = -p.vx * 0.25; }
    if (p.x > rt - p.r) { p.x = rt - p.r; if (p.vx > 3) { fx('bump', p); p.fuel -= 1.5; p.hurt = Math.max(p.hurt, 0.25); } p.vx = -p.vx * 0.25; }

    /* vent plume */
    var vent = world.ventAt(p.x, p.y);
    p.inVent = !!vent;
    if (vent) {
      p.vy -= 26 * dt * vent.power;
      p.vx += (vent.x - p.x) * 1.6 * dt;
      p.ventHeat = clamp(p.ventHeat + dt * 1.15, 0, 3);
      p.fuel = Math.min(p.fuelMax, p.fuel + 9.5 * dt);
      if (p.ventHeat > 1.7) p.fuel -= 12 * dt;
    } else {
      p.ventHeat = clamp(p.ventHeat - dt * 1.9, 0, 3);
    }

    /* the lamp burns: this is the clock of the whole game */
    var drain = 2.55 + 11.5 * p.flare;
    if (world.zoneAt(p.y).id === 'sunlight') drain -= 0.75;   // weak sun helps
    p.fuel = clamp(p.fuel - drain * dt, 0, p.fuelMax);

    if (p.stun > 0) p.stun -= dt;
    if (p.hurt > 0) p.hurt -= dt * 1.6;
    p.body += dt * (1.6 + Math.abs(p.vx) * 0.1);

    /* combo decays; catching the chain is the score engine */
    p.comboT -= dt;
    if (p.comboT <= 0 && p.combo > 0) { p.combo = 0; }

    /* short motion trail used for wake streaks */
    p.trail.push(p.x, p.y);
    if (p.trail.length > 26) p.trail.splice(0, 2);

    return p.fuel <= 0;
  };

  /* ------------------------------------------------ plankton */
  E.makeMote = function (x, y, rich) {
    return {
      t: 'mote', x: x, y: y, vx: rand(-0.5, 0.5), vy: rand(-0.4, 0.1),
      ph: rand(0, TAU), r: rich ? rand(0.55, 0.8) : rand(0.24, 0.4),
      rich: !!rich, val: rich ? 17 : 5.5, life: 1
    };
  };
  E.updMote = function (m, p, dt, world) {
    m.ph += dt * 2.2;
    var dx = p.x - m.x, dy = p.y - m.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
    var reach = p.lampR * 1.25;
    if (d < reach) {
      /* lit plankton drifts in; a flare vacuums it */
      var pull = (1 - d / reach) * (1.1 + 15 * p.flare);
      m.vx += (dx / d) * pull * dt;
      m.vy += (dy / d) * pull * dt;
    }
    m.vx += AL.noise2(m.x * 0.14, m.y * 0.14 + world.t * 0.05) * 1.1 * dt;
    m.vy += Math.sin(m.ph) * 0.5 * dt - 0.25 * dt;
    m.vx = approach(m.vx, 0, 1.7, dt);
    m.vy = approach(m.vy, 0, 1.7, dt);
    m.x += m.vx * dt;
    m.y += m.vy * dt;
    return d < (p.r + m.r + 0.55);
  };

  /* ------------------------------------------------ hunters */
  var PRED = {
    ghoul: { r: 1.5, speed: 6.2, lunge: 21, lungeRange: 8.5, sight: 30, col: [150, 210, 255], dmg: 21, seg: 15 },
    viper: { r: 1.15, speed: 7.6, lunge: 26, lungeRange: 11, sight: 34, col: [180, 255, 210], dmg: 17, seg: 20 },
    sifter: { r: 2.6, speed: 4.1, lunge: 13, lungeRange: 6, sight: 26, col: [255, 190, 210], dmg: 27, seg: 13 }
  };
  E.makePredator = function (x, y, kind) {
    var s = PRED[kind] || PRED.ghoul;
    var spine = [];
    for (var i = 0; i < s.seg; i++) spine.push(x - i * 0.5, y);
    return {
      t: 'pred', kind: kind, x: x, y: y, vx: rand(-1, 1), vy: rand(-0.4, 0.4),
      r: s.r, sp: s, state: 'stalk', timer: rand(0.4, 1.6), cd: rand(0, 1.2),
      ph: rand(0, TAU), spine: spine, face: 1, alarm: 0
    };
  };
  E.updPredator = function (pr, p, dt, world, fx) {
    var dx = p.x - pr.x, dy = p.y - pr.y;
    var d = Math.sqrt(dx * dx + dy * dy) || 1;
    var ux = dx / d, uy = dy / d;
    pr.ph += dt * (pr.state === 'lunge' ? 9 : 4.2);
    pr.cd -= dt;
    pr.timer -= dt;

    /* desperate hunters: a guttering lamp stops being a threat and becomes a meal */
    var fuel01 = p.fuel / p.fuelMax;
    var bold = 1 + (1 - smoothstep(0, 0.34, fuel01)) * 0.75;

    if (pr.state === 'flee') {
      if (pr.timer <= 0) pr.state = 'stalk';
      pr.vx = approach(pr.vx, -ux * pr.sp.speed * 1.5, 3.4, dt);
      pr.vy = approach(pr.vy, -uy * pr.sp.speed * 1.5, 3.4, dt);
    } else if (pr.state === 'stun') {
      pr.vx = approach(pr.vx, 0, 4.5, dt);
      pr.vy = approach(pr.vy, 0, 4.5, dt);
      if (pr.timer <= 0) { pr.state = 'stalk'; pr.timer = rand(0.6, 1.4); }
    } else if (pr.state === 'lunge') {
      pr.vx = approach(pr.vx, ux * pr.sp.lunge, 2.2, dt);
      pr.vy = approach(pr.vy, uy * pr.sp.lunge, 2.2, dt);
      if (pr.timer <= 0) { pr.state = 'stalk'; pr.cd = rand(0.9, 1.9); }
    } else {
      if (p.flare > 0.55 && d < p.lampR * 1.15) {
        pr.state = 'flee'; pr.timer = rand(0.8, 1.5); pr.alarm = 1;
        fx('burn', pr);
      } else if (d < pr.sp.lungeRange && pr.cd <= 0 && p.alive) {
        pr.state = 'lunge'; pr.timer = rand(0.5, 0.8); pr.alarm = 1;
      } else {
        /* stalk with a lateral sweep so they circle rather than beeline */
        var side = Math.sin(pr.ph * 0.55 + pr.spine.length) * 0.9;
        var tx = ux * pr.sp.speed * bold + -uy * side * pr.sp.speed * 0.7;
        var ty = uy * pr.sp.speed * bold * 0.8 + ux * side * pr.sp.speed * 0.7;
        /* eels hug the corridor wall */
        if (pr.kind === 'viper') ty += Math.sin(world.t * 0.6 + pr.x * 0.2) * 2.2;
        pr.vx = approach(pr.vx, tx, 2.6, dt);
        pr.vy = approach(pr.vy, ty, 2.6, dt);
      }
    }
    pr.alarm = approach(pr.alarm, 0, 2.2, dt);
    pr.x += pr.vx * dt;
    pr.y += pr.vy * dt;

    var l = world.leftAt(pr.y), rt = world.rightAt(pr.y);
    if (pr.x < l + pr.r) { pr.x = l + pr.r; pr.vx = Math.abs(pr.vx) * 0.6; }
    if (pr.x > rt - pr.r) { pr.x = rt - pr.r; pr.vx = -Math.abs(pr.vx) * 0.6; }

    /* spine follows the head */
    var sp = pr.spine, i, px = pr.x, py = pr.y,
      gap = pr.r * (pr.kind === 'sifter' ? 0.22 : pr.kind === 'viper' ? 0.34 : 0.3);
    for (i = 0; i < sp.length; i += 2) {
      var sx = sp[i], sy = sp[i + 1];
      var vx = px - sx, vy = py - sy, vl = Math.sqrt(vx * vx + vy * vy);
      if (vl > gap) { var k = (vl - gap) / vl; sx += vx * k; sy += vy * k; }
      sp[i] = sx; sp[i + 1] = sy;
      px = sx; py = sy;
    }
    pr.face = sp.length > 2 ? (sp[0] >= sp[2] ? 1 : -1) : 1;
    pr.ang = Math.atan2(pr.y - (sp[3] === undefined ? pr.y : sp[3]), pr.x - (sp[2] === undefined ? pr.x : sp[2]));

    if (d < pr.r + p.r && p.alive && pr.state !== 'flee') {
      fx('bite', pr, p);
      pr.state = 'flee'; pr.timer = rand(1.1, 1.9);
      return true;
    }
    return false;
  };

  /* ------------------------------------------------ jellyfish (mobile light sources) */
  E.makeJelly = function (x, y) {
    return {
      t: 'jelly', x: x, y: y, vx: rand(-0.4, 0.4), vy: rand(-1.2, -0.4),
      r: rand(1.1, 2.3), ph: rand(0, TAU), hue: rand(175, 300), pulse: 0,
      lamp: rand(5, 9)
    };
  };
  E.updJelly = function (j, p, dt, world) {
    j.ph += dt * 1.35;
    j.pulse = Math.pow(0.5 + 0.5 * Math.sin(j.ph), 3);
    j.vy -= (0.9 + j.pulse * 2.4) * dt;
    j.vx += AL.noise1(j.y * 0.09 + j.ph) * 1.5 * dt;
    j.vx = approach(j.vx, 0, 1.1, dt);
    j.vy = approach(j.vy, -1.1 - j.pulse, 1.4, dt);
    /* their bells get shoved by a flare */
    var dx = j.x - p.x, dy = j.y - p.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
    if (p.flare > 0.4 && d < p.lampR) { j.vx += (dx / d) * 9 * p.flare * dt; j.vy += (dy / d) * 9 * p.flare * dt; }
    j.x += j.vx * dt; j.y += j.vy * dt;
    return d < (p.r + j.r * 0.8);
  };

  /* ------------------------------------------------ urchin mines */
  E.makeUrchin = function (x, y, side) {
    return { t: 'urchin', x: x, y: y, r: rand(0.8, 1.25), sp: rand(1.2, 1.9), ph: rand(0, TAU), side: side || 0, hit: 0 };
  };
  E.updUrchin = function (u, p, dt, fx) {
    u.ph += dt * 2.4;
    u.hit = approach(u.hit, 0, 3, dt);
    var dx = p.x - u.x, dy = p.y - u.y, d = Math.sqrt(dx * dx + dy * dy);
    if (d < u.r + u.sp + p.r && p.stun <= 0) {
      u.hit = 1; p.stun = 0.28;
      var n = norm(dx, dy);
      p.vx += n[0] * 13; p.vy += n[1] * 13;
      fx('sting', u, p);
      return true;
    }
    return false;
  };

  /* ------------------------------------------------ vents, kelp, currents */
  E.makeVent = function (x, y) {
    return { t: 'vent', x: x, y: y, w: rand(1.9, 2.9), h: rand(26, 60), power: rand(0.8, 1.25), ph: rand(0, TAU) };
  };
  E.makeKelp = function (x, y) {
    return { t: 'kelp', x: x, y: y, h: rand(9, 34), seg: 9, amp: rand(0.7, 2.1), ph: rand(0, TAU), w: rand(0.28, 0.62) };
  };
  E.makeCurrent = function (y, h, v) {
    return { t: 'cur', y: y, h: h, v: v, ph: rand(0, TAU) };
  };

  /* ------------------------------------------------ background life */
  E.makeSchool = function (x, y) {
    var n = AL.randi(9, 26), fish = [];
    for (var i = 0; i < n; i++) fish.push({ ox: rand(-3.5, 3.5), oy: rand(-1.6, 1.6), ph: rand(0, TAU) });
    return { t: 'school', x: x, y: y, vx: rand(-1, 1) * (Math.random() < 0.5 ? 1 : -1) * rand(1.5, 4), vy: rand(-0.6, 0.2), fish: fish, ph: rand(0, TAU), spook: 0, hue: rand(180, 215) };
  };
  E.updSchool = function (s, p, dt, world) {
    s.ph += dt * 3.4;
    var dx = s.x - p.x, dy = s.y - p.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
    if (p.flare > 0.35 && d < 16) s.spook = 1;
    s.spook = approach(s.spook, 0, 1.1, dt);
    s.vx = approach(s.vx, (dx / d) * s.spook * 12 + Math.sign(s.vx || 1) * 2.2, 1.5, dt);
    s.vy = approach(s.vy, (dy / d) * s.spook * 9 - 0.2, 1.5, dt);
    s.x += s.vx * dt; s.y += s.vy * dt;
    if (s.x < world.leftAt(s.y) + 2 || s.x > world.rightAt(s.y) - 2) s.vx *= -1;
  };

  /* ------------------------------------------------ particles */
  E.spark = function (list, x, y, n, o) {
    o = o || {};
    for (var i = 0; i < n; i++) {
      var a = o.dir === undefined ? rand(0, TAU) : o.dir + rand(-o.spread || -0.6, o.spread || 0.6);
      var sp = rand(o.smin || 2, o.smax || 10);
      list.push({
        x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0, max: rand(o.lmin || 0.3, o.lmax || 1.1),
        r: rand(o.rmin || 0.05, o.rmax || 0.22),
        c: o.c || [180, 240, 255], k: o.k || 'spark', drag: o.drag === undefined ? 2.4 : o.drag,
        spin: rand(-6, 6), rot: rand(0, TAU)
      });
    }
  };
  E.ring = function (list, x, y, o) {
    o = o || {};
    list.push({
      x: x, y: y, vx: 0, vy: 0, life: 0, max: o.max || 0.55,
      r: o.r || 1, c: o.c || [160, 230, 255], k: 'ring', grow: o.grow || 16, drag: 0, rot: 0, spin: 0
    });
  };
  E.updParticles = function (list, dt, buoy) {
    for (var i = list.length - 1; i >= 0; i--) {
      var q = list[i];
      q.life += dt;
      if (q.life >= q.max) { list.splice(i, 1); continue; }
      if (q.k !== 'ring') {
        q.vx = approach(q.vx, 0, q.drag, dt);
        q.vy = approach(q.vy, buoy ? -Math.abs(q.vy) * 0.4 - 1.2 : 0, q.drag, dt);
        q.x += q.vx * dt; q.y += q.vy * dt;
        q.rot += q.spin * dt;
      } else {
        q.r += q.grow * dt;
      }
    }
  };

  AL.E = E;
})(window.AL);
