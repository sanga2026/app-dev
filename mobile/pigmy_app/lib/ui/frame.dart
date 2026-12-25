// The page frame used by every screen: a deep blue top with the page's
// headline in white, and a white sheet with rounded top corners that slides
// up over it holding the rest. Plus the round quick-action buttons.

import 'package:flutter/material.dart';
import 'package:flutter_animate/flutter_animate.dart';
import 'responsive.dart';
import 'theme.dart';

/// Colours on the blue top.
class OnBlue {
  static const top = Color(0xFF1A2F9E);
  static const bottom = Color(0xFF2448E8);
  static const text = Colors.white;
  static const soft = Color(0xD9FFFFFF);
  static const faint = Color(0x99FFFFFF);
  static const glass = Color(0x24FFFFFF);
  static const good = Color(0xFF7CF2B5);
}

/// The blue top: a vertical gradient with two soft circles drifting behind,
/// under the phone's status bar.
class BlueTop extends StatelessWidget {
  final Widget child;
  final double bottomPad;
  const BlueTop({super.key, required this.child, this.bottomPad = 34});
  @override
  Widget build(BuildContext context) {
    final sc = Screen.of(context);
    final top = MediaQuery.paddingOf(context).top;
    return Container(
      decoration: const BoxDecoration(
        gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [OnBlue.top, OnBlue.bottom]),
      ),
      // Rings and gradient are drawn once; the content above them repaints alone.
      child: Stack(clipBehavior: Clip.hardEdge, children: [
        Positioned(
          right: -60,
          top: -40,
          child: RepaintBoundary(child: _ring(200).animate().fadeIn(duration: 600.ms).moveY(begin: -12, end: 0, duration: 900.ms, curve: Curves.easeOutCubic)),
        ),
        Positioned(
          left: -50,
          bottom: -70,
          child: RepaintBoundary(child: _ring(160).animate().fadeIn(duration: 600.ms).moveX(begin: -14, end: 0, duration: 900.ms, curve: Curves.easeOutCubic)),
        ),
        Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: Screen.maxContent),
            child: Padding(
              padding: EdgeInsets.fromLTRB(sc.pad, top + 12, sc.pad, bottomPad),
              child: DefaultTextStyle.merge(style: const TextStyle(color: OnBlue.text), child: child),
            ),
          ),
        ),
      ]),
    );
  }

  Widget _ring(double size) => Container(
        width: size,
        height: size,
        decoration: BoxDecoration(shape: BoxShape.circle, color: Colors.white.withValues(alpha: 0.06), border: Border.all(color: Colors.white.withValues(alpha: 0.08), width: 18)),
      );
}

/// The white sheet: rounded top corners over the blue, sliding up on open.
class WhiteSheet extends StatelessWidget {
  final Widget child;
  final EdgeInsets? padding;
  const WhiteSheet({super.key, required this.child, this.padding});
  @override
  Widget build(BuildContext context) {
    final sc = Screen.of(context);
    return ColoredBox(
      color: OnBlue.bottom,
      child: Container(
        decoration: BoxDecoration(color: Pal.bg, borderRadius: const BorderRadius.vertical(top: Radius.circular(28))),
        child: Center(
          heightFactor: 1,
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: Screen.maxContent),
            child: Padding(padding: padding ?? EdgeInsets.fromLTRB(sc.pad, 8, sc.pad, 24), child: child),
          ),
        ),
      ).animate().slideY(begin: 0.06, duration: 420.ms, curve: Curves.easeOutCubic).fadeIn(duration: 300.ms),
    );
  }
}

/// A page that scrolls as one: blue top, then the sheet with [children].
class BlueScrollPage extends StatelessWidget {
  final Widget header;
  final List<Widget> children;
  final Future<void> Function()? onRefresh;
  final ScrollController? controller;
  final double bottomSpace;
  const BlueScrollPage({super.key, required this.header, required this.children, this.onRefresh, this.controller, this.bottomSpace = 24});
  @override
  Widget build(BuildContext context) {
    final sc = Screen.of(context);
    final view = CustomScrollView(
      controller: controller,
      physics: const AlwaysScrollableScrollPhysics(),
      slivers: [
        SliverToBoxAdapter(child: BlueTop(child: header)),
        SliverFillRemaining(
          hasScrollBody: false,
          child: WhiteSheet(
            padding: EdgeInsets.fromLTRB(sc.pad, 8, sc.pad, bottomSpace),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: children),
          ),
        ),
      ],
    );
    return ColoredBox(
      color: Pal.bg,
      child: onRefresh == null ? view : RefreshIndicator(onRefresh: onRefresh!, child: view),
    );
  }
}

/// A page whose blue top stays put and whose sheet holds a list that
/// scrolls on its own (customers, collections, transactions).
class BlueFixedPage extends StatelessWidget {
  final Widget header;
  final Widget body;
  const BlueFixedPage({super.key, required this.header, required this.body});
  @override
  Widget build(BuildContext context) => ColoredBox(
        color: Pal.bg,
        child: Column(children: [
          BlueTop(bottomPad: 30, child: header),
          Expanded(
            child: ColoredBox(
              color: OnBlue.bottom,
              // The rounded top is drawn, not clipped: a clip around a scrolling
              // list costs every frame on slow phones.
              child: DecoratedBox(
                decoration: BoxDecoration(color: Pal.bg, borderRadius: const BorderRadius.vertical(top: Radius.circular(28))),
                child: Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Center(
                    child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: Screen.maxContent), child: RepaintBoundary(child: body)),
                  ),
                ),
              ).animate().slideY(begin: 0.05, duration: 400.ms, curve: Curves.easeOutCubic),
            ),
          ),
        ]),
      );
}

/// The title row on the blue top: optional back arrow, title, subtitle and
/// something on the right.
class BlueTitle extends StatelessWidget {
  final String title;
  final String? subtitle;
  final bool back;
  final Widget? trailing;
  const BlueTitle(this.title, {super.key, this.subtitle, this.back = false, this.trailing});
  @override
  Widget build(BuildContext context) {
    final sc = Screen.of(context);
    return Row(crossAxisAlignment: CrossAxisAlignment.center, children: [
      if (back) ...[
        GlassIcon(icon: Icons.arrow_back_rounded, tooltip: MaterialLocalizations.of(context).backButtonTooltip, onTap: () => Navigator.of(context).maybePop()),
        const SizedBox(width: 12),
      ],
      Expanded(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(title, maxLines: 2, overflow: TextOverflow.ellipsis, style: Txt.page.copyWith(color: OnBlue.text, fontSize: sc.s(back ? TypeScale.headline : TypeScale.page))),
          if (subtitle != null) ...[
            const SizedBox(height: 2),
            Text(subtitle!, maxLines: 2, overflow: TextOverflow.ellipsis, style: Txt.sub.copyWith(color: OnBlue.soft)),
          ],
        ]),
      ),
      if (trailing != null) ...[const SizedBox(width: 10), trailing!],
    ]);
  }
}

/// A round see-through button on the blue top (back, calendar, ...).
class GlassIcon extends StatelessWidget {
  final IconData icon;
  final String tooltip;
  final VoidCallback onTap;
  final double size;
  const GlassIcon({super.key, required this.icon, required this.tooltip, required this.onTap, this.size = 42});
  @override
  Widget build(BuildContext context) => Tooltip(
        message: tooltip,
        child: Material(
          color: OnBlue.glass,
          shape: const CircleBorder(),
          child: InkWell(
            customBorder: const CircleBorder(),
            onTap: onTap,
            child: SizedBox(width: size, height: size, child: Icon(icon, color: Colors.white, size: size * 0.5)),
          ),
        ),
      );
}

/// A big white figure on the blue top with its small caps label above.
class BlueFigure extends StatelessWidget {
  final String label;
  final Widget figure;
  final Widget? under;
  const BlueFigure({super.key, required this.label, required this.figure, this.under});
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(label.toUpperCase(), style: Txt.section.copyWith(color: OnBlue.soft, letterSpacing: 1.8)),
        const SizedBox(height: 6),
        FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: figure),
        if (under != null) ...[const SizedBox(height: 6), under!],
      ]);
}

/// A thin white progress bar on blue that fills when it appears.
class BlueBar extends StatelessWidget {
  final double value;
  const BlueBar(this.value, {super.key});
  @override
  Widget build(BuildContext context) => ClipRRect(
        borderRadius: BorderRadius.circular(6),
        child: TweenAnimationBuilder<double>(
          tween: Tween(begin: 0, end: value.clamp(0, 1).toDouble()),
          duration: const Duration(milliseconds: 1100),
          curve: Curves.easeOutCubic,
          builder: (_, v, __) => LinearProgressIndicator(value: v, minHeight: 7, backgroundColor: Colors.white24, color: OnBlue.good),
        ),
      );
}

/// A round quick action with its word under it; bounces when pressed.
class QuickAction extends StatefulWidget {
  final IconData icon;
  final String label;
  final VoidCallback onTap;
  final Color? tint;
  final int? badge;
  const QuickAction({super.key, required this.icon, required this.label, required this.onTap, this.tint, this.badge});
  @override
  State<QuickAction> createState() => _QuickActionState();
}

class _QuickActionState extends State<QuickAction> {
  bool _down = false;
  @override
  Widget build(BuildContext context) {
    final sc = Screen.of(context);
    final tint = widget.tint ?? Pal.brand;
    final d = sc.s(54);
    return Semantics(
      button: true,
      label: widget.label,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTapDown: (_) => setState(() => _down = true),
        onTapCancel: () => setState(() => _down = false),
        onTapUp: (_) => setState(() => _down = false),
        onTap: widget.onTap,
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          AnimatedScale(
            scale: _down ? 0.88 : 1,
            duration: const Duration(milliseconds: 140),
            curve: Curves.easeOutBack,
            child: Stack(clipBehavior: Clip.none, children: [
              Container(
                width: d,
                height: d,
                decoration: BoxDecoration(color: tint.withValues(alpha: Pal.dark ? 0.24 : 0.10), shape: BoxShape.circle),
                child: Icon(widget.icon, color: tint, size: d * 0.46),
              ),
              if ((widget.badge ?? 0) > 0)
                Positioned(
                  right: -2,
                  top: -2,
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                    decoration: BoxDecoration(color: Pal.bad, borderRadius: BorderRadius.circular(10), border: Border.all(color: Pal.bg, width: 2)),
                    child: Text('${widget.badge}', style: const TextStyle(color: Colors.white, fontSize: 10.5, fontWeight: FontWeight.w700)),
                  ),
                ),
            ]),
          ),
          const SizedBox(height: 8),
          Text(widget.label, maxLines: 2, textAlign: TextAlign.center, overflow: TextOverflow.ellipsis, style: Txt.meta.copyWith(color: Pal.ink2, fontWeight: FontWeight.w500)),
        ]),
      ),
    );
  }
}

/// Quick actions spread evenly in one row.
class QuickActions extends StatelessWidget {
  final List<Widget> children;
  const QuickActions(this.children, {super.key});
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(top: 16, bottom: 6),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          for (final c in children.animate(interval: 60.ms).fadeIn(duration: 260.ms).slideY(begin: 0.3, curve: Curves.easeOutCubic)) Expanded(child: c),
        ]),
      );
}
