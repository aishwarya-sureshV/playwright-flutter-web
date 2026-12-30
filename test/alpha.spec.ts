import { test, expect } from '@playwright/test';
import {
  attach,
  attachDiagnostics,
  send,
  decodeReply,
  type Command,
  type FlutterClient,
} from '../packages/playwright-flutter-web/channel.ts';

test.afterEach(attachDiagnostics);

test('QA startup, repeated attach and reload events', async ({ page }) => {
  const flutter = await attach(page, 15_000);
  const events: string[] = [];
  for (const event of ['appReady', 'treeInvalidated', 'idleStateChanged'])
    flutter.events.on(event, () => events.push(event));
  await page.goto('./qa-false/');
  const caps = await flutter.ready();
  expect(caps).toMatchObject({
    sdkVersion: '0.1.0-alpha.6',
    platform: 'web',
    ready: true,
    viewport: { width: 1280, height: 800 },
  });
  await flutter.byRole('button', 'Book').click();
  await flutter.byText('Confirm').click();
  await flutter.byText('Booked').visible();
  await flutter.waitForIdle();
  expect(events.filter((e) => e === 'appReady')).toHaveLength(1);
  expect(events).toContain('treeInvalidated');
  expect(events).toContain('idleStateChanged');
  expect((await attach(page)).events).toBe(flutter.events);
  expect(await page.locator('flt-semantics').count()).toBe(0);
  await page.reload();
  await flutter.ready();
  expect(events.filter((e) => e === 'appReady')).toHaveLength(2);
});

test('a late client can handshake, scope and use native keyboard input', async ({ page }) => {
  await page.goto('./qa-true/');
  await page.waitForSelector('flutter-view');
  const f = await attach(page, 15000);
  await f.ready();
  const field = f.byRole('textbox', 'Passenger');
  await field.fill('Fëy');
  await field.type(' 42');
  expect(await page.evaluate(() => (document.activeElement as HTMLInputElement)?.value)).toBe('Fëy 42');
  await field.fill('');
  await f.byText('Economy').click();
  await f.byText('Business').click();
  await f.byText('Cabin: Business').visible();
  await f.byText('Choose date').click();
  await f.byText('15').click();
  await f.byText('OK').click();
  await f.byText('June 15').visible();
  await f.byRole('button', 'Refresh').click();
  await f.byText('Save fare').click();
  await f.byText('Fare saved').visible();
  await f.scrollUntilVisible([{ text: 'Flight 2' }], [{ text: 'Flight 16' }], 360);
  expect(await f.scrollUntilVisible([{ text: 'Flight 2' }], [{ text: 'Flight 16' }], 360)).toBe(0);
  await f.byRole('card', 'Flight 16').byText('Flight 16').click();
  await f.byText('Selected 16').visible();
});

test('a lost edit stops Save in the real Flutter demo', async ({ page }) => {
  // Inject a lost browser notification. Keep the real SDK, controller and
  // browser edit so the test can distinguish a DOM update from a Dart edit.
  await page.addInitScript(() => {
    for (const event of ['input', 'selectionchange']) {
      window.addEventListener(
        event,
        (e) => {
          const field = document.activeElement;
          if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return;
          if (event === 'input' && field.value === 'Morning sky') document.title = 'Browser received edit';
          e.stopImmediatePropagation();
        },
        true,
      );
    }
  });
  const f = await attach(page, { timeoutMs: 15_000, diagnostics: 'on-failure' });
  await page.goto('./checks/');
  await f.ready();
  const save = async () => {
    await f.byKey('note').fillAndVerify('Morning sky');
    await f.byKey('commit').clickAndWaitFor('Saved 1');
  };
  await expect(save()).rejects.toThrow('controller did not confirm');
  const trace = f.diagnostics()!;
  expect(trace.events).toContainEqual(
    expect.objectContaining({ event: 'widgets', controllerMatches: false }),
  );
  expect(trace.events.at(-1)).toMatchObject({ event: 'failed', action: 'fillAndVerify' });
  expect(JSON.stringify(trace)).not.toContain('Morning sky');
  expect(await page.title()).toBe('Browser received edit');
  await f.byText('Saved 0').visible();
  expect(await f.byText('Note = Morning sky').all()).toHaveLength(0);
});

test('never click a duplicate, type after replacement, or wait forever on a bridge', async ({ page }) => {
  await page.setContent('<input style="width:120px;height:36px">');
  const f = await attach(page, 1000);
  await page.evaluate(() => {
    let clicks = 0,
      checks = 0;
    document.addEventListener('click', () => (document.title = String(++clicks)));
    Reflect.set(window, '__flutterPlaywrightBridge', {
      async handleCommand(raw: string) {
        const { v, id, method, params } = JSON.parse(raw);
        const key = params.locator[0].key;
        const node = {
          handle: 'a',
          parent: null,
          visible: true,
          focused: true,
          bounds: { x: 8, y: 8, width: 120, height: 36 },
          hitPoint: { x: 24, y: 20 },
        };
        if (key === 'hung') return new Promise(() => {});
        if (key === 'editor' && clicks) node.handle = 'replacement';
        const result =
          key === 'duplicate'
            ? [node, { ...node, handle: 'covered', hitPoint: null }]
            : key === 'moving' && !checks++
              ? [{ ...node, hitPoint: null }]
              : [node];
        return JSON.stringify({ v, id, method, result });
      },
    });
  });
  await expect(f.byKey('duplicate').click()).rejects.toThrow('Ambiguous');
  expect(await page.title()).toBe('');
  await expect(f.byKey('editor').type('Never sent')).rejects.toThrow('replaced');
  expect(await page.locator('input').inputValue()).toBe('');
  await f.byKey('moving').click();
  expect(await page.title()).toBe('2');
  const quick = await attach(page, 150);
  const start = performance.now();
  await expect(quick.byKey('hung').click()).rejects.toThrow('Timeout');
  expect(performance.now() - start).toBeLessThan(1000);
  expect(f.events.listenerCount('change')).toBe(0);
  expect(await page.title()).toBe('2');
});

test('typing stops at a focus change and dragging rechecks both endpoints', async ({ page }) => {
  await page.setContent('<input style="width:140px;height:40px"><input>');
  const f = await attach(page, 2500);
  await page.evaluate(() => {
    const [a, b] = Array.from(document.querySelectorAll('input'));
    a.addEventListener('input', () => b.focus());
    document.addEventListener('mousedown', (e) => (document.title = String(e.clientX)));
    let destinationChecks = 0;
    Reflect.set(window, '__flutterPlaywrightBridge', {
      async handleCommand(raw: string) {
        const { v, id, method, params } = JSON.parse(raw);
        const key = params.locator[0].key;
        // Give the source time to resolve at the old point. It then moves
        // before the destination becomes available. Keep Flutter focus true
        // to exercise independent verification of the browser editor.
        if (key === 'to') destinationChecks++;
        const x = key === 'to' ? 300 : key === 'from' && destinationChecks > 1 ? 99 : 24;
        const result =
          key === 'to' && destinationChecks < 3
            ? []
            : [
                {
                  handle: key,
                  parent: null,
                  visible: true,
                  focused: true,
                  ...(params.editor && { editor: { handle: 'a', matches: true, selectedAll: false } }),
                  bounds: { x, y: 20, width: 1, height: 1 },
                  hitPoint: { x, y: 20 },
                },
              ];
        return JSON.stringify({ v, id, method, result });
      },
    });
  });
  const attempt = f.byKey('input').type('abc');
  await expect.soft(attempt).rejects.toThrow(/focus/i);
  expect
    .soft(
      await page.locator('input').evaluateAll((fields) => fields.map((n) => (n as HTMLInputElement).value)),
    )
    .toEqual(['a', '']);
  await f.drag([{ key: 'from' }], [{ key: 'to' }]);
  expect(await page.title()).toBe('99');
});

test('remount refuses another owner, changed prefix or moved caret before the next key', async ({ page }) => {
  const f = await attach(page, 3000);
  for (const fault of ['owner', 'prefix', 'caret'] as const) {
    await page.setContent('<input style="width:160px;height:40px">');
    await page.evaluate((fault) => {
      let input = document.querySelector('input')!;
      let changed = false;
      input.addEventListener('input', () => {
        const next = input.cloneNode() as HTMLInputElement;
        next.value = fault === 'prefix' ? 'X' : input.value;
        input.replaceWith(next);
        input = next;
        input.focus();
        if (fault === 'caret') input.setSelectionRange(0, 0);
        changed = true;
      });
      Reflect.set(window, '__flutterPlaywrightBridge', {
        async handleCommand(raw: string) {
          const { v, id, method } = JSON.parse(raw);
          const handle = changed ? 'new' : 'old';
          const session = changed && fault === 'owner' ? 'other' : 'same';
          const result = [
            {
              handle,
              parent: null,
              visible: true,
              focused: document.activeElement === input,
              bounds: { x: 8, y: 8, width: 160, height: 40 },
              hitPoint: { x: 40, y: 20 },
              editor: { handle, session, selectedAll: false, matches: true },
            },
          ];
          return JSON.stringify({ v, id, method, result });
        },
      });
    }, fault);
    await expect(f.byRole('textbox', 'Query').type('abc')).rejects.toThrow(/replaced|resumed edit/);
    expect(await page.locator('input').inputValue()).toBe(fault === 'prefix' ? 'X' : 'a');
  }
});

if (process.env.TEST_WASM) {
  test('WebAssembly handshake and click without a JavaScript fallback', async ({ page }) => {
    const f = await attach(page, 15000);
    const files: string[] = [];
    page.on('response', (r) => {
      if (r.ok()) files.push(new URL(r.url()).pathname);
    });
    await page.goto('./wasm/');
    await f.ready();
    await f.byRole('textbox', 'Passenger').fillAndVerify('Sky');
    await f.byRole('button', 'Book').click();
    await f.byText('Confirm').click();
    await f.byText('Booked').visible();
    expect(files).toContain('/wasm/main.dart.wasm');
    expect(files).not.toContain('/wasm/main.dart.js');
  });
}

test.describe('QA controls', () => {
  let f: FlutterClient;
  test.beforeEach(async ({ page }) => {
    f = await attach(page, 15000);
    await page.goto('./checks/');
    await f.ready();
  });

  test('ambiguous, covered and disabled controls cannot receive input', async ({ page }) => {
    const fast = await attach(page, 450);
    expect(await f.byText('Choose').all()).toHaveLength(2);
    await expect(fast.byText('Choose').click()).rejects.toThrow('Ambiguous locator');
    await expect(fast.byText('Disabled').click()).rejects.toThrow('Timeout');
    await f.byKey('row-Blue').byText('Choose').click();
    await f.byText('Picked Blue').visible();
    const routes: unknown[] = [];
    f.events.on('routeChanged', (e) => routes.push(e));
    await f.byText('Dialog').click();
    await f.byText('Confirm action').visible();
    await expect(fast.byKey('commit').click()).rejects.toThrow('Timeout');
    await f.byText('Dismiss').click();
    await f.byKey('commit').click();
    await f.byText('Saved 1').visible();
    expect(routes).toEqual(['push', 'pop'].map((action) => ({ action, name: '/confirm', dialog: true })));
    expect(f.events.listenerCount('change')).toBe(0);
  });

  test('icon, painter, drag, snapshot and screenshot', async () => {
    await f.byRole('button', 'Create').click();
    await f.byText('Created').visible();
    await f.byLabel('Price peak').click();
    await f.byText('Left bar').visible();
    await f.drag([{ text: 'Drag ticket' }], [{ text: 'Drop here' }]);
    await f.byText('Ticket moved').visible();
    expect((await f.snapshot()).some((n) => n.label === 'Price peak')).toBe(true);
    expect((await f.screenshot()).subarray(1, 4).toString()).toBe('PNG');
  });

  test('input is bound to a single editor', async ({ page }) => {
    const note = f.byHint('Note');
    await note.fillAndVerify('Staging ✓');
    await f.byText('Note = Staging ✓').visible();
    expect((await note.all())[0]).not.toHaveProperty('editor');
    const read: Command = {
      v: 1,
      id: 'field',
      method: 'findElements',
      params: { locator: [{ key: 'note' }], editor: true },
    };
    expect(await send(page, read)).toMatchObject({ result: [{ editor: { matches: true } }] });
    // Check in one browser task. Flutter can reconcile a selection change
    // before a second Playwright round trip.
    const wire = await page.evaluate(async (request) => {
      const field = document.activeElement as HTMLInputElement;
      const previous = field.value;
      const bridge = Reflect.get(window, '__flutterPlaywrightBridge');
      try {
        field.value = 'DOM only';
        return await bridge.handleCommand(JSON.stringify(request));
      } finally {
        field.value = previous;
      }
    }, read);
    const mismatch = decodeReply(read, wire);
    expect(mismatch).toMatchObject({ result: [{ editor: { matches: false } }] });
    expect(JSON.stringify(mismatch)).not.toMatch(/DOM only|Staging/);
    await expect(f.byKey('commit').fill('No')).rejects.toThrow('editable field');
    await f.byText('Saved 0').visible();
  });

  for (const mode of ['normal', 'fast'] as const) {
    test(mode + ' mode stops on keyboard loss without repairing the field', async ({ page }) => {
      await f.setMode(mode);
      await page.evaluate(() => {
        const bridge = Reflect.get(window, '__flutterPlaywrightBridge');
        const handle = bridge.handleCommand.bind(bridge);
        bridge.handleCommand = (raw: string) => {
          if (JSON.parse(raw).method === 'resumeEditor') document.title = 'unexpected recovery';
          return handle(raw);
        };
      });
      await expect(f.byHint('Other').type('Ada')).rejects.toMatchObject({ code: 'editorDetached' });
      await f.byText('Other = A').visible();
      expect(await page.title()).not.toBe('unexpected recovery');
    });
    test(mode + ' mode batches independent reads and rechecks both results', async ({ page }) => {
      await f.setMode(mode);
      await page.evaluate(() => {
        const bridge = Reflect.get(window, '__flutterPlaywrightBridge');
        const handle = bridge.handleCommand.bind(bridge);
        const calls: string[] = [];
        Reflect.set(window, 'calls', calls);
        bridge.handleCommand = (raw: string) => {
          calls.push(JSON.parse(raw).method);
          return handle(raw);
        };
      });
      const [first, second] = await Promise.all([f.byText('Saved 0').all(), f.byText('Not present').all()]);
      expect(first).toHaveLength(1);
      expect(second).toEqual([]);
      expect(await page.evaluate(() => Reflect.get(window, 'calls'))).toEqual(['findMany']);
      await f.byKey('commit').clickAndWaitFor('Saved 1');
      const nodes = await f.findMany([[{ text: 'Saved 0' }], [{ text: 'Saved 1' }], [{ text: 'Choose' }]]);
      expect(nodes.map((n) => n.length)).toEqual([0, 1, 2]);
      expect(
        await page.evaluate(
          () => Reflect.get(window, 'calls').filter((m: string) => m === 'findMany').length,
        ),
      ).toBe(3);
      await expect(f.findMany([])).rejects.toThrow();
    });
  }

  test('a bad selector or short budget cannot cancel another read in the batch', async ({ page }) => {
    const [bad, good] = await Promise.allSettled([f.find([]), f.byText('Saved 0').all()]);
    expect(bad.status).toBe('rejected');
    expect(good).toMatchObject({ status: 'fulfilled', value: [{ text: 'Saved 0' }] });
    await page.evaluate(() => {
      const bridge = Reflect.get(window, '__flutterPlaywrightBridge');
      const handle = bridge.handleCommand.bind(bridge);
      bridge.handleCommand = async (raw: string) => {
        if (JSON.parse(raw).method === 'findMany') {
          document.title = 'shared read';
          await new Promise((done) => setTimeout(done, 180));
        }
        return handle(raw);
      };
    });
    const quick = await attach(page, 60);
    const [expired, current] = await Promise.allSettled([
      quick.byText('Choose').all(),
      f.byText('Saved 0').visible(),
    ]);
    expect(expired).toMatchObject({ status: 'rejected', reason: { message: 'Flutter Web Bridge timeout' } });
    expect(current).toMatchObject({ status: 'fulfilled', value: { text: 'Saved 0' } });
    expect(await page.title()).toBe('shared read');
  });

  test('hidden waits for all duplicate labels to disappear', async () => {
    const labels = f.byText('Choose');
    expect((await labels.all()).filter((n) => n.visible)).toHaveLength(2);
    await Promise.all([labels.hidden(), f.byText('Invoices').click()]);
    await f.byText('Invoice register').visible();
  });

  test('only explicit recovery reconnects a remount and reports it', async ({ page }) => {
    const field = f.byHint('Other');
    const first = await field.visible();
    await page.evaluate(() => {
      const log = { downs: 0, changes: [] as string[] };
      Reflect.set(window, 'editLog', log);
      document.addEventListener('pointerdown', () => log.downs++, true);
      document.addEventListener('input', (e) => log.changes.push((e.target as HTMLInputElement).value), true);
    });
    let recoveries = 0;
    f.events.on('editorRecovered', () => recoveries++);
    expect(await field.typeWithRecovery('Ada')).toEqual({ recovered: true });
    expect(recoveries).toBe(1);
    await f.byText('Other = Ada').visible();
    expect((await field.visible()).handle).not.toBe(first.handle);
    expect(await page.evaluate(() => Reflect.get(window, 'editLog'))).toEqual({
      downs: 1,
      changes: ['A', 'Ad', 'Ada'],
    });
    expect(await page.locator('flt-semantics').count()).toBe(0);
  });

  test('remount never resumes in an unrelated input with the same text', async ({ page }) => {
    await page.evaluate(() => {
      const other = document.createElement('input');
      other.id = 'foreign-editor';
      other.style.cssText = 'position:fixed;top:0;left:0;width:50px';
      document.body.append(other);
      document.addEventListener(
        'input',
        (e) => {
          other.value = (e.target as HTMLInputElement).value;
          document.addEventListener(
            'focusin',
            () => {
              other.focus();
              other.setSelectionRange(other.value.length, other.value.length);
            },
            { capture: true, once: true },
          );
        },
        { capture: true, once: true },
      );
    });
    await expect(f.byHint('Other').typeWithRecovery('Ada')).rejects.toThrow(/replaced|focus|resumed edit/);
    expect(await page.locator('#foreign-editor').inputValue()).toBe('A');
    await f.byText('Other = A').visible();
  });

  test('delayed click dispatches one real press within the action budget', async ({ page }) => {
    const save = f.byRole('button', 'Save');
    await page.evaluate(() => {
      const log: number[] = [];
      Reflect.set(window, 'pressLog', log);
      for (const event of ['pointerdown', 'pointerup'])
        document.addEventListener(event, () => log.push(performance.now()), true);
    });
    for (const delay of [-1, 1.5, NaN, 15_000]) await expect(save.click({ delay })).rejects.toThrow(/delay/);
    await save.clickAndWaitFor('Saved 1', { delay: 150 });
    const log: number[] = await page.evaluate(() => Reflect.get(window, 'pressLog'));
    expect(log).toHaveLength(2);
    expect(log[1] - log[0]).toBeGreaterThanOrEqual(140);
  });

  test('a receipt must be new and a missing receipt never replays a click', async ({ page }) => {
    const save = f.byKey('commit');
    await expect(save.clickAndWaitFor('Saved 0')).rejects.toThrow('already visible');
    await save.clickAndWaitFor('Saved 1');
    const quick = await attach(page, 650);
    await expect(quick.byKey('commit').clickAndWaitFor([{ text: 'Saved 3' }])).rejects.toMatchObject({
      code: 'unconfirmed',
      message: expect.stringContaining('Click sent once'),
    });
    await f.byText('Saved 2').visible();
    expect(f.events.listenerCount('change')).toBe(0);
  });

  test('strict controller checks decline an obscured field before editing it', async ({ page }) => {
    const masked = f.byKey('masked');
    await expect(masked.fillAndVerify('sample')).rejects.toThrow('obscured');
    expect(await page.evaluate(() => (document.activeElement as HTMLInputElement).value === '')).toBe(true);
    await masked.fill('sample');
    const reply = await send(page, {
      v: 1,
      id: 'masked',
      method: 'findElements',
      params: { locator: [{ key: 'masked' }], editor: true },
    });
    expect(reply).toMatchObject({ result: [{ editor: { matches: null } }] });
    expect(JSON.stringify(reply)).not.toContain('sample');
  });

  test('mounted targets scroll into view and an unrelated animation does not block clicks', async ({
    page,
  }) => {
    await page.evaluate(() => {
      Reflect.set(window, 'wheels', 0);
      document.addEventListener(
        'wheel',
        () => {
          Reflect.set(window, 'wheels', Reflect.get(window, 'wheels') + 1);
        },
        true,
      );
    });
    const target = f.byText('Trip 33');
    expect((await target.all())[0].visible).toBe(false);
    await target.scrollIntoView();
    expect(await page.evaluate(() => Reflect.get(window, 'wheels'))).toBeGreaterThan(0);
    await target.click();
    await f.byText('Opened 33').visible();
    await f.byText('Animate').click();
    const quick = await attach(page, 300);
    await expect(quick.waitForIdle()).rejects.toThrow(/timeout/);
    await f.byKey('commit').click();
    await f.byText('Saved 1').visible();
    await f.byText('Animate').click();
    await f.waitForIdle();
  });

  test('wheel scrolling progresses while a separate animation runs', async () => {
    await f.byText('Animate').click();
    const steps = await f.scrollUntilVisible([{ text: 'Trip 2' }], [{ text: 'Trip 22' }], 148, 12);
    expect(steps).toBeGreaterThan(0);
    await f.byText('Trip 22').clickAndWaitFor('Opened 22');
  });

  test('normal wheel scrolling avoids a center obstruction and reveals a nested shelf', async () => {
    await f.byText('Shelves').clickAndWaitFor('First shelf');
    await f.waitForIdle();
    const edge = f.byRole('button', 'Behind footer');
    expect(await edge.visible()).toMatchObject({ hitPoint: null });
    expect((await edge.scrollIntoView()).hitPoint).not.toBeNull();
    expect((await f.byText('Last shelf').scrollIntoView()).hitPoint).not.toBeNull();
    const far = f.byText('Far book');
    expect((await far.scrollIntoView()).hitPoint).not.toBeNull();
    await far.clickAndWaitFor('Selected Far book');
  });

  test('fast scrolling waits for the list and accepts an item in a nested shelf', async () => {
    await f.setMode('fast');
    const [jumps] = await Promise.all([
      f.scrollUntilVisible([{ text: 'First shelf' }], [{ text: 'Near book' }], 150, 3),
      f.byText('Shelves').click(),
    ]);
    expect(jumps).toBeGreaterThan(0);
    await f.byText('Near book').clickAndWaitFor('Selected Near book');
  });

  test('fast mode is explicit, reloadable and reversible across clients', async ({ page }) => {
    expect(f.mode).toBe('normal');
    const request: Command = {
      v: 1,
      id: 'jump',
      method: 'jumpUntilVisible',
      params: {
        anchor: [{ text: 'Trip 2' }],
        target: [{ text: 'Trip 22' }],
        direction: 1,
        maxSteps: 20,
        timeoutMs: 2000,
      },
    };
    await expect(send(page, request)).resolves.toMatchObject({ error: { code: 'unsupported' } });
    const fast = await attach(page, { mode: 'fast', timeoutMs: 10000 });
    expect((await fast.ready()).mode).toBe('fast');
    expect(f.mode).toBe('fast');
    expect((await (await attach(page, 5000)).ready()).mode).toBe('fast');
    await page.evaluate(() => {
      location.hash = 'same-document';
    });
    expect(f.mode).toBe('fast');
    await expect(fast.startFrameTimings()).rejects.toThrow(/normal mode/);
    await page.reload();
    await page.waitForFunction(() => '__flutterPlaywrightBridge' in window);
    expect(fast.mode).toBe('normal');
    expect(await send(page, { v: 1, id: 'boot', method: 'handshake', params: {} })).toMatchObject({
      result: { mode: 'normal' },
    });
    expect((await fast.byText('Trip 10').scrollIntoView()).hitPoint).not.toBeNull();
    await fast.byText('Trip 2').scrollIntoView();
    expect((await fast.ready()).mode).toBe('fast');
    const steps = await fast.scrollUntilVisible([{ text: 'Trip 2' }], [{ text: 'Trip 22' }], 120, 25);
    expect(steps).toBeGreaterThan(0);
    await fast.byText('Trip 22').clickAndWaitFor('Opened 22');
    await fast.byText('Trip 2').scrollIntoView();
    await fast.byText('Trip 2').clickAndWaitFor('Opened 2');
    await fast.setMode('normal');
    expect(f.mode).toBe('normal');
    expect((await fast.ready()).mode).toBe('normal');
    await expect(send(page, request)).resolves.toMatchObject({ error: { code: 'unsupported' } });
    await expect(attach(page, { mode: 'other' as 'fast' })).rejects.toThrow('mode');
  });

  test('frame timing collection is bounded to a normal mode interval', async () => {
    expect(await f.startFrameTimings()).toMatchObject({ recording: true, frames: 0 });
    await expect(f.setMode('fast')).rejects.toThrow('Stop frame recording');
    await f.byText('Animate').click();
    await expect.poll(async () => (await f.startFrameTimings()).frames).toBeGreaterThan(0);
    await f.byText('Animate').click();
    const result = await f.stopFrameTimings();
    expect(result.recording).toBe(false);
    expect(result.maxTotalMs).toBeGreaterThan(0);
    expect(await f.stopFrameTimings()).toEqual(result);
  });

  test('dismissal is a separate observable postcondition', async () => {
    const title = f.byText('Confirm action');
    await f.byText('Dialog').click();
    await title.visible();
    await f.byText('Dismiss').click();
    await title.hidden();
    expect((await title.all()).some((n) => n.visible)).toBe(false);
    await f.byKey('commit').clickAndWaitFor('Saved 1');
  });

  test('keyless invoice row scope survives reordering and refuses ambiguity', async () => {
    await f.byRole('button', 'Invoices').clickAndWaitFor('Invoice register');
    const edit = f.byRole('row').containingText('INV-1024').byRole('button', 'Edit');
    const order = f.byRole('row').containingText('Oldest first');
    const glyphs = (await order.byRole('icon').all()).filter((n) => n.icon);
    expect(glyphs).toHaveLength(1);
    expect((await order.byIcon(glyphs[0].icon!).visible()).handle).toBe(glyphs[0].handle);
    expect(() => f.byText('Edit').containingText('ignored')).toThrow('byRole');
    expect(() => order.containingText('second')).toThrow('one content filter');

    await expect(f.byRole('button', 'Edit').click()).rejects.toThrow(/ambiguous/i);
    await f.byText('No invoice edits').visible();
    const firstY = (await edit.visible()).bounds.y;
    await edit.clickAndWaitFor('Edited invoice INV-1024 · 1');
    await order.byTooltip('Reverse invoice order').clickAndWaitFor('Newest first');
    expect((await edit.visible()).bounds.y).toBeGreaterThan(firstY);
    await edit.clickAndWaitFor('Edited invoice INV-1024 · 2');

    await f.byRole('button', 'Import invoice copy').clickAndWaitFor('Invoice copy imported');
    await expect(edit.click()).rejects.toThrow(/ambiguous/i);
    await f.byText('Edited invoice INV-1024 · 2').visible();
    await f.byText('Cedar Printworks edits: 0').visible();
  });

  test('framework and unhandled Dart failures reach the host', async () => {
    const seen: string[] = [];
    f.assertNoErrors();
    f.events.on('errorRaised', (e) => seen.push(e.kind));
    await f.byText('Framework error').click();
    await expect.poll(() => seen).toContain('framework');
    await f.byText('Async error').click();
    await expect.poll(() => seen).toContain('dart');
    expect(() => f.assertNoErrors()).toThrow(/Flutter reported .*dart/);
  });

  test('reject malformed messages and ignore events from frames', async ({ page }) => {
    const wire = await page.evaluate(async () => {
      const w = window as Window & {
        __flutterPlaywrightBridge?: { handleCommand(raw: string): Promise<string> };
      };
      return w.__flutterPlaywrightBridge!.handleCommand('{');
    });
    expect(JSON.parse(wire)).toMatchObject({ v: 1, id: null, error: { code: 'invalidRequest' } });
    const errors: unknown[] = [];
    f.events.on('errorRaised', (e) => errors.push(e));
    await page.evaluate(async () => {
      const iframe = document.createElement('iframe');
      document.body.appendChild(iframe);
      await new Promise<void>((done) => {
        iframe.onload = () => done();
        iframe.srcdoc = '<p>Subframe</p>';
      });
    });
    await page.frames()[1].evaluate(async () => {
      const emit = Reflect.get(window, '__flutterPlaywrightBridgeEmit');
      await emit(JSON.stringify({ v: 1, event: 'errorRaised', data: { kind: 'dart', message: 'forged' } }));
    });
    expect(errors).toEqual([]);
    await expect(
      send(page, { v: 1, id: 'empty', method: 'findElements', params: { locator: [] } }),
    ).rejects.toThrow();
    await f.byText('Saved 0').visible();
  });
});

for (const variant of ['disabled', 'production']) {
  test(variant + ' build does not expose automation', async ({ page }) => {
    await page.goto('./' + variant + '/');
    await page.waitForSelector('flutter-view');
    expect(await page.evaluate(() => '__flutterPlaywrightBridge' in window)).toBe(false);
    await expect(send(page, { v: 1, id: '1', method: 'handshake', params: {} })).rejects.toThrow(
      'bridge unavailable',
    );
  });
}

for (const replaceEditor of [false, true]) {
  test(`fill stops when ${replaceEditor ? 'the editor changes' : 'Flutter does not acknowledge input'}`, async ({
    page,
  }) => {
    await page.setContent(
      '<form data-inputs="0" data-submissions="0">' +
        '<input value="previous text" style="width:140px;height:40px"></form>',
    );
    const flutter = await attach(page, 1500);
    await page.evaluate((replaceEditor) => {
      const form = document.querySelector('form')!;
      let field = form.querySelector('input')!;
      let editorHandle = 'ed1';
      let inputs = 0;
      let submissions = 0;
      form.addEventListener('input', () => {
        form.dataset.inputs = String(++inputs);
      });
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        form.dataset.submissions = String(++submissions);
      });
      if (replaceEditor) {
        field.addEventListener('keyup', (event) => {
          if (event.key.toLowerCase() !== 'a' || !(event.ctrlKey || event.metaKey)) return;
          const replacement = field.cloneNode() as HTMLInputElement;
          field.replaceWith(replacement);
          field = replacement;
          editorHandle = 'ed2';
          field.focus();
          field.select();
        });
      }
      Reflect.set(window, '__flutterPlaywrightBridge', {
        async handleCommand(raw: string) {
          const { v, id, method, params } = JSON.parse(raw);
          const { x, y, width, height } = field.getBoundingClientRect();
          const node = {
            handle: 'a',
            parent: null,
            visible: true,
            focused: true,
            bounds: { x, y, width, height },
            hitPoint: { x: x + width / 2, y: y + height / 2 },
            ...(params.editor && {
              editor: {
                handle: editorHandle,
                selectedAll: field.selectionStart === 0 && field.selectionEnd === field.value.length,
                matches: inputs === 0,
              },
            }),
          };
          return JSON.stringify({ v, id, method, result: [node] });
        },
      });
    }, replaceEditor);

    const value = 'mock replacement 42';
    const attempt = flutter.byKey('editor').fill(value);
    await expect(attempt).rejects.toThrow(/editor|field|controller|acknowledg/i);
    await expect(attempt).rejects.not.toThrow(value);
    expect(await page.locator('input').inputValue()).toBe(replaceEditor ? 'previous text' : value);
    expect(await page.locator('form').getAttribute('data-inputs')).toBe(replaceEditor ? '0' : '1');
    expect(await page.locator('form').getAttribute('data-submissions')).toBe('0');
  });
}

for (const [shape, target, iso, width, height] of [
  ['dialog', 'Invoice date', '2028-02-29', 390, 844],
  ['input', 'Due date', '2027-11-23', 1200, 740],
  ['inline', '', '2028-01-08', 390, 844],
  ['landscape', 'Invoice date', '2027-12-15', 900, 450],
] as const) {
  test('selectDate verifies ' + shape, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const f = await attach(page, { timeoutMs: 6000, mode: shape === 'inline' ? 'fast' : 'normal' });
    await page.goto('./checks/?dates=' + shape + (shape === 'input' ? '&theme=m2' : ''));
    await f.ready();
    await (target ? f.byLabel(target) : f.byRole('calendar')).selectDate(iso);
    await f.byText(iso + ' #1').visible();
    expect(await page.locator('flt-semantics').count()).toBe(0);
    f.assertNoErrors();
  });
}
test('selectDate rejects invalid, ambiguous, disabled and unavailable dates', async ({ page }) => {
  const f = await attach(page, 5000);
  await page.goto('./checks/?dates=dialog');
  await f.ready();
  const trigger = f.byText('Invoice date');
  for (const value of ['2027-02-29', '2028-04-31', '2027-1-1', '0000-01-01'])
    await expect(trigger.selectDate(value)).rejects.toThrow('YYYY-MM-DD');
  await expect(f.byRole('button', 'Select date').selectDate('2027-12-01')).rejects.toThrow('Ambiguous');
  await expect(trigger.selectDate('2027-12-13')).rejects.toThrow('disabled');
  await f.byText('Cancel').click();
  await f.byRole('dateDialog').hidden();
  await expect(trigger.selectDate('2027-10-30')).rejects.toThrow('outside');
  await f.byText('Cancel').click();
  await f.byRole('dateDialog').hidden();
  await f.byText('No date').visible();
  f.assertNoErrors();
});

test('selectDate can use an already open, explicitly targeted calendar', async ({ page }) => {
  const f = await attach(page, 5000);
  await page.goto('./checks/?dates=dialog');
  await f.ready();
  await f.byKey('second').click();
  await f.byRole('dateDialog').selectDate('2028-03-12');
  await f.byText('2028-03-12 #1').visible();
  f.assertNoErrors();
});

test('booking reflects the chosen month and retains it on reopen', async ({ page }) => {
  const f = await attach(page, 8000);
  await page.goto('./qa-false/');
  await f.ready();
  await f.byText('Choose date').selectDate('2026-07-15');
  await f.byText('July 15').click();
  await f.byRole('calendar').byRole('selectedDay', '2026-07-15').visible();
  await f.byText('Cancel').click();
  await f.byRole('dateDialog').hidden();
  await f.byText('July 15').visible();
  f.assertNoErrors();
});

test('diagnostics are opt-in, bounded and safe to attach after a failed assertion', async ({
  page,
}, info) => {
  expect((await attach(page)).diagnostics()).toBeUndefined();
  const f = await attach(page, { diagnostics: 'on-failure' });
  await page.goto('./checks/');
  await f.ready();
  await f.ready();
  await f.byHint('Other').typeWithRecovery('Ada');
  await f.byText('Other = Ada').visible();
  const trace = f.diagnostics()!;
  for (const event of [
    'focusChanged',
    'frameActivity',
    'editorRecovered',
    'dispatchClick',
    'treeInvalidated',
  ])
    expect(
      trace.events.some((e) => e.event === event),
      event,
    ).toBe(true);
  expect(trace.events.filter((e) => e.event === 'pointerObserved').map((e) => e.phase)).toEqual([
    'down',
    'up',
  ]);
  const editors = trace.events.filter((e) => e.event === 'widgets' && e.editor);
  expect(new Set(editors.map((e) => e.widget)).size).toBeGreaterThan(1);
  await page.evaluate(async () => {
    const emit = Reflect.get(window, '__flutterPlaywrightBridgeEmit');
    await emit(
      JSON.stringify({
        v: 1,
        event: 'routeChanged',
        data: { action: 'push', name: 'private-path', dialog: false },
      }),
    );
    await emit(
      JSON.stringify({
        v: 1,
        event: 'errorRaised',
        data: { kind: 'dart', message: 'private-message', stack: 'private-stack' },
      }),
    );
  });
  const files: typeof info.attachments = [];
  const capture: typeof info.attach = async (name, options) => {
    files.push({ name, contentType: options!.contentType!, body: Buffer.from(options!.body!) });
  };
  await attachDiagnostics({ page }, { ...info, status: 'passed', attach: capture } as typeof info);
  expect(files).toHaveLength(0);
  await attachDiagnostics({ page }, { ...info, status: 'failed', attach: capture } as typeof info);
  expect(files[0].name).toBe('flutter-diagnostics');
  const body = files[0].body!.toString();
  expect(body).not.toMatch(/private-|Ada|Other/);
  expect(JSON.parse(body).events.at(-1)).toMatchObject({ event: 'errorRaised', kind: 'dart' });
  const repeated = Array.from({ length: 64 }, () => [{ text: 'secret-lookup' }]);
  await f.findMany(repeated);
  expect(f.diagnostics()!.events.findLast((e) => e.event === 'widgets')).toMatchObject({ samples: 64 });
  for (let i = 0; i < 5; i++) await f.findMany(repeated.map((_, j) => [{ text: 'secret-lookup' + j }]));
  expect(f.diagnostics()!.events.some((e) => e.event === 'dispatchClick')).toBe(true);
  expect(f.diagnostics()!.events).toHaveLength(256);
  expect(f.diagnostics()!.dropped).toBeGreaterThan(0);
  expect(JSON.stringify(f.diagnostics())).not.toContain('secret-lookup');
});

test('an observed state reversal is visible without exposing the selection', async ({ page }) => {
  const f = await attach(page, { diagnostics: 'on-failure' });
  await page.goto('./checks/');
  await f.ready();
  const orders = [];
  for (const color of ['Red', 'Blue', 'Red']) {
    await f
      .byKey('row-' + color)
      .byText('Choose')
      .clickAndWaitFor('Picked ' + color);
    await f.byText('Picked Red').all();
    orders.push(f.diagnostics()!.events.findLast((e) => e.event === 'widgets')!);
  }
  expect(new Set(orders.map((e) => e.query)).size).toBe(1);
  expect(orders.map((e) => e.count)).toEqual([1, 0, 1]);
  expect(orders[0].order).toBe(orders[2].order);
  expect(orders[0].order).not.toBe(orders[1].order);
  expect(JSON.stringify(f.diagnostics())).not.toMatch(/Red|Blue|Picked/);
});

test('diagnostics survive reload and respect the listener switch', async ({ page }) => {
  // @ts-expect-error runtime validation for JS callers
  await expect(attach(page, { diagnostics: true })).rejects.toThrow('Expected on-failure');
  const f = await attach(page, { diagnostics: 'on-failure' });
  await page.goto('./checks/');
  await f.ready();
  expect(
    await send(page, { v: 1, id: 'off', method: 'handshake', params: { diagnostics: false } }),
  ).toHaveProperty('result');
  await f.byKey('row-Red').byText('Choose').clickAndWaitFor('Picked Red');
  expect(f.diagnostics()!.events.some((e) => e.event === 'pointerObserved')).toBe(false);
  await page.reload();
  await f.ready();
  await f.drag([{ text: 'Drag ticket' }], [{ text: 'Drop here' }]);
  await f.visible([{ text: 'Ticket moved' }]);
  const events = f.diagnostics()!.events;
  expect(events.filter((e) => e.event === 'document')).toHaveLength(2);
  expect(events.filter((e) => e.event === 'pointerObserved').map((e) => e.phase)).toEqual(['down', 'up']);
  expect(events.some((e) => e.event === 'dispatchDrag')).toBe(true);
  expect(
    events
      .filter((e) => e.event === 'end')
      .slice(-2)
      .map((e) => e.action),
  ).toEqual(['drag', 'visible']);
});

test('diagnostics normalize raw selectors and record direct action outcomes', async ({ page }) => {
  const f = await attach(page, { diagnostics: 'on-failure' });
  await page.goto('./checks/');
  await f.ready();
  await f.findMany([[{ label: 'Create', role: 'button' }], [{ role: 'button', label: 'Create' }]]);
  expect(f.diagnostics()!.events.findLast((e) => e.event === 'widgets')).toMatchObject({
    by: 'role',
    samples: 2,
  });
  const note = [{ key: 'note' }];
  await f.scrollIntoView(note);
  await f.fill(note, 'A');
  await f.type(note, 'B');
  await expect(f.scrollUntilVisible(note, note, 0)).rejects.toThrow('wheel delta');
  const events = f.diagnostics()!.events;
  expect(events.filter((e) => e.event === 'end').map((e) => e.action)).toEqual([
    'scrollIntoView',
    'fill',
    'type',
  ]);
  expect(events.at(-1)).toMatchObject({ event: 'failed', action: 'scrollUntilVisible' });
});

test('diagnostics teardown tolerates an in-flight binding failure', async ({}, info) => {
  const broken = {
    exposeBinding: async () => {
      throw Error('page closed');
    },
  } as unknown as import('@playwright/test').Page;
  const setup = attach(broken, { diagnostics: 'on-failure' });
  await Promise.all([
    expect(setup).rejects.toThrow('page closed'),
    attachDiagnostics({ page: broken }, info),
  ]);
});
