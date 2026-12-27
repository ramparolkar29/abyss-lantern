/* ABYSS LANTERN — procedural canyon, depth zones, population management. */
window.AL = window.AL || {};

(function (AL) {
  'use strict';
  var clamp = AL.clamp, rand = AL.rand, fbm1 = AL.fbm1,
    smoothstep = AL.smoothstep, randi = AL.randi, pick = AL.pick;

  var FLOOR = 2400;      /* metres where you wake up */
  var SURFACE = 0;
  var HALF = 60;

  var ZONES = [
    {
      id: 'midnight', name: 'MIDNIGHT ZONE', from: FLOOR, to: 1600,
      water: [3, 10, 20], glow: [80, 160, 230], rock: [7, 13, 22],
      god: 0.0, caustic: 0.0, moteMul: 0.9, danger: 1.0,
      kinds: ['ghoul', 'ghoul', 'viper'],
      note: 'No sun has ever reached here. Your lamp is the only weather.'
    },
    {
      id: 'twilight', name: 'TWILIGHT ZONE', from: 1600, to: 700,
      water: [7, 28, 46], glow: [110, 210, 245], rock: [10, 24, 36],
      god: 0.12, caustic: 0.06, moteMul: 1.2, danger: 1.15,
      kinds: ['viper', 'ghoul', 'sifter'],
      note: 'Blue memory of daylight. Jellies drift up — follow them.'
    },
    {
      id: 'sunlight', name: 'SUNLIGHT ZONE', from: 700, to: 110,
      water: [16, 72, 102], glow: [150, 235, 255], rock: [16, 42, 56],
      god: 0.6, caustic: 0.4, moteMul: 1.45, danger: 1.3,
      kinds: ['sifter', 'viper'],
      note: 'Light from above — and now they can see you from above.'
    },
    {
      id: 'shallows', name: 'THE SHALLOWS', from: 110, to: -6,
      water: [44, 136, 162], glow: [205, 250, 255], rock: [26, 62, 74],
      god: 1.0, caustic: 0.85, moteMul: 1.1, danger: 1.45,
      kinds: ['sifter'],
      note: 'Break the surface.'
    }
  ];

  function World(seed) {
    this.seed = seed || 1337;
    this.t = 0;
    this.genY = FLOOR + 60;
    this.motes = []; this.preds = []; this.jellies = []; this.vents = [];
    this.kelps = []; this.urchins = []; this.schools = []; this.curs = [];
    this.parts = []; this.detritus = [];
    this.hint = null; this.hintT = 0;
    this.spawnFrame = 0; this.predAcc = 0;

    for (var i = 0; i < 20; i++) {
      this.curs.push(AL.E.makeCurrent(
        rand(-100, FLOOR + 100), rand(70, 190),
        (Math.random() < 0.5 ? -1 : 1) * rand(0.6, 1.6)
      ));
    }
    for (var j = 0; j < 300; j++) {
      this.detritus.push({
        x: rand(-24, 84), y: rand(-140, FLOOR + 140),
        z: rand(0.22, 1), r: rand(0.04, 0.19), ph: rand(0, 6.28)
      });
    }
  }

  /* --- canyon shape ---------------------------------------------------- */
  World.prototype.centerAt = function (y) {
    return 30 + Math.sin(y * 0.0105) * 10.5 + fbm1(y * 0.0040 + 3.1, 3) * 8.5;
  };
  World.prototype.halfAt = function (y) {
    var nar = 1 - smoothstep(0, 900, y) * 0.10;
    return (13.8 + Math.sin(y * 0.0181 + 1.1) * 3.6 + fbm1(y * 0.0075 + 9.4, 3) * 4.4) * nar;
  };
  World.prototype.leftAt = function (y) { return this.centerAt(y) - this.halfAt(y); };
  World.prototype.rightAt = function (y) { return this.centerAt(y) + this.halfAt(y); };
  World.prototype.detailAt = function (y, side) {
    return fbm1(y * 0.085 + side * 137.3, 4) * 1.6 + fbm1(y * 0.32 + side * 51.7, 2) * 0.45;
  };

  World.prototype.zoneAt = function (y) {
    for (var i = 0; i < ZONES.length; i++) if (y > ZONES[i].to) return ZONES[i];
    return ZONES[ZONES.length - 1];
  };
  World.prototype.zoneMix = function (y) { return clamp(1 - y / FLOOR, 0, 1); };
  World.prototype.progress = function (y) { return clamp((FLOOR - y) / FLOOR, 0, 1); };

  World.prototype.currentAt = function (y) {
    var v = 0;
    for (var i = 0; i < this.curs.length; i++) {
      var c = this.curs[i];
      if (y < c.y + c.h && y > c.y) {
        v += c.v * Math.sin((c.y + c.h - y) / c.h * Math.PI) *
          (0.75 + 0.25 * Math.sin(this.t * 0.7 + c.ph));
      }
    }
    return clamp(v, -2.4, 2.4);
  };
  World.prototype.ventAt = function (x, y) {
    for (var i = 0; i < this.vents.length; i++) {
      var v = this.vents[i];
      if (y <= v.y && y > v.y - v.h && Math.abs(x - v.x) < v.w) return v;
    }
    return null;
  };
  World.prototype.say = function (text, time) { this.hint = text; this.hintT = time || 3.2; };

  /* --- generation + culling ------------------------------------------- */
  World.prototype.generate = function (top) {
    while (this.genY > top - 80) {
      var y = this.genY;
      var z = this.zoneAt(y);
      var l = this.leftAt(y), r = this.rightAt(y);
      var R = Math.random();

      if (z.id !== 'midnight' && R < 0.05) {
        this.urchins.push(AL.E.makeUrchin(Math.random() < 0.5 ? l + 0.3 : r - 0.3, y));
      }
      if (z.id !== 'midnight' && R > 0.05 && R < 0.30) {
        this.kelps.push(AL.E.makeKelp(rand(l + 1.5, r - 1.5), y));
      }
      if (R > 0.30 && R < 0.30 + (z.id === 'twilight' ? 0.14 : 0.07)) {
        this.jellies.push(AL.E.makeJelly(rand(l + 2, r - 2), y));
      }
      if (R > 0.6 && R < 0.6 + (z.id === 'sunlight' || z.id === 'shallows' ? 0.09 : 0.02)) {
        this.schools.push(AL.E.makeSchool(rand(l + 3, r - 3), y));
      }
      /* vents are the recharge mechanic: roughly one per 190 m, never in the shallows */
      if (z.id !== 'shallows' && R > 0.94) {
        this.vents.push(AL.E.makeVent(Math.random() < 0.62 ? (Math.random() < 0.5 ? l + 1.6 : r - 1.6) : rand(l + 3, r - 3), y));
      }
      this.genY -= rand(4, 11);
    }
  };

  World.prototype.ensure = function (top, bottom, p) {
    this.generate(top);
    var z = this.zoneAt(p.y);

    /* plankton clusters keep the lamp feedable. portrait view columns are taller,
     * so the fill target scales with the visible height to keep the density per m² */
    var want = Math.round(52 * z.moteMul * (p.fuel < 30 ? 0.85 : 1) * clamp((bottom - top) / 30, 1, 1.8));
    this.spawnFrame--;
    if (this.motes.length < want && this.spawnFrame <= 0) {
      this.spawnFrame = 5;
      var cy = rand(top + 8, bottom - 8);
      var cl = this.leftAt(cy), cr = this.rightAt(cy);
      var n = randi(3, 8), rich = Math.random() < 0.12;
      for (var i = 0; i < n; i++) {
        this.motes.push(AL.E.makeMote(rand(cl + 1, cr - 1), cy + rand(-5, 5), rich && i === 0));
      }
    }

    /* hunters: rate driven by flare heat, how far you climbed and how dim you are */
    var difficulty = clamp(0.6 + this.progress(p.y) * 1.2 + this.t / 240, 0.6, 2.3);
    var hunger = 0.5 + p.heat * 0.8 + (1 - p.fuel / p.fuelMax) * 0.9;
    var cap = clamp(2 + Math.round(difficulty * 3 * z.danger), 2, 9);
    this.predAcc += 0.016 * hunger * difficulty * z.danger;
    if (this.preds.length < cap && this.predAcc > 1.05) {
      this.predAcc = 0;
      var py = rand(top + 2, top + 26);
      var pl = this.leftAt(py), pr = this.rightAt(py);
      this.preds.push(AL.E.makePredator(Math.random() < 0.5 ? pl + 1.2 : pr - 1.2, py, pick(z.kinds)));
    }
    return difficulty;
  };

  function cull(arr, lo, hi) {
    for (var i = arr.length - 1; i >= 0; i--) {
      if (arr[i].y > lo || arr[i].y < hi) arr.splice(i, 1);
    }
  }

  /* --- one world tick. p.ev collects things game.js must react to. ----- */
  World.prototype.step = function (dt, p, view) {
    this.t += dt;
    if (this.hintT > 0) this.hintT -= dt;
    var ev = p.ev;
    ev.mote = null; ev.bite = null; ev.jelly = null; ev.urchin = null; ev.burned = 0;

    var difficulty = this.ensure(view.top, view.bottom, p);
    var i;

    for (i = this.motes.length - 1; i >= 0; i--) {
      if (AL.E.updMote(this.motes[i], p, dt, this)) {
        var mm = this.motes.splice(i, 1)[0];
        p.motes++;
        p.combo++;
        p.comboT = 2.6;
        if (p.combo > p.bestCombo) p.bestCombo = p.combo;
        p.fuel = clamp(p.fuel + mm.val * (1 + p.combo * 0.05), 0, p.fuelMax);
        AL.E.spark(this.parts, mm.x, mm.y, mm.rich ? 18 : 6,
          { c: mm.rich ? [255, 225, 150] : [150, 245, 235], smax: mm.rich ? 9 : 5, lmax: 0.7, rmax: 0.2 });
        AL.E.ring(this.parts, mm.x, mm.y, {
          max: 0.42, r: mm.rich ? 1.4 : 0.7, grow: mm.rich ? 22 : 12,
          c: mm.rich ? [255, 210, 140] : [130, 240, 255]
        });
        ev.mote = mm;
      }
    }

    for (i = this.jellies.length - 1; i >= 0; i--) {
      if (AL.E.updJelly(this.jellies[i], p, dt, this)) {
        var jj = this.jellies.splice(i, 1)[0];
        p.stun = Math.max(p.stun, 0.3);
        p.fuel = Math.max(0, p.fuel - 9);
        p.hurt = 1;
        AL.E.spark(this.parts, jj.x, jj.y, 26, { c: [190, 160, 255], smax: 11, lmax: 1.2, rmax: 0.3 });
        AL.E.ring(this.parts, jj.x, jj.y, { max: 0.6, r: 1.6, grow: 26, c: [190, 150, 255] });
        ev.jelly = jj;
      }
    }

    var burnFx = function () { ev.burned++; };
    for (i = this.preds.length - 1; i >= 0; i--) {
      var pr = this.preds[i];
      if (AL.E.updPredator(pr, p, dt, this, burnFx)) ev.bite = pr;
    }

    var stingFx = function () { };
    for (i = this.urchins.length - 1; i >= 0; i--) {
      if (AL.E.updUrchin(this.urchins[i], p, dt, stingFx)) {
        var u = this.urchins[i];
        p.fuel = Math.max(0, p.fuel - 8);
        p.hurt = Math.max(p.hurt, 0.8);
        AL.E.spark(this.parts, u.x, u.y, 14, { c: [255, 140, 120], smax: 8, lmax: 0.8 });
        ev.urchin = u;
      }
    }

    for (i = this.schools.length - 1; i >= 0; i--) AL.E.updSchool(this.schools[i], p, dt, this);
    AL.E.updParticles(this.parts, dt, true);

    var lo = view.bottom + 60, hi = view.top - 60;
    cull(this.motes, lo, hi);
    cull(this.jellies, lo + 20, hi - 20);
    cull(this.kelps, lo + 40, hi - 80);
    cull(this.urchins, lo + 20, hi - 20);
    cull(this.vents, lo + 60, hi - 90);
    cull(this.schools, lo + 20, hi - 40);
    for (i = this.preds.length - 1; i >= 0; i--) {
      var q = this.preds[i];
      if (q.y > view.bottom + 90 || q.y < view.top - 120) this.preds.splice(i, 1);
    }
    for (i = this.detritus.length - 1; i >= 0; i--) {
      var dp = this.detritus[i];
      if (dp.y > lo) { dp.y = hi - rand(0, 30); dp.x = rand(-24, 84); }
      else if (dp.y < hi) { dp.y = lo + rand(0, 30); dp.x = rand(-24, 84); }
    }
    return difficulty;
  };

  AL.World = World;
  AL.DEPTH = { FLOOR: FLOOR, SURFACE: SURFACE, HALF: HALF, ZONES: ZONES };
})(window.AL);
