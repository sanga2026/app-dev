// Shared pieces: cards, the round avatar, shimmer placeholders, the animated
// search box, rupee count-up, progress ring, 7-day bars, member rows and the
// "waiting to send" banner. Every size goes through Screen so it fits any phone.

import 'dart:async';
import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:flutter_animate/flutter_animate.dart';
import '../core/api.dart';
import '../core/i18n.dart';
import '../core/live.dart';
import '../core/money.dart';
import '../core/queue.dart';
import 'responsive.dart';
import 'theme.dart';
import '../screens/waiting_screen.dart';
import 'toast.dart';

class SoftCard extends StatelessWidget {
  final Widget child;
  final EdgeInsets padding;
  final VoidCallback? onTap;
  final Color? color;
  const SoftCard({super.key, required this.child, this.padding = const EdgeInsets.all(16), this.onTap, this.color});

  @override
  Widget build(BuildContext context) => Material(
        // A thin grey outline, no shadow: calm on a white page.
        color: color ?? Pal.surface,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18), side: BorderSide(color: Pal.line)),
        clipBehavior: Clip.antiAlias,
        child: InkWell(onTap: onTap, child: Padding(padding: padding, child: child)),
      );
}

/// A label on the left and its value on the right, as in a statement:
/// "Still to visit ........ 7". Tap to open what it counts.
class KvRow extends StatelessWidget {
  final String label;
  final String value;
  final Color? valueColor;
  final VoidCallback? onTap;
  final String? testKey;
  /// A small grey line under the label ("5 receipts").
  final String? note;
  /// A round tinted icon on the left.
  final IconData? icon;
  final Color? tint;
  const KvRow(this.label, this.value, {super.key, this.valueColor, this.onTap, this.testKey, this.note, this.icon, this.tint});
  @override
  Widget build(BuildContext context) {
    final row = Padding(
      padding: const EdgeInsets.symmetric(vertical: 11),
      child: Row(children: [
        if (icon != null) ...[
          Container(
            width: 40,
            height: 40,
            decoration: BoxDecoration(color: (tint ?? Pal.brand).withValues(alpha: Pal.dark ? 0.24 : 0.10), shape: BoxShape.circle),
            child: Icon(icon, size: 20, color: tint ?? Pal.brand),
          ),
          const SizedBox(width: 14),
        ],
        Expanded(
          flex: 3,
          child: note == null
              ? Text(label, maxLines: 2, overflow: TextOverflow.ellipsis, style: Txt.label)
              : Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(label, maxLines: 2, overflow: TextOverflow.ellipsis, style: Txt.label),
                  const SizedBox(height: 2),
                  Text(note!, maxLines: 1, overflow: TextOverflow.ellipsis, style: Txt.meta),
                ]),
        ),
        const SizedBox(width: 12),
        // Value hugs the right edge, like a statement line.
        Flexible(
          flex: 2,
          child: Align(
            alignment: Alignment.centerRight,
            child: FittedBox(
              fit: BoxFit.scaleDown,
              alignment: Alignment.centerRight,
              child: Text(value, style: Txt.figure.copyWith(fontSize: 16, color: valueColor ?? Pal.ink)),
            ),
          ),
        ),
        if (onTap != null) ...[const SizedBox(width: 2), Icon(Icons.chevron_right_rounded, size: 20, color: Pal.ink3)],
      ]),
    );
    if (onTap == null) return row;
    return Semantics(button: true, label: '$label $value', child: InkWell(key: testKey == null ? null : ValueKey(testKey), onTap: onTap, child: row));
  }
}

/// A light dashed line between a card's headline and its rows.
class DashedLine extends StatelessWidget {
  const DashedLine({super.key});
  @override
  Widget build(BuildContext context) => SizedBox(
        height: 1,
        width: double.infinity,
        child: CustomPaint(painter: _DashPainter(Pal.line)),
      );
}

class _DashPainter extends CustomPainter {
  final Color color;
  _DashPainter(this.color);
  @override
  void paint(Canvas canvas, Size size) {
    final p = Paint()
      ..color = color
      ..strokeWidth = 1.2;
    for (double x = 0; x < size.width; x += 7) {
      canvas.drawLine(Offset(x, 0.5), Offset(math.min(x + 3.5, size.width), 0.5), p);
    }
  }

  @override
  bool shouldRepaint(_DashPainter old) => old.color != color;
}

/// A round outlined icon button, as beside a card's headline.
class CircleAction extends StatelessWidget {
  final IconData icon;
  final String tooltip;
  final VoidCallback onTap;
  final double size;
  const CircleAction({super.key, required this.icon, required this.tooltip, required this.onTap, this.size = 46});
  @override
  Widget build(BuildContext context) => Tooltip(
        message: tooltip,
        child: Material(
          color: Pal.surface,
          shape: CircleBorder(side: BorderSide(color: Pal.line)),
          child: InkWell(
            customBorder: const CircleBorder(),
            onTap: onTap,
            child: SizedBox(width: size, height: size, child: Icon(icon, size: size * 0.46, color: Pal.ink)),
          ),
        ),
      );
}

/// A round avatar with the person's initials; a green tick when [done].
class Avatar extends StatelessWidget {
  final String name;
  final double size;
  final bool done;
  final VoidCallback? onTap;
  final bool onBrand;
  const Avatar(this.name, {super.key, this.size = 44, this.done = false, this.onTap, this.onBrand = false});

  static String initials(String name) {
    final parts = name.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty && !RegExp(r'^(mr|mrs|ms|dr|shri|smt)\.?$', caseSensitive: false).hasMatch(p)).toList();
    if (parts.isEmpty) return '?';
    return (parts.first.characters.first + (parts.length > 1 ? parts.last.characters.first : '')).toUpperCase();
  }

  @override
  Widget build(BuildContext context) {
    final circle = Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        // A plain soft circle with the initials; on blue, a solid white one.
        color: onBrand ? Colors.white.withValues(alpha: 0.18) : Pal.brandSoft,
      ),
      child: Text(initials(name), style: TextStyle(color: onBrand ? Colors.white : Pal.brand, fontWeight: FontWeight.w600, fontSize: size * 0.38)),
    );
    final body = Stack(clipBehavior: Clip.none, children: [
      circle,
      if (done)
        Positioned(
          right: -1,
          bottom: -1,
          child: Container(
            decoration: BoxDecoration(color: Pal.good, shape: BoxShape.circle, border: Border.all(color: Pal.surface, width: 2)),
            padding: const EdgeInsets.all(2),
            child: Icon(Icons.check_rounded, size: size * 0.26, color: Colors.white),
          ).animate().scale(duration: 300.ms, curve: Curves.easeOutBack),
        ),
    ]);
    if (onTap == null) return body;
    return Semantics(button: true, label: name, child: GestureDetector(onTap: onTap, child: body));
  }
}

/// A rupee amount that counts up to its value.
class CountUpMoney extends StatelessWidget {
  final double value;
  final TextStyle style;
  const CountUpMoney(this.value, {super.key, required this.style});

  @override
  Widget build(BuildContext context) => TweenAnimationBuilder<double>(
        tween: Tween(begin: 0, end: value),
        duration: const Duration(milliseconds: 900),
        curve: Curves.easeOutCubic,
        // Whole rupees while counting; the exact amount (with paise) at the end.
        builder: (_, v, __) => FittedBox(
          fit: BoxFit.scaleDown,
          alignment: Alignment.centerLeft,
          child: Text(money((value - v).abs() < 0.005 ? value : v.roundToDouble()), style: style),
        ),
      );
}

class SectionTitle extends StatelessWidget {
  final String text;
  final Widget? trailing;
  const SectionTitle(this.text, {super.key, this.trailing});
  @override
  Widget build(BuildContext context) => Padding(
        padding: EdgeInsets.fromLTRB(2, 28, 2, trailing == null ? 10 : 2),
        child: Row(children: [
          Expanded(child: Text(text.toUpperCase(), style: Txt.section)),
          ?trailing,
        ]),
      );
}

/// A grey placeholder block with a moving shine, shown while data loads.
class Skeleton extends StatelessWidget {
  final double? width;
  final double height;
  final double radius;
  /// On the blue top: a see-through white block.
  final bool onBlue;
  const Skeleton({super.key, this.width, this.height = 14, this.radius = 10, this.onBlue = false});
  @override
  Widget build(BuildContext context) => Container(
        width: width,
        height: height,
        decoration: BoxDecoration(color: onBlue ? Colors.white24 : (Pal.dark ? const Color(0xFF262A33) : const Color(0xFFE6EAF4)), borderRadius: BorderRadius.circular(radius)),
      ).animate(onPlay: (c) => c.repeat()).shimmer(duration: 1200.ms, color: Colors.white.withValues(alpha: onBlue ? 0.35 : 0.7));
}

/// Placeholder rows shaped like member / collection rows.
class SkeletonRows extends StatelessWidget {
  final int count;
  const SkeletonRows({super.key, this.count = 6});
  @override
  Widget build(BuildContext context) => Column(children: [
        for (var i = 0; i < count; i++)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: SoftCard(
              padding: const EdgeInsets.all(14),
              child: Row(children: [
                const Skeleton(width: 44, height: 44, radius: 22),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Skeleton(width: 120 + (i % 3) * 30.0, height: 14),
                    const SizedBox(height: 8),
                    const Skeleton(width: 90, height: 11),
                  ]),
                ),
                const Skeleton(width: 56, height: 16),
              ]),
            ),
          ),
      ]);
}

/// The rounded search box: grows a soft blue glow when focused, the icon
/// turns blue, and a clear button pops in once there is text.
class SearchPill extends StatefulWidget {
  final TextEditingController controller;
  final ValueChanged<String> onChanged;
  final String hint;
  final FocusNode? focusNode;
  final VoidCallback? onClear;
  const SearchPill({super.key, required this.controller, required this.onChanged, required this.hint, this.focusNode, this.onClear});
  @override
  State<SearchPill> createState() => _SearchPillState();
}

class _SearchPillState extends State<SearchPill> {
  late final FocusNode _focus = widget.focusNode ?? FocusNode();
  bool _on = false;

  @override
  void initState() {
    super.initState();
    _focus.addListener(() => setState(() => _on = _focus.hasFocus));
    widget.controller.addListener(_rebuild);
  }

  void _rebuild() => setState(() {});

  @override
  void dispose() {
    widget.controller.removeListener(_rebuild);
    if (widget.focusNode == null) _focus.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final has = widget.controller.text.isNotEmpty;
    return AnimatedContainer(
      duration: const Duration(milliseconds: 260),
      curve: Curves.easeOutCubic,
      height: Screen.of(context).s(52),
      // As the rider app's search: soft grey at rest, white with a thin blue
      // edge while typing; the corners tighten from a pill to 14.
      decoration: BoxDecoration(
        color: _on ? Pal.surface : Pal.field,
        borderRadius: BorderRadius.circular(_on ? 14 : 26),
        border: Border.all(color: _on ? Pal.brand : Pal.field, width: 1.2),
      ),
      child: Row(children: [
        const SizedBox(width: 14),
        AnimatedRotation(
          turns: _on ? 0.25 : 0,
          duration: const Duration(milliseconds: 260),
          child: Icon(Icons.search_rounded, color: _on ? Pal.brand : Pal.ink3),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: TextField(
            controller: widget.controller,
            focusNode: _focus,
            onChanged: widget.onChanged,
            textInputAction: TextInputAction.search,
            style: TextStyle(fontSize: 15, fontWeight: FontWeight.w500, color: Pal.ink),
            cursorColor: Pal.brand,
            decoration: InputDecoration(
              hintText: widget.hint,
              hintStyle: TextStyle(color: Pal.ink3, fontWeight: FontWeight.w400),
              border: InputBorder.none,
              enabledBorder: InputBorder.none,
              focusedBorder: InputBorder.none,
              filled: false,
              isDense: true,
              contentPadding: EdgeInsets.zero,
            ),
          ),
        ),
        AnimatedScale(
          scale: has ? 1 : 0,
          duration: const Duration(milliseconds: 200),
          child: IconButton(
            tooltip: t('common.clear'),
            icon: Icon(Icons.cancel_rounded, color: Pal.ink3, size: 20),
            onPressed: () {
              widget.controller.clear();
              widget.onChanged('');
              widget.onClear?.call();
            },
          ),
        ),
      ]),
    );
  }
}

/// An animated ring showing [value] of 1 (e.g. members visited today).
class ProgressRing extends StatelessWidget {
  final double value;
  final double size;
  final Color color, track;
  final Widget? center;
  const ProgressRing({super.key, required this.value, this.size = 64, this.color = Colors.white, this.track = Colors.white24, this.center});
  @override
  Widget build(BuildContext context) => TweenAnimationBuilder<double>(
        tween: Tween(begin: 0, end: value.clamp(0, 1).toDouble()),
        duration: const Duration(milliseconds: 1100),
        curve: Curves.easeOutCubic,
        builder: (_, v, __) => SizedBox(
          width: size,
          height: size,
          child: CustomPaint(
            painter: _RingPainter(v, color, track),
            child: Center(child: center),
          ),
        ),
      );
}

class _RingPainter extends CustomPainter {
  final double v;
  final Color color, track;
  _RingPainter(this.v, this.color, this.track);
  @override
  void paint(Canvas canvas, Size size) {
    final stroke = size.width * 0.11;
    final rect = Offset(stroke / 2, stroke / 2) & Size(size.width - stroke, size.height - stroke);
    final p = Paint()..style = PaintingStyle.stroke..strokeWidth = stroke..strokeCap = StrokeCap.round;
    canvas.drawArc(rect, 0, math.pi * 2, false, p..color = track);
    if (v > 0) canvas.drawArc(rect, -math.pi / 2, math.pi * 2 * v, false, p..color = color);
  }

  @override
  bool shouldRepaint(_RingPainter o) => o.v != v || o.color != color;
}

/// Last 7 days as bars; tap a bar to see its amount. One series, one hue:
/// the picked day in full blue, the others lighter.
class WeekBars extends StatefulWidget {
  final List<Map<String, dynamic>> days; // [{date, count, amount}] oldest first
  /// Opens that day's collections: tapping the picked bar again, or the line above the bars.
  final void Function(DateTime day)? onOpen;
  const WeekBars({super.key, required this.days, this.onOpen});
  @override
  State<WeekBars> createState() => _WeekBarsState();
}

class _WeekBarsState extends State<WeekBars> {
  int? _picked;

  @override
  Widget build(BuildContext context) {
    final days = widget.days;
    final maxV = days.fold<double>(0, (m, d) => math.max(m, numOf(d['amount'])));
    final sel = _picked ?? (days.isEmpty ? null : days.length - 1);
    final h = Screen.of(context).s(110);
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      SizedBox(
        height: 20,
        child: sel == null
            ? null
            : GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTap: widget.onOpen == null ? null : () => widget.onOpen!(DateTime.parse(days[sel]['date'])),
                child: AnimatedSwitcher(
                  duration: const Duration(milliseconds: 200),
                  child: Row(key: ValueKey(sel), children: [
                    Expanded(
                      child: Text(
                        '${dayText(DateTime.parse(days[sel]['date']))} · ${money(days[sel]['amount'])} · ${t('home.receipts', {'n': days[sel]['count']})}',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: Pal.ink2),
                      ),
                    ),
                    if (widget.onOpen != null) Icon(Icons.chevron_right_rounded, size: 18, color: Pal.brand),
                  ]),
                ),
              ),
      ),
      const SizedBox(height: 8),
      SizedBox(
        height: h,
        child: Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
          for (var i = 0; i < days.length; i++)
            Expanded(
              child: GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTap: () {
                  if (i == sel && widget.onOpen != null) {
                    widget.onOpen!(DateTime.parse(days[i]['date']));
                  } else {
                    setState(() => _picked = i);
                  }
                },
                child: Column(mainAxisAlignment: MainAxisAlignment.end, children: [
                  TweenAnimationBuilder<double>(
                    tween: Tween(begin: 0, end: maxV <= 0 ? 0 : numOf(days[i]['amount']) / maxV),
                    duration: Duration(milliseconds: 500 + i * 70),
                    curve: Curves.easeOutBack,
                    builder: (_, f, __) => AnimatedContainer(
                      duration: const Duration(milliseconds: 200),
                      margin: const EdgeInsets.symmetric(horizontal: 5),
                      height: math.max(4, (h - 24) * f.clamp(0, 1.05)),
                      decoration: BoxDecoration(
                        color: i == sel ? Pal.brand : Pal.brand.withValues(alpha: 0.22),
                        borderRadius: const BorderRadius.vertical(top: Radius.circular(4)),
                      ),
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(weekdayShort(days[i]['date']),
                      style: TextStyle(fontSize: 11, fontWeight: i == sel ? FontWeight.w600 : FontWeight.w500, color: i == sel ? Pal.ink : Pal.ink3)),
                ]),
              ),
            ),
        ]),
      ),
    ]);
  }
}

/// A small coloured tile: icon, label, value, note.
class StatTile extends StatefulWidget {
  final IconData icon;
  final String label, value;
  final String? note;
  final Color tint;
  final VoidCallback? onTap;
  final String? testKey;
  /// Smaller padding and text, for three boxes in a row.
  final bool compact;
  const StatTile({super.key, required this.icon, required this.label, required this.value, this.note, this.tint = Pal.brand, this.onTap, this.testKey, this.compact = false});
  @override
  State<StatTile> createState() => _StatTileState();
}

/// A coloured box like the web dashboard's count cards: a soft tint of its
/// colour, the icon in a rounded square, the label, a big figure and a note.
/// It sinks a little when pressed.
class _StatTileState extends State<StatTile> {
  bool _down = false;
  @override
  Widget build(BuildContext context) {
    final sc = Screen.of(context);
    final tint = widget.tint;
    final box = AnimatedScale(
      scale: _down ? 0.96 : 1,
      duration: const Duration(milliseconds: 120),
      child: Container(
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(20),
          gradient: LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [tint.withValues(alpha: Pal.dark ? 0.22 : 0.10), tint.withValues(alpha: Pal.dark ? 0.10 : 0.03)],
          ),
          border: Border.all(color: tint.withValues(alpha: Pal.dark ? 0.35 : 0.16)),
        ),
        padding: EdgeInsets.all(sc.s(widget.compact ? 10 : 14)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Container(
              width: sc.s(widget.compact ? 30 : 36),
              height: sc.s(widget.compact ? 30 : 36),
              decoration: BoxDecoration(color: tint, borderRadius: BorderRadius.circular(11)),
              child: Icon(widget.icon, size: sc.s(widget.compact ? 16 : 19), color: Colors.white),
            ),
            const Spacer(),
            if (widget.onTap != null) Icon(Icons.arrow_outward_rounded, size: 18, color: tint),
          ]),
          SizedBox(height: sc.s(widget.compact ? 10 : 14)),
          Text(widget.label, maxLines: 2, overflow: TextOverflow.ellipsis, style: (widget.compact ? Txt.meta : Txt.sub).copyWith(color: Pal.ink2)),
          const SizedBox(height: 4),
          FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: Text(widget.value, style: Txt.figure.copyWith(fontSize: sc.s(widget.compact ? 17 : 20), fontWeight: FontWeight.w600)),
          ),
          if (widget.note != null) ...[
            const SizedBox(height: 2),
            Text(widget.note!, maxLines: 2, overflow: TextOverflow.ellipsis, style: Txt.meta),
          ],
        ]),
      ),
    );
    if (widget.onTap == null) return box;
    return Semantics(
      button: true,
      label: '${widget.label} ${widget.value}',
      child: GestureDetector(
        key: widget.testKey == null ? null : ValueKey(widget.testKey),
        behavior: HitTestBehavior.opaque,
        onTapDown: (_) => setState(() => _down = true),
        onTapCancel: () => setState(() => _down = false),
        onTapUp: (_) => setState(() => _down = false),
        onTap: widget.onTap,
        child: box,
      ),
    );
  }
}

/// A small see-through box on the blue card: label, figure, note.
class GlassStat extends StatelessWidget {
  final String label, value;
  final String? note;
  const GlassStat(this.label, this.value, {super.key, this.note});
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.fromLTRB(10, 10, 8, 10),
        decoration: BoxDecoration(
          color: Colors.white.withValues(alpha: 0.13),
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: Colors.white.withValues(alpha: 0.18)),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(label, maxLines: 2, overflow: TextOverflow.ellipsis, style: Txt.meta.copyWith(color: const Color(0xCCFFFFFF))),
          const SizedBox(height: 3),
          FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: Text(value, style: Txt.figure.copyWith(color: Colors.white, fontWeight: FontWeight.w600, fontSize: 16)),
          ),
          if (note != null) Text(note!, maxLines: 2, overflow: TextOverflow.ellipsis, style: Txt.meta.copyWith(color: const Color(0x99FFFFFF), fontSize: 11)),
        ]),
      );
}

/// Glass boxes side by side, each row as tall as its tallest box.
class GlassRow extends StatelessWidget {
  final List<Widget> children;
  const GlassRow(this.children, {super.key});
  @override
  Widget build(BuildContext context) => IntrinsicHeight(
        child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          for (var i = 0; i < children.length; i++) ...[
            if (i > 0) const SizedBox(width: 8),
            Expanded(child: children[i]),
          ],
        ]),
      );
}


/// Tiles in rows of [columns]; each row is as tall as its tallest tile, so
/// text never spills over at any width or text size (a fixed-ratio grid
/// would cut it off).
class TileRows extends StatelessWidget {
  final int columns;
  final List<Widget> children;
  final double gap;
  const TileRows({super.key, required this.columns, required this.children, this.gap = 10});
  @override
  Widget build(BuildContext context) {
    final rows = <Widget>[];
    for (var i = 0; i < children.length; i += columns) {
      final cells = <Widget>[];
      for (var j = 0; j < columns; j++) {
        if (j > 0) cells.add(SizedBox(width: gap));
        cells.add(Expanded(child: i + j < children.length ? children[i + j] : const SizedBox.shrink()));
      }
      if (rows.isNotEmpty) rows.add(SizedBox(height: gap));
      rows.add(IntrinsicHeight(child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: cells)));
    }
    return Column(children: rows);
  }
}

/// One pigmy member in a list: avatar (ticked when collected today), name,
/// account and phone, today's status, balance, and a quick Collect button.
class MemberTile extends StatelessWidget {
  final Map<String, dynamic> m;
  final VoidCallback onTap;
  final VoidCallback? onCollect;
  const MemberTile({super.key, required this.m, required this.onTap, this.onCollect});

  @override
  Widget build(BuildContext context) {
    final sc = Screen.of(context);
    final today = numOf(m['collectedToday']);
    // A flat row as in a holdings list: name and details on the left,
    // balance and Collect on the right, a hairline under it.
    return InkWell(
      onTap: onTap,
      child: Container(
        padding: EdgeInsets.symmetric(vertical: sc.s(14)),
        decoration: BoxDecoration(border: Border(bottom: BorderSide(color: Pal.line))),
        child: Row(children: [
          Avatar('${m['customerName'] ?? ''}', size: sc.s(42), done: today > 0),
          const SizedBox(width: 14),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('${m['customerName'] ?? ''}', maxLines: 1, overflow: TextOverflow.ellipsis, style: Txt.title.copyWith(fontSize: sc.s(16))),
              const SizedBox(height: 2),
              Text([m['accountNumber'], m['phoneNumber']].where((x) => x != null && '$x'.isNotEmpty).join(' · '),
                  maxLines: 1, overflow: TextOverflow.ellipsis, style: Txt.sub),
              const SizedBox(height: 3),
              Text(today > 0 ? t('members.collected', {'amount': money(today)}) : t('members.not_yet'),
                  maxLines: 1, overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w500, color: today > 0 ? Pal.good : Pal.warn)),
              // Someone else's customer: say whose, so the agent knows before collecting.
              if (m['assignedToMe'] == false && m['agentUserId'] != null && m['agentName'] != null)
                Padding(
                  padding: const EdgeInsets.only(top: 3),
                  child: Row(children: [
                    Icon(Icons.swap_horiz_rounded, size: 13, color: Pal.ink3),
                    const SizedBox(width: 4),
                    Flexible(
                      child: Text(t('members.agents_customer', {'name': '${m['agentName']}'}),
                          maxLines: 1, overflow: TextOverflow.ellipsis, style: Txt.meta),
                    ),
                  ]),
                ),
            ]),
          ),
          const SizedBox(width: 8),
          Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Text(money(m['balance']), style: Txt.figure.copyWith(fontSize: sc.s(16))),
            if (onCollect != null)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Material(
                  color: Pal.surface,
                  shape: StadiumBorder(side: BorderSide(color: Pal.brand.withValues(alpha: 0.5))),
                  child: InkWell(
                    customBorder: const StadiumBorder(),
                    onTap: onCollect,
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                      child: Text(t('home.collect'), style: const TextStyle(color: Pal.brand, fontWeight: FontWeight.w600, fontSize: 12.5)),
                    ),
                  ),
                ),
              ),
          ]),
        ]),
      ),
    );
  }
}

/// Shows how many collections wait on the phone, with a Send now button.
class PendingBanner extends StatefulWidget {
  const PendingBanner({super.key});
  @override
  State<PendingBanner> createState() => _PendingBannerState();
}

class _PendingBannerState extends State<PendingBanner> {
  bool _busy = false;

  @override
  Widget build(BuildContext context) => ValueListenableBuilder<List<PendingCollection>>(
        valueListenable: OfflineQueue.instance.items,
        builder: (_, list, __) {
          final waiting = list.where((p) => p.error == null).length;
          return AnimatedSize(
            duration: const Duration(milliseconds: 250),
            child: list.isEmpty
                ? const SizedBox(width: double.infinity)
                : GestureDetector(
                    onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const WaitingScreen())),
                    child: Container(
                    margin: const EdgeInsets.only(bottom: 12),
                    padding: const EdgeInsets.fromLTRB(14, 10, 8, 10),
                    decoration: BoxDecoration(color: const Color(0xFFFFF4E2), borderRadius: BorderRadius.circular(16), border: Border.all(color: const Color(0xFFF5D7A6))),
                    child: Row(children: [
                      const Icon(Icons.cloud_upload_outlined, color: Pal.warn, size: 20),
                      const SizedBox(width: 10),
                      Expanded(child: Text(t('home.pending', {'n': list.length}), style: const TextStyle(fontWeight: FontWeight.w700, color: Color(0xFF111111)))),
                      if (waiting > 0)
                        TextButton(
                          onPressed: _busy
                              ? null
                              : () async {
                                  setState(() => _busy = true);
                                  final sent = await OfflineQueue.instance.flush();
                                  if (mounted) setState(() => _busy = false);
                                  if (sent == 0 && context.mounted) {
                                    showToast(context, t('common.network'));
                                  }
                                },
                          child: _busy ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)) : Text(t('home.send_now')),
                        ),
                    ]),
                  ),
                  ),
          );
        },
      );
}

/// A small dot: green while live updates are connected.
class LiveDot extends StatelessWidget {
  final bool onBlue;
  const LiveDot({super.key, this.onBlue = false});
  @override
  Widget build(BuildContext context) => ValueListenableBuilder<bool>(
        valueListenable: Live.instance.online,
        builder: (_, on, __) => Tooltip(
          message: on ? t('home.live') : t('home.not_live'),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            // A still dot: an endless pulse kept the phone drawing frames all the time.
            Container(width: 7, height: 7, decoration: BoxDecoration(color: on ? (onBlue ? const Color(0xFF7CF2B5) : Pal.good) : (onBlue ? Colors.white54 : Pal.ink3), shape: BoxShape.circle)),
            const SizedBox(width: 5),
            Text(on ? t('home.live') : t('home.not_live'), style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: on ? (onBlue ? const Color(0xFF7CF2B5) : Pal.good) : (onBlue ? Colors.white70 : Pal.ink3))),
          ]),
        ),
      );
}

class EmptyState extends StatelessWidget {
  final IconData icon;
  final String text;
  final Widget? action;
  const EmptyState({super.key, required this.icon, required this.text, this.action});
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 40, horizontal: 20),
        child: Column(children: [
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(color: Pal.brandSoft, shape: BoxShape.circle),
            child: Icon(icon, size: 34, color: Pal.brand),
          ).animate().scale(duration: 400.ms, curve: Curves.easeOutBack),
          const SizedBox(height: 14),
          Text(text, textAlign: TextAlign.center, style: TextStyle(color: Pal.ink2, fontWeight: FontWeight.w600)),
          if (action != null) ...[const SizedBox(height: 14), action!],
        ]),
      );
}

/// A page that could not load. No internet gets the animated offline page;
/// any other problem gets the message and Try again.
class ErrorBox extends StatelessWidget {
  final String message;
  final VoidCallback onRetry;
  const ErrorBox(this.message, {super.key, required this.onRetry});
  @override
  Widget build(BuildContext context) => message == t('common.network')
      ? OfflineView(onRetry: onRetry)
      : EmptyState(
          icon: Icons.error_outline_rounded,
          text: message,
          action: OutlinedButton(onPressed: onRetry, style: OutlinedButton.styleFrom(minimumSize: const Size(140, 44)), child: Text(t('common.retry'))),
        );
}

String _hhmm(DateTime d) => '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';

/// Shown in place of a page when there is no internet and nothing loaded yet.
/// It says what still works, checks again by itself every 15 seconds and
/// reloads the page the moment the server answers.
class OfflineView extends StatefulWidget {
  final VoidCallback onRetry;
  const OfflineView({super.key, required this.onRetry});
  @override
  State<OfflineView> createState() => _OfflineViewState();
}

class _OfflineViewState extends State<OfflineView> {
  Timer? _auto;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _auto = Timer.periodic(const Duration(seconds: 15), (_) => _check(quiet: true));
  }

  @override
  void dispose() {
    _auto?.cancel();
    super.dispose();
  }

  Future<void> _check({bool quiet = false}) async {
    if (_busy) return;
    if (!quiet) setState(() => _busy = true);
    final ok = await Api.instance.ping();
    if (!mounted) return;
    if (!quiet) setState(() => _busy = false);
    if (ok) widget.onRetry();
  }

  Widget _point(IconData icon, Color tint, String text) => Padding(
        padding: const EdgeInsets.only(top: 10),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Container(
            padding: const EdgeInsets.all(6),
            decoration: BoxDecoration(color: tint.withValues(alpha: 0.12), shape: BoxShape.circle),
            child: Icon(icon, size: 16, color: tint),
          ),
          const SizedBox(width: 10),
          Expanded(child: Padding(padding: const EdgeInsets.only(top: 4), child: Text(text, style: Txt.body))),
        ]),
      );

  @override
  Widget build(BuildContext context) {
    final sc = Screen.of(context);
    final size = sc.s(132);
    return Padding(
      padding: EdgeInsets.fromLTRB(8, sc.s(28), 8, 24),
      child: Column(children: [
        SizedBox(
          width: size,
          height: size,
          child: Stack(alignment: Alignment.center, children: [
            // Two soft rings that keep spreading out, like a signal searching.
            for (var i = 0; i < 2; i++)
              Container(
                width: size,
                height: size,
                decoration: BoxDecoration(shape: BoxShape.circle, color: Pal.brand.withValues(alpha: 0.10)),
              )
                  .animate(onPlay: (c) => c.repeat(), delay: (i * 900).ms)
                  .scale(begin: const Offset(0.45, 0.45), end: const Offset(1, 1), duration: 1800.ms, curve: Curves.easeOut)
                  .fadeOut(duration: 1800.ms, curve: Curves.easeIn),
            Container(
              width: size * 0.5,
              height: size * 0.5,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                gradient: const LinearGradient(colors: [Color(0xFF3B6CF6), Color(0xFF1E3FBF)], begin: Alignment.topLeft, end: Alignment.bottomRight),
                boxShadow: [BoxShadow(color: Pal.brand.withValues(alpha: 0.30), blurRadius: 18, offset: const Offset(0, 8))],
              ),
              child: Icon(Icons.cloud_off_rounded, color: Colors.white, size: size * 0.24),
            ).animate(onPlay: (c) => c.repeat(reverse: true)).moveY(begin: -3, end: 3, duration: 1400.ms, curve: Curves.easeInOut),
          ]),
        ).animate().fadeIn(duration: 350.ms).scale(begin: const Offset(0.9, 0.9), curve: Curves.easeOutBack),
        const SizedBox(height: 18),
        Text(t('offline.title'), textAlign: TextAlign.center, style: Txt.heading).animate().fadeIn(delay: 120.ms).slideY(begin: 0.2),
        const SizedBox(height: 6),
        Text(Api.instance.onPremise ? t('offline.body_office') : t('offline.body'), textAlign: TextAlign.center, style: Txt.body)
            .animate().fadeIn(delay: 200.ms),
        const SizedBox(height: 16),
        SoftCard(
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text(t('offline.works').toUpperCase(), style: Txt.section),
            // Collecting offline needs the member list on the phone (it comes
            // with sign-in); without it, say so instead of promising it.
            Api.instance.hasSavedMembers
                ? _point(Icons.check_rounded, Pal.good, t('offline.works_collect'))
                : _point(Icons.download_rounded, Pal.warn, t('offline.no_list')),
            _point(Icons.check_rounded, Pal.good, Api.instance.onPremise ? t('offline.works_send_office') : t('offline.works_send')),
            const SizedBox(height: 12),
            Text(t('offline.needs').toUpperCase(), style: Txt.section),
            _point(Icons.wifi_rounded, Pal.warn, t('offline.needs_list')),
          ]),
        ).animate().fadeIn(delay: 280.ms).slideY(begin: 0.08),
        const SizedBox(height: 18),
        SizedBox(
          width: double.infinity,
          child: FilledButton.icon(
            onPressed: _busy ? null : () => _check(),
            icon: _busy
                ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                : const Icon(Icons.refresh_rounded),
            label: Text(_busy ? t('offline.checking') : t('common.retry')),
          ),
        ),
        const SizedBox(height: 8),
        Text(t('offline.auto'), textAlign: TextAlign.center, style: Txt.meta),
      ]),
    );
  }
}

/// A slim strip under the status bar while the server cannot be reached.
/// It says when the figures were last updated and how many collections wait,
/// opens the waiting list, checks again every 20 seconds and slides away by
/// itself when the signal is back (then every tab reloads once).
class OfflineStrip extends StatefulWidget {
  const OfflineStrip({super.key});
  @override
  State<OfflineStrip> createState() => _OfflineStripState();
}

class _OfflineStripState extends State<OfflineStrip> {
  Timer? _auto;

  @override
  void initState() {
    super.initState();
    Api.instance.reachable.addListener(_changed);
    _changed();
  }

  @override
  void dispose() {
    Api.instance.reachable.removeListener(_changed);
    _auto?.cancel();
    super.dispose();
  }

  bool _wasOff = false;

  void _changed() {
    final off = !Api.instance.reachable.value;
    if (!off && _wasOff && mounted) {
      // Signal is back: say so once (anything waiting is being sent).
      final n = OfflineQueue.instance.items.value.length;
      showToast(context, n > 0 ? t('offline.back_sending', {'n': n}) : t('offline.back'), kind: ToastKind.success);
    }
    _wasOff = off;
    if (off && _auto == null) {
      _auto = Timer.periodic(const Duration(seconds: 20), (_) async {
        if (await Api.instance.ping()) Live.instance.tick.value++;
      });
    } else if (!off) {
      _auto?.cancel();
      _auto = null;
    }
  }

  @override
  Widget build(BuildContext context) => ValueListenableBuilder<bool>(
        valueListenable: Api.instance.reachable,
        builder: (_, on, __) => AnimatedSize(
          duration: const Duration(milliseconds: 280),
          curve: Curves.easeOutCubic,
          child: on
              ? const SizedBox(width: double.infinity)
              : ValueListenableBuilder<List<PendingCollection>>(
                  valueListenable: OfflineQueue.instance.items,
                  builder: (_, list, __) {
                    final last = Api.instance.lastOk;
                    final parts = <String>[
                      if (last != null) t('offline.updated', {'time': _hhmm(last)}),
                      if (list.isNotEmpty) t('home.pending', {'n': list.length})
                      else if (Api.instance.onPremise) t('offline.saved_office')
                      else t('offline.saved_here'),
                    ];
                    return Material(
                      color: const Color(0xFFFFF4E2),
                      child: InkWell(
                        onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const WaitingScreen())),
                        child: Container(
                          key: const ValueKey('offline-strip'),
                          width: double.infinity,
                          padding: const EdgeInsets.fromLTRB(16, 9, 12, 9),
                          decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: Color(0xFFF5D7A6)))),
                          child: Row(children: [
                            const Icon(Icons.cloud_off_rounded, size: 18, color: Pal.warn)
                                .animate(onPlay: (c) => c.repeat(reverse: true))
                                .fade(begin: 1, end: 0.4, duration: 900.ms),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
                                Text(t('offline.strip'), style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13, color: Color(0xFF7A4A00))),
                                Text(parts.join(' · '), maxLines: 1, overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(fontSize: 11.5, color: Color(0xFF8A5A10))),
                              ]),
                            ),
                            const Icon(Icons.chevron_right_rounded, color: Color(0xFF8A5A10)),
                          ]),
                        ),
                      ),
                    ).animate().fadeIn(duration: 220.ms).slideY(begin: -0.4, curve: Curves.easeOutCubic);
                  },
                ),
        ),
      );
}

/// The bottom of a paged list. While more rows exist it shows a spinner and
/// asks for them as soon as it is built (it is built when it comes near the
/// screen), so the next rows load even when the list is too short to scroll
/// or was refreshed while you were at the bottom. After a failed load it
/// offers Try again instead of asking in a loop. At the end of a list longer
/// than one page it says "That's everything".
class ListEnd extends StatefulWidget {
  final bool hasMore, loading, failed, showEnd;
  final VoidCallback onMore;
  const ListEnd({super.key, required this.hasMore, required this.loading, required this.onMore, this.failed = false, this.showEnd = false});
  @override
  State<ListEnd> createState() => _ListEndState();
}

class _ListEndState extends State<ListEnd> {
  @override
  void initState() {
    super.initState();
    _ask();
  }

  @override
  void didUpdateWidget(ListEnd old) {
    super.didUpdateWidget(old);
    _ask();
  }

  void _ask() {
    if (!widget.hasMore || widget.loading || widget.failed) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && widget.hasMore && !widget.loading && !widget.failed) widget.onMore();
    });
  }

  @override
  Widget build(BuildContext context) {
    if (widget.hasMore && widget.failed) {
      return Center(child: TextButton(onPressed: widget.onMore, child: Text(t('common.retry'))));
    }
    if (widget.hasMore) {
      return const Padding(padding: EdgeInsets.all(16), child: Center(child: SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.4))));
    }
    if (!widget.showEnd) return const SizedBox(height: 8);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 18),
      child: Text(t('list.end'), textAlign: TextAlign.center, style: Txt.meta),
    );
  }
}
