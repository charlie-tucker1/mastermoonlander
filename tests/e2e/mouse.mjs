// End-to-end check of the pointer drill: every task kind played with Playwright's mouse, one
// wrong-button press and one press outside the target, then a short time-boxed run with the
// keyboard link faked on the MOUSE layer.
//   node build.mjs && node tests/e2e/mouse.mjs [screenshot-dir]
import assert from 'node:assert/strict';
import { openTrainer, screenName, space } from './helpers.mjs';

const shots = process.argv[2] ?? null;
const { browser, page, errors } = await openTrainer();
const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const log = (...a) => console.log(...a);

const expectNow = () => page.evaluate(() => {
  const s = document.querySelector('.drill.mouse')?.dataset.expect;
  return s ? JSON.parse(s) : null;
});
async function waitExpect(prev = null) {
  await page.waitForFunction((p) => {
    const s = document.querySelector('.drill.mouse')?.dataset.expect;
    return (s && s !== p) || document.getElementById('app').dataset.screen !== 'run';
  }, prev, { timeout: 4000 });
  return expectNow();
}
const pageScrolls = () => page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight || document.documentElement.scrollWidth > window.innerWidth);

// Play tasks until the drill ends. `slips` = { wrongButtonAt, outsideAt } (task numbers).
async function play({ slips = {}, shotsAt = {} } = {}) {
  const seen = { click: 0, dialog: 0, scroll: 0, menu: 0 };
  let n = 0;
  let raw = null;
  while ((await screenName(page)) === 'run') {
    let e = await waitExpect(raw).catch(() => null);
    if (!e || (await screenName(page)) !== 'run') break;
    raw = JSON.stringify(e);
    if (e.step === 0) { n++; seen[e.kind]++; }
    if (shotsAt[`${e.kind}${e.step}`] && !shotsAt.done?.[`${e.kind}${e.step}`]) {
      // park the pointer for the picture; a row still scrolled out of view has no place on screen
      // (Firefox refuses a move to a point outside the window)
      await page.mouse.move(Math.max(5, Math.min(1395, e.x - 120)), Math.max(5, Math.min(895, e.y - 60)), { steps: 4 });
      await shot(shotsAt[`${e.kind}${e.step}`]);
      (shotsAt.done ??= {})[`${e.kind}${e.step}`] = true;
    }
    if (e.kind === 'scroll' && e.needsScroll) {
      await page.mouse.move(e.pane.x, e.pane.y, { steps: 6 });
      for (let k = 0; k < 60 && e.needsScroll; k++) {
        await page.mouse.wheel(0, e.dir === 'down' ? 90 : -90);
        await page.waitForTimeout(40);
        e = await expectNow();
      }
      assert.equal(e.needsScroll, false, 'the marked row came into view');
      raw = JSON.stringify(e);
    }
    if (slips.wrongButtonAt === n && e.step === 0 && e.button === 'left') {
      await page.mouse.move(e.x, e.y, { steps: 6 });
      await page.mouse.click(e.x, e.y, { button: 'middle' });
      await page.waitForTimeout(60);
      slips.wrongButtonAt = -1;
      slips.didWrong = e.kind;
    }
    if (slips.outsideAt === n && e.step === 0) {
      // a point in the arena well away from the target
      const ar = await page.evaluate(() => { const r = document.querySelector('.m-arena').getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; });
      const x = e.x > (ar.l + ar.r) / 2 ? ar.l + 30 : ar.r - 30;
      const y = e.y > (ar.t + ar.b) / 2 ? ar.t + 30 : ar.b - 30;
      await page.mouse.move(x, y, { steps: 4 });
      await page.mouse.click(x, y, { button: e.button });
      await page.waitForTimeout(60);
      slips.outsideAt = -1;
      slips.didOutside = e.kind;
    }
    await page.mouse.move(e.x, e.y, { steps: 10 });
    await page.waitForTimeout(80);
    await page.mouse.click(e.x, e.y, { button: e.button });
  }
  return { n, seen };
}

try {
  // ------------------------------------------------------------ the default run: 14 tasks
  await page.evaluate(() => window.trainer.startBlock({ kind: 'mouse', title: 'Pointer drill', opts: {} }));
  assert.equal(await screenName(page), 'run');
  await page.waitForTimeout(150);
  await shot('mouse-01-intro');
  assert.equal(await pageScrolls(), false, 'the page does not scroll at 1400x900');
  const introText = await page.evaluate(() => document.querySelector('.drill.mouse').innerText);
  assert.match(introText, /cannot tell the mouse layer from a real mouse or trackpad/);
  assert.equal(await expectNow(), null, 'nothing expected before Space');
  await space(page);

  const slips = { wrongButtonAt: 1, outsideAt: 4 };
  const { n, seen } = await play({ slips, shotsAt: { scroll0: 'mouse-02-scroll', menu1: 'mouse-03-menu' } });
  log('tasks', n, seen, 'slips on', slips.didWrong, slips.didOutside);
  assert.equal(n, 14);
  for (const k of ['click', 'dialog', 'scroll', 'menu']) assert.ok(seen[k] >= 1, `played a ${k} task`);
  assert.ok(slips.didWrong && slips.didOutside, 'both slips were made');
  assert.equal(await screenName(page), 'result');
  await shot('mouse-04-result');

  const result = await page.evaluate(() => document.querySelector('.result').innerText);
  log(result.split('\n').slice(0, 12).join(' | '));
  assert.match(result, /14 tasks, median \d+\.\d s to reach, \d+\.\d s to click, 2 misses/);
  assert.match(result, /Throughput about \d+\.\d bits\/s \(an estimate/);
  assert.match(result, /Misses: 1 with the wrong button, 1 outside the target/);

  const items = await page.evaluate(() => Object.fromEntries(Object.entries(window.trainer.state.items).filter(([k]) => k.startsWith('mouse:')).map(([k, v]) => [k, { n: v.n, win: v.win.join(''), flowN: v.flowN }])));
  log(items);
  assert.equal(items['mouse:move'].n, 14, 'one move observation per task');
  assert.equal((items['mouse:move'].win.match(/0/g) ?? []).length, 1, 'the press outside failed the move once');
  assert.equal((items['mouse:btn-left'].win.match(/0/g) ?? []).length, 1, 'the wrong button failed the left click once');
  assert.equal(items['mouse:wheel'].n, seen.scroll, 'one wheel observation per scroll task');
  assert.ok(items['mouse:btn-right'].n >= seen.menu + 1, 'right clicks recorded (click tasks and menus)');
  assert.ok(items['mouse:btn-middle'].n >= 1);
  const btnTotal = items['mouse:btn-left'].n + items['mouse:btn-right'].n + items['mouse:btn-middle'].n;
  assert.equal(btnTotal, 14 + seen.menu, 'one button observation per press step');

  // ------------------------------------------------------------ time-boxed, keyboard "linked"
  await space(page);
  assert.equal(await screenName(page), 'home');
  await page.evaluate(() => { const s = window.trainer.hid.state; s.linked = true; s.layer = 'MOUSE'; });
  await page.evaluate(() => window.trainer.startBlock({ kind: 'mouse', title: 'Pointer drill', opts: { minutes: 0.12 } }));
  await space(page);
  // the third task is done with the layer released: it must not count as on the layer
  let k = 0;
  let raw = null;
  while ((await screenName(page)) === 'run') {
    const e = await waitExpect(raw).catch(() => null);
    if (!e || (await screenName(page)) !== 'run') break;
    raw = JSON.stringify(e);
    if (e.step === 0) k++;
    await page.evaluate((on) => { window.trainer.hid.state.layer = on ? 'MOUSE' : 'BASE'; }, k !== 3);
    if (e.kind === 'scroll' && e.needsScroll) {
      await page.mouse.move(e.pane.x, e.pane.y, { steps: 4 });
      let f = e;
      for (let i = 0; i < 60 && f.needsScroll; i++) { await page.mouse.wheel(0, f.dir === 'down' ? 90 : -90); await page.waitForTimeout(40); f = await expectNow(); }
      raw = JSON.stringify(f);
      await page.mouse.move(f.x, f.y, { steps: 6 });
      await page.mouse.click(f.x, f.y, { button: f.button });
      continue;
    }
    await page.mouse.move(e.x, e.y, { steps: 6 });
    await page.mouse.click(e.x, e.y, { button: e.button });
  }
  const r2 = await page.evaluate(() => document.querySelector('.result').innerText);
  log(r2.split('\n').slice(0, 6).join(' | '));
  // No upper bound on k: a fast scripted run can finish every task inside the time box.
  assert.ok(k >= 3, `the time-boxed run completed tasks before it ended (${k} tasks)`);
  const m = r2.match(/On the mouse layer at every click: (\d+) of (\d+) tasks/);
  assert.ok(m, 'on-layer count reported when linked');
  assert.equal(Number(m[1]), Number(m[2]) - 1, 'the task done off the layer is not counted');

  assert.deepEqual(errors, [], 'no page errors');
  console.log('OK');
} finally {
  await browser.close();
}
