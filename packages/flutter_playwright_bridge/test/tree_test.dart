// The SDK must recognize Material widgets without a dependency on material_ui.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart' show RenderIgnorePointer;
import 'package:flutter_playwright_bridge/protocol.dart';
import 'package:flutter_playwright_bridge/src/hitbox.dart';
import 'package:flutter_playwright_bridge/src/tree.dart';
import 'package:flutter_test/flutter_test.dart';

List<Json> _find(
  WidgetTester tester,
  List<Json>? path, [
  List<Element>? matches,
]) => findElements(
  path,
  tester.view.physicalSize / tester.view.devicePixelRatio,
  tester.view.viewId,
  matches,
);

Json _key(WidgetTester tester, String key) => _find(tester, [
  {'key': key},
]).single;

Json _text(WidgetTester tester, String text) => _find(tester, [
  {'text': text},
]).single;

Offset _point(Json node) {
  final point = node['hitPoint'] as Json;
  return Offset(point['x'] as double, point['y'] as double);
}

Future<void> _pump(WidgetTester tester, Widget child) => tester.pumpWidget(
  MaterialApp(
    home: Scaffold(body: Center(child: child)),
  ),
);

void main() {
  testWidgets('scroll end restores the live pointer target without a rebuild', (
    tester,
  ) async {
    const key = ValueKey('scroll gate');
    await _pump(
      tester,
      IgnorePointer(
        key: key,
        ignoring: true,
        child: TextButton(onPressed: () {}, child: const Text('Choose day')),
      ),
    );
    final gate = tester.renderObject<RenderIgnorePointer>(find.byKey(key));
    expect(_text(tester, 'Choose day')['hitPoint'], isNull);
    gate.ignoring = false;
    expect(_text(tester, 'Choose day')['hitPoint'], isNotNull);
    gate.ignoring = true;
    expect(_text(tester, 'Choose day')['hitPoint'], isNull);
  });

  testWidgets('the hit point follows real taps during a dialog transition', (
    tester,
  ) async {
    var taps = 0;
    await _pump(
      tester,
      TextButton(onPressed: () => taps++, child: const Text('Export')),
    );
    final navigator = tester.state<NavigatorState>(find.byType(Navigator));
    showDialog<void>(
      context: tester.element(find.text('Export')),
      builder: (_) => const AlertDialog(title: Text('Choose')),
    );
    await tester.pumpAndSettle();
    expect(_text(tester, 'Export')['visible'], true);
    expect(_text(tester, 'Export')['hitPoint'], isNull);
    navigator.pop();
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));
    expect(find.text('Choose'), findsOneWidget);
    await tester.tapAt(_point(_text(tester, 'Export')));
    expect(taps, 1);
    await tester.pumpAndSettle();
    expect(_text(tester, 'Export')['hitPoint'], isNotNull);
    navigator.push<void>(
      MaterialPageRoute<void>(
        builder: (_) => const Scaffold(body: Text('Next page')),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Export', skipOffstage: false), findsOneWidget);
    expect(
      _find(tester, [
        {'text': 'Export'},
      ]),
      isEmpty,
    );
    navigator.pop();
    await tester.pumpAndSettle();
    expect(_text(tester, 'Export')['hitPoint'], isNotNull);
  });

  testWidgets(
    'a reversing barrier below a foreground control cannot block it',
    (tester) async {
      final animation = AnimationController(
        vsync: tester,
        duration: const Duration(seconds: 1),
        value: 1,
      );
      addTearDown(animation.dispose);
      var taps = 0;
      await _pump(
        tester,
        Stack(
          fit: StackFit.expand,
          children: [
            AnimatedModalBarrier(
              color: animation.drive(
                ColorTween(begin: Colors.transparent, end: Colors.black54),
              ),
            ),
            Center(
              child: TextButton(
                onPressed: () => taps++,
                child: const Text('Next'),
              ),
            ),
          ],
        ),
      );
      animation.reverse();
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));
      await tester.tapAt(_point(_text(tester, 'Next')));
      expect(taps, 1);
      await tester.pumpAndSettle();
    },
  );

  testWidgets(
    'indexed scopes recheck hits, duplicate matches and reused widget ancestry',
    (tester) async {
      final index = LocatorIndex();
      final scroll = ScrollController();
      addTearDown(scroll.dispose);
      const label = Text('Ledger');
      const id = ValueKey('record');
      const rule = [
        <String, dynamic>{'key': 'record'},
        <String, dynamic>{'text': 'Ledger'},
      ];
      List<Json> indexed() => findElements(
        rule,
        tester.view.physicalSize / tester.view.devicePixelRatio,
        tester.view.viewId,
        null,
        index,
      );
      Future<void> show(bool duplicate) async {
        await _pump(
          tester,
          SizedBox(
            height: 200,
            child: SingleChildScrollView(
              controller: scroll,
              child: Column(
                key: id,
                children: [
                  const SizedBox(height: 90),
                  label,
                  if (duplicate) label,
                  const SizedBox(height: 600),
                ],
              ),
            ),
          ),
        );
        index.invalidate();
      }

      await show(false);
      expect(indexed(), _find(tester, rule));
      final original = _point(indexed().single);
      scroll.jumpTo(40);
      await tester.pump();
      // Even without invalidating membership, geometry must be live.
      expect(_point(indexed().single).dy, original.dy - 40);
      await show(true);
      expect(indexed(), hasLength(2));
      expect(indexed(), _find(tester, rule));
      await show(false);
      expect(indexed(), hasLength(1));
    },
  );

  testWidgets('a single-child layout row preserves an icon marker', (
    tester,
  ) async {
    const icon = Icons.park_outlined;
    await _pump(
      tester,
      Row(
        children: [
          const Row(children: [Icon(icon)]),
          TextButton(onPressed: () {}, child: const Text('Select')),
        ],
      ),
    );
    final row = <String, dynamic>{
      'role': 'row',
      'containingIcon': <String, dynamic>{
        'fontFamily': icon.fontFamily,
        'codePoint': icon.codePoint,
      },
    };
    expect(_find(tester, [row]), hasLength(1));
    expect(
      _find(tester, [
        row,
        {'role': 'button'},
      ]),
      hasLength(1),
    );
  });

  testWidgets('empty keys cannot invalidate an otherwise usable result', (
    tester,
  ) async {
    await _pump(tester, const Text('Hello', key: ValueKey('')));
    expect(_text(tester, 'Hello').containsKey('key'), false);
    expect(_find(tester, null).any((node) => node['key'] == ''), false);
  });

  testWidgets('a nested gesture cannot steal the outer control tap', (
    tester,
  ) async {
    final taps = <String>[];
    for (final exclude in [false, true]) {
      Future<void> show(double width) => _pump(
        tester,
        GestureDetector(
          key: const ValueKey('outer'),
          excludeFromSemantics: exclude,
          behavior: HitTestBehavior.opaque,
          onTap: () => taps.add('outer'),
          child: SizedBox.square(
            dimension: 100,
            child: Center(
              child: GestureDetector(
                key: const ValueKey('inner'),
                excludeFromSemantics: !exclude,
                behavior: HitTestBehavior.opaque,
                onTap: () => taps.add('inner'),
                child: SizedBox.square(
                  dimension: width,
                  child: const Center(child: Text('Inside')),
                ),
              ),
            ),
          ),
        ),
      );
      await show(60);
      await tester.tapAt(_point(_key(tester, 'outer')));
      await tester.tapAt(_point(_key(tester, 'inner')));
      await tester.tapAt(_point(_text(tester, 'Inside')));
      expect(taps, ['outer', 'inner', 'inner']);
      final named = _find(tester, [
        {'role': 'button', 'label': 'Inside'},
      ]).single;
      expect(named['handle'], _key(tester, 'inner')['handle']);
      taps.clear();
      await show(100);
      expect(_key(tester, 'outer')['hitPoint'], isNull);
    }
  });

  testWidgets('a keyed radio uses its own gesture inside a tappable row', (
    tester,
  ) async {
    final taps = <String>[];
    Future<void> show({
      bool rowTap = true,
      bool enabled = true,
      bool covered = false,
    }) => _pump(
      tester,
      RadioGroup<String>(
        onChanged: (_) => taps.add('radio'),
        child: Stack(
          children: [
            GestureDetector(
              key: const ValueKey('row'),
              onTap: rowTap ? () => taps.add('row') : null,
              behavior: HitTestBehavior.opaque,
              child: SizedBox(
                width: 240,
                height: 72,
                child: Align(
                  alignment: Alignment.centerLeft,
                  child: Radio<String>(
                    key: const ValueKey('radio'),
                    value: 'blue',
                    enabled: enabled,
                  ),
                ),
              ),
            ),
            if (covered)
              Positioned.fill(
                child: GestureDetector(
                  behavior: HitTestBehavior.translucent,
                  onTap: () => taps.add('cover'),
                ),
              ),
          ],
        ),
      ),
    );

    await show();
    final nestedRadio = _key(tester, 'radio');
    expect(nestedRadio['hitPoint'], isNotNull);
    await tester.tapAt(_point(nestedRadio));
    await tester.tapAt(_point(_key(tester, 'row')));
    expect(taps, ['radio', 'row']);

    await show(rowTap: false);
    await tester.tapAt(_point(_key(tester, 'radio')));
    expect(taps, ['radio', 'row', 'radio']);

    await show(enabled: false);
    expect(_key(tester, 'radio')['hitPoint'], isNull);
    await show(covered: true);
    expect(_key(tester, 'radio')['hitPoint'], isNull);
  });

  testWidgets('a grouped annotation preserves independent pointer targets', (
    tester,
  ) async {
    final taps = <String>[];
    await _pump(
      tester,
      Semantics(
        button: true,
        label: 'Mode A',
        excludeSemantics: true,
        onTap: () => taps.add('group'),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            for (final option in ['A', 'B'])
              GestureDetector(
                onTap: () => taps.add(option),
                behavior: HitTestBehavior.opaque,
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Text(option),
                ),
              ),
          ],
        ),
      ),
    );
    for (final option in ['A', 'B']) {
      final target = _find(tester, [
        {'role': 'button', 'label': option},
      ]).single;
      await tester.tapAt(_point(target));
      expect(_text(tester, option)['hitPoint'], isNotNull);
    }
    expect(taps, ['A', 'B']);
    expect(
      _find(tester, [
        {'label': 'Mode A'},
      ]).single['hitPoint'],
      isNull,
    );
  });

  testWidgets(
    'typed dropdowns can be queried without widening their callbacks',
    (tester) async {
      const items = [DropdownMenuItem(value: 'A', child: Text('Alpha'))];
      await _pump(
        tester,
        Column(
          children: [
            Row(
              children: [
                const Text('Country'),
                DropdownButton<String>(
                  items: items,
                  value: 'A',
                  onChanged: (s) {},
                ),
              ],
            ),
            DropdownButton<String>(
              key: const ValueKey('disabled'),
              items: items,
              value: 'A',
              onChanged: null,
            ),
            DropdownButton<int>(
              key: const ValueKey('empty'),
              hint: const Text('None'),
              items: const [],
              onChanged: (i) {},
            ),
          ],
        ),
      );
      expect(
        _find(tester, [
          {'role': 'row', 'containingText': 'Country'},
          {'role': 'combobox'},
        ]).single['hitPoint'],
        isNotNull,
      );
      for (final key in ['disabled', 'empty']) {
        expect(_key(tester, key)['hitPoint'], isNull);
      }
      expect(_find(tester, null), isNotEmpty);
    },
  );

  testWidgets('card labels include button text, generic containers use keys', (
    tester,
  ) async {
    await _pump(
      tester,
      Column(
        children: [
          Card(
            child: TextButton(onPressed: () {}, child: const Text('Flight 16')),
          ),
          // A generic container annotation cannot identify a third-party Card.
          Semantics(
            key: const ValueKey('trip'),
            container: true,
            child: TextButton(onPressed: () {}, child: const Text('Flight 17')),
          ),
        ],
      ),
    );
    expect(
      _find(tester, [
        {'role': 'card'},
      ]).single['label'],
      'Flight 16',
    );
    for (final scope in [
      {'role': 'card', 'label': 'Flight 16'},
      {'key': 'trip'},
    ]) {
      final button = _find(tester, [
        scope,
        {'role': 'button'},
      ]).single;
      expect(button['label'], scope['label'] ?? 'Flight 17');
      expect(button['hitPoint'], isNotNull);
    }
  });

  testWidgets('labels FABs, icon buttons and fork-style tooltip annotations', (
    tester,
  ) async {
    final taps = <String>[];
    await _pump(
      tester,
      Column(
        children: [
          FloatingActionButton.small(
            tooltip: 'Create',
            onPressed: () => taps.add('Create'),
            child: const Icon(Icons.add),
          ),
          IconButton(
            tooltip: 'Refresh',
            onPressed: () => taps.add('Refresh'),
            icon: const Icon(Icons.refresh),
          ),
          // Public widget annotations used by the separately published fork.
          Semantics(
            tooltip: 'Create (fork)',
            child: Semantics(
              enabled: true,
              button: true,
              child: GestureDetector(
                onTap: () => taps.add('Create (fork)'),
                behavior: HitTestBehavior.opaque,
                child: const SizedBox.square(dimension: 48),
              ),
            ),
          ),
        ],
      ),
    );

    for (final label in ['Create', 'Refresh', 'Create (fork)']) {
      final node = _find(tester, [
        {'label': label},
      ]).single;
      expect(node['role'], 'button');
      expect(
        _find(tester, [
          {'role': 'button', 'label': label},
        ]).single['handle'],
        node['handle'],
      );
      await tester.tapAt(_point(node));
    }
    expect(taps, ['Create', 'Refresh', 'Create (fork)']);
  });

  testWidgets(
    'disabled controls and their text remain visible with no hit point',
    (tester) async {
      var enabledTaps = 0;
      await _pump(
        tester,
        Column(
          children: [
            const FilledButton(
              key: ValueKey('disabled'),
              onPressed: null,
              child: Text('Disabled'),
            ),
            const TextField(
              key: ValueKey('disabled-input'),
              enabled: false,
              decoration: InputDecoration(labelText: 'Unavailable'),
            ),
            Semantics(
              button: true,
              enabled: false,
              child: const Text('Disabled (fork)'),
            ),
            FilledButton(
              onPressed: () => enabledTaps++,
              child: const Text.rich(TextSpan(text: 'Enabled')),
            ),
          ],
        ),
      );

      expect(
        _find(tester, [
          {'role': 'button', 'label': 'Disabled'},
        ]).single['handle'],
        _key(tester, 'disabled')['handle'],
      );
      for (final node in [
        _key(tester, 'disabled'),
        _key(tester, 'disabled-input'),
        _text(tester, 'Disabled'),
        _text(tester, 'Disabled (fork)'),
      ]) {
        expect(node['visible'], true);
        expect(node['hitPoint'], isNull);
      }
      await tester.tapAt(_point(_text(tester, 'Enabled')));
      expect(enabledTaps, 1);
    },
  );

  testWidgets(
    'clips points to the painted area and excludes hidden nodes from snapshots',
    (tester) async {
      var taps = 0;
      Widget target(String key, double x) => Positioned(
        left: x,
        top: 0,
        child: GestureDetector(
          key: ValueKey(key),
          onTap: () => taps++,
          behavior: HitTestBehavior.opaque,
          child: const SizedBox(width: 100, height: 40),
        ),
      );
      await _pump(
        tester,
        Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            SizedBox(
              width: 100,
              height: 40,
              child: ClipRect(
                child: Stack(
                  clipBehavior: Clip.none,
                  children: [target('partial', 75), target('clipped', 105)],
                ),
              ),
            ),
            const Opacity(opacity: 0, child: Text('Transparent')),
            const FadeTransition(
              opacity: AlwaysStoppedAnimation(0),
              child: Text('Faded'),
            ),
            const IndexedStack(
              index: 0,
              children: [Text('Active'), Text('Inactive')],
            ),
          ],
        ),
      );

      final partial = _key(tester, 'partial');
      final point = _point(partial);
      final bounds = partial['bounds'] as Json;
      expect(bounds['width'], 100);
      expect(point.dx, greaterThan(bounds['x'] as double));
      expect(point.dx, lessThan((bounds['x'] as double) + 25));
      await tester.tapAt(point);
      expect(taps, 1);
      final snapshot = _find(tester, null);
      for (final node in [
        _key(tester, 'clipped'),
        _text(tester, 'Transparent'),
        _text(tester, 'Faded'),
        _text(tester, 'Inactive'),
      ]) {
        expect(node['visible'], false);
        expect(node['hitPoint'], isNull);
        expect(snapshot.any((n) => n['handle'] == node['handle']), false);
      }
    },
  );

  testWidgets('painted rounded corners cannot supply an action point', (
    tester,
  ) async {
    await _pump(
      tester,
      ClipRRect(
        borderRadius: BorderRadius.circular(50),
        child: SizedBox.square(
          dimension: 100,
          child: Stack(
            children: [
              GestureDetector(
                key: const ValueKey('corner'),
                behavior: HitTestBehavior.opaque,
                onTap: () {},
                child: const SizedBox.square(dimension: 10),
              ),
            ],
          ),
        ),
      ),
    );

    expect(_key(tester, 'corner')['hitPoint'], isNull);
  });

  testWidgets('samples around a blocker and never clicks a different control', (
    tester,
  ) async {
    var targetTaps = 0;
    var blockerTaps = 0;
    Future<void> show(double blockerWidth, {bool translucent = false}) => _pump(
      tester,
      SizedBox(
        width: 100,
        height: 50,
        child: Stack(
          alignment: Alignment.center,
          children: [
            SizedBox.expand(
              child: FilledButton(
                key: const ValueKey('target'),
                onPressed: () => targetTaps++,
                child: const Text('Target'),
              ),
            ),
            GestureDetector(
              behavior: translucent
                  ? HitTestBehavior.translucent
                  : HitTestBehavior.opaque,
              onTap: () => blockerTaps++,
              child: SizedBox(width: blockerWidth, height: 50),
            ),
          ],
        ),
      ),
    );

    await show(85);
    await tester.tapAt(_point(_key(tester, 'target')));
    expect(targetTaps, 1);
    expect(blockerTaps, 0);
    expect(_text(tester, 'Target')['hitPoint'], isNull);

    await show(100);
    expect(_key(tester, 'target')['hitPoint'], isNull);
    await show(100, translucent: true);
    expect(_key(tester, 'target')['hitPoint'], isNull);
  });

  testWidgets(
    'scopes preserve tree order, deduplicate nested scopes and keep mounted handles',
    (tester) async {
      Future<void> show(bool reversed) => _pump(
        tester,
        Column(
          key: const ValueKey('root'),
          children: [
            for (final id in reversed ? ['b', 'a'] : ['a', 'b'])
              Column(
                key: ValueKey(id),
                children: [
                  Column(
                    key: const ValueKey('scope'),
                    children: [
                      if (id == 'a')
                        SizedBox(
                          key: const ValueKey('scope'),
                          child: Text('Same', key: ValueKey(id)),
                        )
                      else
                        Text('Same', key: ValueKey(id)),
                    ],
                  ),
                ],
              ),
            const Text('Same', key: ValueKey('outside')),
          ],
        ),
      );

      const scoped = [
        {'key': 'root'},
        {'key': 'scope'},
        {'text': 'Same'},
      ];
      await show(false);
      final elements = <Element>[];
      final initial = _find(tester, scoped, elements);
      expect(initial.map((n) => n['key']), ['a', 'b']);
      expect(elements.map((e) => e.widget.key), [
        const ValueKey('a'),
        const ValueKey('b'),
      ]);
      expect(
        _find(tester, [
          {'text': 'Same'},
        ]).length,
        3,
      );
      expect(
        _find(tester, [
          {'key': 'scope'},
          {'key': 'scope'},
          {'text': 'Same'},
        ]).single['key'],
        'a',
      );
      await show(true);
      expect(
        _find(tester, scoped).map((n) => n['handle']),
        initial.reversed.map((n) => n['handle']),
      );
    },
  );

  testWidgets('text anchors scope identical buttons to the live invoice row', (
    tester,
  ) async {
    const target = 'INV-1024';
    const other = 'INV-1025';
    const edit = [
      {'role': 'row', 'containingText': target},
      {'role': 'button', 'label': 'Edit'},
    ];
    final edited = <String>[];
    Future<void> show(
      List<String> order, {
      bool duplicate = false,
      bool hidden = false,
    }) => _pump(
      tester,
      Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          for (final invoice in order)
            Card(
              child: Row(
                children: [
                  Offstage(
                    offstage: hidden && invoice == target,
                    child: Text(duplicate ? target : invoice),
                  ),
                  TextButton(
                    onPressed: () => edited.add(invoice),
                    child: const Text('Edit'),
                  ),
                ],
              ),
            ),
        ],
      ),
    );

    await show([target, other]);
    final first = _point(_find(tester, edit).single);
    await tester.tapAt(first);
    await show([other, target]);
    final moved = _point(_find(tester, edit).single);
    expect(moved.dx, greaterThan(first.dx));
    await tester.tapAt(moved);
    expect(edited, [target, target]);

    await show([target, other], duplicate: true);
    expect(_find(tester, edit), hasLength(2));
    await show([target, other], hidden: true);
    expect(_find(tester, edit), isEmpty);
  });

  testWidgets(
    'icon anchors follow card order and preserve same-badge matches',
    (tester) async {
      const park = Icons.park_outlined;
      const check = Icons.check;
      List<Json> iconAction(IconData badge, IconData action) => [
        {
          'role': 'row',
          'containingIcon': {
            'fontFamily': badge.fontFamily,
            'codePoint': badge.codePoint,
          },
        },
        {
          'role': 'button',
          'containingIcon': {
            'fontFamily': action.fontFamily,
            'codePoint': action.codePoint,
          },
        },
      ];
      final select = iconAction(park, check);
      final selected = <(IconData, IconData)>[];
      Future<void> show(
        List<IconData> order, {
        bool duplicate = false,
        bool hidden = false,
      }) => _pump(
        tester,
        Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            for (final badge in order)
              Card(
                child: Row(
                  children: [
                    Offstage(
                      offstage: hidden && badge == park,
                      child: Icon(duplicate ? park : badge),
                    ),
                    IconButton(
                      onPressed: () => selected.add((badge, check)),
                      icon: const Icon(check),
                    ),
                    IconButton(
                      onPressed: () => selected.add((badge, Icons.close)),
                      icon: const Icon(Icons.close),
                    ),
                  ],
                ),
              ),
          ],
        ),
      );

      await show([park, Icons.waves]);
      final first = _point(_find(tester, select).single);
      await tester.tapAt(first);
      await show([Icons.waves, park]);
      final moved = _point(_find(tester, select).single);
      expect(moved.dx, greaterThan(first.dx));
      await tester.tapAt(moved);
      final close = iconAction(Icons.waves, Icons.close);
      await tester.tapAt(_point(_find(tester, close).single));
      expect(selected, [
        (park, check),
        (park, check),
        (Icons.waves, Icons.close),
      ]);

      await show([park, Icons.waves], duplicate: true);
      final matches = _find(tester, select);
      expect(matches, hasLength(2));
      expect(_point(matches.first).dx, lessThan(_point(matches.last).dx));
      await show([park, Icons.waves], hidden: true);
      expect(_find(tester, select), isEmpty);
    },
  );

  testWidgets(
    'reports focus for one editable field only in key and textbox queries',
    (tester) async {
      final focus = FocusNode();
      final readonly = FocusNode();
      addTearDown(focus.dispose);
      addTearDown(readonly.dispose);
      await _pump(
        tester,
        Column(
          key: const ValueKey('form'),
          children: [
            SizedBox(
              key: const ValueKey('wrapper'),
              child: TextField(
                key: const ValueKey('input'),
                focusNode: focus,
                decoration: const InputDecoration(labelText: 'Title'),
              ),
            ),
            TextField(
              key: const ValueKey('readonly'),
              focusNode: readonly,
              readOnly: true,
            ),
          ],
        ),
      );

      expect(_key(tester, 'input')['focused'], false);
      await tester.tapAt(_point(_key(tester, 'input')));
      await tester.pump();
      expect(_key(tester, 'wrapper')['focused'], true);
      expect(
        _find(tester, [
          {'role': 'textbox', 'label': 'Title'},
        ]).single['focused'],
        true,
      );
      expect(_key(tester, 'form').containsKey('focused'), false);
      expect(_find(tester, null).any((n) => n.containsKey('focused')), false);
      expect(
        _find(tester, [
          {'label': 'Title'},
        ]).single.containsKey('focused'),
        false,
      );
      readonly.requestFocus();
      await tester.pump();
      expect(readonly.hasFocus, true);
      expect(_key(tester, 'readonly')['focused'], false);
    },
  );

  testWidgets(
    'editor checks bind to a single focused controller and hide text',
    (tester) async {
      const key = ValueKey('field');
      final first = TextEditingController(text: 'Dune');
      final second = TextEditingController(text: 'Dune');
      addTearDown(first.dispose);
      addTearDown(second.dispose);
      Future<void> show(
        TextEditingController controller, {
        bool obscure = false,
      }) => _pump(
        tester,
        TextField(key: key, controller: controller, obscureText: obscure),
      );
      Json? state(String? value) =>
          editorState(tester.element(find.byKey(key)), value);
      await show(first);
      expect(state('Dune'), isNull);
      await tester.tap(find.byKey(key));
      await tester.pump();
      final initial = state('Dune')!;
      expect(
        initial.keys,
        unorderedEquals(['handle', 'session', 'selectedAll', 'matches']),
      );
      expect(initial['matches'], true);
      expect(initial['selectedAll'], false);
      expect(state('Mist')!['matches'], false);
      expect(state('Mist')!.containsKey('session'), isFalse);
      expect(state(null), isNull);
      first.selection = const TextSelection(baseOffset: 4, extentOffset: 0);
      expect(state('Dune')!['selectedAll'], true);
      await show(second);
      expect(state('Dune')!['handle'], isNot(initial['handle']));
      expect(state('Dune')!['session'], isNot(initial['session']));
      expect(
        resumeEditor(tester.element(find.byKey(key)), initial['session']),
        isFalse,
      );
      await show(second, obscure: true);
      expect(state('Dune')!.containsKey('session'), isFalse);
      expect(state('Dune')!['matches'], isNull);
      expect(state('Mist')!['matches'], isNull);
    },
  );

  testWidgets(
    'named painter rectangles preserve child taps and verify the canvas hit',
    (tester) async {
      var canvasTaps = 0;
      var childTaps = 0;
      Widget canvas(bool blocked) => SizedBox.square(
        dimension: 100,
        child: Stack(
          children: [
            GestureDetector(
              onTap: () => canvasTaps++,
              child: FlutterPlaywrightBridgeHitbox(
                name: 'Painted square',
                bounds: const Rect.fromLTWH(10, 10, 40, 40),
                child: CustomPaint(
                  painter: _SquarePainter(),
                  child: Align(
                    alignment: Alignment.bottomRight,
                    child: GestureDetector(
                      key: const ValueKey('child'),
                      behavior: HitTestBehavior.opaque,
                      onTap: () => childTaps++,
                      child: const SizedBox.square(dimension: 30),
                    ),
                  ),
                ),
              ),
            ),
            if (blocked)
              const Positioned(
                left: 10,
                top: 10,
                child: AbsorbPointer(child: SizedBox.square(dimension: 40)),
              ),
          ],
        ),
      );

      const path = [
        {'label': 'Painted square'},
      ];
      await _pump(tester, canvas(false));
      final region = _find(tester, path).single;
      expect(region['bounds']['width'], 40);
      expect(region['bounds']['height'], 40);
      await tester.tapAt(_point(region));
      await tester.tap(find.byKey(const ValueKey('child')));
      expect(canvasTaps, 1);
      expect(childTaps, 1);
      await _pump(tester, canvas(true));
      expect(_find(tester, path).single['hitPoint'], isNull);
    },
  );
}

class _SquarePainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) =>
      canvas.drawRect(const Rect.fromLTWH(10, 10, 40, 40), Paint());

  @override
  bool hitTest(Offset position) =>
      const Rect.fromLTWH(10, 10, 40, 40).contains(position);

  @override
  bool shouldRepaint(_SquarePainter oldDelegate) => false;
}
