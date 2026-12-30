// Allow a shared entrypoint to compile without JS interop on non-web targets.
void expose(Future<String> Function(String) run) {}
void emit(String message) {}
String? activeEditorValue() => null;
bool hasViewFocus() => false;
