import { execFileSync } from 'node:child_process';
import { copyFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('.', import.meta.url));
const require = createRequire(import.meta.url);
const tsc = join(dirname(require.resolve('typescript/package.json')), 'bin/tsc');
const config = ['-p', 'tsconfig.build.json'];
const options = { cwd, stdio: 'inherit' };

rmSync(join(cwd, 'build'), { recursive: true, force: true });
execFileSync(process.execPath, [tsc, ...config], options);
execFileSync(process.execPath, [
  tsc, ...config, '--module', 'commonjs', '--moduleResolution', 'bundler',
  '--outDir', 'build/cjs',
], options);
writeFileSync(join(cwd, 'build/cjs/package.json'), '{"type":"commonjs"}\n');
copyFileSync(join(cwd, '../protocol/v1.schema.json'), join(cwd, 'build/v1.schema.json'));
