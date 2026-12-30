import 'package:flutter/gestures.dart';
// Support hosts using SDK Material alongside its separately published fork.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';

import '../protocol.dart';
import 'hitbox.dart';

final _handles = Expando<String>();
int _next = 0;

String? _text(Widget widget) =>
    widget is Text ? widget.data ?? widget.textSpan?.toPlainText() : null;

bool _taps(GestureDetector widget) =>
    widget.onTap != null || widget.onLongPress != null;

String? _role(
  Widget widget,
  String? controlRole, {
  bool fallbackParent = false,
  bool implementationButton = false,
  bool nestedGesture = false,
}) => switch (widget) {
  ButtonStyleButton() when !implementationButton => 'button',
  IconButton() || FloatingActionButton() => 'button',
  TextField() => 'textbox',
  Card() => 'card',
  Scrollable() => 'scrollable',
  EditableText() when controlRole != 'textbox' => 'textbox',
  RawMaterialButton() when controlRole == null => 'button',
  InkResponse() when controlRole == null || fallbackParent => 'button',
  GestureDetector()
      when (controlRole == null || nestedGesture) && _taps(widget) =>
    'button',
  Semantics(:final properties)
      when properties.button == true &&
          (controlRole != 'button' || fallbackParent) =>
    'button',
  Semantics(:final properties)
      when properties.textField == true && controlRole != 'textbox' =>
    'textbox',
  _ => null,
};

bool _disabled(Element element) {
  final widget = element.widget;
  // Scrollable updates the render object directly when a scroll ends.
  if (widget is IgnorePointer) {
    final box = element.findRenderObject();
    return box is RenderIgnorePointer ? box.ignoring : widget.ignoring;
  }
  return switch (widget) {
    ButtonStyleButton(:final enabled) ||
    RawMaterialButton(:final enabled) => !enabled,
    IconButton(:final onPressed) ||
    FloatingActionButton(:final onPressed) => onPressed == null,
    InkResponse(:final onTap, :final onLongPress, :final onDoubleTap) =>
      onTap == null && onLongPress == null && onDoubleTap == null,
    Checkbox(:final onChanged) => onChanged == null,
    Switch(:final onChanged) => onChanged == null,
    Slider(:final onChanged) => onChanged == null,
    // Reading onChanged as ValueChanged<dynamic> rejects typed callbacks on Wasm.
    DropdownButton(:final items) =>
      items == null || items.isEmpty || (widget as dynamic).onChanged == null,
    PopupMenuButton(:final enabled) => !enabled,
    Radio(:final enabled) => enabled == false,
    TextField(:final enabled, :final decoration, :final ignorePointers) =>
      !(enabled ?? decoration?.enabled ?? true) || ignorePointers == true,
    Semantics(:final properties) => properties.enabled == false,
    AbsorbPointer(:final absorbing) => absorbing,
    _ => false,
  };
}

String? _tooltip(Widget widget) => switch (widget) {
  Tooltip(:final message, :final richMessage) =>
    message ?? richMessage?.toPlainText(),
  Semantics(:final properties) => properties.tooltip,
  _ => null,
};

String? _semanticLabel(Widget widget) => widget is Semantics
    ? widget.properties.label ?? widget.properties.attributedLabel?.string
    : null;

// One accessibility action may represent multiple independent pointer targets.
bool _groupedButton(Element root) {
  final widget = root.widget;
  if (widget is! Semantics ||
      !widget.excludeSemantics ||
      widget.properties.button != true)
    return false;
  var targets = 0;
  void count(Element element) {
    final child = element.widget;
    if (targets > 1 || _offstage(child)) return;
    if (child is GestureDetector && _taps(child)) {
      targets++;
      return;
    }
    element.visitChildren(count);
  }

  root.visitChildren(count);
  return targets > 1;
}

// SDK Material and material_ui share Flutter's dialog semantics, month
// PageView and DateTime keys, even though their Dart widget types differ.
(String, String)? _calendarPart(Element element, String? part) {
  final w = element.widget;
  if (w is DatePickerDialog) {
    return (
      'dateDialog',
      w.confirmText ?? MaterialLocalizations.of(element).okButtonLabel,
    );
  }
  if (w is Semantics) {
    if (w.properties.role == SemanticsRole.dialog &&
        element.findAncestorWidgetOfExactType<DatePickerDialog>() == null &&
        _descendant(element, (child) => child is OverflowBar) != null &&
        _descendant(
              element,
              (child) =>
                  child.key is ValueKey<DateTime> ||
                  child is Icon && child.icon == Icons.calendar_today,
            ) !=
            null) {
      return ('dateDialog', 'OK');
    }
    if (w.container &&
        w.explicitChildNodes &&
        w.child is Column &&
        _descendant(element, (child) => child is PageView) != null &&
        _descendant(element, (child) => child.key is ValueKey<DateTime>) !=
            null) {
      return ('calendar', '');
    }
  }
  if (w is Icon) {
    // In Material's first/last month the unavailable chevron carries
    // a semantic label in place of the enabled button's tooltip.
    if (w.semanticLabel != null) return null;
    final code = w.icon?.codePoint;
    if (part == 'calendarNext' && code == Icons.chevron_right.codePoint ||
        part == 'calendarPrevious' && code == Icons.chevron_left.codePoint ||
        part == 'calendarSwitch' && code == Icons.calendar_today.codePoint)
      return (part!, '');
  }
  final key = w.key;
  if (key is! ValueKey<DateTime>) return null;
  final iso = key.value.toIso8601String().substring(0, 10);
  if (part == 'calendarMonth') {
    final controller = element
        .findAncestorWidgetOfExactType<PageView>()
        ?.controller;
    if (controller == null ||
        controller.positions.length != 1 ||
        !controller.position.hasContentDimensions ||
        controller.position.isScrollingNotifier.value ||
        _descendant(element, (child) => child is GridView) == null)
      return null;
    return ('calendarMonth', iso.substring(0, 7));
  }
  if ((part == 'calendarDay' ||
          part == 'selectedDay' ||
          part == 'disabledDay') &&
      element.findAncestorWidgetOfExactType<GridView>() != null) {
    final marker = _descendant(
      element,
      (child) =>
          child is Semantics &&
          child.properties.button == true &&
          child.properties.selected != null,
    )?.widget;
    if (marker is! Semantics) return null;
    if (part == 'selectedDay' && marker.properties.selected != true)
      return null;
    if ((part == 'disabledDay') != (marker.properties.enabled == false))
      return null;
    return (part!, iso);
  }
  return null;
}

String? _label(Widget widget) => switch (widget) {
  FlutterPlaywrightBridgeHitbox(:final name) => name,
  TextField(:final decoration) => decoration?.hintText ?? decoration?.labelText,
  IconButton(:final tooltip) || FloatingActionButton(:final tooltip) => tooltip,
  _ => null,
};

// A host widget can wrap the framework annotations that carry its state.
bool _disabledWrapper(Element element) {
  Element? current = element;
  while (current != null) {
    if (_disabled(current)) return true;
    if (current.widget is GestureDetector &&
        _taps(current.widget as GestureDetector)) {
      return false;
    }
    Element? onlyChild;
    var childCount = 0;
    current.visitChildren((child) {
      onlyChild = child;
      childCount++;
    });
    current = childCount == 1 ? onlyChild : null;
  }
  return false;
}

bool _offstage(Widget widget) => widget is Offstage && widget.offstage;

bool _row(Widget widget) =>
    widget is Flex &&
        widget.direction == Axis.horizontal &&
        widget.children.length > 1 ||
    widget is ListTile;

Json? _icon(Widget widget) {
  final data = widget is Icon ? widget.icon : null;
  final family = data?.fontFamily;
  if (data == null || family == null || family.isEmpty) return null;
  return {
    'fontFamily': family,
    'codePoint': data.codePoint,
    if (data.fontPackage != null) 'fontPackage': data.fontPackage,
  };
}

bool _sameIcon(Json? actual, Json expected) =>
    actual != null &&
    actual['fontFamily'] == expected['fontFamily'] &&
    actual['fontPackage'] == expected['fontPackage'] &&
    actual['codePoint'] == expected['codePoint'];

Rect _visibleBounds(Element element, Size viewport, int viewId) {
  final box = element.findRenderObject();
  if (box is! RenderBox || !box.attached || !box.hasSize || box.size.isEmpty) {
    return Rect.zero;
  }
  final rect = MatrixUtils.transformRect(
    box.getTransformTo(null),
    Offset.zero & box.size,
  );
  return rect.isFinite ? _visibleRect(box, rect, viewport, viewId) : Rect.zero;
}

// A layout row can wrap multiple record rows. Never let a marker in a
// nested record name all of the surrounding row's actions.
bool _containsMarker(Element root, Json rule, Size viewport, int viewId) {
  final text = rule['containingText'];
  final icon = rule['containingIcon'] as Json?;
  final role = rule['role'];
  var found = false;
  void visit(Element element) {
    if (found || !element.mounted) return;
    final widget = element.widget;
    if (_offstage(widget) ||
        role == 'row' && _row(widget) ||
        role == 'card' && widget is Card)
      return;
    if (icon != null ? _sameIcon(_icon(widget), icon) : _text(widget) == text) {
      if (!_visibleBounds(element, viewport, viewId).isEmpty) {
        found = true;
        return;
      }
    }
    element.visitChildren(visit);
  }

  root.visitChildren(visit);
  return found;
}

Element? _descendant(Element root, bool Function(Widget) matches) {
  Element? found;
  void visit(Element element) {
    if (found != null || _offstage(element.widget)) return;
    if (matches(element.widget)) {
      found = element;
      return;
    }
    element.visitChildren(visit);
  }

  root.visitChildren(visit);
  return found;
}

String? _contentLabel(Element root, String role) {
  String? label;
  void read(Element element, bool insideTap) {
    final widget = element.widget;
    if (label != null || _offstage(widget)) return;
    final tap = widget is GestureDetector && _taps(widget);
    // A button must not take its name from an independently clickable child.
    if (role == 'button' && insideTap && tap) return;
    if ((widget is ButtonStyleButton && role != 'card') ||
        widget is FloatingActionButton ||
        widget is IconButton ||
        widget is TextField ||
        widget is FlutterPlaywrightBridgeHitbox) {
      return;
    }
    final value =
        _tooltip(widget) ??
        _semanticLabel(widget) ??
        (role == 'textbox' ? null : _text(widget));
    if (value != null && value.isNotEmpty) {
      label = value;
      return;
    }
    element.visitChildren((child) => read(child, insideTap || tap));
  }

  root.visitChildren((child) => read(child, root.widget is GestureDetector));
  return label;
}

Element? _editable(Element root) {
  Element? field;
  var multiple = false;
  void visit(Element element) {
    if (multiple || !element.mounted) return;
    final widget = element.widget;
    if (widget is EditableText) {
      multiple = field != null;
      field = element;
      return;
    }
    element.visitChildren(visit);
  }

  visit(root);
  return multiple ? null : field;
}

bool? _focused(Element root) {
  final editable = _editable(root)?.widget as EditableText?;
  if (editable == null) return null;
  return editable.focusNode.hasFocus && !editable.readOnly;
}

// A rebuilt EditableText can still have the same editing owner. Neither the
// element handle nor the visible label alone is evidence of that continuity.
String? _editingSession(EditableText field) {
  if (field.readOnly || field.obscureText || !field.focusNode.hasPrimaryFocus) {
    return null;
  }
  final controller = _handles[field.controller] ??= (++_next).toString();
  final focus = _handles[field.focusNode] ??= (++_next).toString();
  return '$controller/$focus';
}

/// Reopen only the existing owner's input connection. Never request focus
/// for a different field or write into the controller.
bool resumeEditor(Element root, String session) {
  final element = _editable(root);
  if (element is! StatefulElement ||
      _editingSession(element.widget as EditableText) != session) {
    return false;
  }
  final state = element.state;
  if (state is! EditableTextState || !state.mounted) return false;
  state.requestKeyboard();
  return true;
}

/// Compare in the page. Neither the controller nor browser text goes on the wire.
Json? editorState(Element root, String? activeValue) {
  final element = _editable(root);
  if (element == null || activeValue == null) return null;
  final field = element.widget as EditableText;
  if (!field.focusNode.hasFocus || field.readOnly) return null;
  final controller = field.controller;
  final value = controller.value;
  final selection = value.selection;
  final editorId = _handles[element] ??= (++_next).toString();
  final controllerId = _handles[controller] ??= (++_next).toString();
  final session = value.text == activeValue ? _editingSession(field) : null;
  return {
    'handle': '$editorId/$controllerId',
    if (session != null) 'session': session,
    'selectedAll':
        value.text.isEmpty ||
        selection.isValid &&
            selection.start == 0 &&
            selection.end == value.text.length,
    'matches': field.obscureText ? null : value.text == activeValue,
  };
}

Rect _visibleRect(RenderBox box, Rect rect, Size size, int viewId) {
  var visible = rect.intersect(Offset.zero & size);
  RenderObject child = box;
  while (child.parent != null) {
    final parent = child.parent!;
    if (!parent.paintsChild(child)) return Rect.zero;
    if (parent is RenderIndexedStack) {
      final index = parent.index;
      if (index == null) return Rect.zero;
      var active = parent.firstChild;
      for (var i = 0; i < index && active != null; i++) {
        active = parent.childAfter(active);
      }
      if (child != active) return Rect.zero;
    }
    final clip = parent.describeApproximatePaintClip(child);
    if (clip != null) {
      visible = visible.intersect(
        MatrixUtils.transformRect(parent.getTransformTo(null), clip),
      );
    }
    if (visible.isEmpty) return Rect.zero;
    child = parent;
  }
  if (child is RenderView && child.flutterView.viewId != viewId) {
    return Rect.zero;
  }
  if (box is RenderOpacity && box.opacity == 0 ||
      box is RenderAnimatedOpacity && box.opacity.value == 0) {
    return Rect.zero;
  }
  return visible;
}

bool _inside(RenderObject node, RenderObject ancestor) {
  for (
    RenderObject? current = node;
    current != null;
    current = current.parent
  ) {
    if (identical(current, ancestor)) return true;
  }
  return false;
}

/// Nearest first. An inner horizontal shelf can itself be off screen.
Iterable<ScrollableState> scrollParents(Element target) sync* {
  for (;;) {
    final scroll = target.findAncestorStateOfType<ScrollableState>();
    if (scroll == null) return;
    yield scroll;
    target = scroll.context as Element;
  }
}

bool canScroll(ScrollPosition position) =>
    position.hasContentDimensions &&
    position.hasViewportDimension &&
    position.maxScrollExtent > position.minScrollExtent &&
    position.physics.shouldAcceptUserOffset(position);

/// Measure a wheel gesture. Normal mode never writes to a ScrollPosition.
Json wheelStep(Element target, Size size, int viewId) {
  final leaf = target.findRenderObject();
  if (leaf == null) throw const ProtocolError('notFound', 'No scroll target');
  for (final scroll in scrollParents(target)) {
    final box = target.findRenderObject();
    target = scroll.context as Element;
    final bounds = _visibleBounds(target, size, viewId);
    if (box == null || bounds.isEmpty) continue;
    final viewport = RenderAbstractViewport.maybeOf(box);
    final position = scroll.position;
    if (viewport == null || !canScroll(position)) continue;
    // An outer viewport must reveal the item, not the middle of the inner list.
    final rect = box == leaf
        ? null
        : MatrixUtils.transformRect(leaf.getTransformTo(box), leaf.paintBounds);
    final axis = position.axis;
    final owner = target.findRenderObject()!;
    final point = _samplePoint(bounds, (point) {
      final hit = HitTestResult();
      WidgetsBinding.instance.hitTestInView(hit, point, viewId);
      return hit.path
          .map((e) => e.target)
          .whereType<RenderObject>()
          .any((node) => _inside(node, owner));
    }, axis: axis);
    if (point == null) continue;
    // Align the item with an exposed part of the viewport, including when
    // a fixed overlay masks the center of the list.
    final alignment = axis == Axis.vertical
        ? (point.dy - bounds.top) / bounds.height
        : (point.dx - bounds.left) / bounds.width;
    final reversed = axisDirectionIsReversed(position.axisDirection);
    final offset = viewport
        .getOffsetToReveal(
          box,
          reversed ? 1 - alignment : alignment,
          rect: rect,
          axis: axis,
        )
        .offset
        .clamp(position.minScrollExtent, position.maxScrollExtent);
    final limit = position.viewportDimension * 0.85;
    final amount = (offset - position.pixels).clamp(-limit, limit);
    final delta = reversed ? -amount : amount;
    if (!delta.isFinite || delta.abs() < 0.5) continue;
    return {
      'point': {'x': point.dx, 'y': point.dy},
      'delta': {
        'x': axis == Axis.horizontal ? delta : 0,
        'y': axis == Axis.vertical ? delta : 0,
      },
    };
  }
  throw const ProtocolError('notFound', 'No scrollable path to target');
}

bool _insidePaintClips(RenderBox box, Offset point) {
  RenderObject child = box;
  while (child.parent != null) {
    final parent = child.parent!;
    final clip = parent.describeApproximatePaintClip(child);
    if (clip != null && parent is RenderBox) {
      final local = parent.globalToLocal(point);
      if (!clip.contains(local)) return false;
      // The default rounded clip is applied during paint but does not gate
      // Flutter's own hit test.
      if (parent is RenderClipRRect &&
          parent.clipper == null &&
          !parent.borderRadius
              .resolve(parent.textDirection)
              .toRRect(Offset.zero & parent.size)
              .contains(local)) {
        return false;
      }
    }
    child = parent;
  }
  return true;
}

Offset? _hitPoint(
  RenderBox box,
  Rect local,
  Rect visible,
  RenderObject? gesture,
  List<HitTestTarget> Function(Offset) hitAt,
) {
  // RawGestureDetector puts its pointer listener directly under an optional
  // semantics handler. A deeper listener can win the tap before this one.
  final owner = gesture is RenderSemanticsGestureHandler
      ? gesture.child
      : gesture;
  bool reaches(Offset point) {
    if (!local.contains(box.globalToLocal(point))) return false;
    final hits = hitAt(point);
    if (!hits.contains(box) || gesture != null && !hits.contains(gesture)) {
      return false;
    }
    for (final target in hits.whereType<RenderPointerListener>()) {
      if (target.onPointerDown == null && target.onPointerUp == null) continue;
      if (owner is RenderPointerListener &&
          target != owner &&
          _inside(target, owner))
        return false;
      // A translucent sibling can also be in the hit path.
      if (!_inside(target, box) && !_inside(box, target)) return false;
    }
    return _insidePaintClips(box, point);
  }

  return _samplePoint(visible, reaches);
}

Offset? _samplePoint(
  Rect visible,
  bool Function(Offset) reaches, {
  Axis? axis,
}) {
  final center = visible.center;
  if (reaches(center)) return center;
  if (axis != null) {
    for (final fraction in const [-0.25, 0.25]) {
      final point = axis == Axis.vertical
          ? center.translate(0, fraction * visible.height)
          : center.translate(fraction * visible.width, 0);
      if (reaches(point)) return point;
    }
  }
  // ponytail: fixed samples miss very thin exposed strips. Add finer sampling
  // if needed, while keeping the worst-case cost per match bounded.
  for (final y in [0.5, 0.05, 0.95, 0.25, 0.75]) {
    for (final x in [0.5, 0.05, 0.95, 0.25, 0.75]) {
      if (x == 0.5 && y == 0.5) continue;
      final point = Offset(
        visible.left + visible.width * x,
        visible.top + visible.height * y,
      );
      if (reaches(point)) return point;
    }
  }
  return null;
}

// Reuse immutable marker extraction while Flutter retains the same widget.
// Membership lives for one frame only. Lazy lists can mount during layout
// without a BuildOwner notification. Never retain bounds, focus or hit points.
class LocatorIndex {
  final _markers = Expando<List<(String, String)>>();
  Map<(String, String), List<Element>>? _members;

  void invalidate() => _members = null;

  Map<(String, String), List<Element>> _scan(Element root) {
    final members = <(String, String), List<Element>>{};
    void visit(Element element) {
      final widget = element.widget;
      if (_offstage(widget)) return;
      final key = widget.key;
      if (key is ValueKey) {
        (members[('key', key.value.toString())] ??= []).add(element);
      }
      if (widget is Text || widget is TextField) {
        final markers = _markers[widget] ??= [
          if (_text(widget) case final String text) ('text', text),
          if (widget is TextField && widget.decoration?.hintText != null)
            ('hint', widget.decoration!.hintText!),
        ];
        for (final marker in markers) {
          (members[marker] ??= []).add(element);
        }
      }
      element.visitChildren(visit);
    }

    visit(root);
    return members;
  }

  // Visit the live ancestry to preserve scope, gesture ownership, disabled
  // ancestors and tree order. A missing candidate is a valid empty result.
  Set<Element>? paths(Element root, Json last) {
    if (last.length != 1) return null;
    final field = last.keys.single;
    if (field != 'text' && field != 'key' && field != 'hint') return null;
    final index = _members ??= _scan(root);
    final paths = <Element>{};
    for (final element
        in index[(field, last[field] as String)] ?? const <Element>[]) {
      if (!element.mounted) continue;
      paths.add(element);
      element.visitAncestorElements(paths.add);
    }
    return paths;
  }
}

/// Returns a visible snapshot, or the exact matches for a scoped locator.
List<Json> findElements(
  List? path,
  Size size,
  int viewId, [
  List<Element>? matches,
  LocatorIndex? index,
]) {
  final result = <Json>[];
  if (path?.isEmpty ?? false) return result;
  final binding = WidgetsBinding.instance;
  final root = binding.rootElement;
  if (root == null) return result;
  final paths = path == null ? null : index?.paths(root, path.last as Json);
  final hitCache = <Offset, List<HitTestTarget>>{};
  List<HitTestTarget> hitAt(Offset point) => hitCache.putIfAbsent(point, () {
    final hit = HitTestResult();
    binding.hitTestInView(hit, point, viewId);
    return hit.path.map((entry) => entry.target).toList();
  });
  final gestureCache = <Element, RenderObject?>{};
  RenderObject? gestureFor(Element element) =>
      gestureCache.putIfAbsent(element, () {
        final detector = element.widget is GestureDetector
            ? element
            : _descendant(element, (w) => w is GestureDetector && _taps(w));
        return detector?.findRenderObject();
      });
  final rules = path?.cast<Json>();
  final rows = rules?.any((r) => r['role'] == 'row') ?? false;
  final icons =
      rules?.any((r) => r['role'] == 'icon' || r.containsKey('icon')) ?? false;
  final part = rules == null || rules.isEmpty
      ? null
      : rules.last['role'] as String?;
  final dates =
      rules?.any((r) => r['role'] == 'calendar' || r['role'] == 'dateDialog') ??
      false;
  final menus = rules?.any((r) => r['role'] == 'combobox') ?? false;

  void visit(
    Element element,
    Set<int> depths,
    String? parent,
    String? controlRole,
    Element? button,
    String? tooltip,
    bool disabled,
  ) {
    if (paths != null && !paths.contains(element)) return;
    final widget = element.widget;
    if (_offstage(widget)) return;
    final grouped = _groupedButton(element);
    final datePart = dates ? _calendarPart(element, part) : null;
    final role =
        datePart?.$1 ??
        (rows && _row(widget)
            ? 'row'
            : icons && widget is Icon
            ? 'icon'
            : menus && widget is DropdownButton
            ? 'combobox'
            : grouped
            ? null
            : _role(
                widget,
                controlRole,
                implementationButton:
                    button?.widget is IconButton ||
                    button?.widget is FloatingActionButton,
                fallbackParent:
                    button?.widget is InkResponse ||
                    button?.widget is GestureDetector,
                nestedGesture: button?.widget is GestureDetector,
              ));
    final text = _text(widget);
    final key = widget.key;
    final keyName = key is ValueKey ? key.value.toString() : null;
    tooltip = _tooltip(widget) ?? tooltip;
    disabled = disabled || _disabled(element) || role == 'disabledDay';
    if (role == 'button' || widget is GestureDetector && _taps(widget)) {
      button = element;
    }
    if (role == 'textbox') button = null;
    if (role == 'textbox' || role == 'button') controlRole = role;
    final label =
        datePart?.$2 ??
        (role == 'calendar' || role == 'dateDialog'
            ? null
            : _label(widget) ??
                  (role != null || controlRole == null
                      ? _semanticLabel(widget)
                      : null) ??
                  (role == 'button' || role == 'textbox' ? tooltip : null) ??
                  (role == null ||
                          role == 'scrollable' ||
                          role == 'row' ||
                          role == 'icon'
                      ? null
                      : _contentLabel(element, role)) ??
                  (widget is Tooltip &&
                          controlRole == null &&
                          _descendant(element, (w) => _role(w, null) != null) ==
                              null
                      ? tooltip
                      : null));
    final glyph = role == 'icon' ? _icon(widget) : null;
    final fields = <String, dynamic>{
      if (keyName != null && keyName.isNotEmpty) 'key': keyName,
      if (text != null && text.isNotEmpty) 'text': text,
      if (role != null) 'role': role,
      if (glyph != null) 'icon': glyph,
      if (label != null && label.isNotEmpty) 'label': label,
    };

    var matched = rules == null;
    Set<int>? nextDepths;
    if (rules != null && fields.isNotEmpty) {
      for (final depth in depths) {
        final rule = rules[depth];
        if (rule.containsKey('hint')) {
          if (widget is! TextField ||
              widget.decoration?.hintText != rule['hint'])
            continue;
        } else if (rule.containsKey('tooltip')) {
          if (role != 'button' && role != 'combobox' && role != 'textbox')
            continue;
          final own = widget is IconButton
              ? widget.tooltip
              : widget is FloatingActionButton
              ? widget.tooltip
              : null;
          if ((own ?? tooltip) != rule['tooltip']) continue;
        } else if (rule.containsKey('icon')) {
          if (!_sameIcon(fields['icon'] as Json?, rule['icon'] as Json))
            continue;
        } else {
          if (!rule.entries.every(
            (p) =>
                p.key == 'containingText' ||
                p.key == 'containingIcon' ||
                fields[p.key] == p.value,
          ))
            continue;
          if ((rule.containsKey('containingText') ||
                  rule.containsKey('containingIcon')) &&
              !_containsMarker(element, rule, size, viewId))
            continue;
        }
        if (depth + 1 == rules.length) {
          matched = true;
        } else {
          (nextDepths ??= {...depths}).add(depth + 1);
        }
      }
    }

    if (matched && fields.isNotEmpty) {
      final box = element.findRenderObject();
      if (box is RenderBox &&
          box.attached &&
          box.hasSize &&
          !box.size.isEmpty) {
        final local = Offset.zero & box.size;
        final region = widget is FlutterPlaywrightBridgeHitbox
            ? local.intersect(widget.bounds)
            : local;
        final rect = MatrixUtils.transformRect(
          box.getTransformTo(null),
          region,
        );
        if (region.isFinite && !region.isEmpty && rect.isFinite) {
          final clipped = _visibleRect(box, rect, size, viewId);
          final visible = clipped.isFinite && !clipped.isEmpty;
          if (visible || rules != null) {
            Offset? hit;
            if (visible &&
                role != 'row' &&
                !grouped &&
                !disabled &&
                !(key is ValueKey && _disabledWrapper(element))) {
              // A Radio owns the tap recognizer inside its widget subtree.
              // An enclosing row's recognizer cannot validate a radio hit.
              final gestureOwner = widget is Radio ? element : button;
              final gesture = gestureOwner == null
                  ? null
                  : gestureFor(gestureOwner);
              if (widget is! Radio || gesture != null) {
                hit = _hitPoint(box, region, clipped, gesture, hitAt);
              }
            }
            final wantsFocus =
                rules != null &&
                (rules.last.containsKey('key') ||
                    rules.last.containsKey('hint') ||
                    rules.last['role'] == 'textbox');
            final focused = wantsFocus ? _focused(element) : null;
            final handle = _handles[element] ??= (++_next).toString();
            result.add({
              ...fields,
              'handle': handle,
              'parent': parent,
              'bounds': {
                'x': rect.left,
                'y': rect.top,
                'width': rect.width,
                'height': rect.height,
              },
              'visible': visible,
              'hitPoint': hit == null ? null : {'x': hit.dx, 'y': hit.dy},
              if (focused != null) 'focused': focused,
            });
            matches?.add(element);
            parent = handle;
          }
        }
      }
    }

    void descend(Element child) => visit(
      child,
      nextDepths ?? depths,
      parent,
      controlRole,
      button,
      tooltip,
      disabled,
    );
    if (widget is Overlay) {
      // An opaque route can retain the previous route with its last bounds.
      // Only filter the overlay's entries. Scroll queries need offscreen children.
      element.visitChildren(
        (layer) => layer.debugVisitOnstageChildren(descend),
      );
    } else {
      element.visitChildren(descend);
    }
  }

  visit(root, const {0}, null, null, null, null, false);
  return result;
}
