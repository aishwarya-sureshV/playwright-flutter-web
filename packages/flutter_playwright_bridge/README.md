# flutter_playwright_bridge

Expose a two-way Playwright channel from a restricted Flutter Web staging build.
For the local alpha, extract the SDK archive and point your app's dependency at
the extracted package. Run `flutter pub get` in the app.

```yaml
dependencies:
  flutter_playwright_bridge:
    path: ../flutter_playwright_bridge-0.1.0-alpha.6
```

Create `lib/main_qa.dart` alongside your regular entrypoint.

```dart
import 'package:flutter_playwright_bridge/flutter_playwright_bridge.dart';
import 'main.dart' as app;

// Only the QA target imports the bridge.
void main() => runWithFlutterPlaywrightBridge(app.main);
```

```sh
flutter build web --release -t lib/main_qa.dart --dart-define=FLUTTER_PLAYWRIGHT_BRIDGE_ENABLED=true -o build/qa
```

Serve that directory only on restricted staging. Any script in the page can
read displayed text, labels, keys and errors. Use synthetic data. For production
build the original entrypoint without the flag into a separate directory.
The bridge is disabled by default, including on non-web platforms.

The matching 0.1.0-alpha.6 client can check a focused `EditableText` against
its browser input. Flutter compares the two values locally and returns an
agreement flag. Obscured fields withhold the comparison. The client rejects
`fillAndVerify` on those fields before typing. For a masked field, use
`fill` and assert the resulting app state. No controller value is added to
the page protocol.

The QA entrypoint works in both modes. Normal mode keeps the app's original
animation clock and uses browser wheel input. Fast mode sets Flutter's
`timeDilation` to 0.1 and enables direct scrolling. The client activates
fast mode explicitly after navigation. Switching back restores the previous
clock. Keep tests that measure animation or scroll behavior in normal mode.
Both modes support read batches and verify current render bounds and hit
points before interactions.

For sequential typing, an optional page-local session token identifies the
controller and focus node together. Ordinary typing stops when the keyboard
detaches during a rebuild. Only an explicitly requested recovery action can
ask the SDK to reconnect the keyboard for that same focused field. This never
writes to a controller. Obscured fields have no token.
The SDK accepts browser readback only from Flutter's native editing hosts.
If an unrelated HTML input takes focus, the edit stops even when the values
coincide. The browser accessibility tree can stay disabled.

No per-control keys are required for ordinary widgets. The client can scope
an action to a row or card with a visible text or icon, or use a field hint
or tooltip. Two indistinguishable targets still need a distinguishing property.

Use `attach(page)` from the matching `playwright-flutter-web` client, navigate
and call `await flutter.ready()`. The default setup assumes a single full-page
view, a zero-argument main and the standard widgets binding. For a custom
binding or error zone, call `installFlutterPlaywrightBridge()` within that zone after
initialization. It is idempotent. The wrapper forwards unhandled Dart errors to
the parent zone. Preserve the installed framework error handler if overriding it.

## Optional hooks

- Add a separate `FlutterPlaywrightBridgeNavigatorObserver()` to each navigator's observers
  to receive push, pop, replace and remove events. Popup routes include dialogs
  and menus. Route names may be absent.
- Widgets drawn inside one painter lack individual elements. Wrap a pointer
  target in a named rectangle and query it with `flutter.byLabel('Price peak')`.

```dart
FlutterPlaywrightBridgeHitbox(
  name: 'Price peak',
  bounds: const Rect.fromLTWH(8, 12, 48, 40),
  child: chart,
)
```

Bounds use child-local logical pixels. The child retains its own paint and
gesture behavior. A hitbox neither adds a tap handler nor bypasses a covering
dialog. Hit testing samples at most 25 candidate points per match, so a very
thin exposed strip can still return no point.

MIT. This alpha supports compiled web apps. It does not require the Flutter
semantics DOM and does not replace accessibility testing.
