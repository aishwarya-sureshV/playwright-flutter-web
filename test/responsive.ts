import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { attach } from '../packages/playwright-flutter-web/channel.ts';

const base = process.env.BASE_URL ?? 'http://127.0.0.1:18931';
const browser = await chromium.launch({ channel: 'chrome' });
const widths = [360, 390, 600, 768, 1024, 1440];
try {
  for (const dpr of [1, 2])
    for (const layout of [false, true])
      for (const width of widths) {
        const page = await browser.newPage({
          viewport: { width: width < 600 ? 1280 : 390, height: 820 },
          deviceScaleFactor: dpr,
        });
        const f = await attach(page, 5000);
        const errors: string[] = [];
        f.events.on('errorRaised', (e) => errors.push(e.message));
        page.on('pageerror', (e) => errors.push(e.message));
        let steps = 0;
        let stage = 'boot',
          failure = '';
        const click = (text: string) => f.click([{ text }]);
        const check = (text: string) => f.visible([{ text }]);
        try {
          await page.goto(base + '/qa-' + layout + '/');
          await page.waitForFunction(() => '__flutterPlaywrightBridge' in window);
          const date = [{ text: 'Choose date' }];
          const initial = await f.visible(date);
          await page.setViewportSize({ width, height: 820 });
          await page.evaluate(
            () =>
              new Promise<void>((done) =>
                requestAnimationFrame(() => requestAnimationFrame(() => done())),
              ),
          );
          stage = 'date';
          const current = await f.visible(date);
          assert.notDeepEqual(initial.bounds, current.bounds);
          await f.click(date);
          await click('15');
          await click('OK');
          await check('June 15');
          stage = 'dropdown';
          await click('Economy');
          await click('Business');
          await check('Cabin: Business');
          stage = 'dialog';
          await f.click([{ role: 'button', label: 'Book' }]);
          await click('Confirm');
          await check('Booked');
          stage = 'rebuild';
          await f.click([{ role: 'button', label: 'Refresh' }]);
          await click('Save fare');
          await check('Fare saved');
          stage = 'scroll';
          const target = [{ role: 'card', label: 'Flight 16' }, { text: 'Flight 16' }];
          steps = await f.scrollUntilVisible([{ text: 'Flight 2' }], target, 360);
          await f.click(target);
          await check('Selected 16');
          assert.equal(await page.locator('flt-semantics').count(), 0);
          assert.deepEqual(errors, []);
        } catch (e) {
          failure = String(e).slice(0, 200);
          process.exitCode = 1;
        }
        console.log(
          JSON.stringify({ width, dpr, layout, stage, steps, failure, errors: errors.slice(0, 2) }),
        );
        await page.close();
      }
} finally {
  await browser.close();
}
