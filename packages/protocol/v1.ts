import { z } from 'zod';

const name = z.string().min(1);
const size = { width: z.number().nonnegative(), height: z.number().nonnegative() };
const point = z.strictObject({ x: z.number(), y: z.number() }).meta({ id: 'Point' });
const icon = z
  .strictObject({
    fontFamily: name,
    codePoint: z.int().min(0).max(0x10ffff),
    fontPackage: name.optional(),
  })
  .meta({ id: 'Icon' });
const role = { role: name, label: name.optional() };
const selector = z
  .union([
    z.strictObject({ key: name }),
    z.strictObject(role),
    z.strictObject({ ...role, containingText: name }),
    z.strictObject({ ...role, containingIcon: icon }),
    z.strictObject({ label: name }),
    z.strictObject({ text: name }),
    z.strictObject({ hint: name }),
    z.strictObject({ tooltip: name }),
    z.strictObject({ icon }),
  ])
  .meta({ id: 'Selector' });

export const locator = z.array(selector).min(1).meta({ id: 'Locator' });
export type Locator = z.infer<typeof locator>;

const element = z
  .strictObject({
    handle: name,
    parent: name.nullable(),
    key: name.optional(),
    role: name.optional(),
    label: name.optional(),
    text: name.optional(),
    bounds: z.strictObject({ ...point.shape, ...size }),
    visible: z.boolean(),
    focused: z.boolean().optional(),
    hitPoint: point.nullable(),
  })
  .meta({ id: 'Element' });
const editor = z.strictObject({
  handle: name,
  selectedAll: z.boolean(),
  matches: z.boolean().nullable(),
  session: name.optional(),
});

const methods = [
  'handshake',
  'findElements',
  'findMany',
  'setMode',
  'jumpUntilVisible',
  'frameTimings',
  'resumeEditor',
  'waitForIdle',
  'wheelStep',
  'scrollIntoView',
  'getSnapshot',
  'captureScreenshot',
] as const;
const mode = z.enum(['normal', 'fast']);
const matches = z
  .array(element.extend({ editor: editor.optional(), icon: icon.optional() }))
  .meta({ id: 'Matches' });
const caps = z
  .strictObject({
    sdkVersion: name,
    platform: z.enum(['web', 'android', 'ios']),
    viewport: z.strictObject(size),
    devicePixelRatio: z.number().positive(),
    commands: z.array(z.enum(methods)),
    ready: z.boolean(),
    idle: z.boolean(),
    mode: mode.optional(),
  })
  .meta({ id: 'Capabilities' });

const v = z.literal(1);
const id = name;
const timeoutMs = z.int().positive().max(2147483647);
const empty = z.strictObject({});
function request<M extends (typeof methods)[number], P extends z.ZodType>(method: M, params: P) {
  return z.strictObject({ v, id, method: z.literal(method), params });
}
export const command = z.discriminatedUnion('method', [
  request('handshake', z.strictObject({ diagnostics: z.boolean().optional() })),
  request('findElements', z.strictObject({ locator, editor: z.literal(true).optional() })),
  request('findMany', z.strictObject({ locators: z.array(locator).min(1).max(64) })),
  request('setMode', z.strictObject({ mode })),
  request(
    'jumpUntilVisible',
    z.strictObject({
      anchor: locator,
      target: locator,
      direction: z.union([z.literal(-1), z.literal(1)]),
      maxSteps: z.int().min(1).max(1000),
      timeoutMs,
    }),
  ),
  request('frameTimings', z.strictObject({ recording: z.boolean() })),
  request('resumeEditor', z.strictObject({ locator, session: name })),
  request('waitForIdle', z.strictObject({ timeoutMs })),
  request('wheelStep', z.strictObject({ locator })),
  request('scrollIntoView', z.strictObject({ locator, timeoutMs })),
  request('getSnapshot', empty),
  request('captureScreenshot', empty),
]);
export type Command = z.infer<typeof command>;

function reply<M extends (typeof methods)[number], R extends z.ZodType>(method: M, result: R) {
  return z.strictObject({ v, id, method: z.literal(method), result });
}
export const success = z.discriminatedUnion('method', [
  reply('handshake', caps),
  reply('findElements', matches),
  reply('findMany', z.array(matches).min(1).max(64)),
  reply('setMode', z.strictObject({ mode })),
  reply('jumpUntilVisible', z.strictObject({ steps: z.int().min(0).max(1000) })),
  reply(
    'frameTimings',
    z.strictObject({
      recording: z.boolean(),
      frames: z.int().nonnegative(),
      maxTotalMs: z.number().nonnegative(),
    }),
  ),
  reply('resumeEditor', empty),
  reply('waitForIdle', empty),
  reply(
    'wheelStep',
    z.union([z.strictObject({ visible: element }), z.strictObject({ point, delta: point })]),
  ),
  reply('scrollIntoView', element),
  reply('getSnapshot', z.array(element)),
  reply('captureScreenshot', z.strictObject({ pngBase64: z.base64().min(1) })),
]);
export const failure = z.strictObject({
  v,
  id: id.nullable(),
  error: z.strictObject({
    code: z.enum([
      'invalidRequest',
      'unsupportedVersion',
      'unknownMethod',
      'unsupported',
      'timeout',
      'notFound',
      'ambiguous',
      'internal',
    ]),
    message: name,
  }),
});
export const response = z.union([success, failure]);
export type Response = z.infer<typeof response>;

function push<E extends string, D extends z.ZodType>(event: E, data: D) {
  return z.strictObject({ v, event: z.literal(event), data });
}
export const event = z.discriminatedUnion('event', [
  push('appReady', empty),
  push(
    'pointerObserved',
    z.strictObject({ phase: z.enum(['down', 'up', 'cancel']), x: z.number(), y: z.number() }),
  ),
  push('focusChanged', z.strictObject({ owner: z.int().nonnegative() })),
  push(
    'frameActivity',
    z.strictObject({ frames: z.int().positive(), animationFrames: z.int().nonnegative() }),
  ),
  push('idleStateChanged', z.strictObject({ idle: z.boolean() })),
  push(
    'routeChanged',
    z.strictObject({
      action: z.enum(['push', 'pop', 'replace', 'remove']),
      name: name.nullable(),
      dialog: z.boolean(),
    }),
  ),
  push(
    'errorRaised',
    z.strictObject({
      kind: z.enum(['framework', 'overflow', 'dart']),
      message: name,
      stack: z.string().optional(),
    }),
  ),
  push('treeInvalidated', empty),
]);
export type Event = z.infer<typeof event>;
export const message = z.union([command, response, event]);
