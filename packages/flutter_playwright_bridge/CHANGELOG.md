## 0.1.0-alpha.6

- Rename the SDK and client to describe the Flutter Web bridge for Playwright.
- Add single-date calendar selection and check live pointer state after scrolling.

## 0.1.0-alpha.5

- Default to normal mode. Fast mode accelerates Flutter animation time
  and enables direct scrolling on staging. Switching back restores the
  original animation clock.
- Add ordered read batches and index text, keys and hints. Reuse immutable
  markers, refresh list membership after frames and measure live hit points.
- Stop ordinary typing on keyboard loss. The client exposes recovery as a
  separate action and reports when it intervenes.
- Remove the blanket hit suppression for closing modal barriers. A
  foreground control remains usable. Wait for dismissal when required.
- Add normal-mode frame timing summaries and browser wheel planning for
  nested scrollables. Fast jumps can wait for the list to mount.
- Exclude routes retained below opaque pages. Treat a single-child
  horizontal layout as a wrapper when matching rows.

## 0.1.0-alpha.4

- Withhold action points under an animated modal barrier during dismissal.
  A button behind a closing dialog may start accepting taps too early.
- Allow a rebuilt text field to reconnect to its existing keyboard session
  during sequential typing. The same controller and focus node must still
  own a single, writable, unobscured field. Changed owners are refused.
- Pair with the alpha.4 client for guarded typing and delayed browser clicks.
  No typed characters are replayed. Replacement fills remain strict.

## 0.1.0-alpha.3

- Scope actions to visible text or icons within rows, cards and buttons.
  Query field hints, tooltips, icons and dropdowns without widget keys.
- Pair with the 0.1.0-alpha.3 Playwright client. Locators recheck live
  matches after layout changes and reject ambiguous actions.

## 0.1.0-alpha.2

- Verify a focused editor against its Flutter text controller in the QA page.
  Only agreement and selection flags and an opaque identity cross the channel.
  Obscured fields withhold agreement.
- Check a keyed radio against its own tap recognizer inside a clickable row.
  Disabled or covered radios remain unavailable.
- Pair with the 0.1.0-alpha.2 Playwright client for verified fills and single-click result checks.
- The client now looks for the scroll target after each wheel step without
  waiting for unrelated animations to finish.

## 0.1.0-alpha.1

- First Web preview with an opt-in staging entrypoint and v1 JSON page channel.
- Added scoped tree queries, clipped hit tests, focus checks and named painter regions.
- Added frame, rebuild, error and optional navigation events.
