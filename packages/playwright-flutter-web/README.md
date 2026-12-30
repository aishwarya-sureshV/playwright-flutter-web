# playwright-flutter-web

Playwright client for a Flutter Web staging build instrumented with
`flutter_playwright_bridge` 0.1.0-alpha.6. Requires Node 20 or newer and Playwright Test
1.66.1 or compatible. ESM and CommonJS exports include TypeScript declarations.

```sh
npm install -D @playwright/test@1.66.1 ./playwright-flutter-web-0.1.0-alpha.6.tgz
npx playwright install chromium
```

```ts
import { test } from '@playwright/test';
import { attach } from 'playwright-flutter-web';

test('choose a flight', async ({ page }) => {
  const f = await attach(page, 15_000);
  await page.goto(process.env.STAGING_URL!);
  await f.ready();
  await f.byRole('textbox', 'Passenger').fillAndVerify('Ada');
  await f.byText('Economy').click();
  await f.byText('Business').click();
  await f.byText('Cabin: Business').visible();
  f.assertNoErrors();
});
```

## Single dates

Build the client and the Flutter QA app from matching sources for this API.

```ts
await f.byText('Choose date').selectDate('2026-07-15');
await f.byText('July 15').visible();
```

Use a unique opener. If two fields have the same label, scope to the
intended field first. For an already open dialog use
`f.byRole('dateDialog').selectDate(iso)`. For an inline calendar use
`f.byRole('calendar').selectDate(iso)`, scoped under a container when needed.

The client uses browser clicks, checks the full Gregorian date in Flutter
and waits for dialog dismissal. It can switch from input to the calendar
when the standard calendar toggle is present. The month steps share one
action timeout. Disabled days, ambiguous matches and unavailable months
reject the action. A failure can leave the dialog open. Check the app's
result and verify any persisted record separately.

Coverage includes SDK Material 2 and 3 and the standard English
`material_ui` calendar with OK. The client relies on Flutter's month
and day keys and standard navigation icons. Input-only fields, year-first
views, ranges, Cupertino wheels and custom grids are outside this API.

## Choosing a mode

Each new document starts in normal mode. Use `attach(page)` to inherit the
page's active mode or explicitly request `attach(page, { mode: 'normal' })`
for ordinary browser input. To opt into staging shortcuts use
`attach(page, { mode: 'fast' })`. Call `await f.ready()` after opening or
reloading a page. It negotiates batching, activates the requested mode and
returns the current capabilities. Use `await f.setMode('normal')` to restore
the app's prior animation clock. `f.mode` resets on a document load. A change
to the URL fragment alone preserves the setting. A second client with only
a timeout inherits the current mode when it calls `ready()`.
The page shares a single Flutter clock. Finish pending actions before switching.

| Behavior | Normal | Fast |
| --- | --- | --- |
| Flutter animation clock | Original value | `timeDilation = 0.1` |
| Mounted target | Browser wheel steps | Flutter reveals the target |
| Virtual vertical list | Browser wheel events | Scroll position jumps up to 85% of one viewport per frame |
| Independent reads | Batched | Batched |
| Hit testing, focus and controller checks | Live | Live |
| Automatic keyboard repair | Off | Off |

Fast mode leaves application timers, backend latency and explicit mouse
press durations unchanged. Avoid it when measuring performance, testing
scroll gestures or checking how the app responds during animations.

## Reading several targets

```ts
const [save, cancel] = await f.findMany([
  [{ role: 'button', label: 'Save' }],
  [{ text: 'Cancel' }],
]);
```

`findMany` accepts 1–64 selector paths and returns one array per path in
request order. Missing targets have empty arrays. Independent `find()`
and `all()` reads issued together on a ready page also share a request.
Each caller keeps its own timeout and selector validation. An explicit
`findMany` is a single request with one timeout. The client keeps gestures, keyboard
input and post-action checks separate. Always use a locator for the action.
An old click point may belong to another row after scrolling.

## Locators and actions

| Call | Behavior |
| --- | --- |
| `f.byKey('row-7')` | Exact string form of a Flutter ValueKey. |
| `f.byText('Save')`, `f.byLabel('Refresh')` | Exact text or a label such as a tooltip. |
| `f.byRole('button', 'Save')` | Optional exact label. Roles include button, textbox, card, row, scrollable, icon and combobox. |
| `f.byHint('Note')`, `f.byTooltip('Edit')` | Match a TextField hint or a control tooltip exactly. |
| `f.byRole('row').containingText('INV-1024').byRole('button', 'Edit')` | Scope the button to a row with that on-screen text. |
| `f.byIcon(glyph)`, `f.byRole('button').containingIcon(glyph)` | Match a Flutter icon or the control containing it. |
| `f.byKey('row-7').byText('Save')` | Restrict the second query to descendants of the first. |
| `await locator.all()` | Current matches, including laid-out offscreen widgets. |
| `await locator.visible()` | Wait for one geometrically visible match. Overlays may still intercept input. |
| `await locator.hidden()` | Wait for zero visible matches on two frame samples, including when several matches disappear. |
| `await locator.click()` | Wait for an unambiguous, stable hit and dispatch a real browser click once. |
| `await locator.click({ delay: 150 })` | Hold the browser button down for 150 ms. The delay must fit the action timeout. |
| `await locator.clickAndWaitFor('Booked')` | Require a new, unique visible text result across two frame samples. A scoped selector path such as `[{ key: 'receipt-23' }]` also works. |
| `await locator.selectDate('2028-02-29')` | Open a Material calendar, navigate by month, verify the selected day and confirm the dialog. |
| `await locator.fillAndVerify(value)` | Require Flutter controller agreement and exact browser readback. Decline obscured fields before typing. |
| `await locator.fill(value)` | Replace or clear. Obscured fields allow a browser-only value check. Ordinary fields require controller agreement. |
| `await locator.type(value)` | Check after each character and stop if focus is lost or the keyboard disconnects. |
| `await locator.typeWithRecovery(value)` | Explicitly permit reconnecting a detached keyboard to the same editing owner. Returns `{ recovered }`. |
| `await locator.scrollIntoView()` | Reveal one mounted target using the active mode. |

Use a single `containingText` or `containingIcon` after a role. Markers must
be mounted, in view and match exactly. A row is a horizontal Flex (including
Row) or ListTile. It scopes queries and has no click point. A single-child
horizontal layout wrapper can pass a marker to its parent. Nested record
rows and cards keep their own markers. A combobox matches a Flutter DropdownButton.
Scroll a virtual list into view before using a row's content.

For an icon-only action, inspect `await f.byRole('icon').all()` and use the
returned `icon` properties. This example picks the only button in the row
with a tree. It works whether the button shows a check mark or a text label.
The font and glyph can change if the app replaces its icons.

```ts
const tree = { fontFamily: 'MaterialIcons', codePoint: 0xf25c };
await f.byRole('row').containingIcon(tree).byRole('button').click();
```

For edits use a key, hint or textbox role resolving to a single editable field.
The SDK compares the focused Flutter controller with the active browser
editor locally. The page channel returns a match flag and opaque editor
identity. Use matching SDK and client versions. Version 0.1.0-alpha.1
cannot verify controller agreement. Formatters may transform input and fail
exact readback. A failed check never undoes or replays an edit.

If a widget rebuilds during `type()`, the client follows the same uniquely
located field only while its controller and focus node stay the same. The
browser value, caret and Flutter readback must agree before the next key.
If Flutter still owns focus but the browser input detached, ordinary typing
stops with `code === 'editorDetached'` on a confirmed replacement. A test
may explicitly choose `typeWithRecovery()` **before** typing. That action
can reconnect the original owner, emits `editorRecovered` on the client and
reports whether it intervened. A different owner, obscured remount or changed
prefix stops the operation. Never retry the entire word after a partial edit.
Use `fill()` for bulk replacement. A fill stops on editor replacement.

For a delayed click with an outcome check use
`await button.clickAndWaitFor('Panel open', { delay: 150 })`. The browser
still sends one press and one release. Choose the delay only for controls
where the duration of the gesture matters.

`clickAndWaitFor` refuses a result that is already visible before dispatch.
If the click was sent but the result could not be confirmed, the error has
`code === 'unconfirmed'`. Check the resulting record before any resubmission.
A visible receipt or matching controller alone cannot prove an API commit.

For virtual lists use `await f.scrollUntilVisible([{ text: 'Flight 2' }],
[{ text: 'Flight 16' }], 360, 8)`. The first locator anchors the wheel,
followed by the target, vertical delta and step limit. The default limit is
eight. Fast mode uses the sign of the delta for direction and accepts at
most 1,000 steps. It waits for an anchor inside a vertical scrollable that
accepts user input. It accepts a target inside a nested shelf owned by the
same list. An already reachable target returns zero.

For mounted targets, normal `scrollIntoView()` sends wheel events at live
points inside the relevant scrollable. It requires a hit point to finish.
It can fail when the target is disabled, fully covered or unreachable by
wheel. Use `visible()` for a geometry-only assertion.
For a mouse drag pass two paths to `f.drag(from, to)`.
The client rechecks both endpoints after hovering and before pressing.
A path is an outer-to-inner array of selectors. Read current matches with
`f.find(path)` or a compact visible tree with `f.snapshot()`.
`f.screenshot()` returns a PNG buffer from Playwright.

## Events and timeouts

`attach(page, timeoutMs)` defaults to 5000 ms. Attach before navigation to
receive startup events or call `ready()` for a late handshake. Multiple clients
on a page share `f.events`, a Node EventEmitter. Use `on`, `once` and `off`
for `appReady`, `treeInvalidated`, `idleStateChanged`, `routeChanged` and
`errorRaised`. Navigation events need an SDK navigator observer. The host
validates messages and accepts events from the main frame. Treat all page
content as untrusted and keep screenshots and event payloads private.

At test checkpoints, call `f.assertNoErrors()` to fail on Flutter errors
received since this client attached. An event may arrive after an action,
so check the workflow result first. Release builds can omit debug overflow
reports. For frame evidence in normal mode, call `await f.startFrameTimings()`
then `await f.stopFrameTimings()` after the measured work. The result includes
`frames` and `maxTotalMs` from callbacks delivered during that interval.
Callbacks can arrive in batches. Zero frames means no sample was received.
Stop the recorder before enabling fast mode.

Prefer an outcome locator over `waitForIdle()` on animated pages. A timeout
bounds bridge waits. It cannot cancel browser input already dispatched.
For raw protocol messages use `send(page, request)` and inspect the result or
error. Import schemas from `playwright-flutter-web/protocol` or load
`playwright-flutter-web/v1.schema.json`.

Use existing keys for copy-independent selection. A card from a separate
Material library may expose only generic widget annotations. Scope it by key.
This alpha targets one full-page Flutter view on restricted staging. MIT.

## Failure evidence

Use matching client and staging SDK builds with diagnostic support. Register
the hook once in your Playwright suite. Capture is off by default.

```ts
import { test } from '@playwright/test';
import { attach, attachDiagnostics } from 'playwright-flutter-web';

test.afterEach(attachDiagnostics);

test('edit passenger', async ({ page }) => {
  const f = await attach(page, { diagnostics: 'on-failure' });
  await page.goto(process.env.STAGING_URL!);
  await f.ready();
  await f.byRole('textbox', 'Passenger').fillAndVerify('Ada');
});
```

Call `ready()` after each navigation to a new document. The page keeps up to
256 entries in memory. Consecutive identical widget reads share one entry
with a sample count (`samples`) and final timestamp (`lastMs`). When full,
the buffer discards older frame, idle, rebuild and empty lookup events
first to preserve recent actions. The hook attaches `flutter-diagnostics` JSON for
failed, timed-out or interrupted attempts, including failed test assertions.
For custom pages or reporters use `f.diagnostics()` to get a copy. Check
`dropped` for truncated history. Times are milliseconds since capture began
on the client, in receipt order.

Compare `dispatchClick` with Flutter's `pointerObserved` down/up coordinates.
Pointer delivery alone cannot prove that a callback ran or a record was saved.
Check `controllerMatches` for verified edits. Compare `widget` and `order` for
the same `query` across reads. The latter fingerprints the first 32 results'
content and visibility. Changes between reads can go unseen. Use explicit
assertions for business outcomes.

Tags use a random per-page key. The attachment omits raw queries, field values,
route names and exception text. Treat coordinates, activity and equality
patterns as sensitive. Playwright's own traces, screenshots, assertion
messages and application logs have separate privacy settings.
