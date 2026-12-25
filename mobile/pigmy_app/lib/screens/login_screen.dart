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
import '../ui/frame.dart';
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
          // The blue top: the white mark, the app's name and a short line.
          BlueTop(
            bottomPad: 48,
            child: Padding(
              padding: EdgeInsets.fromLTRB(sc.s(8), (h * 0.05).clamp(12.0, 50.0), 0, 0),
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 460),
                  // Full width, so the heading lines up with the sign-in card below.
                  child: SizedBox(width: double.infinity, child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Container(
                      width: sc.s(60),
                      height: sc.s(60),
                      decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(18)),
                      child: Icon(Icons.savings_outlined, color: Pal.brand, size: sc.s(32)),
                    ).animate().scale(duration: 500.ms, curve: Curves.easeOutBack),
                    const SizedBox(height: 22),
                    Text(t('login.welcome'), style: Txt.sub.copyWith(fontSize: sc.s(TypeScale.body), color: OnBlue.soft)).animate().fadeIn(delay: 120.ms),
                    const SizedBox(height: 2),
                    Text(t('app.name'), style: Txt.page.copyWith(fontSize: sc.s(TypeScale.hero), color: Colors.white, fontWeight: FontWeight.w700))
                        .animate().fadeIn(delay: 180.ms).slideY(begin: 0.15),
                    const SizedBox(height: 4),
                    Text(t('app.tagline'), style: Txt.sub.copyWith(fontSize: sc.s(TypeScale.small), color: OnBlue.soft)).animate().fadeIn(delay: 240.ms),
                  ])),
                ),
              ),
            ),
          ),
          WhiteSheet(padding: const EdgeInsets.only(top: 26), child: Column(children: [
          Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 460),
                child: Padding(
                  padding: EdgeInsets.symmetric(horizontal: sc.pad + 4),
                  child: Container(
                    padding: EdgeInsets.all(sc.s(20)),
                    decoration: BoxDecoration(
                      color: Pal.surface,
                      borderRadius: BorderRadius.circular(18),
                      border: Border.all(color: Pal.line),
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
          Padding(
            padding: const EdgeInsets.fromLTRB(0, 24, 0, 20),
            child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
              Icon(Icons.lock_rounded, size: 14, color: Pal.ink3),
              const SizedBox(width: 6),
              Text(t('login.secure'), style: Txt.meta),
            ]),
          ),
          ])),
        ]),
      ),
    );
  }

}

/// A gentle wave along the bottom of the welcome band.
