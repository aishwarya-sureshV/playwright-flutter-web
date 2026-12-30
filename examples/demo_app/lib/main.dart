import 'dart:async';
// Keep the same SDK widgets across supported Flutter versions.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';

void main() => runApp(const MaterialApp(home: Booking()));

class Booking extends StatefulWidget {
  const Booking({super.key});
  @override
  State<Booking> createState() => _Booking();
}

class _Booking extends State<Booking> {
  DateTime? selectedDate;
  String cabin = 'Economy', status = 'Draft';
  String get date {
    final day = selectedDate;
    if (day == null) return 'Choose date';
    final month = MaterialLocalizations.of(
      context,
    ).formatMonthYear(day).split(' ').first;
    return '$month ${day.day}';
  }

  int tick = 0;
  Future<void> pick() async {
    final day = await showDatePicker(
      context: context,
      initialDate: selectedDate ?? DateTime(2026, 6, 10),
      firstDate: DateTime(2026),
      lastDate: DateTime(2027),
    );
    if (mounted && day != null) setState(() => selectedDate = day);
  }

  Future<void> confirm() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Book flight?'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Confirm'),
          ),
        ],
      ),
    );
    if (mounted && ok == true) setState(() => status = 'Booked');
  }

  void refresh() {
    Timer.periodic(const Duration(milliseconds: 16), (timer) {
      if (!mounted || timer.tick >= 24) timer.cancel();
      if (mounted) setState(() => tick = timer.tick);
    });
  }

  @override
  Widget build(BuildContext context) {
    final controls = Wrap(
      spacing: 16,
      children: [
        OutlinedButton(onPressed: pick, child: Text(date)),
        DropdownButton<String>(
          value: cabin,
          items: [
            for (final c in ['Economy', 'Business'])
              DropdownMenuItem(value: c, child: Text(c)),
          ],
          onChanged: (s) => setState(() => cabin = s!),
        ),
        FilledButton(onPressed: confirm, child: const Text('Book')),
        IconButton(
          tooltip: 'Refresh',
          onPressed: refresh,
          icon: const Icon(Icons.refresh),
        ),
        if (tick > 0)
          AnimatedPadding(
            duration: const Duration(milliseconds: 100),
            padding: EdgeInsets.only(left: tick < 10 ? 12 : 0),
            child: tick.isEven ? FareButton(select) : CenterFare(select),
          ),
      ],
    );
    return Scaffold(
      appBar: AppBar(title: const Text('Flight desk')),
      body: Column(
        children: [
          const SizedBox(
            width: 300,
            child: TextField(
              decoration: InputDecoration(hintText: 'Passenger'),
            ),
          ),
          if (const bool.fromEnvironment('REFACTOR'))
            Padding(
              padding: const EdgeInsets.all(8),
              child: Container(child: controls),
            )
          else
            controls,
          CustomPaint(size: const Size(200, 24), painter: Trend()),
          Text(status),
          Text('Cabin: $cabin'),
          Expanded(
            child: ListView.builder(
              itemExtent: 64,
              itemBuilder: (ctx, i) => Card(
                child: TextButton(
                  onPressed: () => setState(() => status = 'Selected $i'),
                  child: Text('Flight $i'),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  void select() => setState(() => status = 'Fare saved');
}

class FareButton extends StatelessWidget {
  const FareButton(this.save, {super.key});
  final VoidCallback save;
  @override
  Widget build(BuildContext context) =>
      TextButton(onPressed: save, child: const Text('Save fare'));
}

class CenterFare extends StatelessWidget {
  const CenterFare(this.save, {super.key});
  final VoidCallback save;
  @override
  Widget build(BuildContext context) =>
      Padding(padding: EdgeInsets.zero, child: FareButton(save));
}

class Trend extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final pen = Paint()
      ..color = Colors.indigo
      ..strokeWidth = 6;
    for (int i = 0; i < 20; i++)
      canvas.drawLine(
        Offset(i * 10, 24),
        Offset(i * 10, 4 + (i * 7 % 17).toDouble()),
        pen,
      );
  }

  @override
  bool shouldRepaint(Trend oldDelegate) => false;
}
