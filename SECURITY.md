# Staging safety

The opt-in page channel has no authentication of its own. Every script executing
in the page can call it. The SDK can expose rendered text, widget keys, labels,
route names, geometry, errors and stacks. A test can scroll the app and
Playwright can submit forms. Page scripts can also change the animation
clock or explicitly request reconnection of a focused keyboard. Mode
selection is a test setting, never an authorization boundary.
The protocol does not return an editor's value
as a field, but visible content and error messages may contain the same data.

1. Restrict staging access and isolate its accounts, services and data from
   production. Use synthetic records. Disable live billing and outgoing mail.
2. Compile the QA target and production target into different directories.
   Keep `FLUTTER_PLAYWRIGHT_BRIDGE_ENABLED` unset in production. Deploy only the production
   artifact. Check caches and service workers when changing environments.
3. In a fresh browser context, wait for the app to render and assert that
   `'__flutterPlaywrightBridge' in window` is false in production. The sample suite checks
   both a flagless QA entrypoint and the regular production entrypoint.
4. Treat snapshots, logs, recordings, browser traces and screenshots as private.
   Do not post credentials or real app data in issues. Confirm saved record
   identity before retrying any workflow that could create a duplicate.

Report problems privately to the maintainer who supplied the release, using
a minimal synthetic example and the package, Flutter and browser versions.
If a bridge was exposed unintentionally, restrict access and redeploy a clean
build before investigating which data was accessible.
