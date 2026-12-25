// Pigmy Collect: the branch agent's app for door-step daily deposits.
// Android, iOS and web from one code base; talks to the Banking OS API.

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'core/api.dart';
import 'core/i18n.dart';
import 'core/live.dart';
import 'core/queue.dart';
import 'screens/login_screen.dart';
import 'screens/shell.dart';
import 'screens/welcome_screen.dart';
import 'ui/responsive.dart';
import 'ui/scroll.dart';
import 'ui/theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // Screen readers on the web build (also lets automated screen tests find buttons).
  if (kIsWeb) SemanticsBinding.instance.ensureSemantics();
  await initializeDateFormatting();
  await Api.instance.init();
  runApp(const PigmyApp());
}

class PigmyApp extends StatefulWidget {
  const PigmyApp({super.key});
  @override
  State<PigmyApp> createState() => _PigmyAppState();
}

class _PigmyAppState extends State<PigmyApp> with WidgetsBindingObserver {
  // The three welcome slides show once per phone, before the first sign-in.
  bool _welcomeSeen = Api.instance.prefs.getBool('welcome.seen') == true;

  @override
  void initState() {
    super.initState();
    Api.instance.signedIn.addListener(_onSession);
    _onSession();
    WidgetsBinding.instance.addObserver(this);
    appTheme.addListener(_applyTheme);
    _applyTheme();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    appTheme.removeListener(_applyTheme);
    super.dispose();
  }

  /// The phone switched light/dark: follow it when the agent chose "as the phone".
  @override
  void didChangePlatformBrightness() => _applyTheme();

  /// Works out light or dark and repaints every screen, because the colours
  /// are read when each piece is drawn (not fixed when the app is built).
  void _applyTheme() {
    final phoneDark = WidgetsBinding.instance.platformDispatcher.platformBrightness == Brightness.dark;
    final dark = switch (appTheme.value) { 'dark' => true, 'light' => false, _ => phoneDark };
    if (dark == Pal.dark && mounted) return;
    Pal.dark = dark;
    if (!mounted) return;
    setState(() {});
    void all(Element e) {
      e.markNeedsBuild();
      e.visitChildren(all);
    }
    (context as Element).visitChildren(all);
  }

  void _onSession() {
    if (Api.instance.signedIn.value) {
      OfflineQueue.instance.load();
      OfflineQueue.instance.flush();
      Live.instance.start();
    } else {
      Live.instance.stop();
      OfflineQueue.instance.stop();
    }
    if (mounted) setState(() {});
  }

  @override
  Widget build(BuildContext context) => ValueListenableBuilder(
        valueListenable: appLanguage,
        builder: (_, __, ___) => MaterialApp(
          title: t('app.name'),
          debugShowCheckedModeBanner: false,
          theme: buildTheme(),
          scrollBehavior: const AppScrollBehavior(),
          navigatorObservers: [routeObserver],
          // A phone-sized column on wide screens, text size kept in a safe range
          // (the rider app's MobileFrame).
          builder: (ctx, child) => PhoneFrame(background: Pal.frame, surface: Pal.bg, child: child!),
          home: Api.instance.signedIn.value
              ? const Shell(key: ValueKey('shell'))
              : !_welcomeSeen
                  ? WelcomeScreen(
                      key: const ValueKey('welcome'),
                      onDone: () {
                        Api.instance.prefs.setBool('welcome.seen', true);
                        setState(() => _welcomeSeen = true);
                      },
                    )
                  : const LoginScreen(key: ValueKey('login')),
        ),
      );
}
