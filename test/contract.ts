import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { command, event, failure, message, success } from '@playwright-flutter-web/protocol';
import type { Locator } from '@playwright-flutter-web/protocol';
import { decodeReply } from '../packages/playwright-flutter-web/channel.ts';

assert.deepEqual(
  JSON.parse(readFileSync('packages/protocol/v1.schema.json', 'utf8')),
  z.toJSONSchema(message, { reused: 'ref' }),
  'Run npm run schema',
);
const locator = [{ key: 'order-123' }, { role: 'button', label: 'Delete' }];
const icon: Extract<Locator[number], { icon: unknown }>['icon'] = {
  fontFamily: 'StudioIcons',
  codePoint: 0,
  fontPackage: 'studio',
};
const scopedLocator: Locator = [
  { role: 'card', label: 'Order', containingText: 'Order 123' },
  { role: 'button', containingIcon: icon },
  { tooltip: 'Delete' },
];
const session = 'session-a';
const jump = { anchor: locator, target: scopedLocator, direction: 1, maxSteps: 12, timeoutMs: 500 };
const requests = [
  ['handshake', { diagnostics: true }],
  ['findElements', { locator }],
  ['waitForIdle', { timeoutMs: 500 }],
  ['scrollIntoView', { locator, timeoutMs: 500 }],
  ['getSnapshot', {}],
  ['captureScreenshot', {}],
  ['findElements', { locator: [{ role: 'textbox' }], editor: true }],
  [
    'findElements',
    { locator: [{ hint: 'Query' }, { icon: { fontFamily: 'StudioIcons', codePoint: 0x10ffff } }] },
  ],
  ['findElements', { locator: [{ role: 'custom-control', label: 'Delete', containingIcon: icon }] }],
  ['scrollIntoView', { locator: scopedLocator, timeoutMs: 500 }],
  ['resumeEditor', { locator: scopedLocator, session }],
  ['findMany', { locators: [locator, scopedLocator] }],
  ['setMode', { mode: 'fast' }],
  ['jumpUntilVisible', jump],
  ['frameTimings', { recording: true }],
  ['setMode', { mode: 'normal' }],
  ['jumpUntilVisible', { ...jump, direction: -1, maxSteps: 1000 }],
  ['wheelStep', { locator }],
  ['handshake', {}],
  ['handshake', { diagnostics: false }],
].map(([method, params], i) => command.parse({ v: 1, id: String(i), method, params }));
const invalid = [
  { ...requests[0], v: 2 },
  { ...requests[0], method: 'tap' },
  { ...requests[0], params: { diagnostics: 'yes' } },
  { ...requests[0], params: { diagnostics: true, extra: 1 } },
  { ...requests[1], params: { locator: [] } },
  { ...requests[1], params: { locator: [{ key: 'a', text: 'b' }] } },
  { ...requests[2], params: { timeoutMs: -1 } },
  { ...requests[0], extra: true },
  { ...requests[1], params: { locator, editor: false } },
  { ...requests[1], params: { locator, editor: null } },
  { ...requests[1], params: { locator, editor: 'true' } },
  { ...requests[3], params: { locator, timeoutMs: 500, editor: true } },
  { ...requests[4], params: { editor: true } },
  ...[
    { hint: '' },
    { tooltip: '' },
    { tooltip: 'Delete', text: 'Delete' },
    { icon, hint: 'Query' },
    { icon: { fontFamily: '', codePoint: 1 } },
    { icon: { fontFamily: 'StudioIcons' } },
    { icon: { ...icon, codePoint: -1 } },
    { icon: { ...icon, codePoint: 0x110000 } },
    { icon: { ...icon, codePoint: 1.5 } },
    { icon: { ...icon, codePoint: '1' } },
    { icon: { ...icon, fontPackage: '' } },
    { icon: { ...icon, fontPackage: null } },
    { icon: { ...icon, unknown: true } },
    { role: 'card', containingText: '' },
    { role: 'card', containingIcon: null },
    { role: 'card', containingText: 'Delete', containingIcon: icon },
    { role: 'card', containingText: 'Delete', unknown: true },
    { containingIcon: icon },
    { label: 'Delete', containingText: 'Order 123' },
  ].map((selector) => ({ ...requests[1], params: { locator: [selector] } })),
  {
    ...requests[3],
    params: {
      locator: [{ role: 'card', containingText: 'Order 123', containingIcon: icon }],
      timeoutMs: 500,
    },
  },
  ...[
    { locator },
    { session },
    { locator, session: '' },
    { locator, session: null },
    { locator, session: 1 },
    { locator: [], session },
    { locator: [{ role: 'textbox', key: 'query' }], session },
    { locator, session, editor: true },
    { locator, session, timeoutMs: 500 },
    { locator, session, value: 'example' },
  ].map((params) => ({ ...requests[10], params })),
  { ...requests[1], params: { locator, session } },
  ...[
    {},
    { locators: [] },
    { locators: [[]] },
    { locators: [locator], editor: true },
    { locators: [[{ method: 'setMode' }]] },
    { locators: Array(65).fill(locator) },
  ].map((params) => ({ ...requests[11], params })),
  ...[{}, { mode: 'turbo' }, { mode: 1 }, { mode: 'fast', speed: 10 }].map((params) => ({
    ...requests[12],
    params,
  })),
  ...[
    { direction: 0 },
    { direction: 1.5 },
    { anchor: [] },
    { target: [] },
    { timeoutMs: -1 },
    { maxSteps: 1.1 },
    { maxSteps: 0 },
    { maxSteps: 1001 },
    { extra: true },
  ].map((extra) => ({ ...requests[13], params: { ...jump, ...extra } })),
  ...[{}, { recording: 1 }, { recording: 'yes' }, { recording: false, extra: 0 }].map((params) => ({
    ...requests[14],
    params,
  })),
  ...[{}, { locator: [] }, { locator, timeoutMs: 100 }, { locator, editor: true }].map((params) => ({
    ...requests[17],
    params,
  })),
];
for (const bad of invalid) assert.equal(command.safeParse(bad).success, false);
const input = [...requests, ...invalid].map((x) => JSON.stringify(x)).join('\n') + '\n{\n';
const lines = execFileSync('dart', ['run', 'test/peer.dart'], {
  cwd: 'packages/flutter_playwright_bridge',
  input,
  encoding: 'utf8',
})
  .trim()
  .split('\n');
console.log(lines.slice(0, 2).join('\n'));
const replies = requests.map((request) => {
  if (request.method === 'handshake') assert.equal(event.parse(JSON.parse(lines.shift()!)).event, 'appReady');
  return decodeReply(request, lines.shift()!);
});
assert.deepEqual(
  replies.map((r) => ('error' in r ? r.error.code : r.method)),
  [
    'handshake',
    'findElements',
    'waitForIdle',
    'notFound',
    'getSnapshot',
    'unsupported',
    'findElements',
    'findElements',
    'findElements',
    'notFound',
    'resumeEditor',
    'findMany',
    'setMode',
    'jumpUntilVisible',
    'frameTimings',
    'setMode',
    'jumpUntilVisible',
    'wheelStep',
    'handshake',
    'handshake',
  ],
);
const handshake = success.parse(replies[0]);
assert.equal(handshake.method, 'handshake');
assert.equal(handshake.result.sdkVersion, '0.1.0-alpha.6');
assert.ok(handshake.result.commands.includes('resumeEditor'));
assert.equal(handshake.result.mode, 'normal');
assert.deepEqual(replies[11], { v: 1, id: '11', method: 'findMany', result: [[], []] });
assert.throws(
  () => decodeReply(requests[11], JSON.stringify({ ...replies[11], result: [[]] })),
  /batch length/,
);
assert.deepEqual(replies[12], { v: 1, id: '12', method: 'setMode', result: { mode: 'fast' } });
assert.deepEqual(replies[13], { v: 1, id: '13', method: 'jumpUntilVisible', result: { steps: 2 } });
assert.throws(() => decodeReply(requests[1], JSON.stringify(replies[0])), /Mismatched/);
assert.deepEqual(
  lines.map((line) => failure.parse(JSON.parse(line)).error.code),
  ['unsupportedVersion', 'unknownMethod', ...Array(invalid.length - 1).fill('invalidRequest')],
);
const node = {
  handle: 'a',
  parent: null,
  bounds: { x: 0, y: 0, width: 30, height: 20 },
  visible: true,
  hitPoint: null,
};
const editor = { handle: 'editor-a', selectedAll: true, matches: null };
success.parse({ v: 1, id: '3', method: 'scrollIntoView', result: { ...node, hitPoint: { x: 15, y: 10 } } });
success.parse({ v: 1, id: '1', method: 'findElements', result: [node] });
assert.deepEqual(replies[1], { v: 1, id: '1', method: 'findElements', result: [] });
assert.deepEqual(replies[6], {
  v: 1,
  id: '6',
  method: 'findElements',
  result: [{ ...node, focused: true, editor: { ...editor, matches: true, session } }],
});
assert.deepEqual(replies[10], { v: 1, id: '10', method: 'resumeEditor', result: {} });
success.parse({
  v: 1,
  id: '6',
  method: 'findElements',
  result: [null, true, false].map((matches) => ({ ...node, editor: { ...editor, matches } })),
});
success.parse({ v: 1, id: '7', method: 'findElements', result: [{ ...node, icon }] });
for (const [method, result] of [
  ['findElements', [{ ...node, icon: { ...icon, codePoint: 0x110000 } }]],
  ['getSnapshot', [{ ...node, icon }]],
  ['scrollIntoView', { ...node, icon }],
  ['resumeEditor', { session }],
  ['resumeEditor', []],
  ['resumeEditor', null],
  ['findMany', []],
  ['findMany', [node]],
  ['findMany', Array(65).fill([])],
  ['setMode', { mode: 'turbo' }],
  ['jumpUntilVisible', { steps: -1 }],
  ['frameTimings', { recording: true, frames: 0, maxTotalMs: -1 }],
])
  assert.equal(success.safeParse({ v: 1, id: '7', method, result }).success, false);
for (const invalidEditor of [
  { ...editor, session: '' },
  { ...editor, session: null },
  { ...editor, session: 1 },
  { ...editor, session, value: 'example' },
  { selectedAll: true, matches: null, session },
  { handle: editor.handle, matches: null, session },
  { handle: editor.handle, selectedAll: true, session },
])
  assert.equal(
    success.safeParse({ v: 1, id: '6', method: 'findElements', result: [{ ...node, editor: invalidEditor }] })
      .success,
    false,
  );
assert.equal(
  success.safeParse({ v: 1, id: '4', method: 'getSnapshot', result: [{ ...node, editor }] }).success,
  false,
);
success.parse({ v: 1, id: '5', method: 'captureScreenshot', result: { pngBase64: 'aQ==' } });
for (const [name, data] of [
  ['idleStateChanged', { idle: false }],
  ['treeInvalidated', {}],
  ['pointerObserved', { phase: 'down', x: 10, y: 20 }],
  ['focusChanged', { owner: 1 }],
  ['frameActivity', { frames: 10, animationFrames: 9 }],
  ['routeChanged', { action: 'push', name: null, dialog: true }],
  ['errorRaised', { kind: 'dart', message: 'Example' }],
])
  event.parse({ v: 1, event: name, data });
