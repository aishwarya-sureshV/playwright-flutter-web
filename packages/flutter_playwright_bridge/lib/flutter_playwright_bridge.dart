/// Opt-in Flutter Web automation for isolated QA builds.
library;

import 'dart:async';
import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter/widgets.dart';
import 'protocol.dart';
import 'src/tree.dart';
import 'src/stub.dart' if (dart.library.js_interop) 'src/web.dart' as channel;

export 'src/hitbox.dart';

const _enabled =
    kIsWeb && bool.fromEnvironment('FLUTTER_PLAYWRIGHT_BRIDGE_ENABLED');
const _version = '0.1.0-alpha.6';
bool _installed = false;

void _push(String name, Json data) {
  if (_enabled && _installed) channel.emit(jsonEncode(event(name, data)));
}

void _report(String kind, String message, StackTrace? stack) {
  _push('errorRaised', {
    'kind': kind,
    'message': message.isEmpty ? 'Unknown error' : message,
    if (stack != null) 'stack': stack.toString(),
  });
}

/// Call the original app entrypoint in a QA error zone only in enabled web builds.
/// Use [installFlutterPlaywrightBridge] directly if the app creates its own binding or zone.
void runWithFlutterPlaywrightBridge(void Function() main) {
  if (!_enabled) return main();
  final parent = Zone.current;
  runZonedGuarded(
    () {
      installFlutterPlaywrightBridge();
      main();
    },
    (error, stack) {
      _report('dart', error.toString(), stack);
      parent.handleUncaughtError(error, stack);
    },
  );
}

/// Expose the bridge once. Disabled unless FLUTTER_PLAYWRIGHT_BRIDGE_ENABLED is true.
void installFlutterPlaywrightBridge() {
  if (!_enabled || _installed) return;
  final binding = WidgetsFlutterBinding.ensureInitialized();
  _installed = true;
  bool ready = false;
  bool idle = false;
  bool dirty = true;
  final index = LocatorIndex();
  double? originalDilation;
  String mode() => originalDilation == null ? 'normal' : 'fast';
  var recording = false;
  var frames = 0;
  var maxMicros = 0;
  void record(List<FrameTiming> batch) {
    for (final frame in batch) {
      frames++;
      final micros = frame.totalSpan.inMicroseconds;
      if (micros > maxMicros) maxMicros = micros;
    }
  }

  var observing = false;
  var painted = 0, animated = 0;
  final owners = Expando<int>();
  var lastOwner = 0;
  void focusChanged() {
    final focus = binding.focusManager.primaryFocus;
    _push('focusChanged', {
      'owner': focus == null ? 0 : (owners[focus] ??= ++lastOwner),
    });
  }

  void observePointer(PointerEvent e) {
    final phase = switch (e) {
      PointerDownEvent() => 'down',
      PointerUpEvent() => 'up',
      PointerCancelEvent() => 'cancel',
      _ => null,
    };
    if (phase != null) {
      _push('pointerObserved', {
        'phase': phase,
        'x': e.position.dx,
        'y': e.position.dy,
      });
    }
  }

  void observe(bool enabled) {
    if (observing == enabled) return;
    observing = enabled;
    painted = animated = 0;
    if (enabled) {
      binding.pointerRouter.addGlobalRoute(observePointer);
      binding.focusManager.addListener(focusChanged);
      focusChanged();
    } else {
      binding.pointerRouter.removeGlobalRoute(observePointer);
      binding.focusManager.removeListener(focusChanged);
    }
  }

  bool getIdle() =>
      ready &&
      !binding.hasScheduledFrame &&
      binding.transientCallbackCount == 0 &&
      binding.schedulerPhase == SchedulerPhase.idle;

  // Preserve the framework scheduler. Mark rebuilds without walking widgets on frames.
  final owner = binding.buildOwner!;
  final schedule = owner.onBuildScheduled;
  owner.onBuildScheduled = () {
    index.invalidate();
    dirty = true;
    schedule?.call();
  };
  binding.addPersistentFrameCallback((_) {
    index.invalidate();
    if (idle) {
      idle = false;
      _push('idleStateChanged', {'idle': false});
    }
    if (observing) {
      painted++;
      if (binding.transientCallbackCount > 0) animated++;
      if (painted >= 30) {
        _push('frameActivity', {
          'frames': painted,
          'animationFrames': animated,
        });
        painted = animated = 0;
      }
    }
    final invalidate = dirty;
    dirty = false;
    scheduleMicrotask(() {
      if (binding.rootElement == null) return;
      if (!ready) {
        ready = true;
        _push('appReady', {});
      }
      if (invalidate) _push('treeInvalidated', {});
      if (getIdle()) {
        if (observing && painted > 0) {
          _push('frameActivity', {
            'frames': painted,
            'animationFrames': animated,
          });
          painted = animated = 0;
        }
        idle = true;
        _push('idleStateChanged', {'idle': true});
      }
    });
  });
  if (binding.rootElement != null) binding.scheduleFrame();

  final previous = FlutterError.onError;
  FlutterError.onError = (details) {
    final message = details.exceptionAsString();
    _report(
      message.contains('overflowed by') ? 'overflow' : 'framework',
      message,
      details.stack,
    );
    previous?.call(details);
  };

  Future<Object> run(String method, Json params) async {
    final view = binding.platformDispatcher.implicitView;
    if (view == null)
      throw const ProtocolError(
        'unsupported',
        'A single Flutter view is required',
      );
    Size viewport() => view.physicalSize / view.devicePixelRatio;
    List<Json> query(List? path, [List<Element>? matches]) =>
        findElements(path, viewport(), view.viewId, matches, index);
    List<Json> find([List<Element>? matches]) =>
        query(params['locator'], matches);
    switch (method) {
      case 'handshake':
        if (params['diagnostics'] case final bool enabled) observe(enabled);
        return {
          'sdkVersion': _version,
          'platform': 'web',
          'viewport': {'width': viewport().width, 'height': viewport().height},
          'devicePixelRatio': view.devicePixelRatio,
          'commands': methods.where((m) => m != 'captureScreenshot').toList(),
          'ready': ready,
          'idle': getIdle(),
          'mode': mode(),
        };
      case 'setMode':
        if (params['mode'] == 'fast') {
          if (recording) {
            throw const ProtocolError(
              'unsupported',
              'Stop frame recording before fast mode',
            );
          }
          originalDilation ??= timeDilation;
          timeDilation = 0.1;
        } else if (originalDilation != null) {
          timeDilation = originalDilation!;
          originalDilation = null;
        }
        return {'mode': mode()};
      case 'frameTimings':
        if (params['recording'] == true && !recording) {
          if (mode() == 'fast') {
            throw const ProtocolError(
              'unsupported',
              'Measure frames in normal mode',
            );
          }
          frames = maxMicros = 0;
          binding.addTimingsCallback(record);
          recording = true;
        } else if (params['recording'] == false && recording) {
          binding.removeTimingsCallback(record);
          recording = false;
        }
        return {
          'recording': recording,
          'frames': frames,
          'maxTotalMs': maxMicros / 1000,
        };
      case 'findMany':
        return [for (final path in params['locators'] as List) query(path)];
      case 'jumpUntilVisible':
        if (mode() != 'fast') {
          throw const ProtocolError(
            'unsupported',
            'List jumps require fast mode',
          );
        }
        final watch = Stopwatch()..start();
        final budget = Duration(milliseconds: params['timeoutMs']);
        final maxSteps = (params['maxSteps'] as num).toInt();
        final direction = params['direction'] as num;
        Element? visible(List path) {
          final matches = <Element>[];
          final nodes = query(path, matches);
          int? found;
          for (var i = 0; i < nodes.length; i++) {
            if (nodes[i]['visible'] != true) continue;
            if (found != null)
              throw const ProtocolError(
                'ambiguous',
                'Expected one visible item',
              );
            found = i;
          }
          if (found == null || nodes[found]['hitPoint'] == null) return null;
          return matches[found];
        }
        Future<void> nextFrame() {
          final remaining = budget - watch.elapsed;
          if (remaining <= Duration.zero)
            throw const ProtocolError('timeout', 'List jump timed out');
          return binding.endOfFrame.timeout(
            remaining,
            onTimeout: () =>
                throw const ProtocolError('timeout', 'List jump timed out'),
          );
        }
        ScrollableState? scroller;
        var step = 0;
        while (true) {
          if (mode() != 'fast' || watch.elapsed >= budget) {
            throw const ProtocolError('timeout', 'List jump interrupted');
          }
          final target = visible(params['target']);
          if (target != null) {
            if (scroller != null && !scrollParents(target).contains(scroller)) {
              throw const ProtocolError(
                'notFound',
                'Target belongs to a different scrollable',
              );
            }
            return {'steps': step};
          }
          if (step == maxSteps) break;
          if (scroller == null) {
            final anchor = visible(params['anchor']);
            if (anchor == null) {
              // Waiting for an async list to mount does not consume a jump.
              await nextFrame();
              continue;
            }
            scroller = scrollParents(anchor)
                .where(
                  (s) =>
                      s.position.axis == Axis.vertical && canScroll(s.position),
                )
                .firstOrNull;
          }
          if (scroller == null || !scroller.mounted) break;
          final position = scroller.position;
          if (position.axis != Axis.vertical || !canScroll(position)) {
            break;
          }
          final sign = position.axisDirection == AxisDirection.up
              ? -direction
              : direction;
          final next =
              (position.pixels + sign * position.viewportDimension * 0.85)
                  .clamp(position.minScrollExtent, position.maxScrollExtent)
                  .toDouble();
          if (watch.elapsed >= budget)
            throw const ProtocolError('timeout', 'List jump timed out');
          if (next == position.pixels) break;
          position.jumpTo(next);
          step++;
          await nextFrame();
        }
        throw const ProtocolError('notFound', 'Scroll target not reached');
      case 'waitForIdle':
        // Time out each frame instead of abandoning a still-running settle loop.
        final watch = Stopwatch()..start();
        final timeout = Duration(milliseconds: params['timeoutMs']);
        while (!getIdle()) {
          final remaining = timeout - watch.elapsed;
          if (remaining <= Duration.zero)
            throw const ProtocolError('timeout', 'Frames still active');
          await binding.endOfFrame.timeout(
            remaining,
            onTimeout: () =>
                throw const ProtocolError('timeout', 'Frame timed out'),
          );
        }
        return <String, dynamic>{};
      case 'findElements':
        final locator = params['locator'] as List;
        final selector = locator.last as Json;
        if (params['editor'] != true ||
            !(selector.containsKey('key') ||
                selector.containsKey('hint') ||
                selector['role'] == 'textbox')) {
          return find();
        }
        final matches = <Element>[];
        final nodes = find(matches);
        for (var i = 0; i < nodes.length; i++) {
          final node = nodes[i];
          if (node['focused'] != true) continue;
          final editor = editorState(matches[i], channel.activeEditorValue());
          if (editor != null) node['editor'] = editor;
        }
        return nodes;
      case 'resumeEditor':
        final matches = <Element>[];
        final nodes = find(matches);
        if (nodes.length > 1) {
          throw const ProtocolError('ambiguous', 'Expected a single field');
        }
        if (nodes.isEmpty ||
            nodes.single['focused'] != true ||
            nodes.single['hitPoint'] == null ||
            !channel.hasViewFocus() ||
            !resumeEditor(matches.single, params['session'] as String)) {
          throw const ProtocolError(
            'notFound',
            'Flutter field was replaced or lost focus',
          );
        }
        return <String, dynamic>{};
      case 'getSnapshot':
        return find();
      case 'wheelStep':
      case 'scrollIntoView':
        final matches = <Element>[];
        final current = find(matches);
        Element unique(List<Element> elements) {
          if (elements.length != 1)
            throw ProtocolError(
              elements.isEmpty ? 'notFound' : 'ambiguous',
              'Expected one mounted element',
            );
          return elements.single;
        }
        final target = unique(matches);
        if (method == 'wheelStep') {
          if (current.single['hitPoint'] != null)
            return {'visible': current.single..remove('icon')};
          return wheelStep(target, viewport(), view.viewId);
        }
        if (mode() != 'fast') {
          throw const ProtocolError(
            'unsupported',
            'Use wheelStep for normal-mode scrolling',
          );
        }
        await (() async {
          await Scrollable.ensureVisible(target, alignment: 0.5);
          await binding.endOfFrame;
        })().timeout(
          Duration(milliseconds: params['timeoutMs']),
          onTimeout: () =>
              throw const ProtocolError('timeout', 'Scroll timed out'),
        );
        matches.clear();
        final nodes = find(matches);
        unique(matches);
        if (nodes.single['visible'] != true)
          throw const ProtocolError(
            'notFound',
            'Target is still outside the viewport',
          );
        return nodes.single..remove('icon');
      default:
        throw const ProtocolError(
          'unsupported',
          'Use Playwright screenshots on web',
        );
    }
  }

  channel.expose((wire) => handleCommand(wire, run));
}

/// Add one observer per Navigator to opt into named and modal route events.
class FlutterPlaywrightBridgeNavigatorObserver extends NavigatorObserver {
  void _changed(String action, Route<dynamic>? route) {
    if (!_enabled || route == null) return;
    final name = route.settings.name;
    _push('routeChanged', {
      'action': action,
      'name': name == null || name.isEmpty ? null : name,
      'dialog': route is PopupRoute,
    });
  }

  @override
  void didPush(Route<dynamic> route, Route<dynamic>? previousRoute) =>
      _changed('push', route);
  @override
  void didPop(Route<dynamic> route, Route<dynamic>? previousRoute) =>
      _changed('pop', route);
  @override
  void didRemove(Route<dynamic> route, Route<dynamic>? previousRoute) =>
      _changed('remove', route);
  @override
  void didReplace({Route<dynamic>? newRoute, Route<dynamic>? oldRoute}) =>
      _changed('replace', newRoute);
}
