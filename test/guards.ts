import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { attach, send } from '../packages/playwright-flutter-web/channel.ts';

const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ deviceScaleFactor: 2 });
  const flutter = await attach(page);
  const base = process.env.BASE_URL ?? 'http://127.0.0.1:18931';
  const ready = new Promise<void>(resolve => flutter.events.once('appReady', resolve));
  await page.goto(base + '/qa-false/');
  await page.waitForFunction(() => '__flutterPlaywrightBridge' in window);
  await Promise.race([ready, new Promise((_, reject) => setTimeout(() => reject(Error('No appReady')), 3000))]);
  const hello = await send(page, { v: 1, id: 'ready', method: 'handshake', params: {} });
  assert('result' in hello && hello.method === 'handshake' && hello.result.ready);
  assert.equal(hello.result.devicePixelRatio, 2);
  const hidden = await send(page, {
    v: 1, id: 'hidden', method: 'findElements', params: { locator: [{ text: 'Business' }] },
  });
  assert('result' in hidden && hidden.method === 'findElements');
  assert(!hidden.result.some(n => n.visible || n.hitPoint));
  // Simulate a target moving before the next frame. The first point would miss.
  await page.evaluate(() => {
    const bridge = (window as Window & {
      __flutterPlaywrightBridge?: { handleCommand(input: string): Promise<string> }
    }).__flutterPlaywrightBridge!;
    const original = bridge.handleCommand;
    bridge.handleCommand = async input => {
      bridge.handleCommand = original;
      const request = JSON.parse(input);
      if (request.method !== 'findElements') throw Error('Unexpected global wait');
      const reply = JSON.parse(await original.call(bridge, input));
      reply.result[0].hitPoint = { x: 1, y: 1 };
      return JSON.stringify(reply);
    };
  });
  await flutter.click([{ text: 'Book' }]);
  await flutter.visible([{ text: 'Confirm' }]);
  const blocked = await send(page, {
    v: 1, id: 'covered', method: 'findElements', params: { locator: [{ text: 'Choose date' }] },
  });
  assert('result' in blocked && blocked.method === 'findElements');
  assert.equal(blocked.result.length, 1);
  assert.equal(blocked.result[0].hitPoint, null);
  await flutter.click([{ text: 'Confirm' }]);
  await flutter.type([{ role: 'textbox', label: 'Passenger' }], 'Ada');
  await page.waitForFunction(() => (document.activeElement as HTMLInputElement)?.value === 'Ada');
  assert.equal(await page.locator('flt-semantics').count(), 0);
} finally {
  await browser.close();
}
