/* ABYSS LANTERN — procedural audio. Everything is synthesised, no assets. */
window.AL = window.AL || {};

(function (AL) {
  'use strict';

  var A = { ready: false, muted: false };
  var ctx = null, master = null, ambBus = null, noiseBuf = null;
  var drone = [], ambFilter = null, ambGain = null, ventSrc = null, ventGain = null, ventFilter = null;
  var lastBeat = 0;

  function makeNoise(c, seconds) {
    var n = Math.floor(c.sampleRate * seconds);
    var b = c.createBuffer(1, n, c.sampleRate);
    var d = b.getChannelData(0);
    var last = 0;
    for (var i = 0; i < n; i++) {
      var w = Math.random() * 2 - 1;
      last = (last + 0.02 * w) / 1.02;          // brown-ish
      d[i] = last * 3.2 + w * 0.22;
    }
    return b;
  }

  A.init = function () {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try { ctx = new AC(); } catch (e) { return false; }

    master = ctx.createGain();
    master.gain.value = A.muted ? 0 : 0.9;
    var comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.25;
    master.connect(comp); comp.connect(ctx.destination);

    noiseBuf = makeNoise(ctx, 3);

    /* --- ambience bed: muffled water + deep drone --- */
    ambBus = ctx.createGain();
    ambBus.gain.value = 0.0;
    ambBus.connect(master);

    ambFilter = ctx.createBiquadFilter();
    ambFilter.type = 'lowpass';
    ambFilter.frequency.value = 320;
    ambFilter.Q.value = 0.7;
    ambFilter.connect(ambBus);

    var flow = ctx.createBufferSource();
    flow.buffer = noiseBuf; flow.loop = true;
    ambGain = ctx.createGain(); ambGain.gain.value = 0.5;
    flow.connect(ambGain); ambGain.connect(ambFilter);
    flow.start();

    [41, 61.5, 82].forEach(function (f, i) {
      var o = ctx.createOscillator();
      o.type = i === 2 ? 'triangle' : 'sine';
      o.frequency.value = f;
      var g = ctx.createGain();
      g.gain.value = i === 2 ? 0.05 : 0.13;
      o.connect(g); g.connect(ambBus);
      o.start();
      drone.push({ o: o, g: g, base: f });
    });

    /* slow swell on the drone so the room breathes */
    var lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 0.06;
    var lfoG = ctx.createGain(); lfoG.gain.value = 0.05;
    lfo.connect(lfoG); lfoG.connect(drone[0].g.gain); lfo.start();

    /* vent roar, silent until we ride one */
    ventSrc = ctx.createBufferSource();
    ventSrc.buffer = noiseBuf; ventSrc.loop = true;
    ventFilter = ctx.createBiquadFilter();
    ventFilter.type = 'bandpass'; ventFilter.frequency.value = 420; ventFilter.Q.value = 1.1;
    ventGain = ctx.createGain(); ventGain.gain.value = 0;
    ventSrc.connect(ventFilter); ventFilter.connect(ventGain); ventGain.connect(master);
    ventSrc.start();

    A.ready = true;
    ambBus.gain.setTargetAtTime(0.42, ctx.currentTime, 2.5);
    return true;
  };

  A.resume = function () { if (ctx && ctx.state === 'suspended') ctx.resume(); };

  A.toggleMute = function () {
    A.muted = !A.muted;
    if (master) master.gain.setTargetAtTime(A.muted ? 0 : 0.9, ctx.currentTime, 0.08);
    return A.muted;
  };
  /* lamp level 0..1 darkens and tightens the bed */
  A.setLevel = function (v, dt, t) {
    if (!A.ready) return;
    ambFilter.frequency.setTargetAtTime(180 + v * 900, ctx.currentTime, 0.4);
    drone[1].o.frequency.setTargetAtTime(61.5 - (1 - v) * 9, ctx.currentTime, 1.2);
    /* heartbeat when the lamp is failing */
    if (v < 0.3) {
      var period = 0.9 - (0.3 - v) * 1.6;
      if (t - lastBeat > Math.max(0.34, period)) { lastBeat = t; A.beat(0.24 + (0.3 - v)); }
    }
  };

  A.vent = function (amount) {
    if (!A.ready) return;
    ventGain.gain.setTargetAtTime(amount * 0.3, ctx.currentTime, 0.12);
    ventFilter.frequency.setTargetAtTime(300 + amount * 700, ctx.currentTime, 0.2);
  };

  function blip(freq, dur, type, gain, sweep, pan) {
    if (!A.ready) return;
    if (!isFinite(freq) || !isFinite(dur) || !isFinite(gain)) return;   // WebAudio throws on NaN
    var t0 = ctx.currentTime;
    var o = ctx.createOscillator();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t0);
    if (sweep) o.frequency.exponentialRampToValueAtTime(Math.max(20, sweep), t0 + dur);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + Math.min(0.02, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    var p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    o.connect(g);
    if (p) { p.pan.value = AL.clamp(pan || 0, -1, 1); g.connect(p); p.connect(master); }
    else g.connect(master);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }

  function burst(dur, f0, f1, gain, q) {
    if (!A.ready) return;
    if (!isFinite(dur) || !isFinite(f0) || !isFinite(f1) || !isFinite(gain)) return;
    var t0 = ctx.currentTime;
    var s = ctx.createBufferSource();
    s.buffer = noiseBuf; s.loop = true;
    s.playbackRate.value = 0.8 + Math.random() * 0.5;
    var f = ctx.createBiquadFilter();
    f.type = 'bandpass'; f.Q.value = q || 1.4;
    f.frequency.setValueAtTime(f0, t0);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t0 + dur);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + dur * 0.15);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f); f.connect(g); g.connect(master);
    s.start(t0); s.stop(t0 + dur + 0.05);
  }

  var SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 24];
  A.collect = function (combo, pan) {
    var c = Math.max(0, combo | 0);
    var semi = SCALE[Math.min(c, SCALE.length - 1)] + 12 * Math.min(2, (c / SCALE.length) | 0);
    var f = 392 * Math.pow(2, semi / 12);
    blip(f, 0.16, 'triangle', 0.11, null, pan);
    blip(f * 2, 0.09, 'sine', 0.05, null, pan);
  };
  A.bigCollect = function (pan) {
    blip(523, 0.4, 'triangle', 0.12, 1046, pan);
    burst(0.24, 900, 2600, 0.05, 2.2);
  };
  A.flare = function () { burst(0.5, 260, 2400, 0.1, 0.9); blip(120, 0.34, 'sine', 0.09, 320); };
  A.hurt = function (pan) {
    blip(150, 0.42, 'sine', 0.3, 42, pan);
    burst(0.28, 700, 90, 0.16, 0.7);
  };
  A.bump = function (pan) { blip(90, 0.2, 'sine', 0.16, 46, pan); };
  /* a hunter recoiling from the flare: hot sizzle falling away */
  A.burn = function () { burst(0.34, 2400, 320, 0.07, 1.6); blip(880, 0.16, 'sine', 0.05, 240); };
  A.beat = function (v) { blip(58, 0.16, 'sine', 0.16 * v, 34); };
  A.zone = function () {
    [261, 392, 523, 659].forEach(function (f, i) {
      setTimeout(function () { blip(f, 1.1, 'sine', 0.07, f * 1.5); }, i * 130);
    });
    burst(1.4, 200, 3000, 0.05, 0.6);
  };
  A.die = function () {
    if (!A.ready) return;
    blip(220, 2.2, 'sine', 0.22, 32);
    blip(146, 2.6, 'triangle', 0.13, 26);
    burst(1.8, 900, 60, 0.14, 0.5);
  };
  A.win = function () {
    [392, 523, 659, 784, 1046].forEach(function (f, i) {
      setTimeout(function () { blip(f, 1.5, 'triangle', 0.1, f * 1.02); blip(f / 2, 1.7, 'sine', 0.07); }, i * 170);
    });
  };
  A.ui = function () { blip(660, 0.07, 'square', 0.04, 880); };

  AL.Audio = A;
})(window.AL);
