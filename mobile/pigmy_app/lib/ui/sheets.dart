// Bottom sheets, in the same style as our rider app's showHogonaSheet: a
// 28-px rounded top, a drag handle, a soft glide up and a quicker drop away,
// always above the keyboard and inside the safe area. On tablets the sheet
// keeps a phone-like width.

import 'package:flutter/material.dart';
import '../core/i18n.dart';
import 'responsive.dart';
import 'theme.dart';

Future<T?> showAppSheet<T>({required BuildContext context, required WidgetBuilder builder, bool dismissible = true}) =>
    showModalBottomSheet<T>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      isDismissible: dismissible,
      enableDrag: dismissible,
      backgroundColor: Pal.surface,
      constraints: const BoxConstraints(maxWidth: Screen.maxContent),
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(28))),
      sheetAnimationStyle: const AnimationStyle(duration: Duration(milliseconds: 380), reverseDuration: Duration(milliseconds: 220), curve: Curves.easeOutCubic),
      builder: (sheet) => Padding(
        padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(sheet).bottom),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Center(
            child: Container(
              width: 36,
              height: 4,
              margin: const EdgeInsets.only(top: 10),
              decoration: BoxDecoration(color: Pal.line, borderRadius: BorderRadius.circular(2)),
            ),
          ),
          Flexible(child: SingleChildScrollView(padding: const EdgeInsets.fromLTRB(20, 14, 20, 16), child: builder(sheet))),
        ]),
      ),
    );

/// A yes / no question in a sheet: a round icon, a heading, a line of text,
/// and two buttons. Returns true for yes.
Future<bool> confirmSheet(
  BuildContext context, {
  required IconData icon,
  required String title,
  required String body,
  required String yes,
  Color tint = Pal.brand,
}) async {
  final r = await showAppSheet<bool>(
    context: context,
    builder: (ctx) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Center(
        child: Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(color: tint.withValues(alpha: 0.1), shape: BoxShape.circle),
          child: Icon(icon, color: tint, size: 30),
        ),
      ),
      const SizedBox(height: 14),
      Text(title, textAlign: TextAlign.center, style: Txt.heading),
      const SizedBox(height: 6),
      Text(body, textAlign: TextAlign.center, style: Txt.body),
      const SizedBox(height: 22),
      ButtonPair(
        secondary: SoftButton(label: t('common.cancel'), onPressed: () => Navigator.pop(ctx, false)),
        primary: FilledButton(onPressed: () => Navigator.pop(ctx, true), style: FilledButton.styleFrom(backgroundColor: tint), child: Text(yes)),
        primaryLabel: yes,
        secondaryLabel: t('common.cancel'),
      ),
    ]),
  );
  return r == true;
}


/// The quieter answer next to a main button (cancel, not now): the main
/// button's size and shape in a light blue tint (the rider app's SoftButton).
class SoftButton extends StatelessWidget {
  final String label;
  final VoidCallback? onPressed;
  final Color tint;
  const SoftButton({super.key, required this.label, this.onPressed, this.tint = Pal.brand});
  @override
  Widget build(BuildContext context) => FilledButton(
        onPressed: onPressed,
        style: FilledButton.styleFrom(backgroundColor: tint.withValues(alpha: 0.1), foregroundColor: tint, elevation: 0),
        child: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis),
      );
}

/// Two answers in one row, the quieter on the left and the main one on the
/// right; when either label would not fit in half the width (Kannada and
/// Hindi run longer) they stack, main on top (the rider app's ButtonPair).
class ButtonPair extends StatelessWidget {
  final Widget secondary, primary;
  final String secondaryLabel, primaryLabel;
  const ButtonPair({super.key, required this.secondary, required this.primary, required this.secondaryLabel, required this.primaryLabel});

  static double _need(BuildContext c, String label) {
    final tp = TextPainter(
      text: TextSpan(text: label, style: const TextStyle(fontFamily: 'Jakarta', fontSize: 15, fontWeight: FontWeight.w600, letterSpacing: 0.1)),
      textDirection: TextDirection.ltr,
      textScaler: MediaQuery.textScalerOf(c),
      maxLines: 1,
    )..layout();
    return tp.width + 52;
  }

  @override
  Widget build(BuildContext context) => LayoutBuilder(builder: (c, box) {
        final half = (box.maxWidth - 10) / 2;
        if (_need(c, secondaryLabel) <= half && _need(c, primaryLabel) <= half) {
          return Row(children: [Expanded(child: secondary), const SizedBox(width: 10), Expanded(child: primary)]);
        }
        return Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [primary, const SizedBox(height: 8), secondary]);
      });
}
