import 'dart:async';
import 'dart:ui' show FontFeature;
// Sign-in with the staff member's normal branch login: a blue welcome band
// with the app mark, then a white card with the two fields. On a phone build
// the server address can be changed under the card. (Language is chosen in
// Profile, not here.)

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_animate/flutter_animate.dart';
import '../core/api.dart';
import '../core/i18n.dart';
import '../ui/responsive.dart';
import '../ui/theme.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});
  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _user = TextEditingController();
  final _pass = TextEditingController();
  final _server = TextEditingController(text: Api.instance.baseUrl);
  bool _busy = false, _hide = true, _showServer = false;
  String? _error;

  // A sign-in held until it is approved on another device.
  LoginPending? _pending;
  int _left = 0;
  Timer? _tick;
  bool _polling = false;

  @override
  void dispose() {
    _tick?.cancel();
    super.dispose();
  }

  void _wait(LoginPending p) {
    _tick?.cancel();
    setState(() {
      _pending = p;
      _left = p.seconds;
    });
    // One check every 2 seconds; the countdown runs every second.
    _tick = Timer.periodic(const Duration(seconds: 1), (timer) async {
      if (!mounted) return timer.cancel();
      setState(() => _left = (_left - 1).clamp(0, 9999));
      if (_left <= 0) return _stopWaiting(t('login.approval_expired'));
      if (timer.tick % 2 != 0 || _polling) return;
      _polling = true;
      try {
        final s = await Api.instance.pollLogin(p.id);
        if (s != null) _stopWaiting(null);
      } on ApiError catch (e) {
        if (!e.network) _stopWaiting(e.message);
      } finally {
        _polling = false;
      }
    });
  }

  void _stopWaiting(String? error) {
    _tick?.cancel();
    _tick = null;
    if (mounted) setState(() {
      _pending = null;
      _error = error;
    });
  }

  Future<void> _submit() async {
    if (_busy) return;
    if (_user.text.trim().isEmpty || _pass.text.isEmpty) {
      setState(() => _error = t('login.fill_both'));
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      if (!kIsWeb && _server.text.trim() != Api.instance.baseUrl) await Api.instance.setBaseUrl(_server.text);
      await Api.instance.login(_user.text, _pass.text);
    } on LoginPending catch (p) {
      if (mounted) _wait(p);
    } on ApiError catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final sc = Screen.of(context);
    final h = MediaQuery.sizeOf(context).height;
    return Scaffold(
      backgroundColor: Pal.bg,
      body: SingleChildScrollView(
        child: Column(children: [
          // Blue welcome band with soft floating circles.
          ClipPath(
            clipper: _WaveClipper(),
            child: Container(
              width: double.infinity,
              height: (h * 0.42).clamp(260.0, 380.0),
              decoration: const BoxDecoration(
                gradient: LinearGradient(colors: [Color(0xFF2952FF), Color(0xFF1B36A8)], begin: Alignment.topLeft, end: Alignment.bottomRight),
              ),
              child: Stack(children: [
                Positioned(top: -40, right: -30, child: _bubble(160)),
                Positioned(bottom: 30, left: -50, child: _bubble(130)),
                SafeArea(
                  child: Center(
                    child: Column(mainAxisSize: MainAxisSize.min, children: [
                      Container(
                        width: sc.s(78),
                        height: sc.s(78),
                        decoration: BoxDecoration(
                          color: Colors.white,
                          borderRadius: BorderRadius.circular(26),
                          boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: 0.18), blurRadius: 24, offset: const Offset(0, 10))],
                        ),
                        child: Icon(Icons.savings_rounded, color: Pal.brand, size: sc.s(42)),
                      ).animate().scale(duration: 600.ms, curve: Curves.easeOutBack).then().shimmer(duration: 1400.ms, color: Pal.brandSoft),
                      const SizedBox(height: 16),
                      Text(t('login.welcome'), style: TextStyle(color: Colors.white70, fontSize: sc.s(TypeScale.body), fontWeight: FontWeight.w600))
                          .animate().fadeIn(delay: 150.ms),
                      const SizedBox(height: 2),
                      Text(t('app.name'), style: TextStyle(color: Colors.white, fontSize: sc.s(TypeScale.hero), fontWeight: FontWeight.w800, letterSpacing: -0.5))
                          .animate().fadeIn(delay: 220.ms).slideY(begin: 0.2),
                      const SizedBox(height: 4),
                      Text(t('app.tagline'), style: TextStyle(color: Colors.white70, fontSize: sc.s(TypeScale.small))).animate().fadeIn(delay: 300.ms),
                      const SizedBox(height: 28),
                    ]),
                  ),
                ),
              ]),
            ),
          ),
          Transform.translate(
            offset: const Offset(0, -36),
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 460),
                child: Padding(
                  padding: EdgeInsets.symmetric(horizontal: sc.pad + 4),
                  child: Container(
                    padding: EdgeInsets.all(sc.s(22)),
                    decoration: BoxDecoration(
                      color: Pal.surface,
                      borderRadius: BorderRadius.circular(26),
                      boxShadow: const [BoxShadow(color: Color(0x1F101C3D), blurRadius: 30, offset: Offset(0, 12))],
                    ),
                    child: AutofillGroup(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                        Text(t('login.title'), style: Txt.heading.copyWith(fontSize: sc.s(TypeScale.headline))),
                        const SizedBox(height: 2),
                        Text(t('login.subtitle'), style: Txt.sub.copyWith(fontSize: 13)),
                        const SizedBox(height: 18),
                        TextField(
                          controller: _user,
                          autofillHints: const [AutofillHints.username],
                          textInputAction: TextInputAction.next,
                          decoration: InputDecoration(labelText: t('login.user'), prefixIcon: const Icon(Icons.person_outline_rounded)),
                        ),
                        const SizedBox(height: 12),
                        TextField(
                          controller: _pass,
                          obscureText: _hide,
                          autofillHints: const [AutofillHints.password],
                          onSubmitted: (_) => _submit(),
                          decoration: InputDecoration(
                            labelText: t('login.password'),
                            prefixIcon: const Icon(Icons.lock_outline_rounded),
                            suffixIcon: IconButton(
                              tooltip: _hide ? t('login.show') : t('login.hide'),
                              icon: Icon(_hide ? Icons.visibility_off_outlined : Icons.visibility_outlined),
                              onPressed: () => setState(() => _hide = !_hide),
                            ),
                          ),
                        ),
                        AnimatedSize(
                          duration: const Duration(milliseconds: 220),
                          child: _pending != null
                              ? Container(
                                  key: const ValueKey('login-waiting'),
                                  margin: const EdgeInsets.only(top: 14),
                                  padding: const EdgeInsets.all(14),
                                  decoration: BoxDecoration(color: Pal.brand.withValues(alpha: 0.08), borderRadius: BorderRadius.circular(14)),
                                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                                    Row(children: [
                                      const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2.2, color: Pal.brand)),
                                      const SizedBox(width: 10),
                                      Expanded(child: Text(t('login.waiting_title'), style: const TextStyle(color: Pal.brand, fontWeight: FontWeight.w700, fontSize: 14))),
                                      Text('${_left ~/ 60}:${(_left % 60).toString().padLeft(2, '0')}',
                                          style: const TextStyle(color: Pal.brand, fontWeight: FontWeight.w700, fontSize: 13, fontFeatures: [FontFeature.tabularFigures()])),
                                    ]),
                                    const SizedBox(height: 8),
                                    Text(t(_pending!.byManager ? 'login.waiting_manager' : 'login.waiting_self'),
                                        style: TextStyle(color: Theme.of(context).colorScheme.onSurface.withValues(alpha: 0.75), fontSize: 13, height: 1.35)),
                                    Align(
                                      alignment: Alignment.centerRight,
                                      child: TextButton(onPressed: () => _stopWaiting(null), child: Text(t('common.cancel'))),
                                    ),
                                  ]),
                                ).animate().fadeIn(duration: 220.ms)
                              : _error == null
                              ? const SizedBox(width: double.infinity)
                              : Container(
                                  margin: const EdgeInsets.only(top: 14),
                                  padding: const EdgeInsets.all(12),
                                  decoration: BoxDecoration(color: const Color(0xFFFDECEC), borderRadius: BorderRadius.circular(14)),
                                  child: Row(children: [
                                    const Icon(Icons.error_outline_rounded, color: Pal.bad, size: 20),
                                    const SizedBox(width: 8),
                                    Expanded(child: Text(_error!, style: const TextStyle(color: Pal.bad, fontWeight: FontWeight.w600, fontSize: 13))),
                                  ]),
                                ).animate().shakeX(hz: 4, amount: 4, duration: 400.ms),
                        ),
                        const SizedBox(height: 20),
                        FilledButton(
                          onPressed: _busy || _pending != null ? null : _submit,
                          child: _busy
                              ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.4, color: Colors.white))
                              : Text(t('login.button')),
                        ),
                        if (!kIsWeb) ...[
                          const SizedBox(height: 6),
                          TextButton.icon(
                            onPressed: () => setState(() => _showServer = !_showServer),
                            icon: const Icon(Icons.dns_outlined, size: 18),
                            label: Text(t('login.server')),
                          ),
                          if (_showServer)
                            TextField(
                              controller: _server,
                              keyboardType: TextInputType.url,
                              decoration: InputDecoration(labelText: t('login.server'), helperText: t('login.server_hint')),
                            ),
                        ],
                      ]),
                    ),
                  ),
                ).animate().fadeIn(duration: 450.ms, delay: 200.ms).slideY(begin: 0.08),
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.only(bottom: 20),
            child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
              Icon(Icons.lock_rounded, size: 14, color: Pal.ink3),
              const SizedBox(width: 6),
              Text(t('login.secure'), style: Txt.meta),
            ]),
          ),
        ]),
      ),
    );
  }

  Widget _bubble(double size) => Container(
        width: size,
        height: size,
        decoration: BoxDecoration(shape: BoxShape.circle, color: Colors.white.withValues(alpha: 0.08)),
      ).animate(onPlay: (c) => c.repeat(reverse: true)).moveY(begin: -6, end: 6, duration: 3.seconds, curve: Curves.easeInOut);
}

/// A gentle wave along the bottom of the welcome band.
class _WaveClipper extends CustomClipper<Path> {
  @override
  Path getClip(Size s) => Path()
    ..lineTo(0, s.height - 40)
    ..quadraticBezierTo(s.width * 0.25, s.height, s.width * 0.5, s.height - 22)
    ..quadraticBezierTo(s.width * 0.78, s.height - 48, s.width, s.height - 12)
    ..lineTo(s.width, 0)
    ..close();

  @override
  bool shouldReclip(covariant CustomClipper<Path> oldClipper) => false;
}
