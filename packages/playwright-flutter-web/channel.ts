import { createHmac, randomBytes } from 'node:crypto';
import type { Page, TestInfo } from '@playwright/test';
import { EventEmitter } from 'node:events';
import {
  command,
  response,
  event,
  locator as parseLocator,
  type Locator,
  type Command,
  type Response,
  type Event,
} from '../protocol/v1.ts';

export type { Locator, Command, Response, Event } from '../protocol/v1.ts';
export type Selector = Locator[number];
export type FlutterIcon = Extract<Selector, { icon: unknown }>['icon'];
export type ClickOptions = { delay?: number };
export type FlutterMode = 'normal' | 'fast';
export type AttachOptions = { timeoutMs?: number; mode?: FlutterMode; diagnostics?: 'on-failure' };
type Result<M extends Command['method']> = Extract<Response, { method: M }>['result'];
export type FlutterElement = Result<'findElements'>[number];

export function decodeReply(request: Command, wire: string) {
  const reply = response.parse(JSON.parse(wire));
  if (reply.id !== request.id || ('method' in reply && reply.method !== request.method)) {
    throw new Error('Mismatched Flutter Web Bridge reply');
  }
  if (
    'result' in reply &&
    reply.method === 'findMany' &&
    request.method === 'findMany' &&
    reply.result.length !== request.params.locators.length
  )
    throw Error('Mismatched Flutter Web Bridge batch length');
  return reply;
}

class BridgeTimeout extends Error {
  constructor() {
    super('Flutter Web Bridge timeout');
  }
}

function remaining(end: number) {
  const ms = end - performance.now();
  if (ms <= 0) throw new BridgeTimeout();
  return Math.ceil(ms);
}

// Playwright's evaluate() has no timeout. Bound reads on the host so a stalled
// page cannot hold the caller or dispatch input when a late reply arrives.
async function within<T>(end: number, read: () => Promise<T>) {
  const ms = remaining(end);
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new BridgeTimeout()), ms);
  });
  try {
    const result = await Promise.race([read(), timeout]);
    remaining(end);
    return result;
  } finally {
    clearTimeout(timer);
  }
}

/** Send a single v1 command. The caller owns its id. No input is retried. */
export async function send(page: Page, request: Command) {
  return dispatch(page, request);
}

async function dispatch(page: Page, request: Command, end?: number, history?: History) {
  const parsed = command.parse(request);
  const wire = JSON.stringify(parsed);
  // Raw commands allow the SDK's own timeout reply to arrive over the wire.
  const ms = 'timeoutMs' in parsed.params ? parsed.params.timeoutMs : 5000;
  end ??= performance.now() + Math.min(2147483647, ms + 250);
  const reply = await within(end, () =>
    page.evaluate(async (input) => {
      const bridge = (
        window as Window & {
          __flutterPlaywrightBridge?: { handleCommand(input: string): Promise<string> };
        }
      ).__flutterPlaywrightBridge;
      if (!bridge)
        throw new Error(
          'Flutter Web bridge unavailable. Check the QA entrypoint and FLUTTER_PLAYWRIGHT_BRIDGE_ENABLED.',
        );
      return bridge.handleCommand(input);
    }, wire),
  );
  const result = decodeReply(parsed, reply);
  if (history) {
    if ('error' in result) history.add('commandFailed', { method: parsed.method, code: result.error.code });
    else if (parsed.method === 'findElements' && result.method === 'findElements')
      history.match(parsed.params.locator, result.result);
    else if (parsed.method === 'findMany' && result.method === 'findMany')
      result.result.forEach((rows, i) => history.match(parsed.params.locators[i], rows));
    else if (result.method === 'getSnapshot') history.match(null, result.result);
    else if (result.method === 'handshake' || result.method === 'setMode')
      history.add(result.method, { mode: result.result.mode });
    else history.add(result.method);
  }
  return result;
}

function oneVisible(result: FlutterElement[], locator: Locator) {
  const nodes = result.filter((n) => n.visible);
  if (nodes.length > 1) throw Error('Ambiguous locator ' + JSON.stringify(locator));
  return nodes.at(0);
}

function sameHit(previous?: FlutterElement, current?: FlutterElement) {
  return (
    !!previous?.hitPoint &&
    !!current?.hitPoint &&
    previous.handle === current.handle &&
    previous.hitPoint.x === current.hitPoint.x &&
    previous.hitPoint.y === current.hitPoint.y
  );
}

type Queries = {
  byKey(key: string): FlutterLocator;
  byText(text: string): FlutterLocator;
  byRole(role: string, label?: string): FlutterLocator;
  byLabel(label: string): FlutterLocator;
  byHint(hint: string): FlutterLocator;
  byTooltip(tooltip: string): FlutterLocator;
  byIcon(icon: FlutterIcon): FlutterLocator;
  locator(rule: Selector): FlutterLocator;
};

/** Retains locator rules only. Every action measures the current Flutter tree. */
export type FlutterLocator = Queries & {
  containingText(text: string): FlutterLocator;
  containingIcon(icon: FlutterIcon): FlutterLocator;
  click(options?: ClickOptions): Promise<void>;
  clickAndWaitFor(result: string | Locator, options?: ClickOptions): Promise<void>;
  selectDate(iso: string): Promise<void>;
  type(value: string): Promise<void>;
  typeWithRecovery(value: string): Promise<{ recovered: boolean }>;
  fill(value: string): Promise<void>;
  fillAndVerify(value: string): Promise<void>;
  visible(): Promise<FlutterElement>;
  hidden(): Promise<void>;
  all(): Promise<FlutterElement[]>;
  scrollIntoView(): Promise<FlutterElement>;
};

type Read = {
  locator: Locator;
  end: number;
  resolve: (rows: FlutterElement[]) => void;
  reject: (e: unknown) => void;
};
type TraceRow = { ms: number; event: string; [key: string]: unknown };
class History {
  private readonly start = performance.now();
  private readonly key = randomBytes(32);
  private readonly rows: TraceRow[] = [];
  private dropped = 0;
  private lastPoll?: string;
  private tag(value: unknown) {
    return createHmac('sha256', this.key).update(JSON.stringify(value)).digest('hex').slice(0, 16);
  }
  add(event: string, fields: Record<string, unknown> = {}) {
    const ms = Math.round((performance.now() - this.start) * 10) / 10;
    const poll = event === 'widgets' ? JSON.stringify(fields) : undefined;
    if (poll && poll === this.lastPoll) {
      const last = this.rows[this.rows.length - 1];
      last.samples = Number(last.samples ?? 1) + 1;
      last.lastMs = ms;
      return;
    }
    this.lastPoll = poll;
    if (this.rows.length === 256) {
      // Cursor blinking can interleave idle/frame events with every poll.
      // Keep the newest half intact and evict older background noise first.
      const noise = this.rows.findIndex(
        (row, i) =>
          i < 128 &&
          (row.event === 'frameActivity' ||
            row.event === 'idleStateChanged' ||
            row.event === 'treeInvalidated' ||
            (row.event === 'widgets' && row.count === 0)),
      );
      this.rows.splice(Math.max(0, noise), 1);
      this.dropped++;
    }
    this.rows.push({ ms, event, ...fields });
  }
  runtime(update: Event) {
    // Never copy free-form exception messages, stacks or route names.
    switch (update.event) {
      case 'errorRaised':
        return this.add(update.event, { kind: update.data.kind });
      case 'routeChanged':
        return this.add(update.event, { action: update.data.action, dialog: update.data.dialog });
      case 'appReady':
      case 'idleStateChanged':
      case 'treeInvalidated':
      case 'pointerObserved':
      case 'focusChanged':
      case 'frameActivity':
        this.add(update.event, update.data);
    }
  }
  match(locator: Locator | null, rows: FlutterElement[]) {
    const first = rows.find((n) => n.visible) ?? rows[0];
    const editor = first?.editor;
    this.add('widgets', {
      query: locator ? this.tag(locator) : 'snapshot',
      by: locator ? Object.keys(locator[locator.length - 1])[0] : 'snapshot',
      count: rows.length,
      // A per-page digest can reveal A -> B -> A without exporting the row data.
      order: this.tag(rows.slice(0, 32).map((n) => [n.key, n.text, n.label, n.visible])),
      ...(first && {
        widget: this.tag(first.handle),
        visible: first.visible,
        hit: first.hitPoint,
        focused: first.focused,
        ...(editor && { editor: this.tag(editor.handle), controllerMatches: editor.matches }),
      }),
    });
  }
  snapshot() {
    return { version: 1, dropped: this.dropped, events: structuredClone(this.rows) };
  }
}

type Connection = {
  history?: History;
  events: EventEmitter;
  mode: FlutterMode;
  batch: boolean;
  queue: Read[];
  errors: number;
  lastError?: string;
};
const hosts = new WeakMap<Page, Promise<Connection>>();
function listen(page: Page) {
  let host = hosts.get(page);
  if (!host) {
    const events = new EventEmitter();
    const state: Connection = { events, mode: 'normal', batch: false, queue: [], errors: 0 };
    host = page
      .exposeBinding('__flutterPlaywrightBridgeEmit', ({ frame }, input: unknown) => {
        if (frame !== page.mainFrame() || typeof input !== 'string') return;
        let message: unknown;
        try {
          message = JSON.parse(input);
        } catch {
          return;
        }
        const update = event.safeParse(message);
        if (!update.success) return;
        if (update.data.event === 'errorRaised') {
          state.errors++;
          state.lastError = update.data.data.kind;
        }
        state.history?.runtime(update.data);
        if (!['pointerObserved', 'focusChanged', 'frameActivity'].includes(update.data.event))
          events.emit('change');
        events.emit(update.data.event, update.data.data);
      })
      .then(() => {
        // The binding survives navigation. The Flutter runtime belongs to the document.
        // Hash changes do not load a new document and must preserve the current mode.
        page.on('domcontentloaded', () => {
          state.history?.add('document');
          state.mode = 'normal';
          state.batch = false;
        });
        return state;
      });
    hosts.set(page, host);
    host.catch(() => hosts.delete(page));
  }
  return host;
}

// Register once with test.afterEach(attachDiagnostics). This also covers assertions outside the bridge.
export async function attachDiagnostics({ page }: { page: Page }, info: TestInfo) {
  const history = (await hosts.get(page)?.catch(() => undefined))?.history;
  if (history && (info.status === 'failed' || info.status === 'timedOut' || info.status === 'interrupted')) {
    await info.attach('flutter-diagnostics', {
      body: Buffer.from(JSON.stringify(history.snapshot())),
      contentType: 'application/json',
    });
  }
}

/** Attach before navigation to receive startup events, or call ready() on a running app. */
export async function attach(page: Page, options: number | AttachOptions = {}) {
  const timeoutMs = typeof options === 'number' ? options : (options.timeoutMs ?? 5000);
  let preferred = typeof options === 'number' ? undefined : options.mode;
  if (preferred !== undefined && preferred !== 'normal' && preferred !== 'fast')
    throw TypeError('Expected normal or fast mode');
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2147483647)
    throw RangeError('Expected a positive timeout in milliseconds');
  const diagnostics = typeof options === 'number' ? undefined : options.diagnostics;
  if (diagnostics !== undefined && diagnostics !== 'on-failure')
    throw TypeError('Expected on-failure diagnostics');
  const connection = await listen(page);
  if (diagnostics) connection.history ??= new History();
  const history = connection.history;
  async function action<T>(name: string, run: () => Promise<T>) {
    history?.add('start', { action: name });
    try {
      const result = await run();
      history?.add('end', { action: name });
      return result;
    } catch (error) {
      const reason =
        error instanceof Error
          ? [
              'Flutter controller did not confirm',
              'Flutter field lost focus',
              'Flutter field was replaced',
              'Flutter editor was replaced',
              'Ambiguous locator',
              'Timeout',
              'Click sent once',
              'Flutter Web Bridge timeout',
              'Date is disabled',
              'Flutter editor changed',
            ].find((prefix) => error.message.startsWith(prefix))
          : undefined;
      history?.add('failed', { action: name, reason: reason ?? 'other' });
      throw error;
    }
  }
  const { events, errors: errorsAtAttach } = connection;
  let serial = 0;
  const deadline = () => performance.now() + timeoutMs;
  async function call<M extends Command['method']>(
    method: M,
    params: Extract<Command, { method: M }>['params'],
    end = deadline(),
  ): Promise<Result<M>> {
    const reply = await dispatch(
      page,
      { v: 1, id: String(++serial), method, params } as Command,
      end,
      history,
    );
    if ('error' in reply) throw Error(reply.error.code + ' ' + reply.error.message);
    return reply.result as Result<M>;
  }
  async function setMode(mode: FlutterMode, end = deadline()) {
    const actual = await call('setMode', { mode }, end);
    if (actual.mode !== mode) throw Error('Flutter mode switch failed');
    preferred = connection.mode = mode;
  }
  async function ready() {
    const end = deadline();
    await page.waitForFunction(
      () =>
        typeof (window as Window & { __flutterPlaywrightBridge?: { handleCommand?: unknown } })
          .__flutterPlaywrightBridge?.handleCommand === 'function',
      null,
      { timeout: timeoutMs },
    );
    while (performance.now() < end) {
      const state = await call('handshake', history ? { diagnostics: true } : {}, end);
      if (state.ready) {
        connection.batch = state.commands.includes('findMany');
        connection.mode = state.mode ?? 'normal';
        if (preferred !== undefined && preferred !== connection.mode) {
          if (!state.commands.includes('setMode')) throw Error('Flutter SDK does not support fast mode');
          await setMode(preferred, end);
        }
        return { ...state, mode: connection.mode };
      }
      await nextFrame(end);
    }
    throw Error('Flutter did not render its first frame');
  }
  function nextFrame(end: number) {
    return within(end, () =>
      page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => done()))),
    );
  }
  // Only independent reads can share a bridge call. Never batch user input.
  const findMany = (locators: Locator[], end = deadline()) => call('findMany', { locators }, end);
  function find(locator: Locator, end = deadline()): Promise<FlutterElement[]> {
    if (!connection.batch) return call('findElements', { locator }, end);
    // Each caller owns its timeout. The shared read can run until the last deadline.
    return within(
      end,
      () =>
        new Promise<FlutterElement[]>((resolve, reject) => {
          const group = connection.queue;
          group.push({ locator: parseLocator.parse(locator), end, resolve, reject });
          if (group.length === 64) connection.queue = [];
          if (group.length !== 1) return;
          queueMicrotask(async () => {
            if (connection.queue === group) connection.queue = [];
            try {
              const rows =
                group.length === 1
                  ? [await call('findElements', { locator: group[0].locator }, end)]
                  : await findMany(
                      group.map((q) => q.locator),
                      Math.max(...group.map((q) => q.end)),
                    );
              group.forEach((q, i) => q.resolve(rows[i]));
            } catch (error) {
              group.forEach((q) => q.reject(error));
            }
          });
        }),
    );
  }
  async function scrollIntoView(locator: Locator) {
    if (connection.mode === 'fast') return call('scrollIntoView', { locator, timeoutMs });
    const end = deadline();
    let hover: { x: number; y: number } | undefined;
    for (;;) {
      const step = await call('wheelStep', { locator }, end);
      if ('visible' in step) return step.visible;
      const { point, delta } = step;
      remaining(end);
      if (!hover || hover.x !== point.x || hover.y !== point.y) {
        await page.mouse.move(point.x, point.y);
        hover = point;
      } else {
        await page.mouse.wheel(delta.x, delta.y);
        await nextFrame(end);
      }
      await nextFrame(end);
    }
  }
  function resolve(locator: Locator, action: boolean, end?: number): Promise<FlutterElement>;
  function resolve(locator: Locator, action: 'hidden', end?: number): Promise<void>;
  async function resolve(
    locator: Locator,
    action: boolean | 'hidden',
    end = deadline(),
  ): Promise<FlutterElement | void> {
    let previous: FlutterElement | undefined;
    let missing = false;
    // Subscribe before looking so an event during a page round trip is never lost.
    let changed = false;
    let wake: (() => void) | undefined;
    const notify = () => {
      changed = true;
      wake?.();
    };
    events.on('change', notify);
    page.on('close', notify);
    try {
      while (performance.now() < end) {
        if (page.isClosed()) throw Error('Page closed while waiting for Flutter');
        changed = false;
        const nodes = await find(locator, end);
        const node = action === 'hidden' ? nodes.find((n) => n.visible) : oneVisible(nodes, locator);
        if (node && !action) return node;
        if (action === 'hidden' && !node) {
          if (missing) return;
          missing = true;
          await nextFrame(end);
          continue;
        }
        missing = false;
        const point = action === true && node?.hitPoint;
        if (node && point) {
          if (sameHit(previous, node)) return node;
          previous = node;
          await nextFrame(end);
          continue;
        }
        previous = undefined;
        if (!changed)
          await new Promise<void>((done) => {
            // Paint and scroll transforms can move without a widget rebuild.
            const timer = setTimeout(done, Math.min(100, end - performance.now()));
            wake = () => {
              clearTimeout(timer);
              done();
            };
          });
        wake = undefined;
      }
    } catch (error) {
      if (!(error instanceof BridgeTimeout)) throw error;
    } finally {
      events.off('change', notify);
      page.off('close', notify);
    }
    throw Error('Timeout ' + JSON.stringify(locator));
  }
  async function click(
    locator: Locator,
    result?: string | Locator,
    { delay = 0 }: ClickOptions = {},
    end = deadline(),
  ) {
    if (!Number.isSafeInteger(delay) || delay < 0 || delay >= timeoutMs)
      throw RangeError('Click delay must be a nonnegative integer below the action timeout');
    const receipt =
      result === undefined
        ? null
        : parseLocator.parse(typeof result === 'string' ? [{ text: result }] : result);
    const appeared = async (path: Locator) => oneVisible(await find(path, end), path);
    let target = await resolve(locator, true, end);
    if (receipt) {
      for (;;) {
        const [already, fresh] = await Promise.all([appeared(receipt), appeared(locator)]);
        if (already) throw Error('Expected result already visible. Click was not sent.');
        if (sameHit(target, fresh)) break;
        target = await resolve(locator, true, end);
      }
    }
    const point = target.hitPoint!;
    // Do not start a press that cannot fit in the remaining action budget.
    if (remaining(end) <= delay) throw new BridgeTimeout();
    history?.add('dispatchClick', { x: point.x, y: point.y });
    await page.mouse.click(point.x, point.y, { delay });
    if (!receipt) return;
    try {
      for (;;) {
        const shown = await resolve(receipt, false, end);
        await nextFrame(end);
        if ((await appeared(receipt))?.handle === shown.handle) return;
      }
    } catch (cause) {
      throw Object.assign(
        Error('Click sent once. The expected Flutter result was not confirmed.', { cause }),
        { code: 'unconfirmed' as const },
      );
    }
  }
  async function edit(
    locator: Locator,
    value: string,
    replace: boolean,
    strict = false,
    onRecovery?: () => void,
  ) {
    if (typeof value !== 'string') throw TypeError('Expected text');
    const end = deadline();
    let target = await resolve(locator, true, end);
    if (target.focused === undefined)
      throw Error('Target a single editable field by key, hint or textbox role');
    remaining(end);
    history?.add('dispatchClick', { x: target.hitPoint!.x, y: target.hitPoint!.y });
    await page.mouse.click(target.hitPoint!.x, target.hitPoint!.y);
    // Flutter attaches the native text editing element asynchronously. Require
    // the same target to own focus in both trees before sending any characters.
    let editorId: string | undefined;
    const readField = async () => {
      const read = (path: Locator) => call('findElements', { locator: path, editor: true }, end);
      let field = oneVisible(await read(locator), locator);
      // A hint may disappear on the first keystroke. Keep the original mounted
      // element, including its scope, even if its accessible name changed.
      const last = locator.at(-1)!;
      if (!field && ('hint' in last || ('role' in last && last.role === 'textbox' && last.label))) {
        const fields = await read([...locator.slice(0, -1), { role: 'textbox' }]);
        field = fields.find((n) => n.visible && n.handle === target.handle);
      }
      return field;
    };
    const focused = async (field?: FlutterElement) => {
      field ??= await readField();
      if (field?.handle !== target.handle) throw Error('Flutter field was replaced');
      if (!field.focused || !field.hitPoint) return;
      if (replace && field.editor) {
        editorId ??= field.editor.handle;
        if (field.editor.handle !== editorId) throw Error('Flutter editor was replaced');
        if (strict && field.editor.matches === null)
          throw Error('Controller verification unavailable for obscured text. No text was sent.');
      }
      return field;
    };
    while (!(await focused())) await nextFrame(end);
    const activeEditor = () =>
      page.waitForFunction(
        () => {
          const field = document.activeElement;
          return (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) &&
            !field.disabled &&
            !field.readOnly
            ? field
            : null;
        },
        null,
        { timeout: remaining(end) },
      );
    let editor = await activeEditor();
    const verify = async (current?: FlutterElement) => {
      const field = await focused(current);
      if (
        !field ||
        !(await within(end, () =>
          editor.evaluate(
            (field) =>
              field != null && field === document.activeElement && !field.disabled && !field.readOnly,
          ),
        ))
      )
        throw Error('Flutter field lost focus. Input was not retried.');
      return field.editor;
    };
    try {
      if (!replace) {
        if (!value) return;
        await nextFrame(end);
        const initial = await verify();
        if (!initial || initial.matches === false)
          throw Error('Flutter and browser editors are not synchronized. No text was sent.');
        const session = initial.matches ? initial.session : undefined;
        // Keep existing text in the page. Only a comparison flag crosses back.
        const start =
          session &&
          (await within(end, () =>
            editor.evaluateHandle((el) =>
              el && el === document.activeElement && el.selectionStart !== null && el.selectionEnd !== null
                ? { left: el.value.slice(0, el.selectionStart), right: el.value.slice(el.selectionEnd) }
                : null,
            ),
          ));
        let sent = '';
        try {
          for (const character of value) {
            remaining(end);
            await page.keyboard.type(character);
            sent += character;
            // Observe the rebuild caused by this character before sending another.
            await nextFrame(end);
            let current = await readField();
            if (current && current.handle !== target.handle) {
              if (!session || !start) throw Error('Flutter field was replaced');
              // The new widget can appear one frame before the old browser
              // input detaches. Recheck the replacement before trusting focus.
              const replacement = current.handle;
              await nextFrame(end);
              current = await readField();
              if (current?.handle !== replacement || !current.focused || !current.hitPoint)
                throw Error('Flutter field was replaced');
              // A remount can detach the native input while the exact same
              // controller and focus node still own the in-progress edit.
              if (!current.editor) {
                if (!onRecovery)
                  throw Object.assign(
                    Error('Flutter field was replaced and the keyboard detached. Input stopped.'),
                    { code: 'editorDetached' as const },
                  );
                await call('resumeEditor', { locator, session }, end);
                onRecovery();
                history?.add('editorRecovered');
                events.emit('editorRecovered');
              } else if (current.editor.session !== session) throw Error('Flutter editor was replaced');
              target = current;
              await editor.dispose();
              editor = await activeEditor();
              current = await readField();
              if (!current?.editor?.matches || current.editor.session !== session)
                throw Error('Flutter could not verify the resumed edit. Input was not retried.');
            }
            const checked = await verify(current);
            if (session && (!checked?.matches || checked.session !== session))
              throw Error('Flutter editor changed or rejected input. Input was not retried.');
            if (
              start &&
              !(await within(end, () =>
                editor.evaluate(
                  (el, { start, sent }) => {
                    if (!el || !start || el !== document.activeElement) return false;
                    const prefix = start.left + sent;
                    return (
                      el.value === prefix + start.right &&
                      el.selectionStart === prefix.length &&
                      el.selectionEnd === prefix.length
                    );
                  },
                  { start, sent },
                ),
              ))
            )
              throw Error('Flutter could not verify the typed or resumed edit. Input was not retried.');
          }
        } finally {
          if (start) await start.dispose();
        }
        return;
      }
      // Flutter can attach its native editor before the client connection and
      // selection are settled. Verify both sides before any destructive input.
      await nextFrame(end);
      const initial = await verify();
      if (!initial || initial.matches === false)
        throw Error('Flutter and browser editors are not synchronized. No text was sent.');
      remaining(end);
      await page.keyboard.press('ControlOrMeta+a');
      await nextFrame(end);
      const selection = await verify();
      const selected = await within(end, () =>
        editor.evaluate(
          (el) =>
            el != null &&
            el === document.activeElement &&
            (el.selectionStart === null || (el.selectionStart === 0 && el.selectionEnd === el.value.length)),
        ),
      );
      if (!selected || !selection?.selectedAll || selection.matches === false)
        throw Error('Editor did not select the entire value. No text was sent.');
      remaining(end);
      if (value) await page.keyboard.insertText(value);
      else await page.keyboard.press('Backspace');
      await nextFrame(end);
      const committed = await verify();
      if (!committed || committed.matches === false)
        throw Error('Flutter controller did not confirm the edit. Input was not retried.');
      const exact = await within(end, () =>
        editor.evaluate(
          (field, expected) => field != null && field === document.activeElement && field.value === expected,
          value,
        ),
      );
      if (!exact) throw Error('Flutter editor did not retain the requested value. Input was not retried.');
    } finally {
      await editor.dispose();
    }
  }
  async function selectDate(path: Locator, iso: string) {
    if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso) || iso.startsWith('0000'))
      throw RangeError('Expected a valid Gregorian date in YYYY-MM-DD format');
    const date = new Date(iso + 'T00:00:00Z');
    if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== iso)
      throw RangeError('Expected a valid Gregorian date in YYYY-MM-DD format');
    const end = deadline();
    const dialog: Locator = [{ role: 'dateDialog' }];
    const visible = async (rule: Locator) => oneVisible(await find(rule, end), rule);
    const target = await resolve(path, false, end);
    const inline = target.role === 'calendar';
    const calendar: Locator = inline ? path : [...dialog, { role: 'calendar' }];
    const inside = (role: string, label?: string): Locator => [
      ...calendar,
      label ? { role, label } : { role },
    ];
    let opened: FlutterElement | undefined;
    if (!inline) {
      if (target.role !== 'dateDialog') {
        if (await visible(dialog)) throw Error('A date dialog is already open');
        await click(path, undefined, {}, end);
      }
      opened = await resolve(dialog, false, end);
      const toggle: Locator = [...dialog, { role: 'calendarSwitch' }];
      if (!(await visible(calendar)) && (await visible(toggle))) await click(toggle, undefined, {}, end);
    }
    const picker = await resolve(calendar, false, end);
    const checkOwner = async () => {
      if (
        (await visible(calendar))?.handle !== picker.handle ||
        (opened && (await visible(dialog))?.handle !== opened.handle)
      )
        throw Error('Date picker replaced or dismissed');
    };
    const month = inside('calendarMonth');
    const shown = (await resolve(month, false, end)).label!;
    const cursor = new Date(shown + '-01T00:00:00Z');
    const delta =
      (date.getUTCFullYear() - cursor.getUTCFullYear()) * 12 + date.getUTCMonth() - cursor.getUTCMonth();
    if (!Number.isInteger(delta)) throw Error('Unsupported calendar month');
    const arrow = inside(delta < 0 ? 'calendarPrevious' : 'calendarNext');
    for (let i = 0; i < Math.abs(delta); i++) {
      await checkOwner();
      if (!(await visible(arrow))) throw RangeError('Date outside the available calendar range');
      await click(arrow, undefined, {}, end);
      cursor.setUTCMonth(cursor.getUTCMonth() + Math.sign(delta));
      await resolve(inside('calendarMonth', cursor.toISOString().slice(0, 7)), false, end);
    }
    await checkOwner();
    if (await visible(inside('disabledDay', iso))) throw RangeError('Date is disabled: ' + iso);
    await click(inside('calendarDay', iso), undefined, {}, end);
    await resolve(inside('selectedDay', iso), false, end);
    if (opened) {
      await checkOwner();
      if (!opened.label) throw Error('Missing date confirmation label');
      await click([...dialog, { role: 'button', label: opened.label }], undefined, {}, end);
      await resolve(dialog, 'hidden', end);
    }
  }
  function queries(scope: Locator): Queries {
    function locator(rule: Selector): FlutterLocator {
      const path = parseLocator.parse([...scope, rule]);
      function containing(predicate: { containingText: string } | { containingIcon: FlutterIcon }) {
        const current = path.at(-1)!;
        if (!('role' in current) || 'containingText' in current || 'containingIcon' in current)
          throw TypeError('Use one content filter directly after byRole()');
        return locator({ ...current, ...predicate });
      }
      return {
        ...queries(path),
        containingText: (text) => containing({ containingText: text }),
        containingIcon: (icon) => containing({ containingIcon: icon }),
        click: (options) => action('click', () => click(path, undefined, options)),
        clickAndWaitFor: (result, options) => action('clickAndWaitFor', () => click(path, result, options)),
        selectDate: (iso) => action('selectDate', () => selectDate(path, iso)),
        type: (v) => action('type', () => edit(path, v, false)),
        async typeWithRecovery(v) {
          let recovered = false;
          await action('typeWithRecovery', () =>
            edit(path, v, false, false, () => {
              recovered = true;
            }),
          );
          return { recovered };
        },
        fill: (v) => action('fill', () => edit(path, v, true)),
        fillAndVerify: (v) => action('fillAndVerify', () => edit(path, v, true, true)),
        visible: () => action('visible', () => resolve(path, false)),
        hidden: () => action('hidden', () => resolve(path, 'hidden')),
        all: () => find(path),
        scrollIntoView: () => action('scrollIntoView', () => scrollIntoView(path)),
      };
    }
    return {
      locator,
      byKey: (key) => locator({ key }),
      byHint: (hint) => locator({ hint }),
      byTooltip: (tooltip) => locator({ tooltip }),
      byIcon: (icon) => locator({ icon }),
      byText: (text) => locator({ text }),
      byLabel: (label) => locator({ label }),
      byRole: (role, label) => locator(label === undefined ? { role } : { role, label }),
    };
  }
  return {
    ...queries([]),
    events,
    diagnostics: () => history?.snapshot(),
    get mode() {
      return connection.mode;
    },
    setMode: (mode: FlutterMode) => setMode(mode),
    startFrameTimings: () => call('frameTimings', { recording: true }),
    stopFrameTimings: () => call('frameTimings', { recording: false }),
    assertNoErrors() {
      const count = connection.errors - errorsAtAttach;
      if (count)
        throw Error(`Flutter reported ${count} error(s) since attach. Last kind: ${connection.lastError}`);
    },
    ready,
    click: (locator: Locator, result?: string | Locator, options?: ClickOptions) =>
      action('click', () => click(locator, result, options)),
    find: (locator: Locator) => find(locator),
    findMany: (locators: Locator[]) => findMany(locators),
    scrollIntoView: (locator: Locator) => action('scrollIntoView', () => scrollIntoView(locator)),
    waitForIdle: () => call('waitForIdle', { timeoutMs }),
    snapshot: () => call('getSnapshot', {}),
    screenshot: () => page.screenshot({ type: 'png' }),
    drag: (from: Locator, to: Locator) =>
      action('drag', async () => {
        const end = deadline();
        const measure = async (locator: Locator) => oneVisible(await find(locator, end), locator);
        for (;;) {
          const [start, finish] = await Promise.all([resolve(from, true, end), resolve(to, true, end)]);
          remaining(end);
          await page.mouse.move(start.hitPoint!.x, start.hitPoint!.y);
          // The source can move while the destination loads, or on hover.
          await nextFrame(end);
          const [a, b] = await Promise.all([measure(from), measure(to)]);
          if (!sameHit(start, a) || !sameHit(finish, b)) continue;
          remaining(end);
          history?.add('dispatchDrag', { from: start.hitPoint, to: finish.hitPoint });
          await page.mouse.down();
          try {
            await page.mouse.move(finish.hitPoint!.x, finish.hitPoint!.y, { steps: 12 });
          } finally {
            await page.mouse.up();
          }
          return;
        }
      }),
    scrollUntilVisible: (anchor: Locator, target: Locator, deltaY: number, maxSteps = 8) =>
      action('scrollUntilVisible', async () => {
        if (!Number.isFinite(deltaY) || !deltaY || !Number.isSafeInteger(maxSteps) || maxSteps < 1)
          throw Error('Expected a nonzero wheel delta and positive step limit');
        const end = deadline();
        if (connection.mode === 'fast') {
          const { steps } = await call(
            'jumpUntilVisible',
            {
              anchor,
              target,
              direction: deltaY < 0 ? -1 : 1,
              maxSteps,
              timeoutMs: remaining(end),
            },
            end,
          );
          if (steps > maxSteps) throw Error('Invalid scroll step count');
          return steps;
        }
        for (let step = 0; step <= maxSteps; step++) {
          const node = oneVisible(await find(target, end), target);
          if (node?.hitPoint) return step;
          if (step === maxSteps) break;
          if (step === 0) {
            const point = (await resolve(anchor, true, end)).hitPoint!;
            remaining(end);
            await page.mouse.move(point.x, point.y);
          }
          remaining(end);
          await page.mouse.wheel(0, deltaY);
          // Let the wheel reach Flutter and the list paint. The next query
          // measures the actual target even if another widget keeps animating.
          await nextFrame(end);
          await nextFrame(end);
        }
        throw Error('Scroll target not reached ' + JSON.stringify(target));
      }),
    visible: (locator: Locator) => action('visible', () => resolve(locator, false)),
    type: (locator: Locator, value: string) => action('type', () => edit(locator, value, false)),
    fill: (locator: Locator, value: string) => action('fill', () => edit(locator, value, true)),
  };
}

export type FlutterClient = Awaited<ReturnType<typeof attach>>;
