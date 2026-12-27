/* Capture the documentation screenshots from the real build, so the images in the
   README always come from code that passes the tests.

   Manual tool — it is not part of CI, because software GL needs a few seconds per
   frame and a shoot is five pages worth of patience.

     node tests/shots.mjs                       -> docs/assets
     node tests/shots.mjs ../scratch/shots      -> anywhere else (keeps the repo clean)
     CHROME_PATH=/path/to/chrome node tests/shots.mjs

   Scenes are seeded through the same module the spawner uses, never by editing the
   frame, so lighting, bloom and the lamp mask are the shipped ones. */
import { chromium } from 'playwright';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, resolve, join } from 'node:path';
import { mkdirSync } from 'node:fs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(root, process.argv[2] || 'docs/assets');
const url = pathToFileURL(resolve(root, 'index.html')).href;
const LONG = 240_000;
const QUALITY = 90;

mkdirSync(out, { recursive: true });

const wait = async (page, fn, ms = LONG) => {
  try { await page.waitForFunction(fn, null, { timeout: ms }); return true; } catch { return false; }
};

/* updPlayer receives the world, so one wrapper makes the private state observable */
const HOOK = () => {
  window.__frames = 0;
  const r = AL.PostFX.render.bind(AL.PostFX);
  AL.PostFX.render = function (src, p) { window.__lastP = p; window.__frames++; return r(src, p); };
  const u = AL.E.updPlayer;
  AL.E.updPlayer = function (p, dt, i, w, fx) {
    window.__p = p; window.__i = i; window.__w = w; return u(p, dt, i, w, fx);
  };
};

/* The spawner is too slow to wait out under software rendering, so the scene is topped
   up through the same factories it uses — at natural density, and off the camera. Pack
   ninety motes into one lamp radius and the bloom turns the shot into bokeh soup. */
const seedScene = (page, preds) => page.evaluate((nPred) => {
  const p = window.__p, w = window.__w;
  const kinds = ['ghoul', 'viper', 'ghoul', 'sifter', 'viper', 'ghoul'];
  for (let i = 0; i < nPred; i++) {
    const a = 0.35 + i * (6.283 / nPred);
    const d = 9 + (i % 3) * 3.2;
    w.preds.push(AL.E.makePredator(p.x + Math.cos(a) * d, p.y - 4 + Math.sin(a) * d * 0.8,
      kinds[i % kinds.length]));
  }
  w.jellies.push(AL.E.makeJelly(p.x - 11, p.y - 13), AL.E.makeJelly(p.x + 9, p.y - 19));
  for (let i = 0; i < 4; i++) {
    const uy = p.y + AL.rand(-22, 10);
    const side = i % 2 ? w.rightAt(uy) - 1.6 : w.leftAt(uy) + 1.6;
    w.urchins.push(AL.E.makeUrchin(side, uy, i % 2));
  }
  for (let s = 0; s < 2; s++) {
    const sy = p.y + AL.rand(-20, 6);
    w.schools.push(AL.E.makeSchool(p.x + AL.rand(-12, 12), sy));
  }
  for (let m = 0; m < 22; m++) {
    const my = p.y + AL.rand(-26, 12);
    const mx = AL.rand(w.leftAt(my) + 1, w.rightAt(my) - 1);
    /* a bloom right on the lamp reads as a blown disc, not as plankton */
    if (Math.hypot(mx - p.x, my - p.y) < 7) continue;
    w.motes.push(AL.E.makeMote(mx, my, m % 16 === 0));
  }
}, preds);

const shot = async (page, name) => {
  await page.screenshot({ path: join(out, name), type: 'jpeg', quality: QUALITY });
  console.log('  wrote ' + name);
};

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--no-sandbox']
});

/* -------------------------------------------------------------- desktop scenes */
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 } });
  const page = await ctx.newPage();
  await page.goto(url, { waitUntil: 'load' });
  if (!await wait(page, () => window.AL && AL.G && AL.G.mode === 'title')) throw new Error('title never booted');
  await page.evaluate(HOOK);
  await wait(page, () => window.__frames > 1);
  await shot(page, 'title-screen.jpg');

  await page.click('#start');
  if (!await wait(page, () => AL.G.mode === 'play' && window.__p && __p.fuel > 50)) throw new Error('play never started');
  await seedScene(page, 6);
  await wait(page, () => __w.preds.length >= 6 && window.__frames > 4);
  await wait(page, () => __p.flare < 0.05);
  await shot(page, 'hunters.jpg');

  /* the flare ramp is input-driven, so hold the real key instead of faking the value */
  await page.keyboard.down('Space');
  const hot = await wait(page, () => __p.flare > 0.92, 60_000);
  await wait(page, () => __frames > 1);
  await shot(page, 'gameplay-flare.jpg');
  await page.keyboard.up('Space');
  if (!hot) console.warn('  note: flare never reached full — the shot is a partial beam');
  await ctx.close();
}

/* ---------------------------------------------------------------- phone scenes */
for (const [name, w, h] of [['mobile-portrait.jpg', 390, 844], ['mobile-landscape.jpg', 844, 390]]) {
  const ctx = await browser.newContext({
    viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true, isMobile: true
  });
  const page = await ctx.newPage();
  await page.goto(url, { waitUntil: 'load' });
  if (!await wait(page, () => window.AL && AL.G && AL.G.mode === 'title')) throw new Error('title never booted');
  await page.evaluate(HOOK);
  await page.tap('#start');
  if (!await wait(page, () => AL.G.mode === 'play' && window.__p && __p.fuel > 50)) throw new Error('play never started');
  await seedScene(page, 4);
  await wait(page, () => __w.preds.length >= 4 && window.__frames > 4);
  await shot(page, name);
  await ctx.close();
}

await browser.close();
console.log('\nshots in ' + out);
