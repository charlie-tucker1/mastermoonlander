// End-to-end check of the application decks: they are registered on the home screen, and a
// multi-step deck plays to the end with real key presses.
//   node build.mjs && node tests/e2e/appdecks.mjs [screenshot-dir]
//
// The page exposes no list of registered decks (window.trainer has none), so the first part goes
// through the home screen's deck buttons, and the second takes its defs from the same module the
// bundle was built from (src/content/appdecks.js) and passes them to window.trainer.startBlock.
import assert from 'node:assert/strict';
import { openTrainer, playRecall, screenName, pressSig, expected, space } from './helpers.mjs';
import { APP_DECKS } from '../../src/content/appdecks.js';

const shots = process.argv[2] ?? null;
const { browser, page, errors } = await openTrainer();
const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const log = (...a) => console.log(...a);
const deck = (id) => APP_DECKS.find((d) => d.id === id);

try {
  // --- every application deck has a card on the home screen
  const titles = await page.evaluate(() => [...document.querySelectorAll('.card.deck h3')].map((e) => e.textContent));
  for (const d of APP_DECKS) assert.ok(titles.some((t) => t.startsWith(d.title)), `no card for ${d.title}`);
  await page.evaluate(() => { document.querySelector('details.apps').open = true; });
  log('deck cards:', titles.length, 'of which apps:', APP_DECKS.length);

  // --- Neovim motions through its own card: "Test all" = every item once, unaided
  const vim = deck('app-vim-motions');
  const card = page.locator('.card.deck', { has: page.locator('h3', { hasText: vim.title }) });
  await card.scrollIntoViewIfNeeded();
  await shot('appdecks-01-home-cards');
  await card.locator('button', { hasText: 'Test all' }).click();
  assert.equal(await screenName(page), 'run');

  await space(page); // start
  const multi = new Set(vim.items.filter((it) => it.steps.length > 1).map((it) => it.id));
  let answered = 0, shotTaken = false, missedOn = null;
  while (answered < 60 && (await screenName(page)) === 'run') {
    const want = await expected(page);
    if (!want) { await page.waitForTimeout(40); continue; }
    const id = await page.evaluate(() => document.querySelector('.drill').dataset.item);
    const def = vim.items.find((it) => it.id === id);
    await page.waitForTimeout(140);
    // one deliberate slip, on the first multi-step item: a wrong key between its steps
    if (!missedOn && multi.has(id)) {
      await pressSig(page, def.steps[0]);
      await page.waitForTimeout(60);
      await pressSig(page, def.steps[1] === 'q' ? 'z' : 'q');
      await page.waitForTimeout(120);
      missedOn = id;
      for (const s of def.steps.slice(1)) { await pressSig(page, s); await page.waitForTimeout(40); }
    } else if (!shotTaken && multi.has(id) && def.steps.length > 2) {
      await pressSig(page, def.steps[0]);
      await page.waitForTimeout(120);
      assert.equal(await expected(page), def.steps[1], 'the drill moved to the second step');
      await shot('appdecks-02-sequence-mid');
      shotTaken = true;
      for (const s of def.steps.slice(1)) { await pressSig(page, s); await page.waitForTimeout(40); }
    } else {
      for (const s of def.steps) { await pressSig(page, s); await page.waitForTimeout(40); }
    }
    answered++;
    await page.waitForFunction((w) => document.querySelector('.drill')?.dataset.expect !== w || document.getElementById('app').dataset.screen !== 'run', want, { timeout: 3000 }).catch(() => {});
  }
  assert.equal(await screenName(page), 'result');
  await shot('appdecks-03-result');
  const resultText = await page.evaluate(() => document.querySelector('.result').innerText);
  log(resultText.split('\n').slice(0, 6).join(' | '));
  assert.equal(answered, vim.items.length);
  assert.match(resultText, new RegExp(`${vim.items.length - 1} of ${vim.items.length} right first time`));

  const rec = await page.evaluate((ids) => Object.fromEntries(ids.map((id) => [id, window.trainer.state.items[id] ?? null])), vim.items.map((it) => it.id));
  for (const it of vim.items) {
    assert.ok(rec[it.id], `${it.id} was not recorded`);
    assert.equal(rec[it.id].n, 1, it.id);
    assert.equal(rec[it.id].win.join(''), it.id === missedOn ? '0' : '1', it.id);
  }
  log('multi-step items completed:', [...multi].length, 'slip recorded on', missedOn);
  assert.ok(missedOn && multi.size >= 5);

  // --- LazyVim leader (every item a sequence) through startBlock, with a slip every 4th prompt
  await space(page); // leave the result screen
  assert.equal(await screenName(page), 'home');
  const leader = deck('app-lazyvim-leader').items.filter((it) => it.needs === 'page');
  await page.evaluate((defs) => window.trainer.startBlock({ kind: 'react', title: 'LazyVim leader', opts: { defs, mode: 'plain' } }), leader);
  // playRecall answers one step per call of its loop, so it counts steps, not items
  const n = await playRecall(page, { wrongEvery: 4, wrongKey: 'z' });
  assert.equal(n, leader.reduce((s, it) => s + it.steps.length, 0));
  assert.equal(await screenName(page), 'result');
  const st = await page.evaluate((ids) => ids.map((id) => window.trainer.state.items[id]?.win.join('') ?? ''), leader.map((it) => it.id));
  log('leader items:', st.join(' '));
  assert.ok(st.every((w) => w === '0' || w === '1'), 'each leader item recorded once');
  // a slip lands on every 4th step; an item with a slip on any of its steps counts as a miss
  let k = 0;
  const expectMiss = leader.map((it) => it.steps.map(() => ++k % 4 === 0).includes(true));
  assert.deepEqual(st, expectMiss.map((m) => (m ? '0' : '1')));
  await shot('appdecks-04-leader-result');

  assert.deepEqual(errors, [], 'no page errors');
  log('OK');
} finally {
  await browser.close();
}
