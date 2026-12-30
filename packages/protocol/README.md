# Flutter Web Bridge v1

Use Node 26 and Flutter 3.50. From the workspace root run `npm ci`,
`(cd packages/flutter_playwright_bridge && flutter pub get)`, then `npm test`.
Edit v1.ts and run `npm run schema` to refresh the public JSON Schema.

Each page call carries one JSON string. The staging SDK exposes
`window.__flutterPlaywrightBridge.handleCommand` and resolves one reply string per call.
The host installs `window.__flutterPlaywrightBridgeEmit` before navigation for unsolicited
events. Events can arrive before replies. Handshake returns current ready and
idle state so a late subscriber can recover without waiting for another first frame.

```json
{"v":1,"id":"7","method":"findElements","params":{"locator":[{"key":"order-123"},{"role":"button","label":"Delete"}]}}
```

IDs are nonempty strings unique among outstanding calls. Success echoes id
and method with result. Failure carries id and error {code,message}. Only
unrecoverable IDs become null. Reject unknown fields and unsupported versions.

| Command | Semantics |
| --- | --- |
| handshake | Empty params or optional boolean `diagnostics` to enable or disable runtime observations. Returns SDK version, platform, viewport, pixel ratio, supported commands and current state. |
| findElements | Match exact strings from outer scope to descendant. Return all matches in tree order or an empty array. |
| findMany | Accept 1–64 paths in `locators`. Return one match array per path in request order, including empty arrays. Read-only and synchronous within the Flutter view. |
| setMode | Pass `mode` as `normal` or `fast`. Return the active mode. A new document starts in normal mode. |
| wheelStep | Pass one `locator`. Return a mounted element with a verified hit point in `visible` or a measured wheel `point` and `delta`. The client sends the gesture and rechecks. |
| jumpUntilVisible | Fast only. Pass `anchor`, `target`, `direction` (1 or −1), `maxSteps` (1–1,000) and `timeoutMs`. Return `steps`. The client must resolve the target before clicking. |
| frameTimings | Set `recording` to true to start or inspect a normal-mode interval, false to stop. Returns `recording`, `frames` and `maxTotalMs`. |
| resumeEditor | Recheck the locator and session, then reopen the native input connection for the same focused editing owner. Returns an empty object. |
| waitForIdle | Wait up to timeoutMs for the first frame, idle scheduler, no scheduled frame and no transient callbacks. Return an empty object or timeout. |
| scrollIntoView | Fast only. Reveal one mounted match through enclosing scrollables and measure again. Use `wheelStep` in normal mode. |
| getSnapshot | Empty params. Return visible meaningful nodes in tree order. Parent is the nearest retained ancestor handle or null. |
| captureScreenshot | Reserved for capable platforms. The Web SDK omits it from handshake and returns unsupported. Use Playwright on Web. |

Handles identify mounted elements within a page. Never target an action by handle.
Resolve again before input. Bounds and verified hitPoint use viewport CSS pixels
on web. A null point means no verified hit, even if visible. Never multiply by DPR.
Flutter can accept a tap through a closing dialog. If dismissal is part of
the workflow, verify that the modal content has disappeared. The client
checks two samples with `hidden()`.
Key, hint and textbox queries may include `focused` when a single EditableText is
present. True means it has Flutter focus and is writable. A snapshot omits
this field. Visibility is geometric and does not imply a target accepts input.
Frame idle makes no promise about network activity or future tasks.

### Mode and read consistency in 0.1.0-alpha.6

The handshake includes the current `mode`. Each new document starts in
normal mode and needs a fresh handshake. Fast mode captures the app's
existing clock factor and sets `timeDilation` to 0.1. Returning to normal
restores that value. Modes apply to the whole Flutter page. A recording and
fast mode cannot run together. Frame samples can arrive in batches.

The SDK indexes exact text, key and hint candidates on demand. Membership
expires on a new frame or a scheduled rebuild, even for lists that mount
children during layout. Immutable text and hint markers can be reused across
frames. Geometry, scope, hit points and editor state are always evaluated
against the current tree. A scroll need not emit `treeInvalidated`.
An opaque route can keep earlier routes mounted. Queries use Flutter's
onstage overlay entries to exclude those routes while retaining mounted
offscreen list items. Non-opaque dialogs can leave the underlying content
visible even when they intercept its clicks.

### Editor continuity

`findElements` with `editor: true` can include an opaque `editor.session`
when a writable, unobscured field has primary focus and its controller
agrees with a browser input owned by Flutter. An unrelated HTML input
cannot supply editor state.
The session identifies the controller and focus node for this page only.
It is never a locator. The element and editor handles may change on rebuild.

`resumeEditor` takes exactly `locator` and `session`. It requires one
mounted field, an unobstructed hit, the same focused owner and browser focus
on the Flutter view. Only the explicit `typeWithRecovery()` action invokes
this command in the client. It can restore a broken input path, so record
assisted results separately. It
does not set values or dispatch pointer or key events. The client checks the
resumed value and caret before continuing. Earlier SDKs do not offer this
command. The optional session is absent from snapshots and obscured fields.

### Context selectors in 0.1.0-alpha.3

```json
{"v":1,"id":"8","method":"findElements","params":{"locator":[{"role":"row","containingText":"INV-1024"},{"role":"button","label":"Edit"}]}}
```

A role can carry one exact descendant predicate, `containingText` or
`containingIcon`. The marker must be in view. Nested record rows and cards
keep their markers. Single-child horizontal layout wrappers are transparent
to the marker search. Rows are scopes with null hit points.
Standalone selectors also accept `hint`, `tooltip` or `icon`. An icon carries
`fontFamily`, integer `codePoint` and optional `fontPackage`. Only icon queries
return glyph metadata in `findElements`. Snapshots retain their existing shape.

### Editor verification in 0.1.0-alpha.2

Set `editor: true` in the parameters of `findElements` for a key or textbox
query (also a hint from alpha.3). A single writable focused editor with a native input may return
`editor` containing an opaque handle, `selectedAll` and `matches`. The handle
changes when the editable element or its controller is replaced. The SDK
compares the controller text with the current browser editor in the page.
`matches` is null for obscured fields. Absence of `editor` means there is
no verification. Raw text and selection offsets stay out of this reply.
Other queries and snapshots retain their original shape. Older SDKs reject
the additional parameter.

appReady marks first interactive frame. idleStateChanged fires on transitions.
routeChanged requires a FlutterPlaywrightBridgeNavigatorObserver. It describes the
affected route. The dialog flag includes all popup routes.
errorRaised reports framework, overflow or Dart errors. treeInvalidated signals
a scheduled rebuild at most once per frame and carries no tree payload.
Pure layout or paint changes may have no event. Re-query to verify a target.

Diagnostic events are off in each new document until enabled by handshake.
Repeated enable requests reuse the listeners. `pointerObserved` reports
down/up/cancel in Flutter logical coordinates. `focusChanged` carries an
opaque numeric owner (zero for none). `frameActivity` reports frames and
frames with pending transient callbacks at idle or every 30 frames. These
counts indicate activity and do not measure frame duration or jank.
