# Flutter Web Bridge for Playwright

**Write Playwright tests against Flutter’s live widget tree.**

Find the right Edit button in a table, scroll to a row that hasn’t been built
yet, or pick a date across months. Flutter Web Bridge locates widgets in a
compiled staging build and checks where a tap will land. Playwright sends the
clicks and keystrokes through the browser.

Add the Dart bridge to your QA build and keep your existing Playwright
runner, assertions and traces. Tests can run with the accessibility DOM
off and without a Dart VM service.

**0.1.0-alpha.6 · Web only · MIT.** Use an access-controlled staging site and
synthetic data. Scripts running in an enabled page can query its widget tree.
Keep the bridge out of production. Read [the deployment checklist](SECURITY.md).

```ts
import { test } from '@playwright/test';
import { attach } from 'playwright-flutter-web';

test('book a flight', async ({ page }) => {
  const flutter = await attach(page, 15_000);
  await page.goto(process.env.STAGING_URL!);
  await flutter.ready();
  await flutter.byRole('textbox', 'Passenger').fillAndVerify('Ada');
  await flutter.byText('Choose date').selectDate('2026-07-15');
  await flutter.byText('July 15').visible();
  await flutter.byRole('button', 'Book').clickAndWaitFor('Confirm');
  await flutter.byText('Confirm').clickAndWaitFor('Booked');
  flutter.assertNoErrors();
});
```

The example targets the included booking app. [Connect your own Flutter or
exported FlutterFlow app](docs/flutterflow-setup.md) with a separate QA
entrypoint and a build flag. The test runner only needs the npm client,
Playwright and a browser once the app has been built.

## Normal and fast runs

Normal mode is the default. Use it when the timing, wheel gestures or focus
behavior are part of what the test needs to check. Fast mode is an opt-in
shortcut for staging flows. It runs Flutter animations with a 0.1 clock
factor and can jump through a virtual list. Both modes use the same browser
clicks, text checks, batched reads and live hit tests.

```ts
const flutter = await attach(page, { mode: 'fast', timeoutMs: 5000 });
await page.goto(stagingUrl);
await flutter.ready();
const [flights, book] = await flutter.findMany([
  [{ role: 'card' }],
  [{ role: 'button', label: 'Book' }],
]);
await flutter.setMode('normal');
```

Call `ready()` after each navigation to a new document. The animation clock
is shared by the page. Switch modes between completed actions. Use separate
pages for simultaneous tests that need different modes. Fast runs can skip
animation races or scroll behavior. Keep real-time coverage for those paths.

## When there are no test IDs

Use what distinguishes the record on screen. The [controls demo](examples/demo_app/lib/main_checks.dart)
has two Edit buttons. This locator keeps working when the invoices swap places.

```ts
const edit = flutter.byRole('row').containingText('INV-1024').byRole('button', 'Edit');
await edit.click();
```

The query runs again on each action. If two matching Edit buttons are visible,
the client stops before clicking. Rows include horizontal Flutter layouts and
`ListTile`. Cards, field hints, tooltips and [icon queries](packages/playwright-flutter-web/README.md)
also work without adding keys. Use a unique property of the UI or an existing
key when two controls would otherwise be indistinguishable.

Use `await flutter.byRole('button', 'Details').click({ delay: 150 })` to
hold a press. For a field that rebuilds while you type, use
`await flutter.byHint('Query').type('lilac')`. If the browser keyboard
disconnects, both modes stop. The separate `typeWithRecovery()` action can
reopen the same editing session. Track its `recovered` result separately
from successful unassisted typing. See the [client guide](packages/playwright-flutter-web/README.md).

For a failed test, [attach a redacted Flutter timeline](packages/playwright-flutter-web/README.md#failure-evidence) to the Playwright report with the matching development builds.

## Try the demo from source

Use Node 26, npm, Flutter 3.50.1, Python 3 and Bash. Run from the project root. The first build downloads SDK dependencies and browser binaries.

```sh
npm ci
(cd packages/flutter_playwright_bridge && flutter pub get)
npm test
npx playwright install chromium
npm run build:demo
npm run test:web
```

The browser suite starts and stops a static file server on 127.0.0.1 port 18931.
It checks two booking layouts, interaction edge cases and two builds in which
automation must be absent. To serve the demo yourself, run
`python3 -m http.server 18931 --bind 127.0.0.1 --directory examples/demo_app/build`
and open `http://127.0.0.1:18931/qa-false/`. Set `BASE_URL` to the parent URL
with a trailing slash to use an existing server for the tests.

### See a lost edit stop before Save

```sh
npx playwright test --browser=chromium -g "a lost edit"
```

This [regression test](test/alpha.spec.ts) deliberately withholds input and
selection notifications from the demo. The browser receives “Morning sky”.
The Flutter controller keeps its original value. The test passes only if
`fillAndVerify` rejects and the save counter stays at zero. The fault is
injected so anyone can repeat it. It measures what happens when the two
values disagree, without estimating how often that occurs in production.

## How a click works

```text
Playwright test            QA page channel             Flutter Web
    │── locator rules ────────────►│── query ────────────────►│
    │◄── matching widgets ────────│◄── bounds + hit test ────│
    │◄── change events ───────────│◄── frame / route / error │
    │── recheck next frame ──────►│─────────────────────────►│
    │── browser pointer input ──────────────────────────────►│
```

Use an existing `ValueKey` when wording can change. Scope duplicate actions to
the intended record, for example `flutter.byKey('order-42').byText('Save')`.
A locator resolves afresh on every action. Clicks require one visible match and
a verified point on the same element across two frame samples. A second visible
match causes an error even if that control is disabled. Verify the business
outcome separately, especially after a write.

## What the checks prove

| Check | Evidence | Limit |
| --- | --- | --- |
| `fillAndVerify(value)` | A single writable Flutter editor kept focus. Its controller agreed with the browser, and the browser held the exact requested value after a frame. | Declines obscured fields before typing. A later formatter or validation step can still change the value. |
| `fill(value)` | Same checks on ordinary fields. On obscured fields it checks identity, selection and the browser value. | Flutter withholds controller agreement for obscured fields. |
| `clickAndWaitFor('Booked')` | The result was absent before the click, appeared afterwards and remained on the next frame. | A new label can appear before a server commit. Check the saved record for critical writes. |

A missing receipt raises an error with `code === 'unconfirmed'`. The client
sends the click once. Inspect the app or server before retrying a write.
Use the matching SDK and client together. Version 0.1.0-alpha.1 lacks editor
verification.

The [controls demo](examples/demo_app/lib/main_checks.dart) at `/checks/`
shows how to verify input. Its Flutter `onChanged` callback renders a
separate status message. The [browser test](test/alpha.spec.ts) checks it.

```ts
await flutter.byHint('Note').fillAndVerify('Staging ✓');
await flutter.byText('Note = Staging ✓').visible();
```

## Scope of the alpha

- A single full-page Flutter view in the main browser frame. Native mobile,
  embedded views and injecting a bridge into an existing build are out of scope.
- Exact text, labels, keys and inferred roles. Renaming text changes text
  selectors. Generic third-party widgets may need an existing key. Painted
  subregions require an explicit [hitbox](packages/flutter_playwright_bridge/README.md).
- Compiled staging builds only. The optional route observer requires application
  wiring. Frame idle does not guarantee a completed API call.
- The bridge does not test accessibility. Keep semantics checks for accessible names,
  roles and keyboard navigation. Verify support on your own app before migration.

[Browser checks and sample results](docs/validation.md) ·
[Client API](packages/playwright-flutter-web/README.md) ·
[Protocol v1](packages/protocol/README.md) ·
[Checks and benchmark](CONTRIBUTING.md) · [License](LICENSE)
