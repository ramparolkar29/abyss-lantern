/* ABYSS LANTERN — 2D scene pass. Draws the *emissive* world into an offscreen
 * canvas that the WebGL composite then lights, blooms and grades.
 * Rule of thumb: bright pixels are light sources, everything else is silhouette. */
window.AL = window.AL || {};

(function (AL) {
  'use strict';
  var clamp = AL.clamp, lerp = AL.lerp, rgba = AL.rgba, mix = AL.mix,
    glow = AL.glow, TAU = AL.TAU, smoothstep = AL.smoothstep, fbm1 = AL.fbm1;

  var R = {};
  var cv, ctx;

  R.init = function () {
    cv = document.createElement('canvas');
    ctx = cv.getContext('2d', { alpha: false });
    return cv;
  };
  R.resize = function (w, h) {
    cv.width = w; cv.height = h;
  };
  R.canvas = function () { return cv; };

  /* ---------- small helpers ---------- */
  /* Emits the canyon edge polyline into the current path (caller does beginPath). */
  function traceWall(world, side, top, bottom, step) {
    var y = top, first = true;
    while (y < bottom) {
      var x = (side < 0 ? world.leftAt(y) : world.rightAt(y)) + world.detailAt(y, side) * side * 0.9;
      if (first) { ctx.moveTo(x, y); first = false; } else ctx.lineTo(x, y);
      y += step;
    }
  }

  /* The water between the two walls — used to cut the beam off at rock. */
  function traceInterior(world, top, bottom, step) {
    traceWall(world, -1, top, bottom, step);
    var y = bottom;
    while (y > top) {
      ctx.lineTo(world.rightAt(y) + world.detailAt(y, 1) * 0.9, y);
      y -= step;
    }
    ctx.closePath();
  }

  /* body along a spine, half-width given by fn(i/n). the outline is a smooth
   * closed curve through the ring of flank points, so the head rounds off blunt
   * and the tail narrows to a peduncle instead of reading as a cut triangle. */
  function spineBody(sp, wFn) {
    var n = sp.length / 2, i, L = [], R = [];
    for (i = 0; i < n; i++) {
      var px = sp[i * 2], py = sp[i * 2 + 1];
      var ax = sp[Math.max(0, i * 2 - 2)], ay = sp[Math.max(1, i * 2 - 1)];
      var bx = sp[Math.min((n - 1) * 2, i * 2 + 2)], by = sp[Math.min(n * 2 - 1, i * 2 + 3)];
      var dx = bx - ax, dy = by - ay, dl = Math.sqrt(dx * dx + dy * dy) || 1;
      var w = wFn(i / (n - 1 || 1));
      L.push([px + (-dy / dl) * w, py + (dx / dl) * w]);
      R.push([px + (dy / dl) * w, py + (-dx / dl) * w]);
    }
    var ring = L, m;
    for (i = n - 1; i >= 0; i--) ring.push(R[i]);
    m = ring.length;
    ctx.beginPath();
    ctx.moveTo((ring[m - 1][0] + ring[0][0]) * 0.5, (ring[m - 1][1] + ring[0][1]) * 0.5);
    for (i = 0; i < m; i++) {
      var cur = ring[i], nxt = ring[(i + 1) % m];
      ctx.quadraticCurveTo(cur[0], cur[1], (cur[0] + nxt[0]) * 0.5, (cur[1] + nxt[1]) * 0.5);
    }
    ctx.closePath();
  }

  /* ---------- the frame ---------- */
  /* opts.showPlayer === false hides the diver: used by the title attract loop,
   * where the water is lit by a lamp the player cannot see. */
  R.frame = function (world, p, cam, ppm, W, H, opts) {
    var showPlayer = !opts || opts.showPlayer !== false;
    var t = world.t;
    var top = cam.y - H / 2 / ppm, bottom = cam.y + H / 2 / ppm;
    var zone = world.zoneAt(p.y);
    var zm = world.zoneMix(p.y);
    var wCol = zone.water;

    /* ============ 1. water column (screen space) ============ */
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    var g = ctx.createLinearGradient(0, 0, 0, H);
    var deep = mix(wCol, [0, 0, 0], 0.55), near = mix(wCol, [255, 255, 255], zm * 0.14);
    g.addColorStop(0, rgba(mix(near, [255, 255, 255], clamp((zm - 0.88) * 1.5, 0, 0.22)), 1));
    g.addColorStop(0.55, rgba(near, 1));
    g.addColorStop(1, rgba(deep, 1));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    /* ============ 2. distant ridges, slow parallax ============ */
    ctx.setTransform(ppm, 0, 0, ppm, W / 2 - cam.x * ppm * 0.42, H / 2 - cam.y * ppm * 0.42);
    for (var layer = 0; layer < 2; layer++) {
      var k = layer ? 0.72 : 0.45, seed = layer * 91.3;
      ctx.fillStyle = rgba(mix(wCol, [0, 0, 0], layer ? 0.68 : 0.82), 1);
      ctx.beginPath();
      ctx.moveTo(-60, bottom + 200);
      for (var yy = top - 20; yy < bottom + 20; yy += 2.2) {
        var rx = world.centerAt(yy) - world.halfAt(yy) * (2.4 + layer * 0.8) +
          fbm1(yy * 0.02 + seed, 4) * 9;
        ctx.lineTo(rx, yy + Math.sin(yy * 0.05 + seed) * 3 * k);
      }
      ctx.lineTo(-60, bottom + 200);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(120, bottom + 200);
      for (var y2 = top - 20; y2 < bottom + 20; y2 += 2.2) {
        var r2 = world.centerAt(y2) + world.halfAt(y2) * (2.4 + layer * 0.8) +
          fbm1(y2 * 0.02 + seed + 30, 4) * 9;
        ctx.lineTo(r2, y2 + Math.cos(y2 * 0.045 + seed) * 3 * k);
      }
      ctx.lineTo(120, bottom + 200);
      ctx.closePath();
      ctx.fill();
    }

    /* ============ 3. marine snow (parallax flecks) ============ */
    ctx.globalCompositeOperation = 'lighter';
    for (var d = 0; d < world.detritus.length; d++) {
      var dp = world.detritus[d];
      if (dp.y < top - 6 || dp.y > bottom + 6) continue;
      var a = 0.05 + dp.z * 0.16;
      ctx.fillStyle = rgba(zone.glow, a);
      var rr = dp.r * (0.4 + dp.z) * (1 + 0.25 * Math.sin(t * 1.7 + dp.ph));
      ctx.beginPath();
      ctx.arc(dp.x + Math.sin(t * 0.4 + dp.ph) * 0.6, dp.y + Math.cos(t * 0.3 + dp.ph) * 0.5, rr, 0, TAU);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';

    /* ============ 4. full-depth transform for everything solid ============ */
    ctx.setTransform(ppm, 0, 0, ppm, W / 2 - cam.x * ppm, H / 2 - cam.y * ppm);

    /* current streaks */
    ctx.globalCompositeOperation = 'lighter';
    for (var c = 0; c < world.curs.length; c++) {
      var cu = world.curs[c];
      if (cu.y > bottom || cu.y + cu.h < top) continue;
      var st = Math.abs(cu.v);
      for (var s = 0; s < 16; s++) {
        var sy = cu.y + ((s * 137.5 + t * cu.v * 9) % cu.h);
        if (sy < top || sy > bottom) continue;
        var sx = world.leftAt(sy) + ((s * 61.7 + t * cu.v * 22) % Math.max(2, world.rightAt(sy) - world.leftAt(sy)));
        ctx.strokeStyle = rgba(zone.glow, 0.05 + st * 0.09);
        ctx.lineWidth = 0.1;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + cu.v * 3.6, sy);
        ctx.stroke();
      }
    }
    ctx.globalCompositeOperation = 'source-over';

    /* ============ 5. canyon walls, revealed only by the lamp ============ */
    var lamp = { x: p.x, y: p.y, r: p.lampR };
    var step = 1.1;
    var lr = lamp.r * 1.25;
    var warm = p.flare > 0.4 ? [255, 226, 170] : [210, 226, 246];
    for (var side = -1; side <= 1; side += 2) {
      /* rock mass */
      ctx.save();
      ctx.beginPath();
      traceWall(world, side, top - 12, bottom + 12, step);
      ctx.lineTo(side < 0 ? -80 : 140, bottom + 20);
      ctx.lineTo(side < 0 ? -80 : 140, top - 20);
      ctx.closePath();
      ctx.fillStyle = rgba(mix(zone.rock, [0, 0, 0], 0.45), 1);
      ctx.fill();

      /* light spilling across the rock face, inside the same clip */
      ctx.clip();
      ctx.globalCompositeOperation = 'lighter';
      var lg = ctx.createRadialGradient(lamp.x, lamp.y, 0, lamp.x, lamp.y, lr);
      lg.addColorStop(0, rgba(warm, 0.36));
      lg.addColorStop(0.35, rgba(warm, 0.15));
      lg.addColorStop(1, rgba(warm, 0));
      ctx.fillStyle = lg;
      ctx.fillRect(lamp.x - lr, lamp.y - lr, lr * 2, lr * 2);

      /* mineral veins that only exist where the beam lands */
      for (var vi = 0; vi < 30; vi++) {
        var vy = top - 10 + ((vi * 7.3 + 3) % Math.max(12, bottom - top + 20));
        var vx = (side < 0 ? world.leftAt(vy) : world.rightAt(vy)) + side * (0.4 + (vi % 3) * 0.55);
        var dd = Math.hypot(vx - lamp.x, vy - lamp.y);
        if (dd > lr) continue;
        ctx.fillStyle = rgba(vi % 4 === 0 ? [130, 95, 225] : [90, 175, 215], 0.13 * (1 - dd / lr));
        ctx.beginPath();
        ctx.ellipse(vx, vy, 0.9 + (vi % 5) * 0.35, 0.16, vi * 0.7, 0, TAU);
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.restore();

      /* wet rim: dim everywhere, hot only where the lamp touches the edge */
      ctx.save();
      ctx.beginPath();
      traceWall(world, side, top - 12, bottom + 12, step);
      ctx.lineWidth = 0.15;
      ctx.strokeStyle = rgba(zone.glow, 0.09);
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.rect(lamp.x - lr, lamp.y - lr, lr * 2, lr * 2);
      ctx.clip();
      ctx.beginPath();
      traceWall(world, side, top - 12, bottom + 12, step);
      ctx.lineWidth = 0.1;
      ctx.strokeStyle = rgba([200, 235, 255], 0.42);
      ctx.stroke();
      ctx.restore();
    }

    /* ============ 6. kelp ============ */
    for (var ki = 0; ki < world.kelps.length; ki++) {
      var kp = world.kelps[ki];
      if (kp.y < top - 4 || kp.y - kp.h > bottom) continue;
      var dl2 = Math.hypot(kp.x - lamp.x, kp.y - lamp.y * 0.6);
      var klit = clamp(0.35 + 7 / (dl2 + 5), 0, 1);
      var leaf = mix([14, 58, 50], zone.glow, 0.1 + klit * 0.16);
      /* stipe as a tapering ribbon, not a round-capped stroke */
      var pxs = [], pys = [], pws = [];
      for (var sgi = 0; sgi <= kp.seg; sgi++) {
        var ku = sgi / kp.seg;
        pxs.push(kp.x + Math.sin(t * 1.15 + kp.ph + ku * 3.2) * kp.amp * ku);
        pys.push(kp.y - ku * kp.h);
        pws.push(kp.w * (1 - ku * 0.72) * 0.5);
      }
      ctx.beginPath();
      ctx.moveTo(pxs[0] - pws[0], pys[0]);
      for (sgi = 1; sgi < pxs.length; sgi++) ctx.lineTo(pxs[sgi] - pws[sgi], pys[sgi]);
      for (sgi = pxs.length - 1; sgi >= 0; sgi--) ctx.lineTo(pxs[sgi] + pws[sgi], pys[sgi]);
      ctx.closePath();
      ctx.fillStyle = rgba(mix(leaf, [0, 0, 0], 0.45), clamp(0.55 + 5 / (dl2 + 4), 0.14, 0.8));
      ctx.fill();
      /* blades: long leaves alternating off the stipe */
      for (sgi = 1; sgi < pxs.length; sgi++) {
        if (sgi % 2) continue;
        var bl = kp.h / kp.seg * (1.6 + AL.hash1(sgi * 3.1 + kp.ph) * 1.4);
        var bside = sgi % 4 === 0 ? 1 : -1;
        var bax = pxs[sgi], bay = pys[sgi];
        var bend = bl * 0.55 * bside;
        ctx.beginPath();
        ctx.moveTo(bax, bay);
        ctx.quadraticCurveTo(bax + bend, bay - bl * 0.55, bax + bend * 1.5 + Math.sin(t * 1.3 + sgi) * 0.3, bay - bl);
        ctx.quadraticCurveTo(bax + bend * 0.4, bay - bl * 0.6, bax + pws[sgi] * 1.2, bay - bl * 0.12);
        ctx.closePath();
        ctx.fillStyle = rgba(leaf, clamp(0.3 + 4 / (dl2 + 4), 0.1, 0.62));
        ctx.fill();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = rgba([70, 220, 180], clamp(0.14 - dl2 * 0.003, 0.02, 0.16));
        ctx.lineWidth = 0.04;
        ctx.beginPath();
        ctx.moveTo(bax, bay);
        ctx.quadraticCurveTo(bax + bend * 0.7, bay - bl * 0.55, bax + bend * 1.4, bay - bl * 0.95);
        ctx.stroke();
        ctx.globalCompositeOperation = 'source-over';
      }
    }

    /* ============ 7. vent plumes ============ */
    ctx.globalCompositeOperation = 'lighter';
    for (var v = 0; v < world.vents.length; v++) {
      var vt = world.vents[v];
      if (vt.y < top - 4 || vt.y - vt.h > bottom + 4) continue;
      glow(ctx, vt.x, vt.y, vt.w * 2.1, [255, 150, 70], 0.1, 0.18);
      var pg = ctx.createLinearGradient(0, vt.y, 0, vt.y - vt.h);
      pg.addColorStop(0, rgba([255, 170, 90], 0.11));
      pg.addColorStop(0.34, rgba([255, 130, 80], 0.05));
      pg.addColorStop(0.72, rgba([230, 120, 95], 0.016));
      pg.addColorStop(1, rgba([220, 120, 90], 0));
      ctx.fillStyle = pg;
      /* narrow at the mouth, spreading and dissolving as it climbs, with a noisy
       * edge — a straight column reads as a painted slab, not hot water */
      ctx.beginPath();
      var SEG = 9, psf, phalf, pwob;
      for (var psi = 0; psi <= SEG; psi++) {
        psf = psi / SEG;
        phalf = vt.w * (0.42 + psf * 1.45);
        pwob = AL.noise1(psf * 3.4 + t * 0.55 + vt.ph) * vt.w * (0.2 + psf * 0.85);
        var plx = vt.x - phalf + pwob, ply = vt.y - psf * vt.h;
        if (psi === 0) ctx.moveTo(plx, ply); else ctx.lineTo(plx, ply);
      }
      for (psi = SEG; psi >= 0; psi--) {
        psf = psi / SEG;
        phalf = vt.w * (0.42 + psf * 1.45);
        pwob = AL.noise1(psf * 3.4 + t * 0.55 + vt.ph + 13.7) * vt.w * (0.2 + psf * 0.85);
        ctx.lineTo(vt.x + phalf + pwob, vt.y - psf * vt.h);
      }
      ctx.closePath();
      ctx.fill();
      for (var bi = 0; bi < 22; bi++) {
        var bt = (t * (0.55 + (bi % 5) * 0.13) + bi * 0.29) % 1;
        var bx = vt.x + Math.sin(bi * 2.1 + t * 2.3 + bt * 5) * vt.w * (0.25 + bt * 0.85);
        var by = vt.y - bt * vt.h;
        ctx.fillStyle = rgba([255, 210, 160], 0.34 * (1 - bt));
        ctx.beginPath();
        ctx.arc(bx, by, 0.05 + bt * 0.32, 0, TAU);
        ctx.fill();
      }
    }
    ctx.globalCompositeOperation = 'source-over';

    /* ============ 8. plankton ============ */
    ctx.globalCompositeOperation = 'lighter';
    for (var mi = 0; mi < world.motes.length; mi++) {
      var mo = world.motes[mi];
      if (mo.y < top - 3 || mo.y > bottom + 3) continue;
      var pul = 0.72 + 0.28 * Math.sin(mo.ph * 1.8);
      var mc = mo.rich ? [255, 226, 150] : [140, 250, 235];
      ctx.fillStyle = rgba(mc, 0.95 * pul);
      ctx.beginPath();
      ctx.arc(mo.x, mo.y, mo.r * pul, 0, TAU);
      ctx.fill();
      if (mo.rich) {
        ctx.fillStyle = rgba(mc, 0.2);
        ctx.beginPath();
        ctx.arc(mo.x, mo.y, mo.r * 3.4 * pul, 0, TAU);
        ctx.fill();
      }
    }
    ctx.globalCompositeOperation = 'source-over';

    /* ============ 8b. the lamp cone ============ */
    /* drawn under every animal: light fills the water, creatures occlude it.
     * painting it on top turned anything near the beam into a pale blob. */
    if (showPlayer) drawBeam(p, world, t, top, bottom);

    /* ============ 9. jellyfish ============ */
    for (var ji = 0; ji < world.jellies.length; ji++) {
      var j = world.jellies[ji];
      if (j.y < top - 8 || j.y > bottom + 8) continue;
      var jc = AL.hsl(j.hue, 0.85, 0.58);
      var jl = clamp(1 - Math.hypot(j.x - lamp.x, j.y - lamp.y) / (lamp.r * 2.1), 0, 1);
      ctx.globalCompositeOperation = 'lighter';
      glow(ctx, j.x, j.y + j.r * 0.4, j.lamp * (0.7 + j.pulse * 0.6), jc, 0.1 + j.pulse * 0.08, 0);
      ctx.globalCompositeOperation = 'source-over';

      /* tentacles first so the bell sits on top of them */
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineWidth = 0.045;
      for (var ti = 0; ti < 14; ti++) {
        var ta = (ti / 13 - 0.5) * 2;
        var tox = j.x + ta * j.r * 0.92;
        var len = j.r * (2.4 + (ti % 4) * 0.7) * (1 + j.pulse * 0.25);
        var sway = Math.sin(t * 1.5 + ti * 0.9 + j.ph) * j.r * (0.45 + Math.abs(ta) * 0.3);
        ctx.strokeStyle = rgba(mix(jc, [255, 255, 255], 0.3), 0.1 + jl * 0.22);
        ctx.beginPath();
        ctx.moveTo(tox, j.y + j.r * 0.1);
        ctx.bezierCurveTo(tox + sway * 0.4, j.y + len * 0.35, tox + sway, j.y + len * 0.7,
          tox + sway * 1.5, j.y + len);
        ctx.stroke();
      }
      /* oral arms: thick tapering ribbons */
      for (var oi = 0; oi < 4; oi++) {
        var ox = j.x + (oi - 1.5) * j.r * 0.42;
        var olen = j.r * (1.5 + (oi % 2) * 0.5);
        var osw = Math.sin(t * 1.9 + oi * 1.4 + j.ph) * j.r * 0.34;
        ctx.fillStyle = rgba(mix(jc, [255, 240, 255], 0.35), 0.16 + jl * 0.2);
        ctx.beginPath();
        ctx.moveTo(ox - j.r * 0.16, j.y);
        ctx.quadraticCurveTo(ox + osw * 0.5 - j.r * 0.05, j.y + olen * 0.6, ox + osw, j.y + olen);
        ctx.quadraticCurveTo(ox + osw * 0.5 + j.r * 0.09, j.y + olen * 0.6, ox + j.r * 0.16, j.y);
        ctx.closePath();
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';

      /* the bell: a dome with a scalloped skirt, filled like gel */
      ctx.save();
      ctx.translate(j.x, j.y);
      ctx.scale(1 + j.pulse * 0.14, 1 - j.pulse * 0.12);
      ctx.beginPath();
      ctx.ellipse(0, 0, j.r, j.r * 0.86, 0, Math.PI, TAU);
      for (var sc = 0; sc <= 6; sc++) {
        var sx = j.r - (sc / 6) * j.r * 2;
        var sy = j.r * (0.06 + Math.sin(sc * 1.9 + j.ph) * 0.05 + 0.05);
        if (sc === 0) ctx.lineTo(sx, sy);
        else ctx.quadraticCurveTo(sx + j.r * 0.167, sy + j.r * 0.2, sx, sy);
      }
      ctx.closePath();
      var jg = ctx.createRadialGradient(-j.r * 0.25, -j.r * 0.5, j.r * 0.1, 0, 0, j.r * 1.25);
      jg.addColorStop(0, rgba(mix(jc, [255, 255, 255], 0.55), 0.5 + jl * 0.3));
      jg.addColorStop(0.45, rgba(jc, 0.2 + jl * 0.18));
      jg.addColorStop(0.86, rgba(mix(jc, [255, 255, 255], 0.4), 0.34 + jl * 0.3));
      jg.addColorStop(1, rgba(jc, 0.06));
      ctx.fillStyle = jg;
      ctx.fill();
      ctx.lineWidth = 0.05;
      ctx.strokeStyle = rgba(mix(jc, [255, 255, 255], 0.7), 0.34 + jl * 0.4);
      ctx.stroke();
      /* inner organs read through the bell — this is what sells it as an animal */
      ctx.globalCompositeOperation = 'lighter';
      for (var gi = 0; gi < 4; gi++) {
        var ga = (gi / 4) * TAU + 0.4;
        ctx.fillStyle = rgba(mix(jc, [255, 210, 255], 0.5), 0.2 + jl * 0.28);
        ctx.beginPath();
        ctx.ellipse(Math.cos(ga) * j.r * 0.34, -j.r * 0.3 + Math.sin(ga) * j.r * 0.2,
          j.r * 0.2, j.r * 0.11, ga * 0.5, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
      ctx.globalCompositeOperation = 'source-over';
    }

    /* ============ 9b. fish schools ============ */
    for (var shi = 0; shi < world.schools.length; shi++) {
      var sh = world.schools[shi];
      if (sh.y < top - 6 || sh.y > bottom + 6) continue;
      drawSchool(sh, lamp, t);
    }

    /* ============ 10. urchins ============ */
    for (var ui = 0; ui < world.urchins.length; ui++) {
      var u = world.urchins[ui];
      if (u.y < top - 4 || u.y > bottom + 4) continue;
      var uc = u.hit > 0.05 ? [255, 240, 220] : [255, 90, 90];
      var ul = clamp(1 - Math.hypot(u.x - lamp.x, u.y - lamp.y) / (lamp.r * 2), 0, 1);
      ctx.globalCompositeOperation = 'lighter';
      glow(ctx, u.x, u.y, u.r * 3.4, uc, 0.12 + u.hit * 0.5, 0);
      ctx.globalCompositeOperation = 'source-over';
      /* spines: tapering triangles, so the field reads as a hazard not a asterisk */
      for (var si = 0; si < 26; si++) {
        var sa = (si / 26) * TAU + Math.sin(t * 1.4 + si) * 0.06;
        var sl = u.r * u.sp * (0.82 + AL.hash1(si * 5.7) * 0.36);
        var sw = u.r * 0.13;
        var snx = Math.cos(sa + Math.PI / 2), sny = Math.sin(sa + Math.PI / 2);
        var scx = Math.cos(sa), scy = Math.sin(sa);
        ctx.beginPath();
        ctx.moveTo(u.x + snx * sw, u.y + sny * sw);
        ctx.lineTo(u.x - snx * sw, u.y - sny * sw);
        ctx.lineTo(u.x + scx * sl, u.y + scy * sl);
        ctx.closePath();
        ctx.fillStyle = rgba(mix([28, 6, 16], uc, 0.18 + ul * 0.3), 0.95);
        ctx.fill();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = rgba(uc, 0.28 + ul * 0.45);
        ctx.beginPath();
        ctx.arc(u.x + scx * sl, u.y + scy * sl, u.r * 0.06, 0, TAU);
        ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
      }
      var ug = ctx.createRadialGradient(u.x - u.r * 0.3, u.y - u.r * 0.35, u.r * 0.1, u.x, u.y, u.r);
      ug.addColorStop(0, rgba(mix([70, 20, 40], uc, 0.25 + ul * 0.4), 1));
      ug.addColorStop(0.6, rgba([32, 9, 20], 1));
      ug.addColorStop(1, rgba([12, 3, 9], 1));
      ctx.beginPath();
      ctx.arc(u.x, u.y, u.r * 0.72, 0, TAU);
      ctx.fillStyle = ug;
      ctx.fill();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = rgba(uc, 0.55 + u.hit * 0.4);
      ctx.beginPath();
      ctx.arc(u.x, u.y, u.r * 0.16, 0, TAU);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }

    /* ============ 11. hunters ============ */
    for (var pi = 0; pi < world.preds.length; pi++) {
      var pr = world.preds[pi];
      if (pr.y < top - 14 || pr.y > bottom + 14) continue;
      drawPredator(pr, lamp, t);
    }

    /* ============ 12. particles ============ */
    ctx.globalCompositeOperation = 'lighter';
    for (var qi = 0; qi < world.parts.length; qi++) {
      var q = world.parts[qi];
      var life = 1 - q.life / q.max;
      if (life <= 0) continue;
      if (q.k === 'ring') {
        ctx.strokeStyle = rgba(q.c, life * 0.5);
        ctx.lineWidth = 0.05 + life * 0.12;
        ctx.beginPath();
        ctx.arc(q.x, q.y, q.r, 0, TAU);
        ctx.stroke();
      } else {
        ctx.fillStyle = rgba(q.c, life * 0.9);
        ctx.beginPath();
        ctx.arc(q.x, q.y, q.r * (0.4 + life * 0.8), 0, TAU);
        ctx.fill();
      }
    }
    ctx.globalCompositeOperation = 'source-over';

    /* ============ 13. the diver and the beam ============ */
    if (showPlayer) drawPlayer(p, world, t, top, bottom);

    /* ============ 14. surface ============ */
    if (top < 46) {
      ctx.globalCompositeOperation = 'lighter';
      var sg = ctx.createLinearGradient(0, -40, 0, 6);
      sg.addColorStop(0, rgba([220, 250, 255], clamp((46 - top) / 46, 0, 1) * 0.6));
      sg.addColorStop(1, rgba([120, 220, 255], 0));
      ctx.fillStyle = sg;
      ctx.fillRect(-100, -40, 360, 46);
      for (var wn = 0; wn < 3; wn++) {
        ctx.strokeStyle = rgba([230, 252, 255], 0.16 + wn * 0.05);
        ctx.lineWidth = 0.1;
        ctx.beginPath();
        for (var wx = -20; wx < 82; wx += 1.5) {
          var wyy = Math.sin(wx * 0.35 + t * (1.1 + wn * 0.4)) * (0.5 + wn * 0.4) - wn * 0.8;
          if (wx === -20) ctx.moveTo(wx, wyy); else ctx.lineTo(wx, wyy);
        }
        ctx.stroke();
      }
      ctx.globalCompositeOperation = 'source-over';
    }

    /* ============ 15. water column haze toward the edges ============ */
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    var hz = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.18, W / 2, H / 2, Math.max(W, H) * 0.72);
    hz.addColorStop(0, 'rgba(0,0,0,0)');
    hz.addColorStop(1, rgba(mix([0, 0, 0], wCol, 0.35 - zm * 0.2), 0.82));
    ctx.fillStyle = hz;
    ctx.fillRect(0, 0, W, H);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    return cv;
  };

  /* ---------- hunters: solid flesh, lamp-lit rims, one silhouette per species ---------- */
  function tangentAt(sp, n, i) {
    var a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    var dx = sp[b * 2] - sp[a * 2], dy = sp[b * 2 + 1] - sp[a * 2 + 1];
    var l = Math.hypot(dx, dy) || 1;
    return [dx / l, dy / l];
  }

  /* a swept membrane fin growing off spine node i toward one side */
  function membrane(sp, n, i, r, side, w, back, col, alpha, litEdge) {
    var tg = tangentAt(sp, n, i);
    var nx = -tg[1] * side, ny = tg[0] * side;
    var bx = sp[i * 2], by = sp[i * 2 + 1];
    ctx.beginPath();
    ctx.moveTo(bx + tg[0] * r * 0.5, by + tg[1] * r * 0.5);
    ctx.quadraticCurveTo(bx + nx * w * 0.7, by + ny * w * 0.7,
      bx - tg[0] * back + nx * w * 0.3, by - tg[1] * back + ny * w * 0.3);
    ctx.quadraticCurveTo(bx + nx * w * 0.1, by + ny * w * 0.1, bx - tg[0] * r * 0.5, by - tg[1] * r * 0.5);
    ctx.closePath();
    ctx.fillStyle = rgba(col, alpha);
    ctx.fill();
    /* the membrane is thin, so its leading edge lights up like a lit sail */
    ctx.lineWidth = 0.035;
    ctx.strokeStyle = rgba(mix(col, [215, 244, 255], 0.55), alpha * (0.35 + litEdge));
    ctx.stroke();
  }

  function drawSchool(sh, lamp, t) {
    var fl = sh.fish;
    var ang = Math.atan2(sh.vy, sh.vx || 0.4);
    var sc = AL.hsl(sh.hue, 0.5, 0.74);
    var lit = clamp(1 - Math.hypot(sh.x - lamp.x, sh.y - lamp.y) / (lamp.r * 2), 0, 1);
    var a = clamp(0.22 + lit * 0.55 + sh.spook * 0.2, 0, 1);
    ctx.globalCompositeOperation = 'lighter';
    glow(ctx, sh.x, sh.y, 6, sc, 0.04 + sh.spook * 0.07, 0);
    ctx.globalCompositeOperation = 'source-over';
    for (var i = 0; i < fl.length; i++) {
      var f = fl[i];
      var fxp = sh.x + f.ox, fyp = sh.y + f.oy + Math.sin(t * 1.6 + f.ph) * 0.22;
      ctx.save();
      ctx.translate(fxp, fyp);
      ctx.rotate(ang + Math.sin(t * 5.5 + f.ph) * 0.16);
      var L = 0.44, Wd = 0.155;
      ctx.beginPath();
      ctx.moveTo(L, 0);
      ctx.quadraticCurveTo(L * 0.15, -Wd, -L * 0.6, -Wd * 0.4);
      ctx.lineTo(-L, -Wd * 0.95);
      ctx.lineTo(-L * 0.7, 0);
      ctx.lineTo(-L, Wd * 0.95);
      ctx.lineTo(-L * 0.6, Wd * 0.4);
      ctx.quadraticCurveTo(L * 0.15, Wd, L, 0);
      ctx.closePath();
      ctx.fillStyle = rgba(mix(sc, [255, 255, 255], lit * 0.35), a);
      ctx.fill();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = rgba([235, 252, 255], a * (0.25 + sh.spook * 0.5));
      ctx.beginPath();
      ctx.arc(L * 0.45, -Wd * 0.18, 0.045, 0, TAU);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      ctx.restore();
    }
  }

  /* half-width through a handful of control points — a real fish silhouette is
   * built from a table, not a formula, because depth hunters are not spindle-shaped */
  function profile(pts, u) {
    var n = pts.length / 2, i = 1;
    while (i < n - 1 && u > pts[i * 2]) i++;
    var u0 = pts[(i - 1) * 2], w0 = pts[(i - 1) * 2 + 1], u1 = pts[i * 2], w1 = pts[i * 2 + 1];
    return w0 + (w1 - w0) * clamp((u - u0) / ((u1 - u0) || 1), 0, 1);
  }

  var SHAPES = {
    /* narrow snout, deepest body just behind the head, then a thin tail root */
    ghoul: [0, 0.34, 0.07, 0.74, 0.26, 1.02, 0.5, 0.78, 0.74, 0.4, 0.9, 0.16, 1, 0.06],
    /* slender everywhere, whip tail: an eel that never really narrows until the end */
    viper: [0, 0.4, 0.16, 0.7, 0.45, 0.66, 0.72, 0.46, 0.9, 0.24, 1, 0.05],
    /* filter feeder: a broad low disc forward, tapering back into a tail */
    sifter: [0, 0.4, 0.2, 1.26, 0.42, 1.08, 0.68, 0.56, 0.88, 0.24, 1, 0.06]
  };

  function drawPredator(pr, lamp, t) {
    var sp = pr.spine, n = sp.length / 2;
    var alarm = pr.alarm, kind = pr.kind, base = pr.sp.col;
    var hx = sp[0], hy = sp[1];
    var lit = clamp(1 - Math.hypot(hx - lamp.x, hy - lamp.y) / (lamp.r * 1.9), 0, 1);
    var eye = alarm > 0.05 ? [255, 120 + alarm * 90, 90] : base;
    /* an animal in dark water is mostly black: the lamp catches a ridge of it and
     * the body falls away toward the tail, so the whole silhouette stays readable */
    var flesh = mix([3, 7, 13], base, 0.02 + lit * 0.09);
    var hi = mix(flesh, base, 0.12 + lit * 0.3);
    var membraneC = mix(flesh, base, 0.16 + lit * 0.24);

    ctx.save();

    var tab = SHAPES[kind] || SHAPES.ghoul;
    var wFn = function (u) { return pr.r * profile(tab, u); };

    /* fins go down first so the body covers their roots */
    if (kind === 'sifter') {
      membrane(sp, n, 1, pr.r, 1, pr.r * 1.5, pr.r * 0.7, membraneC, 0.5, lit);
      membrane(sp, n, 1, pr.r, -1, pr.r * 1.5, pr.r * 0.7, membraneC, 0.5, lit);
    } else {
      membrane(sp, n, Math.max(1, (n * 0.35) | 0), pr.r, 1, pr.r * (kind === 'viper' ? 0.5 : 0.85), pr.r * 0.9, membraneC, 0.46, lit);
      membrane(sp, n, Math.max(1, (n * 0.35) | 0), pr.r, -1, pr.r * (kind === 'viper' ? 0.5 : 0.85), pr.r * 0.9, membraneC, 0.46, lit);
    }
    var li = n - 1, lt = tangentAt(sp, n, li);
    for (var lob = -1; lob <= 1; lob += 2) {
      var lnx = -lt[1] * lob, lny = lt[0] * lob;
      var TL = pr.r * (kind === 'viper' ? 1.1 : 1.5);
      ctx.beginPath();
      ctx.moveTo(sp[li * 2], sp[li * 2 + 1]);
      ctx.quadraticCurveTo(sp[li * 2] - lt[0] * TL * 0.5 + lnx * TL * 0.25,
        sp[li * 2 + 1] - lt[1] * TL * 0.5 + lny * TL * 0.25,
        sp[li * 2] - lt[0] * TL + lnx * TL * 0.8,
        sp[li * 2 + 1] - lt[1] * TL + lny * TL * 0.8);
        ctx.quadraticCurveTo(sp[li * 2] - lt[0] * TL * 0.45, sp[li * 2 + 1] - lt[1] * TL * 0.45,
        sp[li * 2] - lt[0] * TL * 0.1, sp[li * 2 + 1] - lt[1] * TL * 0.1);
      ctx.closePath();
      ctx.fillStyle = rgba(membraneC, 0.5);
      ctx.fill();
      ctx.lineWidth = 0.035;
      ctx.strokeStyle = rgba(mix(membraneC, [215, 244, 255], 0.5), 0.14 + lit * 0.4);
      ctx.stroke();
    }

    /* the body */
    spineBody(sp, wFn);
    var tx = sp[(n - 1) * 2], ty = sp[(n - 1) * 2 + 1];
    var bg = ctx.createLinearGradient(hx, hy, tx, ty);
    bg.addColorStop(0, rgba(hi, 1));
    bg.addColorStop(0.3, rgba(mix(flesh, hi, 0.6), 1));
    bg.addColorStop(0.68, rgba(flesh, 1));
    bg.addColorStop(1, rgba(mix(flesh, [0, 0, 0], 0.55), 1));
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.lineWidth = 0.05;
    ctx.strokeStyle = rgba(mix(hi, [225, 248, 255], 0.55), 0.05 + lit * 0.3 + alarm * 0.14);
    ctx.stroke();

    /* mackerel-style flank bars, only where the lamp actually reaches */
    ctx.globalCompositeOperation = 'lighter';
    if (lit > 0.05) {
      for (var bi = 2; bi < n - 1; bi += 2) {
        var bt2 = bi / (n - 1);
        var bg2 = tangentAt(sp, n, bi);
        var bw = wFn(bt2) * 0.86;
        ctx.strokeStyle = rgba(mix(base, [255, 255, 255], 0.3), (0.05 + lit * 0.11) * (1 - bt2 * 0.6));
        ctx.lineWidth = 0.05;
        ctx.beginPath();
        ctx.moveTo(sp[bi * 2] - bg2[1] * bw, sp[bi * 2 + 1] + bg2[0] * bw);
        ctx.lineTo(sp[bi * 2] + bg2[1] * bw * 0.4, sp[bi * 2 + 1] - bg2[0] * bw * 0.4);
        ctx.stroke();
      }
    }
    /* photophores down the back — the row of living pinlights that gives the
     * silhouette its spine, sitting on the flank edge rather than the centreline */
    for (var i = 1; i < n; i += 1) {
      var u = i / (n - 1);
      var pt = tangentAt(sp, n, i);
      var po = wFn(u) * 0.62;
      ctx.fillStyle = rgba(base, (0.4 - u * 0.3) * (0.55 + alarm * 0.6));
      ctx.beginPath();
      ctx.arc(sp[i * 2] - pt[1] * po, sp[i * 2 + 1] + pt[0] * po, pr.r * 0.11 * (1 - u * 0.5), 0, TAU);
      ctx.fill();
    }

    /* the lure — the first thing you see, always. a pinlight, not a lantern. */
    var ang = pr.ang;
    var lx = hx + Math.cos(ang) * pr.r * 1.7;
    var ly = hy + Math.sin(ang) * pr.r * 1.7;
    var wob = Math.sin(t * 3.4 + pr.ph) * pr.r * 0.55;
    lx += Math.cos(ang + Math.PI / 2) * wob;
    ly += Math.sin(ang + Math.PI / 2) * wob;
    ctx.strokeStyle = rgba(mix(base, [220, 240, 255], 0.4), 0.22 + lit * 0.2);
    ctx.lineWidth = 0.07;
    ctx.beginPath();
    ctx.moveTo(hx + Math.cos(ang) * pr.r * 0.5, hy + Math.sin(ang) * pr.r * 0.5);
    ctx.quadraticCurveTo((hx + lx) / 2 + wob * 0.5, (hy + ly) / 2 - wob * 0.4, lx, ly);
    ctx.stroke();
    glow(ctx, lx, ly, pr.r * (kind === 'sifter' ? 1.15 : 0.95) + alarm * pr.r * 0.5,
      kind === 'sifter' ? [255, 190, 120] : [170, 240, 255], 0.3, 0.5);
    for (var fi = 0; fi < 5; fi++) {
      var fa = ang + (fi - 2) * 0.5 + t * 0.9;
      ctx.strokeStyle = rgba([255, 240, 210], 0.1 + alarm * 0.12);
      ctx.lineWidth = 0.035;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx + Math.cos(fa) * pr.r * 0.9, ly + Math.sin(fa) * pr.r * 0.9);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';

    /* head: eyes, then a jaw that only opens when it commits */
    var fx = Math.cos(ang), fy = Math.sin(ang);
    var px = -fy, py = fx;
    for (var e = -1; e <= 1; e += 2) {
      var ex = hx + fx * pr.r * 0.42 + px * e * pr.r * 0.34;
      var ey = hy + fy * pr.r * 0.42 + py * e * pr.r * 0.34;
      ctx.fillStyle = rgba([3, 6, 10], 0.9);
      ctx.beginPath();
      ctx.arc(ex, ey, pr.r * 0.19, 0, TAU);
      ctx.fill();
      ctx.fillStyle = rgba(eye, 0.95);
      ctx.beginPath();
      ctx.arc(ex, ey, pr.r * 0.12, 0, TAU);
      ctx.fill();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = rgba([255, 255, 255], 0.7);
      ctx.beginPath();
      ctx.arc(ex - pr.r * 0.04, ey - pr.r * 0.05, pr.r * 0.045, 0, TAU);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }

    var jaw = pr.state === 'lunge' ? 0.55 + Math.sin(pr.ph * 2) * 0.3 : 0.12;
    if (jaw > 0.16) {
      var teeth = kind === 'sifter' ? 0 : 9;
      for (var s2 = -1; s2 <= 1; s2 += 2) {
        var oa = ang + s2 * (0.16 + jaw * 0.5);
        ctx.strokeStyle = rgba(mix(flesh, [0, 0, 0], 0.3), 0.9);
        ctx.lineWidth = 0.06;
        ctx.beginPath();
        ctx.moveTo(hx, hy);
        ctx.lineTo(hx + Math.cos(oa) * pr.r * 1.15, hy + Math.sin(oa) * pr.r * 1.15);
        ctx.stroke();
      }
      for (var tt = 0; tt < teeth; tt++) {
        var side = tt % 2 ? 1 : -1;
        var row = (tt / 2) | 0;
        var ta = ang + side * (0.1 + row * 0.13 * (0.4 + jaw));
        var tl = pr.r * (0.55 + row * 0.16);
        var tx = hx + Math.cos(ta) * tl, ty = hy + Math.sin(ta) * tl;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(tx + Math.cos(ta + side * 1.9) * pr.r * 0.3, ty + Math.sin(ta + side * 1.9) * pr.r * 0.3);
        ctx.lineTo(tx + Math.cos(ta + side * 1.1) * pr.r * 0.26, ty + Math.sin(ta + side * 1.1) * pr.r * 0.26);
        ctx.closePath();
        ctx.fillStyle = rgba([236, 248, 252], 0.62 + lit * 0.3);
        ctx.fill();
      }
    }
    if (kind === 'sifter') {
      /* filter feeder: cephalic horns and gill slits instead of teeth */
      for (var ch = -1; ch <= 1; ch += 2) {
        ctx.strokeStyle = rgba(mix(base, [255, 255, 255], 0.4), 0.4 + lit * 0.3);
        ctx.lineWidth = 0.09;
        ctx.beginPath();
        ctx.moveTo(hx + px * ch * pr.r * 0.3, hy + py * ch * pr.r * 0.3);
        ctx.quadraticCurveTo(hx + fx * pr.r * 0.9 + px * ch * pr.r * 0.5,
          hy + fy * pr.r * 0.9 + py * ch * pr.r * 0.5,
          hx + fx * pr.r * 1.5 + px * ch * pr.r * 0.2, hy + fy * pr.r * 1.5 + py * ch * pr.r * 0.2);
        ctx.stroke();
      }
      ctx.strokeStyle = rgba(base, 0.16 + lit * 0.2);
      ctx.lineWidth = 0.05;
      for (var gs = 0; gs < 4; gs++) {
        var gi = 2 + gs;
        if (gi >= n - 1) break;
        var gt = tangentAt(sp, n, gi);
        ctx.beginPath();
        ctx.moveTo(sp[gi * 2] - gt[1] * pr.r * 0.3, sp[gi * 2 + 1] + gt[0] * pr.r * 0.3);
        ctx.lineTo(sp[gi * 2] - gt[1] * pr.r * 0.75, sp[gi * 2 + 1] + gt[0] * pr.r * 0.75);
        ctx.stroke();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.restore();
  }

  /* ---------- the diver ---------- */
  /* ---------- the lamp beam: a volume of lit water, not a stroked triangle ---------- */
  function drawBeam(p, world, t, top, bottom) {
    var flare = p.flare, aim = p.aim, R2 = p.r;
    ctx.save();
    ctx.beginPath();
    traceInterior(world, top - 4, bottom + 4, 1.8);
    ctx.clip();
    var reach = p.lampR * (1.55 + flare * 1.15);
    var spread = 0.42 + flare * 0.3 + Math.sin(t * 7.3) * 0.012;
    var bc = flare > 0.4 ? [255, 226, 170] : [176, 222, 255];
    ctx.globalCompositeOperation = 'lighter';
    /* Overlapping slices with gaussian weights — a radial gradient only feathers
     * along the beam, so the cone needs angular falloff or its sides read as a
     * stroked triangle. */
    var NS = 11, hs = spread * 0.6, wsum = 0, ws = [], s, f;
    for (s = 0; s < NS; s++) {
      f = (s / (NS - 1)) * 2 - 1;
      ws[s] = Math.exp(-f * f * 1.6);
      wsum += ws[s];
    }
    var bg = ctx.createRadialGradient(p.x, p.y, R2 * 0.25, p.x, p.y, reach);
    bg.addColorStop(0, rgba(bc, 1));
    bg.addColorStop(0.24, rgba(bc, 0.7));
    bg.addColorStop(0.58, rgba(bc, 0.28));
    bg.addColorStop(1, rgba(bc, 0));
    ctx.fillStyle = bg;
    var peak = 0.3 + flare * 0.2;
    for (s = 0; s < NS; s++) {
      var fa = ((s / (NS - 1)) * 2 - 1) * spread;
      ctx.globalAlpha = clamp(peak * ws[s] / wsum, 0, 1);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.arc(p.x, p.y, reach, aim + fa - hs, aim + fa + hs);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    /* dust suspended in the beam */
    for (var i = 0; i < 46; i++) {
      var u = (i * 0.137 + t * 0.03) % 1;
      var a2 = aim + (AL.hash1(i * 7.1) - 0.5) * 1.5 * spread;
      var rr = u * reach;
      var dx2 = p.x + Math.cos(a2) * rr, dy2 = p.y + Math.sin(a2) * rr + Math.sin(t * 1.4 + i) * 0.25;
      ctx.fillStyle = rgba(bc, 0.42 * (1 - u) * (0.4 + AL.hash1(i * 3.3) * 0.6));
      ctx.beginPath();
      ctx.arc(dx2, dy2, 0.05 + u * 0.1, 0, TAU);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.restore();
  }

  function drawPlayer(p, world, t, top, bottom) {
    var flare = p.flare, aim = p.aim;
    var R2 = p.r, BR = p.r * 1.45;   /* drawn bigger than the collision radius so it reads */

    ctx.globalCompositeOperation = 'lighter';
    /* wake streaks */
    var tr = p.trail;
    for (var k = 2; k < tr.length; k += 2) {
      var age = k / tr.length;
      ctx.strokeStyle = rgba([140, 210, 255], 0.06 + age * 0.1);
      ctx.lineWidth = 0.04 + age * 0.1;
      ctx.beginPath();
      ctx.moveTo(tr[k - 2], tr[k - 1]);
      ctx.lineTo(tr[k], tr[k + 1]);
      ctx.stroke();
    }

    /* halo */
    glow(ctx, p.x, p.y, R2 * (3.2 + flare * 2.4), flare > 0.4 ? [255, 210, 150] : [190, 230, 255],
      0.16 + flare * 0.13, 0);

    /* the suit: solid panels with a lit edge, not an outline */
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(aim);
    var kick = Math.sin(p.body * 3.1) * 0.55;
    var suit = mix([16, 26, 38], [120, 190, 225], 0.1);
    var sgrad = ctx.createLinearGradient(0, -BR * 0.9, 0, BR * 0.9);
    sgrad.addColorStop(0, rgba(mix(suit, [210, 240, 255], 0.42), 1));
    sgrad.addColorStop(0.42, rgba(suit, 1));
    sgrad.addColorStop(1, rgba(mix(suit, [0, 0, 0], 0.62), 1));
    ctx.strokeStyle = rgba([150, 220, 255], 0.34);
    ctx.lineWidth = 0.045;

    /* legs and long fins, behind the torso */
    for (var lg = -1; lg <= 1; lg += 2) {
      var lk = kick * lg;
      ctx.beginPath();
      ctx.moveTo(-BR * 0.55, lg * BR * 0.16);
      ctx.quadraticCurveTo(-BR * 1.25, lg * BR * (0.3 + lk * 0.18), -BR * 1.55, lg * BR * (0.34 + lk * 0.4));
      ctx.lineTo(-BR * 2.35, lg * BR * (0.62 + lk * 0.62));
      ctx.lineTo(-BR * 1.62, lg * BR * (0.12 + lk * 0.2));
      ctx.closePath();
      ctx.fillStyle = rgba(mix(suit, [0, 0, 0], 0.35), 0.96);
      ctx.fill();
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.ellipse(0, 0, BR * 1.06, BR * 0.6, 0, 0, TAU);
    ctx.fillStyle = sgrad;
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(-BR * 0.62, -BR * 0.5, BR * 0.46, BR * 0.24, -0.24, 0, TAU);
    ctx.fillStyle = rgba(mix(suit, [180, 200, 210], 0.22), 1);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = rgba([8, 14, 22], 0.85);
    ctx.lineWidth = 0.07;
    ctx.beginPath();
    ctx.moveTo(-BR * 0.15, -BR * 0.55); ctx.lineTo(BR * 0.1, BR * 0.55);
    ctx.moveTo(-BR * 0.55, -BR * 0.4); ctx.lineTo(-BR * 0.25, BR * 0.5);
    ctx.stroke();

    /* helmet dome: glass with a warm face behind it */
    ctx.beginPath();
    ctx.arc(BR * 0.72, 0, BR * 0.5, 0, TAU);
    var hgrad = ctx.createRadialGradient(BR * 0.86, -BR * 0.16, BR * 0.05, BR * 0.72, 0, BR * 0.52);
    hgrad.addColorStop(0, rgba([255, 226, 170], 0.5));
    hgrad.addColorStop(0.55, rgba([40, 70, 95], 0.75));
    hgrad.addColorStop(1, rgba([10, 20, 30], 0.9));
    ctx.fillStyle = hgrad;
    ctx.fill();
    ctx.lineWidth = 0.05;
    ctx.strokeStyle = rgba([170, 235, 255], 0.55);
    ctx.stroke();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = rgba([235, 252, 255], 0.55);
    ctx.lineWidth = 0.05;
    ctx.beginPath();
    ctx.arc(BR * 0.72, 0, BR * 0.36, Math.PI * 1.05, Math.PI * 1.55);
    ctx.stroke();
    ctx.fillStyle = rgba([255, 240, 205], 0.5);
    ctx.beginPath();
    ctx.ellipse(BR * 0.8, -BR * 0.05, BR * 0.16, BR * 0.07, -0.2, 0, TAU);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    ctx.restore();

    /* lantern held out along the aim */
    var ax = p.x + Math.cos(aim) * BR * 1.7, ay = p.y + Math.sin(aim) * BR * 1.7;
    ctx.strokeStyle = rgba([120, 170, 200], 0.6);
    ctx.lineWidth = 0.09;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y); ctx.lineTo(ax, ay); ctx.stroke();
    ctx.globalCompositeOperation = 'lighter';
    glow(ctx, ax, ay, R2 * (1.6 + flare * 2.2), [255, 236, 200], 0.75, 0.95);
    if (flare > 0.15) {
      glow(ctx, ax, ay, R2 * (4.5 + flare * 7), [255, 220, 160], 0.11 * flare, 0);
      for (var sp2 = 0; sp2 < 6; sp2++) {
        var sa = aim + (sp2 - 2.5) * 0.42 + t * 0.6;
        ctx.strokeStyle = rgba([255, 230, 190], 0.12 * flare);
        ctx.lineWidth = 0.04;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(ax + Math.cos(sa) * R2 * (3 + flare * 6), ay + Math.sin(sa) * R2 * (3 + flare * 6));
        ctx.stroke();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  AL.Render = R;
})(window.AL);
