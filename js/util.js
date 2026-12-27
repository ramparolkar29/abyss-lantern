/* ABYSS LANTERN — math, noise, easing. No dependencies. */
window.AL = window.AL || {};

(function (AL) {
  'use strict';

  var TAU = Math.PI * 2;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function inv(a, b, v) { return a === b ? 0 : (v - a) / (b - a); }
  function smoothstep(a, b, v) {
    var t = clamp(inv(a, b, v), 0, 1);
    return t * t * (3 - 2 * t);
  }
  /* frame-rate independent exponential approach */
  function approach(cur, target, rate, dt) {
    return cur + (target - cur) * (1 - Math.exp(-rate * dt));
  }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function randi(a, b) { return Math.floor(rand(a, b + 1)); }
  function pick(arr) { return arr[(Math.random() * arr.length) | 0]; }
  function sign(v) { return v < 0 ? -1 : 1; }

  /* deterministic value noise (hash-based) — used by both JS terrain and shaders */
  function hash1(n) {
    var s = Math.sin(n * 127.1) * 43758.5453123;
    return s - Math.floor(s);
  }
  function noise1(x) {
    var i = Math.floor(x), f = x - i;
    var u = f * f * (3 - 2 * f);
    return lerp(hash1(i), hash1(i + 1), u) * 2 - 1;
  }
  function fbm1(x, oct) {
    var v = 0, amp = 0.5, freq = 1;
    for (var i = 0; i < (oct || 4); i++) {
      v += noise1(x * freq + i * 31.7) * amp;
      amp *= 0.5; freq *= 2.03;
    }
    return v;
  }
  function hash2(x, y) {
    var s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
    return s - Math.floor(s);
  }
  function noise2(x, y) {
    var ix = Math.floor(x), iy = Math.floor(y);
    var fx = x - ix, fy = y - iy;
    var ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    return lerp(
      lerp(hash2(ix, iy), hash2(ix + 1, iy), ux),
      lerp(hash2(ix, iy + 1), hash2(ix + 1, iy + 1), ux), uy
    ) * 2 - 1;
  }

  /* small seeded RNG for world generation */
  function rng(seed) {
    var s = (seed | 0) || 1;
    return function () {
      s ^= s << 13; s |= 0;
      s ^= s >>> 17;
      s ^= s << 5; s |= 0;
      return (s >>> 0) / 4294967296;
    };
  }

  /* --- color --- */
  function rgba(c, a) { return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }
  function mix(c1, c2, t) {
    return [
      Math.round(lerp(c1[0], c2[0], t)),
      Math.round(lerp(c1[1], c2[1], t)),
      Math.round(lerp(c1[2], c2[2], t))
    ];
  }
  function shade(c, k) {
    return [clamp(Math.round(c[0] * k), 0, 255), clamp(Math.round(c[1] * k), 0, 255), clamp(Math.round(c[2] * k), 0, 255)];
  }
  /* hsl -> [r,g,b] 0..255 */
  function hsl(h, s, l) {
    h = ((h % 360) + 360) % 360 / 360;
    var q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    var p = 2 * l - q;
    function f(t) {
      t = (t + 1) % 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 5 / 6) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    }
    return [Math.round(f(h + 1 / 3) * 255), Math.round(f(h) * 255), Math.round(f(h - 1 / 3) * 255)];
  }

  /* --- vectors --- */
  function len(x, y) { return Math.sqrt(x * x + y * y); }
  function norm(x, y) {
    var l = len(x, y) || 1;
    return [x / l, y / l];
  }
  function angleLerp(a, b, t) {
    var d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI;
    return a + d * t;
  }

  /* --- canvas helpers --- */
  function ellipse(ctx, x, y, rx, ry, rot) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot || 0);
    ctx.beginPath();
    ctx.ellipse(0, 0, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  /* soft additive glow: one radial gradient per call, cheap enough for ~40 lights */
  function glow(ctx, x, y, r, color, alpha, coreAlpha) {
    if (r <= 0 || alpha <= 0.001) return;
    var g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rgba(color, alpha));
    g.addColorStop(0.35, rgba(color, alpha * 0.38));
    g.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    if (coreAlpha) {
      ctx.fillStyle = rgba([255, 255, 255], coreAlpha);
      ctx.beginPath();
      ctx.arc(x, y, Math.max(0.6, r * 0.09), 0, TAU);
      ctx.fill();
    }
  }

  AL.TAU = TAU;
  AL.clamp = clamp;
  AL.lerp = lerp;
  AL.inv = inv;
  AL.smoothstep = smoothstep;
  AL.approach = approach;
  AL.rand = rand;
  AL.randi = randi;
  AL.pick = pick;
  AL.sign = sign;
  AL.hash1 = hash1;
  AL.noise1 = noise1;
  AL.fbm1 = fbm1;
  AL.hash2 = hash2;
  AL.noise2 = noise2;
  AL.rng = rng;
  AL.rgba = rgba;
  AL.mix = mix;
  AL.shade = shade;
  AL.hsl = hsl;
  AL.len = len;
  AL.norm = norm;
  AL.angleLerp = angleLerp;
  AL.ellipse = ellipse;
  AL.glow = glow;
})(window.AL);
