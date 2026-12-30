# Flutter Web and exported FlutterFlow setup

Allow about five minutes for the edits. Dependency downloads, compilation
and deployment are separate. These instructions assume you control the web
build. A FlutterFlow-based app with custom Dart code ran locally with both a
QA entrypoint and a call to the installer after the first frame. Hosted
FlutterFlow builds and project-specific startup code need separate verification.

## 1. Add the SDK to the exported app

Extract the SDK archive beside your app directory. Add this entry under the
existing `dependencies` in `pubspec.yaml`, then run `flutter pub get`. From the
source checkout, use the relative path to `packages/flutter_playwright_bridge` instead.

```yaml
dependencies:
  flutter_playwright_bridge:
    path: ../flutter_playwright_bridge-0.1.0-alpha.6
```

## 2. Keep the production entrypoint intact

Create `lib/main_qa.dart` alongside `main.dart`. This assumes a zero-argument
entrypoint, the default binding and one full-page view.

```dart
import 'package:flutter_playwright_bridge/flutter_playwright_bridge.dart';
import 'main.dart' as app;

// Only this target imports the staging bridge.
void main() => runWithFlutterPlaywrightBridge(app.main);
```

If the app owns its binding or zone, install the bridge inside that zone after
the binding is initialized. A FlutterFlow staging custom action can use the
following body when the build supports the dependency and compile flag. Call
it once during startup. Choose one installation method. Keep the custom action
in your export process so that regeneration preserves the change.

```dart
import 'package:flutter_playwright_bridge/flutter_playwright_bridge.dart';

Future<void> enableStagingAutomation() async {
  installFlutterPlaywrightBridge();
}
```

A late installation can miss startup errors. The custom action does not wrap
the app's Dart error zone. Add a navigator observer only if route events are
required. If the hosted builder cannot pass the flag, build the export in CI.

## 3. Build and deploy to an isolated origin

```sh
flutter build web --release -t lib/main_qa.dart --dart-define=FLUTTER_PLAYWRIGHT_BRIDGE_ENABLED=true -o build/qa
flutter build web --release -t lib/main.dart -o build/production
```

Only deploy `build/qa` to restricted staging. Scripts running there can query
displayed data. Follow the [production safety checks](../SECURITY.md).

## 4. Connect the Playwright runner

Use an existing Playwright project or run `npm init -y` in an empty test
directory. Copy the client tarball there and run the following commands.

```sh
npm install -D @playwright/test@1.66.1 ./playwright-flutter-web-0.1.0-alpha.6.tgz
npx playwright install chromium
```

Save this as `staging.spec.ts`. Replace the sample control and expected result
with visible labels from your app.

```ts
import { test } from '@playwright/test';
import { attach } from 'playwright-flutter-web';

test('staging smoke', async ({ page }) => {
  const f = await attach(page, 15_000);
  await page.goto(process.env.STAGING_URL!);
  await f.ready();
  await f.byRole('textbox', 'Passenger').fillAndVerify('Ada');
  await f.byRole('button', 'Book').clickAndWaitFor('Confirm');
});
```

Run `STAGING_URL=https://staging.example.test/ npx playwright test staging.spec.ts`
with your staging URL. If the handshake times out, check the entrypoint, build
flag, origin and caches first. A visible widget with a null hit point may be
disabled, clipped or covered. Use an exact label or existing key, scope
duplicates to their record, then assert the outcome.

Normal mode is the default. To speed up a staging smoke run, attach with
`{ mode: 'fast', timeoutMs: 15000 }` and call `ready()` after each new
document. This uses the same QA build. Keep normal mode for checks of
gesture behavior, animation timing or keyboard focus. Both modes stop
ordinary typing if the browser keyboard detaches.

Upgrade the SDK and client together. A verified fill requires one focused,
writable, unobscured Flutter editor. Use `fill` for an obscured field and
check the next screen. For a saved invoice, verify the record identifier and
amount after reload. A confirmation label can appear before persistence.
