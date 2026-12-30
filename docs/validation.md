# Web alpha validation

These results come from one macOS arm64 machine. All apps ran
as compiled Flutter Web sites served over loopback. No Dart VM service was
connected. The tests use synthetic data. No production service was tested.

## Date selection in 0.1.0-alpha.6

The [calendar tests](../test/alpha.spec.ts) cover a leap day, cross-year
navigation, an inline calendar, an input-first dialog, a custom confirmation
label, disabled dates and ambiguous triggers. The booking test reopens
the picker to verify the date persisted in the form.

The measurements below predate the package rename and date picker API.

## Normal and fast modes in 0.1.0-alpha.5

The [browser suite](../test/alpha.spec.ts) checks mode negotiation and
restoration, wheel input in normal mode, fast list jumps, ordered read
batches, strict typing, explicit recovery and dialog dismissal. The nested
shelf test scrolls past a fixed footer and an obstruction at the center
of the viewport. Its inner list delegates scrolling to an outer viewport.
Each mode must confirm the name of the book actually selected.
The shared read test delays a batch beyond one caller's
deadline and checks that another caller still receives its result.

The Flutter tests cover live positions after scrolling and foreground
buttons above a fading barrier. A non-opaque dialog keeps the underlying
button visible but prevents a hit. An opaque page hides the previous
route even when Flutter retains its widgets.

```sh
npm test
npx playwright test --browser=chromium -g "mode|recovery|dismissal|batch|shelf|hidden"
```

On Flutter 3.50.1 all 21 widget tests passed. The first pre-review browser
pass recorded 31/31 checks on Chromium including the WebAssembly smoke,
30/30 on Firefox and 29/30 on WebKit. WebKit timed out waiting for the
dialog to open once. The same workflow passed on 20 instrumented fresh
pages and in 12 separate repetitions of that test. The cause of the
initial timeout remains unconfirmed. After review, all 35 Chromium checks
(including WebAssembly), 34 Firefox checks and 34 WebKit checks passed.
The six focused cases for reload, independent deadlines, duplicate labels
and scroll behavior also passed in a separate run on all three browsers.

The Other field in the demo disconnects the keyboard after one character.
The test for ordinary typing passes when the client **reports** the failure
and stops before the next character. The assisted test deliberately calls
`typeWithRecovery` and checks its recovery event. This distinction matters
when scoring an application workflow that requires the entire word.

## Archived behavior in 0.1.0-alpha.4

The controls demo changes the layout of the Other field after its first
character. The browser test requires a new Flutter element, one pointer
press and the inputs `A`, `Ad`, `Ada` in order. Three negative cases change
the editing owner, prefix or caret. Another moves focus to an unrelated HTML
input that contains the same prefix. Each must stop before the next key.
The delayed-click check rejects invalid delays before input and verifies
one real press and release for a requested 150 ms hold.
This version could reconnect an editor during ordinary typing and
temporarily suppress foreground controls during modal dismissal. Alpha.5
requires explicit recovery and lets a test wait for dismissal separately.

```sh
npx playwright test --browser=chromium -g "remount|delayed click"
```

Flutter 3.50.1 passed 18 widget tests. Chromium, Firefox and WebKit each
passed 23 JavaScript checks. The Chromium WebAssembly smoke also passed.
The WebAssembly check covers booking and input. The remount tests use JavaScript.

## Locating an invoice without test IDs in 0.1.0-alpha.3

The [invoice regression](../test/alpha.spec.ts) finds Edit using the invoice
number shown in the row. It clicks once, reverses the order and adds layout
wrappers, then clicks the same invoice again. A second copy of that invoice
makes the locator ambiguous. The third click is refused and the other
customer's count stays at zero. This is the included demo, with no backend.

```sh
npx playwright test --browser=chromium -g "keyless invoice"
```

On Flutter 3.50.1, all 17 widget tests passed. Each of Chromium, Firefox and
WebKit passed all 19 JavaScript browser tests. The separate Chromium
WebAssembly smoke test also passed. The disabled
QA build and the production build exposed no automation channel.

## Can a browser edit look right while Flutter disagrees?

The [lost-edit regression](../test/alpha.spec.ts) opens the included Flutter
controls demo. It blocks input and selection-change notifications at the
browser window. The browser receives “Morning sky”. The Flutter controller
never receives this edit. The client must reject before sending Save and
the application must still display Saved 0. A separate test exercises
the ordinary successful fill in the same suite.

```sh
npx playwright test --browser=chromium -g "a lost edit"
```

This is a fault injection. It shows that the guard can prevent an incorrect
write in this situation. It says nothing about how frequently a particular
app loses edits. The SDK compares current controller and browser values
in the page. An application can still reject an edit later. Verify the saved
record independently.

## Archived compatibility results for 0.1.0-alpha.2

| Flutter | Runtime | Browser | Checks passed |
| --- | --- | --- | ---: |
| 3.38.0 | JavaScript | Chromium | 18/18 |
| 3.50.1 | JavaScript | Chromium | 18/18 |
| 3.50.1 | JavaScript | Firefox | 18/18 |
| 3.50.1 | JavaScript | WebKit | 18/18 |
| 3.50.1 | WebAssembly | Chromium | 1/1 |

The JavaScript suite includes controller divergence, obscured fields, editor
replacement, receipts that are already present or never appear, ambiguous
or covered targets, a moving drag destination, scrolling during animation,
errors and two builds with automation disabled. The WebAssembly check verifies
a fill and a booking and asserts that the Dart Wasm payload loaded without
a JavaScript fallback. It is a single smoke test. Fifteen Flutter widget
tests passed on each SDK. Twenty-four separate layout tests passed on
Flutter 3.50.1 at widths 360–1440 and pixel ratios 1 and 2.

## Archived booking comparison for 0.1.0-alpha.2

The [raw observations](../test/booking-results.jsonl) come from
`node test/benchmark.ts 25` using Flutter 3.50.1, Node 26.8.1, Playwright
1.66.1 and desktop Chrome 159.0.8154.113. Each pair uses the same layout and
round. Order alternates. Every workflow opens a fresh browser context.
The timer starts after app startup and includes browser interactions, outcome
checks and DOM samples. Neither path retries a whole workflow.

| Sample layout | Bridge passed | Semantics passed | Median bridge | Median semantics |
| --- | ---: | ---: | ---: | ---: |
| Original | 25/25 | 25/25 | 1,190 ms | 2,975 ms |
| Extra wrappers | 25/25 | 25/25 | 1,193 ms | 2,985 ms |
| Both | 50/50 | 50/50 | 1,190.5 ms | 2,983.5 ms |

Both paths completed all five steps in each workflow. The bridge finished first in
50/50 matched pairs. The median within-pair time ratio was 0.401. The
95th percentile was 1,315 ms with the bridge and 3,107 ms with semantics.
The sampled accessibility node counts were zero with the bridge and
50–63 with semantics.

This sample tests date selection, a dropdown, a dialog, a rebuild and scrolling.
It cannot establish a speedup for another app or a future failure rate.
A semantics-enabled test build can be a good choice for controls whose
accessible identity and business outcomes are already observable.
[Repeat the comparison](../CONTRIBUTING.md#repeat-the-sample-benchmark).
