/* Headless smoke test. Boots the real page in Chromium with a software GL stack and
   walks the whole state machine, then reads back the composited framebuffer.

   It asserts structure and light, not frame rate: SwiftShader in CI renders at a few
   frames per second, so every wait is on game state, never on a fixed delay. */
import { chromium } from 'playwright';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const url = pathToFileURL(resolve(root, 'index.html')).href;
const LONG = 240_000;

const results = [];
const check = (name, pass, detail) => {
  results.push({ name, pass: !!pass, detail });
  console.log((pass ? '  pass  ' : '  FAIL  ') + name + (detail ? '  ' + detail : ''));
  return !!pass;
};

/* a state that never arrives is a failure, not a stack trace */
const wait = async (page, fn, ms = LONG) => {
  try { await page.waitForFunction(fn, null, { timeout: ms }); return true; } catch { return false; }
};

/* installed before the first frame so the private module state becomes observable */
const HOOK = () => {
  window.__frames = 0;
  const r = AL.PostFX.render.bind(AL.PostFX);
  AL.PostFX.render = function (src, p) { window.__lastP = p; window.__frames++; return r(src, p); };
  const u = AL.E.updPlayer;
  AL.E.updPlayer = function (p, dt, i, w, fx) { window.__p = p; window.__i = i; return u(p, dt, i, w, fx); };
};

const READBACK = () => {
  const gl = AL.PostFX.gl;
  const P = window.__lastP || { time: 2, threshold: 0.5, lampX: 640, lampY: 360, lampR: 300,
    zone: 0.1, danger: 0, heat: 0, flare: 0, exposure: 1.1, god: 0, caustic: 0, quality: 1, speed: 0 };
  AL.PostFX.render(AL.Render.canvas(), P);
  const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  const px = new Uint8Array(w * h * 4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  let s = 0, black = 0, white = 0, n = 0;
  for (let i = 0; i < px.length; i += 4 * 7) {
    const l = (px[i] + px[i + 1] + px[i + 2]) / 3;
    s += l; n++;
    if (l < 12) black++;
    if (l > 238) white++;
  }
  return { buf: w + 'x' + h, avg: +(s / n).toFixed(1), nearBlack: +(black / n).toFixed(3),
    blown: +(white / n).toFixed(3), err: gl.getError() };
};

/* CHROME_PATH reuses a browser you already have instead of the bundled download */
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--no-sandbox']
});

/* ---------------------------------------------------------------- desktop run */
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 160)); });
  page.on('requestfailed', r => errors.push('requestfailed: ' + r.url().slice(-60)));

  await page.goto(url, { waitUntil: 'load' });
  const booted = await wait(page, () => window.AL && AL.G && AL.G.mode === 'title');
  check('boots to the title screen', booted);
  if (booted) await page.evaluate(HOOK);

  const boot = booted && await page.evaluate(() => ({
    mode: AL.G.mode, postfx: AL.G.postfx, viewM: AL.G.viewM
  }));
  check('WebGL2 post chain initialised', boot && boot.postfx === true, JSON.stringify(boot));
  check('desktop view column is 30 m', boot && boot.viewM === 30, 'viewM ' + (boot && boot.viewM));

  if (booted) {
    const title = await page.evaluate(READBACK);
    check('title frame is lit', title.avg > 5 && title.err === 0, JSON.stringify(title));

    await page.click('#start');
    const playing = await wait(page, () => AL.G.mode === 'play' && window.__frames > 2);
    check('start enters play', playing);

    if (playing) {
      const play = await page.evaluate(READBACK);
      check('play frame is lit and not clipped',
        play.avg > 5 && play.blown < 0.06 && play.err === 0, JSON.stringify(play));

      await page.evaluate(() => { window.__p.fuel = 0.02; });
      const died = await wait(page, () => AL.G.mode === 'dead');
      const dead = died && await page.evaluate(() => ({
        mode: AL.G.mode, shown: !document.getElementById('over').classList.contains('hidden'),
        title: document.getElementById('over-title').textContent
      }));
      check('fuel exhaustion ends the run',
        died && dead.shown && dead.title === 'CONSUMED', JSON.stringify(dead));

      await page.click('#again');
      /* the player hook rebinds on the first tick of the new run, so wait through
       * the restart frame instead of reading the corpse of the last one */
      const restarted = await wait(page, () => AL.G.mode === 'play' && window.__p &&
        __p.alive === true && __p.fuel > 50) &&
        await page.evaluate(() => ({ mode: AL.G.mode, fuel: Math.round(__p.fuel) }));
      check('restart relights the lamp', restarted && restarted.fuel > 50, JSON.stringify(restarted));

      /* SURFACE is 0 m and the tick that crosses it closes the run */
      const surfaced = await wait(page, () => {
        if (AL.G.mode === 'play' && window.__p) __p.y = -1;
        return AL.G.mode === 'win';
      });
      const won = surfaced && await page.evaluate(() => ({
        mode: AL.G.mode, win: document.getElementById('over').classList.contains('win'),
        depth: document.getElementById('st-depth').textContent
      }));
      check('reaching the surface wins the run',
        surfaced && won.win === true && won.depth === '2400', JSON.stringify(won));
    }
  }
  check('desktop run produced no errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await ctx.close();
}

/* ----------------------------------------------------------------- phone run */
{
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 ' +
      '(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 160)); });

  await page.goto(url, { waitUntil: 'load' });
  const booted = await wait(page, () => window.AL && AL.G && AL.G.mode === 'title');
  check('phone boots', booted);
  if (booted) await page.evaluate(HOOK);

  const view = booted && await page.evaluate(() => ({
    viewM: AL.G.viewM, sideM: +(AL.G.viewM * innerWidth / innerHeight).toFixed(1),
    coarse: matchMedia('(hover:none) and (pointer:coarse)').matches,
    touchChart: getComputedStyle(document.querySelector('.k-touch')).display,
    pauseBtn: getComputedStyle(document.getElementById('pausebtn')).display,
    canvasGesture: getComputedStyle(document.getElementById('screen')).touchAction,
    reachable: (() => {
      const sc = document.getElementById('title');
      sc.scrollTop = sc.scrollHeight;
      return document.querySelector('.record-line').getBoundingClientRect().bottom <= innerHeight + 1 ||
        sc.scrollHeight > sc.clientHeight;
    })()
  }));
  check('portrait view widens the column', view && view.viewM > 40 && view.sideM >= 22, JSON.stringify(view));
  check('touch chart replaces the keyboard chart', view && view.coarse && view.touchChart !== 'none');
  check('pause button is available on touch', view && view.pauseBtn === 'block');
  check('canvas locks page gestures', view && view.canvasGesture === 'none');
  check('title content is reachable on a short screen', view && view.reachable);

  if (booted) {
    await page.tap('#start');
    const playing = await wait(page, () => AL.G.mode === 'play' && window.__frames > 2);
    check('tap starts the run', playing);

    if (playing) {
      const hud = await page.evaluate(() => {
        const b = ['mute', 'pausebtn', 'ticker', 'lamp', 'combo'].map(id => {
          const n = document.getElementById(id);
          return n && getComputedStyle(n).display !== 'none' ? n.getBoundingClientRect() : null;
        });
        const hits = [];
        for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) {
          if (!b[i] || !b[j]) continue;
          const w = Math.min(b[i].right, b[j].right) - Math.max(b[i].left, b[j].left);
          const h = Math.min(b[i].bottom, b[j].bottom) - Math.max(b[i].top, b[j].top);
          if (w > 1 && h > 1) hits.push(i + '/' + j);
        }
        return { hits, count: b.filter(Boolean).length };
      });
      check('HUD elements do not overlap', hud.hits.length === 0, JSON.stringify(hud));

      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 320, y: 220, id: 1 }] });
      const steered = await wait(page, () => window.__i &&
        __i.fingers === 1 && Math.abs(__i.ax) + Math.abs(__i.ay) > 0.2);
      const steer = steered && await page.evaluate(() => ({ ax: +__i.ax.toFixed(2), ay: +__i.ay.toFixed(2) }));
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      check('one finger steers toward itself', steered, JSON.stringify(steer));

      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart', touchPoints: [{ x: 130, y: 420, id: 1 }, { x: 260, y: 420, id: 2 }]
      });
      const flared = await wait(page, () => window.__i && __i.fingers >= 2 && __i.down === true);
      const flare = flared && await page.evaluate(() => ({ down: __i.down, flare: +__p.flare.toFixed(2) }));
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      check('two fingers flare', flared, JSON.stringify(flare));

      await page.tap('#pausebtn');
      const paused = await wait(page, () => AL.G.mode === 'pause', 90_000) &&
        await page.evaluate(() => ({ mode: AL.G.mode, fingers: __i.fingers }));
      await page.tap('#resume');
      const resumed = await wait(page, () => AL.G.mode === 'play', 90_000);
      check('pause button pauses and resumes', !!paused && paused.fingers === 0 && resumed,
        JSON.stringify(paused));

      const shot = await page.evaluate(READBACK);
      check('portrait frame is lit', shot.avg > 5 && shot.err === 0, JSON.stringify(shot));
    }
  }
  check('phone run produced no errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await ctx.close();
}

await browser.close();

const failed = results.filter(r => !r.pass);
console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
if (failed.length) {
  console.error('failed: ' + failed.map(f => f.name).join(', '));
  process.exit(1);
}
