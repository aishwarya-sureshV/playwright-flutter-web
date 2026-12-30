import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const npm = process.env.npm_execpath;
assert.ok(npm, 'Run this check with npm run test:npm-pack');
const packageName = 'playwright-flutter-web';
const cwd = mkdtempSync(join(tmpdir(), 'playwright-flutter-web-npm-'));
const fixture = `
import assert from 'node:assert/strict';
import type { Page } from '@playwright/test';
import { attach, attachDiagnostics } from 'playwright-flutter-web';
assert.equal(typeof attachDiagnostics, 'function');
import { command, type Command } from 'playwright-flutter-web/protocol';

const attachToPage: (page: Page) => Promise<unknown> = attach;
assert.equal(typeof attachToPage, 'function');
const request: Command = { v: 1, id: 'pack', method: 'handshake', params: {} };
assert.deepEqual(command.parse(request), request);
const probe: Command = {
  v: 1, id: 'edit', method: 'findElements', params: { locator: [{ key: 'note' }], editor: true },
};
assert.deepEqual(command.parse(probe), probe);
async function checkTypes(client: Awaited<ReturnType<typeof attach>>) {
  await client.setMode('normal');
  await client.findMany([[{ text: 'Payment' }], [{ role: 'button', label: 'Save' }]]);
  await client.byText('Loading').hidden();
  const { recovered } = await client.byHint('Note').typeWithRecovery('sample');
  assert.equal(typeof recovered, 'boolean');
  await client.startFrameTimings();
  await client.stopFrameTimings();
  client.assertNoErrors();
  await client.byKey('note').fillAndVerify('sample');
  await client.byKey('save').clickAndWaitFor('Saved', { delay: 150 });
  await client.byRole('button', 'Show details').click({ delay: 150 });
  await client.byRole('row').containingText('INV-1024').byRole('button', 'Edit').click();
  await client.byHint('Note').fillAndVerify('sample');
  await client.byTooltip('Save').visible();
  const check = { fontFamily: 'MaterialIcons', codePoint: 0xe156 };
  await client.byRole('button').containingIcon(check).all();
  await client.byIcon(check).all();
}
assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
`;

try {
  const [pack] = JSON.parse(execFileSync(process.execPath, [
    npm, 'pack', '-w', packageName, '--json', '--pack-destination', cwd,
  ], { cwd: root, encoding: 'utf8' }));
  const files = pack.files.map(({ path }) => path).sort();
  const expected = ['README.md', 'LICENSE', 'package.json', 'build/cjs/package.json', 'build/v1.schema.json'];
  for (const format of ['cjs', 'esm']) {
    for (const entry of ['playwright-flutter-web/channel', 'protocol/v1']) {
      expected.push(`build/${format}/${entry}.js`, `build/${format}/${entry}.d.ts`);
    }
  }
  assert.deepEqual(files, expected.sort());

  writeFileSync(join(cwd, 'package.json'), '{"private":true}\n');
  execFileSync(process.execPath, [
    npm, 'install', '--prefer-offline', '--ignore-scripts', '--no-audit', '--no-fund',
    join(cwd, pack.filename),
  ], { cwd, stdio: 'inherit' });
  const installed = join(cwd, 'node_modules', packageName);
  const manifest = JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8'));
  assert.deepEqual(Object.keys(manifest.dependencies), ['zod']);
  assert.deepEqual(
    readFileSync(join(installed, 'build/v1.schema.json')),
    readFileSync(join(root, 'packages/protocol/v1.schema.json')),
  );

  writeFileSync(join(cwd, 'consumer.mts'),
    'import schema from "playwright-flutter-web/v1.schema.json" with { type: "json" };\n' + fixture);
  writeFileSync(join(cwd, 'consumer.cts'),
    'import schema = require("playwright-flutter-web/v1.schema.json");\n' + fixture);
  execFileSync(process.execPath, [
    join(root, 'node_modules/typescript/bin/tsc'), '--strict', '--module', 'nodenext',
    '--target', 'es2023', '--types', 'node', '--resolveJsonModule',
    'consumer.mts', 'consumer.cts',
  ], { cwd, stdio: 'inherit' });
  for (const format of ['mjs', 'cjs']) {
    execFileSync(process.execPath, [`consumer.${format}`], { cwd, stdio: 'inherit' });
  }

  if (process.argv[2]) copyFileSync(join(cwd, pack.filename), join(process.argv[2], pack.filename));
  console.log(`Validated ${pack.filename} (${files.length} files)`);
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
