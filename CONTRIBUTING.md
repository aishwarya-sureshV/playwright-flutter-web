# Contributing

Start with the [demo setup](README.md#try-the-demo-from-source).
Keep changes limited to the relevant SDK, protocol or client. Include a
regression check using synthetic data. Contributions use the MIT license.

## Local checks

- `npm test` checks strict TypeScript, Dart analysis, the cross-language wire
  contract and Flutter widget tests. Run `npm run schema` after editing
  `packages/protocol/v1.ts` and inspect the generated schema diff.
- `npm run test:npm-pack` builds the client, checks the package file list, and
  installs it into an isolated ESM and CommonJS consumer with strict types.
- `npm run build:demo` compiles both QA layouts, a controls fixture, a disabled
  staging entrypoint and production. Run `npm run test:web` against them.
- To check all browser engines, run `npx playwright install` and then
  `npx playwright test --browser=all`. For the additional WebAssembly check,
  run `bash examples/demo_app/build.sh wasm` and
  `TEST_WASM=1 npx playwright test --browser=chromium -g WebAssembly`.
  The check requires the Dart WebAssembly payload to load, so a JavaScript
  fallback fails this check even if the interactions succeed.

## Repeat the sample benchmark

Use desktop Google Chrome for these standalone scripts. After the demo build,
compile the matching semantics variants and serve the build directory locally.

```sh
bash examples/demo_app/build.sh semantics
python3 -m http.server 18931 --bind 127.0.0.1 --directory examples/demo_app/build
```

Run these commands from the repository root in another terminal.

```sh
mkdir -p build
node test/guards.ts
node test/responsive.ts > build/responsive.jsonl
node test/benchmark.ts 25 > build/benchmark.jsonl
```

The last command runs 50 fresh contexts per path over two layouts. The order
alternates by round. Each workflow selects a date and seat class, confirms a
booking, saves a fare during rebuilds and scrolls to Flight 16. The timer
starts after startup. Every row includes the mode, layout, completed steps,
wall time, semantics counts and any failure. Use only matched successes for
timing and report all failures. The resize script separately exercises six
widths at two pixel ratios with both layouts. Browser input, rendering and app
logic contribute to the timings. These are local workflow measurements.

## Prepare a local release

Check that the Dart package, handshake, test peer, client and browser expectations
agree on the version. Run the checks above, then `npm run release:pack`. It writes
a source ZIP, a Dart package archive, an npm tarball and SHA256SUMS into
`dist/` without uploading anything. The source file list is explicit in
`scripts/pack.py`. Update it when adding files. Unpack into a fresh directory,
run the demo setup again, and verify the standalone Dart package with
`flutter pub publish --dry-run`. Before a registry release, set the project's
canonical repository URL and private reporting channel and review package
ownership, contents, checksums and license.
