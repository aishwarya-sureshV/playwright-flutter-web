// Release-mode integration fixture. The regular booking app stays free of QA imports.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_playwright_bridge/flutter_playwright_bridge.dart';

void main() => runWithFlutterPlaywrightBridge(() {
  installFlutterPlaywrightBridge(); // The installer must be idempotent.
  runApp(
    MaterialApp(
      navigatorObservers: [FlutterPlaywrightBridgeNavigatorObserver()],
      theme: ThemeData(useMaterial3: Uri.base.queryParameters['theme'] != 'm2'),
      home: Uri.base.queryParameters.containsKey('dates')
          ? const DateChecks()
          : const Checks(),
    ),
  );
});

class Checks extends StatefulWidget {
  const Checks({super.key});
  @override
  State<Checks> createState() => _ChecksState();
}

class _ChecksState extends State<Checks> {
  String selected = 'No selection';
  bool moving = false;
  int saves = 0;
  void select(String value) => setState(() => selected = value);

  final other = TextEditingController();
  final otherFocus = FocusNode();

  @override
  void dispose() {
    other.dispose();
    otherFocus.dispose();
    super.dispose();
  }

  // A layout change replaces the editor after the first character, while
  // the form keeps the same controller and focus owner.
  Widget _otherField() {
    final field = TextField(
      controller: other,
      focusNode: otherFocus,
      decoration: const InputDecoration(hintText: 'Other'),
      onChanged: (s) => select('Other = $s'),
    );
    return other.text.isEmpty
        ? field
        : Padding(padding: const EdgeInsets.only(left: 4), child: field);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: const Text('Staging checks'),
      actions: [
        TextButton(
          onPressed: () async {
            final book = await Navigator.push<String>(
              context,
              MaterialPageRoute<String>(builder: _shelves),
            );
            if (mounted && book != null) select('Selected $book');
          },
          child: const Text('Shelves'),
        ),
        TextButton(
          onPressed: () => Navigator.push<void>(
            context,
            MaterialPageRoute<void>(builder: (_) => const _InvoiceRegister()),
          ),
          child: const Text('Invoices'),
        ),
      ],
    ),
    floatingActionButton: FloatingActionButton.small(
      tooltip: 'Create',
      onPressed: () => select('Created'),
      child: const Icon(Icons.add),
    ),
    body: Column(
      children: [
        Text(selected),
        Text('Saved $saves'),
        Row(
          children: [
            for (final name in ['Red', 'Blue'])
              Expanded(
                child: Card(
                  key: ValueKey('row-$name'),
                  child: Column(
                    children: [
                      Text(name),
                      FilledButton(
                        onPressed: () => select('Picked $name'),
                        child: const Text('Choose'),
                      ),
                    ],
                  ),
                ),
              ),
            const TextButton(onPressed: null, child: Text('Disabled')),
          ],
        ),
        Row(
          children: [
            Expanded(
              child: TextField(
                key: const ValueKey('note'),
                decoration: const InputDecoration(hintText: 'Note'),
                onChanged: (s) => select('Note = $s'),
              ),
            ),
            Expanded(child: _otherField()),
            const Expanded(
              child: TextField(
                key: ValueKey('masked'),
                obscureText: true,
                decoration: InputDecoration(labelText: 'Masked'),
              ),
            ),
          ],
        ),
        Wrap(
          spacing: 6,
          children: [
            FilledButton(
              key: const ValueKey('commit'),
              onPressed: () => setState(() => saves++),
              child: const Text('Save'),
            ),
            TextButton(
              onPressed: () => showDialog<void>(
                context: context,
                routeSettings: const RouteSettings(name: '/confirm'),
                builder: (ctx) => AlertDialog(
                  title: const Text('Confirm action'),
                  actions: [
                    TextButton(
                      onPressed: () => Navigator.pop(ctx),
                      child: const Text('Dismiss'),
                    ),
                  ],
                ),
              ),
              child: const Text('Dialog'),
            ),
            TextButton(
              onPressed: () => setState(() => moving = !moving),
              child: const Text('Animate'),
            ),
            if (moving) const CircularProgressIndicator(),
            TextButton(
              onPressed: () => FlutterError.reportError(
                FlutterErrorDetails(
                  exception: FlutterError('QA framework signal'),
                ),
              ),
              child: const Text('Framework error'),
            ),
            TextButton(
              onPressed: () => Future<void>.microtask(
                () => throw StateError('QA async signal'),
              ),
              child: const Text('Async error'),
            ),
          ],
        ),
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceEvenly,
          children: [
            GestureDetector(
              onTapUp: (e) =>
                  select(e.localPosition.dx < 40 ? 'Left bar' : 'Right bar'),
              child: FlutterPlaywrightBridgeHitbox(
                name: 'Price peak',
                bounds: const Rect.fromLTWH(0, 0, 40, 50),
                child: CustomPaint(size: const Size(180, 50), painter: Bars()),
              ),
            ),
            Draggable<String>(
              data: 'Ticket',
              feedback: const Text('Ticket'),
              child: const Text('Drag ticket'),
            ),
            DragTarget<String>(
              onAcceptWithDetails: (value) => select('Ticket moved'),
              builder: (context, candidates, rejected) => const ColoredBox(
                color: Colors.amber,
                child: Padding(
                  padding: EdgeInsets.all(12),
                  child: Text('Drop here'),
                ),
              ),
            ),
          ],
        ),
        Expanded(
          child: SingleChildScrollView(
            child: Column(
              children: [
                for (int i = 1; i <= 35; i++)
                  TextButton(
                    onPressed: () => select('Opened $i'),
                    child: Text('Trip $i'),
                  ),
              ],
            ),
          ),
        ),
      ],
    ),
  );
}

// A horizontal shelf below the fold, with a fixed footer and a center badge.
Widget _shelves(BuildContext context) {
  Widget item(String name) => SizedBox(
    height: 48,
    child: TextButton(
      onPressed: () => Navigator.pop(context, name),
      child: Text(name),
    ),
  );
  return Scaffold(
    body: Center(
      child: SizedBox(
        width: 360,
        height: 240,
        child: Stack(
          alignment: Alignment.center,
          children: [
            SingleChildScrollView(
              child: ListView(
                primary: false,
                shrinkWrap: true,
                padding: EdgeInsets.zero,
                physics: const NeverScrollableScrollPhysics(),
                children: [
                  item('First shelf'),
                  const SizedBox(height: 164),
                  item('Behind footer'),
                  const SizedBox(height: 184),
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: Row(
                      children: [
                        item('Near book'),
                        const SizedBox(width: 640),
                        item('Far book'),
                      ],
                    ),
                  ),
                  const SizedBox(height: 320),
                  item('Last shelf'),
                  const SizedBox(height: 120),
                ],
              ),
            ),
            Container(width: 80, height: 36, color: Colors.indigo),
            Positioned(
              left: 0,
              right: 0,
              bottom: 0,
              height: 40,
              child: Container(color: Colors.indigo),
            ),
          ],
        ),
      ),
    ),
  );
}

class Bars extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawRect(
      const Rect.fromLTWH(0, 0, 40, 50),
      Paint()..color = Colors.indigo,
    );
    canvas.drawRect(
      const Rect.fromLTWH(100, 30, 40, 20),
      Paint()..color = Colors.green,
    );
  }

  @override
  bool shouldRepaint(Bars oldDelegate) => false;
}

class _InvoiceRegister extends StatefulWidget {
  const _InvoiceRegister();

  @override
  State<_InvoiceRegister> createState() => _InvoiceRegisterState();
}

class _InvoiceRegisterState extends State<_InvoiceRegister> {
  static const _invoices = [
    ('Northshore Transit', 'INV-1024'),
    ('Cedar Printworks', 'INV-1087'),
  ];
  final _edits = <String, int>{};
  String _receipt = 'No invoice edits';
  bool _newestFirst = false;
  bool _importedCopy = false;

  Widget _row(String customer, String number) {
    final numberText = Text(number);
    final row = Row(
      children: [
        Expanded(flex: 2, child: Text(customer)),
        Expanded(
          child: _newestFirst
              ? Padding(
                  padding: const EdgeInsets.all(4),
                  child: Container(child: numberText),
                )
              : numberText,
        ),
        TextButton(
          onPressed: () => setState(() {
            final count = _edits.update(
              number,
              (n) => n + 1,
              ifAbsent: () => 1,
            );
            _receipt = 'Edited invoice $number · $count';
          }),
          child: const Text('Edit'),
        ),
      ],
    );
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12),
        color: Theme.of(context).colorScheme.surfaceContainer,
        child: _newestFirst ? Align(child: row) : row,
      ),
    );
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Invoice register')),
    body: Align(
      alignment: Alignment.topCenter,
      child: SizedBox(
        width: 540,
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Text(_newestFirst ? 'Newest first' : 'Oldest first'),
                  IconButton(
                    tooltip: 'Reverse invoice order',
                    onPressed: () =>
                        setState(() => _newestFirst = !_newestFirst),
                    icon: const Icon(Icons.swap_vert),
                  ),
                  const Spacer(),
                  if (_importedCopy)
                    const Text('Invoice copy imported')
                  else
                    TextButton(
                      onPressed: () => setState(() => _importedCopy = true),
                      child: const Text('Import invoice copy'),
                    ),
                ],
              ),
              for (final (customer, number)
                  in _newestFirst ? _invoices.reversed : _invoices)
                _row(customer, number),
              if (_importedCopy) _row(_invoices.first.$1, _invoices.first.$2),
              Text(_receipt),
              Text('Cedar Printworks edits: ${_edits['INV-1087'] ?? 0}'),
            ],
          ),
        ),
      ),
    ),
  );
}

class DateChecks extends StatefulWidget {
  const DateChecks({super.key});
  @override
  State<DateChecks> createState() => _DateChecksState();
}

class _DateChecksState extends State<DateChecks> {
  final initial = DateTime(2027, 12, 15);
  final first = DateTime(2027, 11, 5);
  final last = DateTime(2028, 3, 12);
  int changes = 0;
  String result = 'No date';
  bool allowed(DateTime value) => value.day != 13;
  void record(DateTime date) => setState(() {
    result = '${date.toIso8601String().substring(0, 10)} #${++changes}';
  });
  Future<void> pick(bool input) async {
    final date = await showDatePicker(
      context: context,
      initialDate: initial,
      firstDate: first,
      lastDate: last,
      selectableDayPredicate: allowed,
      confirmText: input ? 'Use date' : null,
      initialEntryMode: input
          ? DatePickerEntryMode.input
          : DatePickerEntryMode.calendar,
    );
    if (mounted && date != null) record(date);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    body: Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(result),
          if (Uri.base.queryParameters['dates'] == 'inline')
            SizedBox(
              width: 330,
              height: 340,
              child: CalendarDatePicker(
                initialDate: initial,
                firstDate: first,
                lastDate: last,
                selectableDayPredicate: allowed,
                onDateChanged: record,
              ),
            )
          else ...[
            FilledButton(
              onPressed: () => pick(false),
              child: const Text('Invoice date'),
            ),
            OutlinedButton(
              onPressed: () => pick(true),
              child: const Text('Due date'),
            ),
            for (final id in ['first', 'second'])
              IconButton(
                key: ValueKey(id),
                tooltip: 'Select date',
                onPressed: () => pick(false),
                icon: const Icon(Icons.calendar_month),
              ),
            const Text('29'),
            const Text('OK'),
          ],
        ],
      ),
    ),
  );
}
