// Shown once, the first time the app opens: three short animated pages on
// what the app does, then "Get started" goes to sign-in.

import 'package:flutter/material.dart';
import 'package:flutter_animate/flutter_animate.dart';
import '../core/i18n.dart';
import '../ui/responsive.dart';
import '../ui/theme.dart';

class WelcomeScreen extends StatefulWidget {
  final VoidCallback onDone;
  const WelcomeScreen({super.key, required this.onDone});
  @override
  State<WelcomeScreen> createState() => _WelcomeScreenState();
}

class _WelcomeScreenState extends State<WelcomeScreen> {
  final _pages = PageController();
  int _at = 0;

  static const _slides = [
    (Icons.savings_rounded, 'welcome.one_title', 'welcome.one_body'),
    (Icons.bolt_rounded, 'welcome.two_title', 'welcome.two_body'),
    (Icons.cloud_done_rounded, 'welcome.three_title', 'welcome.three_body'),
  ];

  void _next() {
    if (_at == _slides.length - 1) {
      widget.onDone();
    } else {
      _pages.nextPage(duration: const Duration(milliseconds: 420), curve: Curves.easeOutCubic);
    }
  }

  @override
  Widget build(BuildContext context) {
    final sc = Screen.of(context);
    final last = _at == _slides.length - 1;
    return Scaffold(
      body: Container(
        decoration: const BoxDecoration(
          gradient: LinearGradient(colors: [Color(0xFF2952FF), Color(0xFF1B36A8), Color(0xFF101C3D)], begin: Alignment.topLeft, end: Alignment.bottomRight),
        ),
        child: SafeArea(
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: Screen.maxContent),
              child: Column(children: [
                Align(
                  alignment: Alignment.centerRight,
                  child: AnimatedOpacity(
                    opacity: last ? 0 : 1,
                    duration: const Duration(milliseconds: 200),
                    child: TextButton(
                      onPressed: last ? null : widget.onDone,
                      style: TextButton.styleFrom(foregroundColor: Colors.white70),
                      child: Text(t('welcome.skip')),
                    ),
                  ),
                ),
                Expanded(
                  child: PageView.builder(
                    controller: _pages,
                    itemCount: _slides.length,
                    onPageChanged: (i) => setState(() => _at = i),
                    itemBuilder: (_, i) {
                      final (icon, title, body) = _slides[i];
                      return Padding(
                        padding: EdgeInsets.symmetric(horizontal: sc.pad + 12),
                        child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                          Container(
                            width: sc.s(150),
                            height: sc.s(150),
                            decoration: BoxDecoration(
                              shape: BoxShape.circle,
                              color: Colors.white.withValues(alpha: 0.1),
                              border: Border.all(color: Colors.white24),
                            ),
                            child: Center(
                              child: Container(
                                width: sc.s(96),
                                height: sc.s(96),
                                decoration: const BoxDecoration(shape: BoxShape.circle, color: Colors.white),
                                child: Icon(icon, size: sc.s(48), color: Pal.brand),
                              ),
                            ),
                          )
                              .animate(key: ValueKey('i$i'))
                              .scale(begin: const Offset(0.6, 0.6), duration: 600.ms, curve: Curves.easeOutBack)
                              .then()
                              .shimmer(duration: 1400.ms, color: Colors.white38),
                          SizedBox(height: sc.s(36)),
                          Text(t(title), textAlign: TextAlign.center,
                                  style: TextStyle(color: Colors.white, fontSize: sc.s(TypeScale.page), fontWeight: FontWeight.w800, height: 1.2))
                              .animate(key: ValueKey('t$i'))
                              .fadeIn(delay: 150.ms)
                              .slideY(begin: 0.25),
                          const SizedBox(height: 12),
                          Text(t(body), textAlign: TextAlign.center,
                                  style: TextStyle(color: Colors.white70, fontSize: sc.s(TypeScale.body), height: 1.45))
                              .animate(key: ValueKey('b$i'))
                              .fadeIn(delay: 280.ms)
                              .slideY(begin: 0.25),
                        ]),
                      );
                    },
                  ),
                ),
                Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                  for (var i = 0; i < _slides.length; i++)
                    AnimatedContainer(
                      duration: const Duration(milliseconds: 300),
                      margin: const EdgeInsets.symmetric(horizontal: 4),
                      width: i == _at ? 24 : 8,
                      height: 8,
                      decoration: BoxDecoration(color: i == _at ? Colors.white : Colors.white38, borderRadius: BorderRadius.circular(4)),
                    ),
                ]),
                Padding(
                  padding: EdgeInsets.fromLTRB(sc.pad + 8, 24, sc.pad + 8, 20),
                  child: SizedBox(
                    width: double.infinity,
                    child: FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: Colors.white, foregroundColor: Pal.brand),
                      onPressed: _next,
                      child: AnimatedSwitcher(
                        duration: const Duration(milliseconds: 200),
                        child: Text(last ? t('welcome.start') : t('welcome.next'), key: ValueKey(last)),
                      ),
                    ),
                  ),
                ),
              ]),
            ),
          ),
        ),
      ),
    );
  }
}
