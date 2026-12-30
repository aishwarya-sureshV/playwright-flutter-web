import 'dart:js_interop';

@JS('__flutterPlaywrightBridge')
external set _bridge(JSObject value);
@JS('__flutterPlaywrightBridgeEmit')
external JSFunction? get _emit;
@JS('document.activeElement')
external _ActiveElement? get _activeElement;

extension type _ActiveElement(JSObject _) implements JSObject {
  external JSString get tagName;
  external JSString get value;
  external JSObject? closest(JSString selector);
}

bool hasViewFocus() => _activeElement?.tagName.toDart == 'FLUTTER-VIEW';

String? activeEditorValue() {
  final element = _activeElement;
  if (element == null) return null;
  final tag = element.tagName.toDart;
  if (tag != 'INPUT' && tag != 'TEXTAREA') return null;
  // An unrelated HTML form can have focus and coincidentally contain the
  // same value. Only Flutter's native editing hosts can attest the edit.
  if (element.closest('flt-text-editing-host, flt-semantics-host'.toJS) ==
      null) {
    return null;
  }
  return element.value.toDart;
}

void expose(Future<String> Function(String) run) {
  final handle = ((JSString input) => run(
    input.toDart,
  ).then((s) => s.toJS).toJS).toJS;
  _bridge = {'handleCommand': handle}.jsify() as JSObject;
}

void emit(String message) => _emit?.callAsFunction(null, message.toJS);
