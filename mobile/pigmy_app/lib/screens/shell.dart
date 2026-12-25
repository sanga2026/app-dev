// The four tabs after sign-in. A tab is built the first time it is opened
// (not all at start), keeps its scroll position after that, refreshes when
// it is shown again, and reloads on live updates only while on screen.

import 'package:flutter/material.dart';
import '../ui/theme.dart';
import '../core/api.dart';
import '../core/i18n.dart';
import '../core/live.dart';
import '../core/queue.dart';
import 'collections_screen.dart';
import 'home_screen.dart';
import 'members_screen.dart';
import 'profile_screen.dart';
import '../ui/widgets.dart';

/// What a tab gets from the shell.
class TabArgs {
  final bool active;
  final void Function(int tab) goTo;
  const TabArgs({required this.active, required this.goTo});
}

/// Mixin for a tab's state: implement [reload]; it runs on first build, each
/// time the tab is shown again, on live updates while shown, and after a
/// collection is posted.
/// Lets a tab know when a page pushed over it is closed again.
final RouteObserver<ModalRoute<void>> routeObserver = RouteObserver<ModalRoute<void>>();

mixin LiveTab<W extends StatefulWidget> on State<W> implements RouteAware {
  TabArgs get args;
  Future<void> reload();
  bool _stale = false;
  ModalRoute<void>? _route;

  // Only the tab on screen reloads. Hidden behind another page, it notes that
  // it is out of date and reloads once when that page is closed.
  void _onTick() {
    if (!mounted || !args.active) return;
    if (_route != null && !_route!.isCurrent) {
      _stale = true;
      return;
    }
    reload();
  }

  @override
  void didPopNext() {
    if (_stale && mounted && args.active) {
      _stale = false;
      reload();
    }
  }

  @override
  void didPush() {}
  @override
  void didPop() {}
  @override
  void didPushNext() {}

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final r = ModalRoute.of(context);
    if (r != null && r != _route) {
      if (_route != null) routeObserver.unsubscribe(this);
      _route = r;
      routeObserver.subscribe(this, r);
    }
  }

  @override
  void initState() {
    super.initState();
    Live.instance.tick.addListener(_onTick);
    OfflineQueue.instance.sentTick.addListener(_onTick);
    WidgetsBinding.instance.addPostFrameCallback((_) => reload());
  }

  void tabChanged(TabArgs old) {
    if (!old.active && args.active) reload();
  }

  @override
  void dispose() {
    routeObserver.unsubscribe(this);
    Live.instance.tick.removeListener(_onTick);
    OfflineQueue.instance.sentTick.removeListener(_onTick);
    super.dispose();
  }
}

class Shell extends StatefulWidget {
  const Shell({super.key});
  @override
  State<Shell> createState() => _ShellState();
}

class _ShellState extends State<Shell> {
  int _tab = 0;
  final _seen = <int>{0};

  void _go(int i) => setState(() {
        _tab = i;
        _seen.add(i);
      });

  Widget _page(int i) {
    if (!_seen.contains(i)) return const SizedBox.shrink();
    final a = TabArgs(active: _tab == i, goTo: _go);
    return switch (i) {
      0 => HomeScreen(args: a),
      1 => MembersScreen(args: a),
      2 => CollectionsScreen(args: a),
      _ => ProfileScreen(args: a),
    };
  }

  @override
  Widget build(BuildContext context) => ValueListenableBuilder(
        valueListenable: appLanguage,
        builder: (_, __, ___) => PopScope(
          // Back on another tab returns to Home first.
          canPop: _tab == 0,
          onPopInvokedWithResult: (did, _) {
            if (!did) _go(0);
          },
          child: Scaffold(
            // While offline a strip sits under the status bar and the pages
            // give up their own top padding to it. The tree keeps its shape, so
            // the tabs keep their state when the strip comes and goes.
            body: ValueListenableBuilder<bool>(
              valueListenable: Api.instance.reachable,
              child: IndexedStack(index: _tab, children: [for (var i = 0; i < 4; i++) TickerMode(enabled: i == _tab, child: _page(i))]),
              builder: (ctx, on, pages) => Column(children: [
                Padding(padding: EdgeInsets.only(top: on ? 0 : MediaQuery.of(ctx).viewPadding.top), child: const OfflineStrip()),
                Expanded(child: MediaQuery.removePadding(context: ctx, removeTop: !on, child: pages!)),
              ]),
            ),
            // A hairline above the bar instead of a shadow.
            bottomNavigationBar: DecoratedBox(
              decoration: BoxDecoration(border: Border(top: BorderSide(color: Pal.line))),
              child: NavigationBar(
              selectedIndex: _tab,
              onDestinationSelected: _go,
              height: 66,
              destinations: [
                NavigationDestination(icon: const Icon(Icons.space_dashboard_outlined), selectedIcon: const Icon(Icons.space_dashboard_rounded), label: t('nav.home')),
                NavigationDestination(icon: const Icon(Icons.people_outline_rounded), selectedIcon: const Icon(Icons.people_rounded), label: t('nav.members')),
                NavigationDestination(icon: const Icon(Icons.receipt_long_outlined), selectedIcon: const Icon(Icons.receipt_long_rounded), label: t('nav.collections')),
                NavigationDestination(icon: const Icon(Icons.person_outline_rounded), selectedIcon: const Icon(Icons.person_rounded), label: t('nav.profile')),
              ],
              ),
            ),
          ),
        ),
      );
}
