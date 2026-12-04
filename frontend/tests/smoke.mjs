// End-to-end smoke test: core experience (Phase 2), Mnémo (Phase 5), doors/quiz/credits (Phase 6).
// Usage: node tests/smoke.mjs [baseUrl] [screenshotDir]
// Needs the dev server running (npm run dev) and a local Chrome or Edge.
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:5173/';
const OUT = process.argv[3] ?? 'test-results';
mkdirSync(OUT, { recursive: true });

const candidates = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];
const executablePath = candidates.find((p) => existsSync(p));
if (!executablePath) throw new Error('No Chrome/Edge found');

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text()}`);
});

const M = (fn, ...args) => page.evaluate(([f, a]) => new Function('m', 'a', `return (${f})(m, ...a)`)(window.__museum, a), [fn.toString(), args]);
const waitIdle = async () => {
  await page.waitForFunction(() => window.__museum && window.__museum.busy() === false, null, { timeout: 30000 });
  await sleep(300);
};
const shot = (name) => page.screenshot({ path: join(OUT, `${name}.png`) });

try {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForSelector('#enter-3d');
  await shot('01-intro');
  check('Intro screen shows both entry modes', (await page.locator('#enter-3d').isVisible()) && (await page.locator('#enter-list').isVisible()));

  await page.click('#enter-3d');
  await page.waitForFunction(() => !!window.__museum, null, { timeout: 30000 });
  await waitIdle();
  await sleep(1200);
  await shot('02-hall');
  let st = await M((m) => m.state());
  check('Visitor arrives in the central hall', st.location === 'hall', `location=${st.location}`);
  check('HUD shows the year and credits', (await page.locator('.hud-year-value').textContent()) === String(st.year) && (await page.locator('.hud-credits-value').textContent()) === '3');

  // Movement: hold W for 1.2 s.
  const p0 = await M((m) => m.player());
  await page.locator('#scene').focus();
  await page.keyboard.down('KeyW');
  await sleep(1200);
  await page.keyboard.up('KeyW');
  const p1 = await M((m) => m.player());
  const moved = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]);
  check('W moves the avatar', moved > 1, `moved ${moved.toFixed(2)} m`);

  // Run: Shift+W should cover more ground.
  await page.keyboard.down('ShiftLeft');
  await page.keyboard.down('KeyW');
  await sleep(800);
  await page.keyboard.up('KeyW');
  await page.keyboard.up('ShiftLeft');
  const p2 = await M((m) => m.player());
  const ran = Math.hypot(p2[0] - p1[0], p2[2] - p1[2]);
  check('Shift makes the avatar run', ran > 2.5, `ran ${ran.toFixed(2)} m in 0.8 s`);

  // Collision: walking into the central dais must stop the avatar outside it.
  await M((m) => m.teleport(0, 8));
  await page.keyboard.down('KeyW');
  await sleep(2500);
  await page.keyboard.up('KeyW');
  const pc = await M((m) => m.player());
  const dCentre = Math.hypot(pc[0], pc[2]);
  check('Collision keeps the avatar out of the central dais', dCentre >= 3.6 + 0.3 - 0.01, `distance to centre ${dCentre.toFixed(2)}`);

  // Jump
  await page.keyboard.press('Space');
  await sleep(150);
  const pj = await M((m) => m.player());
  check('Space makes the avatar jump', pj[1] > 0.3, `height ${pj[1].toFixed(2)}`);
  await sleep(800);

  // Every portal is interactable; enter Health through E.
  const items = await M((m) => m.interactables());
  const portals = items.filter((i) => i.id.startsWith('portal-'));
  check('Six portals in the hall', portals.length === 6, portals.map((p) => p.id).join(','));
  const health = portals.find((p) => p.id === 'portal-health');
  await M((m, x, z) => m.teleport(x, z), health.p[0], health.p[2]);
  await sleep(300);
  check('Approaching a portal shows the interaction prompt', (await M((m) => m.focused())) === 'portal-health' && (await page.locator('.interact-prompt').isVisible()));
  await shot('03-portal-prompt');
  await page.keyboard.press('KeyE');
  await sleep(600);
  await waitIdle();
  st = await M((m) => m.state());
  check('E on a portal enters the world', st.location === 'health', `location=${st.location}`);
  check('Outfit changes with the theme', (await M((m) => m.outfit())) === 'health');
  await sleep(800);
  await shot('04-health-world');

  // Year 2012 in Health shows CRISPR, not other disciplines.
  await M((m) => m.setYear(2012));
  await sleep(400);
  let ids = (await M((m) => m.interactables())).map((i) => i.id);
  check('2012 in Health shows the CRISPR exhibit', ids.includes('exhibit-HEA-002'), ids.filter((i) => i.startsWith('exhibit-')).join(','));
  check('2012 in Health shows no exhibit from other worlds', !ids.some((i) => i.startsWith('exhibit-') && !i.startsWith('exhibit-HEA')));
  await sleep(600);
  await shot('05-health-2012');

  // Approach and open the exhibit.
  const ex = (await M((m) => m.interactables())).find((i) => i.id === 'exhibit-HEA-002');
  await M((m, x, z) => m.teleport(x, z), ex.p[0], ex.p[2]);
  await sleep(300);
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.exhibit-modal', { timeout: 5000 });
  await sleep(400);
  await shot('06-exhibit-panel');
  const modalText = await page.locator('.exhibit-modal').innerText();
  check('Exhibit panel shows the status label', modalText.includes('PENDING CURATOR REVIEW'));
  check('Exhibit panel shows the source', modalText.includes('nobelprize.org'));
  check('Exhibit panel shows people', modalText.includes('Jennifer Doudna'));
  await page.keyboard.press('Escape');
  await sleep(300);
  check('Escape closes the exhibit panel', (await page.locator('.exhibit-modal').count()) === 0);

  // An empty year says so.
  await M((m) => m.setYear(2013));
  await sleep(300);
  ids = (await M((m) => m.interactables())).map((i) => i.id);
  check('2013 (no record) offers travel to the nearest year', ids.includes('stage-nearest'));

  // Future year: imagined scenarios only, labelled.
  await M((m) => m.setYear(2035));
  await sleep(300);
  ids = (await M((m) => m.interactables())).map((i) => i.id);
  check('2035 in Health shows the future scenario', ids.includes('exhibit-FUT-HEA-003'));

  // Avatar ageing: 2006 vs 2046.
  await M((m) => m.setYear(2006));
  await sleep(3000);
  const young = await M((m) => m.look());
  await M((m) => m.setYear(2046));
  await sleep(600);
  const mid = await M((m) => m.look());
  await sleep(3000);
  const old = await M((m) => m.look());
  check('Avatar greys and wrinkles by 2046', old.greyHair > 0.6 && old.wrinkles > 0.6 && young.greyHair < 0.05, `grey ${young.greyHair.toFixed(2)}→${old.greyHair.toFixed(2)}, wrinkles ${young.wrinkles.toFixed(2)}→${old.wrinkles.toFixed(2)}`);
  check('Ageing is progressive, not a switch', mid.greyHair > young.greyHair && mid.greyHair < old.greyHair, `mid grey ${mid.greyHair.toFixed(2)}`);
  check('Reading glasses and posture appear with age', old.glasses > 0.9 && old.posture > young.posture);

  // Timeline keyboard navigation.
  await page.locator('.tl-stop.selected').focus();
  await page.keyboard.press('ArrowLeft');
  await sleep(200);
  st = await M((m) => m.state());
  check('Timeline arrow keys change the year', st.year === 2045, `year=${st.year}`);
  await page.keyboard.press('Home');
  await sleep(200);
  check('Home jumps to 2006', (await M((m) => m.state())).year === 2006);
  const stops = await page.locator('.tl-stop').count();
  check('Timeline offers every year 2006–2046', stops === 41, `${stops} stops`);

  // ---------------------------------------------------------------- Phase 6: doors, quiz, credits
  // The visitor is in Health (first world, open). Back to the hall, then a new world asks a question.
  await M((m) => m.goTo('hall'));
  await waitIdle();
  await M((m) => m.goTo('ai'));
  await sleep(600);
  check('A new world asks a question about the last one', (await page.locator('.quiz-modal').count()) === 1 && (await M((m) => m.state())).location === 'hall');
  await shot('07a-quiz');
  const credits0 = (await M((m) => m.state())).credits;
  const right = await M((m) => m.quizAnswer());
  await page.locator(`.quiz-modal [data-focus="option-${right}"]`).click();
  await sleep(500);
  check('Correct answer gives +1 credit', (await M((m) => m.state())).credits === credits0 + 1, `${credits0} → ${(await M((m) => m.state())).credits}`);
  check('Correct answer shows the explanation', (await page.locator('.quiz-result.ok').count()) === 1);
  await shot('07b-quiz-correct');
  await page.locator('.quiz-feedback .btn.primary').click();
  await waitIdle();
  await sleep(500);
  check('The door opens after a correct answer', (await M((m) => m.state())).location === 'ai');

  // Wrong answer: explanation + exhibition + retry or spend a credit.
  await M((m) => m.goTo('hall'));
  await waitIdle();
  await M((m) => m.goTo('energy'));
  await sleep(600);
  const wrong = ((await M((m) => m.quizAnswer())) + 1) % (await page.locator('.quiz-modal .quiz-option').count());
  await page.locator(`.quiz-modal [data-focus="option-${wrong}"]`).click();
  await sleep(500);
  const fbText = await page.locator('.quiz-feedback').innerText();
  check('Wrong answer explains and offers the exhibition', /See the exhibition|Voir l/.test(fbText) && (await page.locator('.quiz-result.ko').count()) === 1);
  check('Wrong answer offers to spend 1 credit', /Use 1 ◆|Utiliser 1 ◆/.test(fbText));
  await shot('07c-quiz-wrong');
  const c1 = (await M((m) => m.state())).credits;
  await page.locator('.quiz-feedback button', { hasText: /Use 1|Utiliser 1/ }).click();
  await waitIdle();
  await sleep(500);
  const st2 = await M((m) => m.state());
  check('Spending a credit opens the door', st2.location === 'energy' && st2.credits === c1 - 1, `credits ${c1} → ${st2.credits}`);

  // No credits: easier questions (2 choices), the door opens after two misses.
  await M((m) => m.goTo('hall'));
  await waitIdle();
  await M((m) => m.setCredits(0));
  await M((m) => m.goTo('digital'));
  await sleep(600);
  const nOpts = await page.locator('.quiz-modal .quiz-option').count();
  check('With 0 credits questions have two choices', nOpts === 2, `${nOpts} options`);
  for (let miss = 0; miss < 2; miss++) {
    const a = await M((m) => m.quizAnswer());
    await page.locator(`.quiz-modal [data-focus="option-${1 - a}"]`).click();
    await sleep(400);
    if (miss === 0) {
      await page.locator('.quiz-feedback .btn.primary').click();
      await sleep(400);
    }
  }
  const enterBtn = page.locator('.quiz-feedback .btn.primary');
  check('After two misses the door opens anyway', /Enter|Entrer/.test(await enterBtn.innerText()));
  await enterBtn.click();
  await waitIdle();
  await sleep(400);
  check('Visitor enters without credits', (await M((m) => m.state())).location === 'digital');

  // Free Visit: no question at all.
  await page.locator('.free-visit').click();
  await sleep(300);
  await M((m) => m.goTo('hall'));
  await waitIdle();
  await M((m) => m.goTo('space'));
  await waitIdle();
  await sleep(400);
  check('Free Visit opens every door without a question', (await M((m) => m.state())).location === 'space' && (await page.locator('.quiz-modal').count()) === 0);
  check('Free Visit button shows its state', (await page.locator('.free-visit').getAttribute('aria-pressed')) === 'true');

  // Practice quiz (start_quiz) inside a world.
  await M((m) => m.practice());
  await sleep(400);
  check('Practice quiz opens on demand', (await page.locator('.quiz-modal').count()) === 1);
  await page.keyboard.press('Escape');
  await sleep(300);

  // Progress survives a reload.
  const saved = await page.evaluate(() => Object.keys(localStorage).join(','));
  check('Progress is stored in localStorage', saved.length > 0, saved);

  // ---------------------------------------------------------------- Phase 5: Mnémo
  // Headless Chrome never finishes speaking: subtitles only, so answers resolve immediately.
  await M((m) => m.settings({ voice: false }));
  check('Mnémo dock and owl are present', (await page.locator('.mnemo-dock').isVisible()) && (await M((m) => m.owl())) !== null);
  await M((m) => m.ask('take me to the energy world'));
  await waitIdle();
  await sleep(500);
  check('Mnémo command "take me to the energy world" travels', (await M((m) => m.state())).location === 'energy');
  await M((m) => m.ask('go to 2016'));
  await sleep(300);
  check('Mnémo command "go to 2016" changes the year', (await M((m) => m.state())).year === 2016);
  const backend = await M((m) => m.backend());
  await M((m) => m.ask('Who discovered CRISPR gene editing?'));
  await sleep(800);
  const bubble = await page.locator('.mnemo-bubble').innerText();
  check('Mnémo answers a question with cited records', bubble.length > 20 && (await page.locator('.mnemo-bubble .src-chip').count()) > 0, `backend online=${backend.online}`);
  await shot('07d-mnemo-answer');
  await M((m) => m.ask('What is the recipe for pancakes?'));
  await sleep(800);
  const off = await page.locator('.mnemo-bubble').innerText();
  check('Mnémo says when the archives do not cover a question', (await page.locator('.mnemo-bubble .src-chip').count()) === 0, off.slice(0, 90));
  await page.locator('.mnemo-buttons button').first().focus();
  check('Mnémo never opened the microphone by itself', !(await M((m) => m.mnemoState()) === 'listening'));

  // Visit every world; geometry count must not grow without bound (resources disposed).
  const geo = [];
  for (const t of ['ai', 'energy', 'digital', 'space', 'humanity', 'hall', 'health']) {
    await M((m, loc) => m.goTo(loc), t);
    await waitIdle();
    await sleep(700);
    geo.push(await M((m) => m.geometries()));
    if (t !== 'hall' && t !== 'health') await shot(`07-world-${t}`);
    const loc = (await M((m) => m.state())).location;
    check(`World "${t}" loads`, loc === t);
  }
  check('Leaving a world frees its geometry', Math.max(...geo) < Math.min(...geo) * 3, `geometries per visit: ${geo.join(', ')}`);

  // Menu via Escape
  await page.locator('#scene').focus();
  await page.keyboard.press('Escape');
  await sleep(400);
  check('Escape opens the menu', (await page.locator('.menu-modal').count()) === 1);
  await shot('08-menu');
  await page.keyboard.press('Escape');
  await sleep(300);

  const fps = await M((m) => m.fps());
  const calls = await M((m) => m.drawCalls());
  console.log(`INFO  fps≈${fps?.toFixed(0)} (headless software rendering), draw calls=${calls}`);

  // List (non-3D) mode in a fresh page
  const p2page = await context.newPage();
  await p2page.goto(BASE, { waitUntil: 'networkidle' });
  await p2page.click('#enter-list');
  await sleep(600);
  const listVisible = await p2page.locator('#year-panel').isVisible();
  await p2page.locator('.tl-stop[data-year="2012"]').click();
  await sleep(300);
  const listText = await p2page.locator('#year-panel').innerText();
  check('List view works without 3D and lists 2012 exhibits', listVisible && listText.includes('CRISPR') && listText.includes('AlexNet'));
  await p2page.screenshot({ path: join(OUT, '09-list-mode.png') });
} catch (e) {
  check('No exception during the journey', false, String(e?.stack ?? e));
  await shot('99-failure').catch(() => {});
} finally {
  const relevant = errors.filter((e) => !/favicon|DevTools/.test(e));
  check('No console or page errors', relevant.length === 0, relevant.slice(0, 5).join(' | '));
  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  process.exit(failed ? 1 : 0);
}
