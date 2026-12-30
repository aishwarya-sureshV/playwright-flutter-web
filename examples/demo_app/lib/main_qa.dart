import 'package:flutter_playwright_bridge/flutter_playwright_bridge.dart';
import 'main.dart' as app;

// Only this target imports the staging bridge.
void main() => runWithFlutterPlaywrightBridge(app.main);
