// Sizes that follow the device: small phones (under 360 dp wide) get a bit
// smaller type and padding, tablets get more room and a centred column so
// lines never stretch across a wide screen.

import 'dart:math' as math;
import 'package:flutter/widgets.dart';

class Screen {
  final double width;
  const Screen(this.width);
  factory Screen.of(BuildContext c) => Screen(MediaQuery.sizeOf(c).width);

  bool get small => width < 360;
  bool get tablet => width >= 600;

  /// Side padding of a page.
  double get pad => small ? 12 : (tablet ? 24 : 16);

  /// The widest a page's column gets (tablets, landscape).
  static const maxContent = 640.0;

  /// A size scaled for the device: 90% on small phones, 110% on tablets.
  double s(double v) => small ? v * 0.9 : (tablet ? v * 1.1 : v);

  /// Padding that centres a [maxContent] column on wide screens.
  EdgeInsets page({double top = 8, double bottom = 24}) {
    final side = math.max(pad, (width - maxContent) / 2);
    return EdgeInsets.fromLTRB(side, top, side, bottom);
  }

  /// How many stat tiles fit in a row.
  /// (The page column is capped at [maxContent], so 4 only fit on wide screens.)
  int get tiles => width >= 900 ? 4 : 2;
}

/// The rider app's MobileFrame: on a screen wider than a phone (a tablet in
/// landscape, a desktop browser) the app is drawn as a phone-sized column in
/// the middle, so nothing stretches or crowds; everything inside measures
/// itself against that phone. Text follows the phone's text-size setting
/// between 0.9x and 1.15x: beyond that, rows and buttons would overlap.
class PhoneFrame extends StatelessWidget {
  final Widget child;
  final Color background;
  final Color surface;
  const PhoneFrame({super.key, required this.child, required this.background, required this.surface});

  static const maxWidth = 460.0, maxHeight = 940.0;
  static const maxTextScale = 1.15, minTextScale = 0.9;

  @override
  Widget build(BuildContext context) => MediaQuery.withClampedTextScaling(
        minScaleFactor: minTextScale,
        maxScaleFactor: maxTextScale,
        child: Builder(builder: (context) {
          final mq = MediaQuery.of(context);
          if (mq.size.width <= 600) return child;
          final height = mq.size.height < maxHeight + 48 ? mq.size.height : maxHeight;
          final framed = height < mq.size.height;
          return ColoredBox(
            color: background,
            child: Center(
              child: Container(
                width: maxWidth,
                height: height,
                clipBehavior: Clip.antiAlias,
                decoration: BoxDecoration(
                  color: surface,
                  borderRadius: framed ? BorderRadius.circular(32) : null,
                  // The big soft shadow only around a drawn phone frame (wide
                  // screens); on a phone it would be repainted every frame.
                  boxShadow: framed ? const [BoxShadow(color: Color(0x33000000), blurRadius: 60, offset: Offset(0, 20))] : null,
                ),
                child: RepaintBoundary(child: MediaQuery(
                  data: mq.copyWith(size: Size(maxWidth, height), padding: EdgeInsets.zero, viewPadding: EdgeInsets.zero, viewInsets: mq.viewInsets),
                  child: child,
                ),)
              ),
            ),
          );
        }),
      );
}
