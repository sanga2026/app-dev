// One short message at the bottom of the screen, used everywhere instead of
// plain snackbars. It slides up and fades in with a small bounce, shows an
// icon for its kind, and slides away after a few seconds or when tapped. A
// new message replaces the one on screen. It lives in the app's overlay, so it
// also shows above bottom sheets, and sits above the bottom tabs.

import 'package:flutter/material.dart';
import '../core/i18n.dart';
import 'theme.dart';

enum ToastKind { info, success, warning, error, offline }

OverlayEntry? _current;
GlobalKey<_ToastState>? _currentKey;

/// Shows [text]. A "cannot reach the server" message is shown as offline by
/// itself, so callers can pass any error message straight through.
void showToast(BuildContext context, String text, {ToastKind? kind, Duration duration = const Duration(milliseconds: 3200)}) {
  final overlay = Overlay.maybeOf(context, rootOverlay: true);
  if (overlay == null) return;
  final k = kind ?? (text == t('common.network') ? ToastKind.offline : ToastKind.info);
  // Replace the one on screen at once (no stacking).
  _current?.remove();
  final key = GlobalKey<_ToastState>();
  late OverlayEntry entry;
  entry = OverlayEntry(
    builder: (_) => _Toast(
      key: key,
      text: text,
      kind: k,
      duration: duration,
      onGone: () {
        if (_current == entry) {
          _current = null;
          _currentKey = null;
        }
        if (entry.mounted) entry.remove();
      },
    ),
  );
  _current = entry;
  _currentKey = key;
  overlay.insert(entry);
}

/// Hides the message on screen, if any (with its slide-away).
void hideToast() => _currentKey?.currentState?.close();

class _Toast extends StatefulWidget {
  final String text;
  final ToastKind kind;
  final Duration duration;
  final VoidCallback onGone;
  const _Toast({super.key, required this.text, required this.kind, required this.duration, required this.onGone});
  @override
  State<_Toast> createState() => _ToastState();
}

class _ToastState extends State<_Toast> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 420),
    reverseDuration: const Duration(milliseconds: 260),
  );
  bool _closing = false;

  @override
  void initState() {
    super.initState();
    _c.forward();
    Future.delayed(widget.duration, close);
  }

  Future<void> close() async {
    if (_closing || !mounted) return;
    _closing = true;
    await _c.reverse();
    widget.onGone();
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  (IconData, Color) get _look => switch (widget.kind) {
        ToastKind.success => (Icons.check_circle_rounded, const Color(0xFF34C77B)),
        ToastKind.warning => (Icons.info_rounded, const Color(0xFFF2A93B)),
        ToastKind.error => (Icons.error_rounded, const Color(0xFFFF6B6B)),
        ToastKind.offline => (Icons.cloud_off_rounded, const Color(0xFFF2A93B)),
        ToastKind.info => (Icons.notifications_rounded, const Color(0xFF7FA2FF)),
      };

  @override
  Widget build(BuildContext context) {
    final (icon, tint) = _look;
    final mq = MediaQuery.of(context);
    // Above the bottom tabs (66) on every page, clear of the phone's own bar.
    final bottom = mq.viewPadding.bottom + mq.viewInsets.bottom + 84;
    final slide = CurvedAnimation(parent: _c, curve: Curves.easeOutBack, reverseCurve: Curves.easeInCubic);
    final fade = CurvedAnimation(parent: _c, curve: Curves.easeOut, reverseCurve: Curves.easeIn);
    return Positioned(
      left: 16,
      right: 16,
      bottom: bottom,
      child: SafeArea(
        top: false,
        bottom: false,
        child: FadeTransition(
          opacity: fade,
          child: SlideTransition(
            position: Tween(begin: const Offset(0, 0.9), end: Offset.zero).animate(slide),
            child: ScaleTransition(
              scale: Tween(begin: 0.94, end: 1.0).animate(slide),
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 480),
                  child: Material(
                    color: Colors.transparent,
                    child: GestureDetector(
                      onTap: close,
                      // Swipe down to put it away.
                      onVerticalDragEnd: (d) {
                        if ((d.primaryVelocity ?? 0) > 0) close();
                      },
                      child: Container(
                        key: const ValueKey('toast'),
                        padding: const EdgeInsets.fromLTRB(12, 11, 16, 11),
                        decoration: BoxDecoration(
                          color: const Color(0xFF16181D),
                          borderRadius: BorderRadius.circular(16),
                          border: Border.all(color: tint.withValues(alpha: 0.35)),
                          boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: 0.22), blurRadius: 20, offset: const Offset(0, 8))],
                        ),
                        child: Row(children: [
                          Container(
                            padding: const EdgeInsets.all(6),
                            decoration: BoxDecoration(color: tint.withValues(alpha: 0.18), shape: BoxShape.circle),
                            child: Icon(icon, color: tint, size: 18),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Text(
                              widget.text,
                              style: TextStyle(fontFamily: Txt.body.fontFamily, color: Colors.white, fontSize: 13.5, fontWeight: FontWeight.w600, height: 1.35),
                            ),
                          ),
                        ]),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
