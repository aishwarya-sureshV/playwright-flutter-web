import { chromium } from '@playwright/test';
import { attach, send } from '../packages/playwright-flutter-web/channel.ts';
import assert from 'node:assert/strict';

const browser = await chromium.launch({ channel: 'chrome' });
const base = process.env.BASE_URL ?? 'http://127.0.0.1:18931';
async function run(mode: string, layout: boolean, round: number) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.setDefaultTimeout(3000);
  const passed: string[] = [];
  const timings: Record<string, number> = {};
  let last = 0;
  const counts: number[] = [];
  let stage = 'startup',
    failure = '',
    start = 0;
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const bridge = mode === 'qa' ? await attach(page) : null;
  bridge?.events.on('errorRaised', (e) => errors.push(e.message));
  const click = async (text: string) => {
    if (bridge)
      return bridge.click(
        text === 'Refresh' || text === 'Book'
          ? [{ role: 'button', label: text }]
          : text.startsWith('Flight ')
            ? [{ role: 'card', label: text }, { text }]
            : [{ text }],
      );
    if (text === 'Business') return page.getByRole('menuitem', { name: text, exact: true }).click();
    return page.getByRole('button', { name: text === '15' ? /^15,/ : text, exact: true }).click();
  };
  const check = async (text: string) => {
    if (bridge) await bridge.visible([{ text }]);
    else await page.getByText(text, { exact: true }).waitFor();
    const now = performance.now();
    timings[stage] = Math.round(now - last);
    passed.push(stage);
    counts.push(await page.locator('flt-semantics').count());
    last = performance.now();
  };
  try {
    await page.goto(base + '/' + mode + '-' + layout + '/');
    if (bridge) {
      await page.waitForFunction(() => '__flutterPlaywrightBridge' in window);
      const hello = await send(page, { v: 1, id: 'hello', method: 'handshake', params: {} });
      assert('result' in hello && hello.method === 'handshake' && hello.result.platform === 'web');
      await bridge.visible([{ text: 'Choose date' }]);
    } else await page.getByRole('button', { name: 'Choose date' }).waitFor();
    start = last = performance.now();
    stage = 'date';
    await click('Choose date');
    await click('15');
    await click('OK');
    await check('June 15');
    stage = 'dropdown';
    await click('Economy');
    await click('Business');
    await check('Cabin: Business');
    stage = 'modal';
    await click('Book');
    await click('Confirm');
    await check('Booked');
    stage = 'rebuild';
    await click('Refresh');
    await click('Save fare');
    await check('Fare saved');
    stage = 'scroll';
    await page.mouse.move(610, 530);
    await page.mouse.wheel(0, 830);
    await click('Flight 16');
    await check('Selected 16');
    assert.deepEqual(errors, []);
  } catch (e) {
    failure = String(e)
      .replace(/\x1b\[[0-9;]*m/g, '')
      .slice(0, 800);
    if (process.env.DEBUG_BENCH)
      console.error((await page.locator('body').ariaSnapshot()).slice(-900), errors);
  }
  const ms = start ? Math.round(performance.now() - start) : null;
  const dom = await page.locator('flt-semantics').count();
  if ([...counts, dom].some((n) => !!n !== !bridge)) failure ||= 'Unexpected semantics count';
  if (failure) process.exitCode = 1;
  console.log(
    JSON.stringify({
      round,
      mode,
      layout,
      passed,
      ms,
      counts,
      timings,
      dom,
      stage,
      failure,
      stale: /detached|stale|not attached/i.test(failure),
    }),
  );
  await page.close();
}
try {
  for (let i = 0; i < Number(process.argv[2] ?? 1); i++)
    for (const layout of [false, true])
      for (const mode of i % 2 ? ['semantics', 'qa'] : ['qa', 'semantics'])
        await run(mode, layout, i);
} finally {
  await browser.close();
}
