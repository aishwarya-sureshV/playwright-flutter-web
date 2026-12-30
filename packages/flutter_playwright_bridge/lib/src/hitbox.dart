import 'package:flutter/widgets.dart';

/// Names a rectangular region in the local coordinates of [child].
///
/// Wrap a CustomPaint (or another pointer target) to expose painted content
/// through a label locator. This widget leaves painting and pointer handling
/// to the child and its existing gesture handlers.
class FlutterPlaywrightBridgeHitbox extends StatelessWidget {
  const FlutterPlaywrightBridgeHitbox({
    super.key,
    required this.name,
    required this.bounds,
    required this.child,
  }) : assert(name != '');

  final String name;
  final Rect bounds;
  final Widget child;

  @override
  Widget build(BuildContext context) => child;
}
