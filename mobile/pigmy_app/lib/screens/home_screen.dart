// Home: greeting with the round profile picture (opens Profile), a search box
// that suggests the branch's pigmy members as you type (tap one to collect
// in a sheet), today's total with a "members visited" ring, quick tiles,
// the last 7 days, agents today and my latest collections. Shimmer
// placeholders while it loads; live updates keep it current.

import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_animate/flutter_animate.dart';
import '../core/api.dart';
import '../core/i18n.dart';
import '../core/money.dart';
import '../ui/responsive.dart';
import '../ui/theme.dart';
import '../ui/widgets.dart';
import 'collect_sheet.dart';
import 'member_screen.dart';
import 'collections_list_screen.dart';
import 'members_screen.dart';
import 'shell.dart';

class HomeScreen extends StatefulWidget {
  final TabArgs args;
  const HomeScreen({super.key, required this.args});
  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> with LiveTab {
  @override
  TabArgs get args => widget.args;

  Map<String, dynamic>? _data;
  String? _error;
  bool _loading = false;

  // Search
  final _q = TextEditingController();
  Timer? _debounce;
  List<Map<String, dynamic>> _hits = [];
  bool _searching = false;
  int _seq = 0;

  @override
  void didUpdateWidget(HomeScreen old) {
    super.didUpdateWidget(old);
    tabChanged(old.args);
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _q.dispose();
    super.dispose();
  }

  @override
  Future<void> reload() async {
    if (_loading) return;
    _loading = true;
    try {
      final d = await Api.instance.summary();
      if (mounted) setState(() {
        _data = d;
        _error = null;
      });
    } on ApiError catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      _loading = false;
    }
    if (_q.text.trim().isNotEmpty) _search();
  }

  void _onType(String _) {
    _debounce?.cancel();
    if (_q.text.trim().isEmpty) {
      setState(() {
        _hits = [];
        _searching = false;
      });
      return;
    }
    setState(() => _searching = true);
    _debounce = Timer(const Duration(milliseconds: 300), _search);
  }

  Future<void> _search() async {
    final seq = ++_seq;
    try {
      final d = await Api.instance.accounts(search: _q.text.trim(), limit: 6);
      if (seq != _seq || !mounted) return;
      setState(() {
        _hits = ((d['items'] as List?) ?? []).map((e) => Map<String, dynamic>.from(e)).toList();
        _searching = false;
      });
    } on ApiError catch (e) {
      if (seq != _seq || !mounted) return;
      // No signal: search the members saved on this phone instead.
      setState(() {
        if (e.network) _hits = Api.instance.searchSaved(_q.text, limit: 6);
        _searching = false;
      });
    }
  }

  Future<void> _collect(Map<String, dynamic> m) async {
    FocusScope.of(context).unfocus();
    await showCollectSheet(context, m);
  }

  /// The full collections list, opened on a day (today if none) or this
  /// month, for me, everyone ('all') or one agent.
  void _openList({required String who, DateTime? day, bool month = false, List<Map<String, dynamic>> agents = const []}) =>
      Navigator.of(context).push(MaterialPageRoute(
        builder: (_) => CollectionsListScreen(day: day, agentId: who, month: month, agents: agents),
      ));

  void _openMembers(String? preset) {
    MembersScreen.preset.value = preset;
    widget.args.goTo(1);
  }

  @override
  Widget build(BuildContext context) {
    final staff = Api.instance.staff!;
    final sc = Screen.of(context);
    final d = _data;
    return Scaffold(
      body: SafeArea(
        bottom: false,
        child: RefreshIndicator(
          onRefresh: reload,
          child: ListView(physics: const AlwaysScrollableScrollPhysics(), padding: sc.page(top: 14), children: [
            // Greeting + round avatar → Profile
            Row(children: [
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(t(_greetingKey()), style: Txt.sub.copyWith(fontSize: 13, fontWeight: FontWeight.w600)),
                  Text(staff.firstName.isEmpty ? staff.name : staff.firstName,
                      maxLines: 1, overflow: TextOverflow.ellipsis, style: Txt.page.copyWith(fontSize: sc.s(TypeScale.page))),
                  const SizedBox(height: 2),
                  Row(children: [
                    Flexible(
                      child: Text('${d?['branchName'] ?? ''}${d?['branchName'] != null ? ' · ' : ''}${dayText(DateTime.now())}',
                          maxLines: 1, overflow: TextOverflow.ellipsis, style: Txt.sub),
                    ),
                    const SizedBox(width: 8),
                    const LiveDot(),
                  ]),
                ]),
              ),
              const SizedBox(width: 10),
              Avatar(staff.name, size: sc.s(48), onTap: () => widget.args.goTo(3)),
            ]).animate().fadeIn(duration: 300.ms),
            const SizedBox(height: 16),
            SearchPill(controller: _q, onChanged: _onType, hint: t('home.search')),
            _suggestions(),
            const SizedBox(height: 14),
            const PendingBanner(),
            if (d == null && _error != null)
              ErrorBox(_error!, onRetry: reload)
            else if (d == null)
              _skeleton()
            else
              ..._body(d, sc),
          ]),
        ),
      ),
    );
  }

  String _greetingKey() {
    final h = DateTime.now().hour;
    return h < 12 ? 'home.morning' : (h < 17 ? 'home.afternoon' : 'home.evening');
  }

  Widget _suggestions() => AnimatedSize(
        duration: const Duration(milliseconds: 260),
        curve: Curves.easeOutCubic,
        child: _q.text.trim().isEmpty
            ? const SizedBox(width: double.infinity)
            : Padding(
                padding: const EdgeInsets.only(top: 10),
                child: SoftCard(
                  padding: const EdgeInsets.symmetric(vertical: 6),
                  child: _searching && _hits.isEmpty
                      ? const Padding(padding: EdgeInsets.all(12), child: Column(children: [Skeleton(height: 14), SizedBox(height: 10), Skeleton(height: 14, width: 180)]))
                      : _hits.isEmpty
                          ? Padding(padding: const EdgeInsets.all(16), child: Text(t('members.empty'), style: Txt.body))
                          : Column(children: [
                              for (var i = 0; i < _hits.length; i++)
                                ListTile(
                                  onTap: () => _collect(_hits[i]),
                                  leading: Avatar('${_hits[i]['customerName'] ?? ''}', size: 38, done: numOf(_hits[i]['collectedToday']) > 0),
                                  title: Text('${_hits[i]['customerName'] ?? ''}', maxLines: 1, overflow: TextOverflow.ellipsis, style: Txt.title),
                                  subtitle: Text('${_hits[i]['accountNumber'] ?? ''} · ${money(_hits[i]['balance'])}', style: Txt.sub),
                                  trailing: IconButton(
                                    tooltip: t('members.details'),
                                    icon: Icon(Icons.info_outline_rounded, color: Pal.ink3),
                                    onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => MemberScreen(accountId: '${_hits[i]['accountId']}'))),
                                  ),
                                ).animate().fadeIn(delay: (40 * i).ms).slideX(begin: 0.05),
                              TextButton(onPressed: () => _openMembers(null), child: Text(t('home.see_all_members'))),
                            ]),
                ),
              ),
      );

  Widget _skeleton() => Column(children: [
        const Skeleton(height: 170, radius: 26),
        const SizedBox(height: 12),
        Row(children: const [Expanded(child: Skeleton(height: 110, radius: 20)), SizedBox(width: 10), Expanded(child: Skeleton(height: 110, radius: 20))]),
        const SizedBox(height: 12),
        const Skeleton(height: 170, radius: 20),
      ]);

  List<Widget> _body(Map<String, dynamic> d, Screen sc) {
    final me = Map<String, dynamic>.from(d['me'] ?? {});
    final br = Map<String, dynamic>.from(d['branch'] ?? {});
    final last7 = ((d['last7'] as List?) ?? []).map((e) => Map<String, dynamic>.from(e)).toList();
    final agents = ((d['agents'] as List?) ?? []).map((e) => Map<String, dynamic>.from(e)).toList();
    final mine = (br['myAccounts'] ?? 0) as int;
    final myPending = (me['pending'] ?? 0) as int;
    final visited = (mine - myPending).clamp(0, mine);
    return [
      // Today hero
      Container(
        padding: EdgeInsets.all(sc.s(20)),
        decoration: BoxDecoration(
          gradient: const LinearGradient(colors: [Color(0xFF2952FF), Color(0xFF1B36A8)], begin: Alignment.topLeft, end: Alignment.bottomRight),
          borderRadius: BorderRadius.circular(26),
          boxShadow: [BoxShadow(color: Pal.brand.withValues(alpha: 0.28), blurRadius: 26, offset: const Offset(0, 12))],
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(t('home.today'), style: const TextStyle(color: Colors.white70, fontWeight: FontWeight.w700, fontSize: 13)),
                const SizedBox(height: 6),
                CountUpMoney(numOf(me['amount']), style: TextStyle(color: Colors.white, fontSize: sc.s(TypeScale.hero + 6), fontWeight: FontWeight.w800, letterSpacing: -0.5)),
                Text(t('home.receipts', {'n': me['count'] ?? 0}), style: const TextStyle(color: Colors.white70, fontSize: 13)),
                if (mine > 0)
                  InkWell(
                    onTap: () => _openMembers('MINE'),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 4),
                      child: Row(mainAxisSize: MainAxisSize.min, children: [
                        Flexible(
                          child: Text(
                            myPending > 0 ? t('home.visited_left', {'n': visited, 'm': mine, 'left': myPending}) : t('home.visited', {'n': visited, 'm': mine}),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(color: Colors.white, fontSize: 12.5, fontWeight: FontWeight.w600),
                          ),
                        ),
                        const Icon(Icons.chevron_right_rounded, color: Colors.white, size: 18),
                      ]),
                    ),
                  ),
              ]),
            ),
            if (mine > 0)
              Semantics(
                button: true,
                label: t('home.visited', {'n': visited, 'm': mine}),
                excludeSemantics: true,
                child: GestureDetector(
                  onTap: () => _openMembers('MINE'),
                  child: ProgressRing(
                value: mine == 0 ? 0 : visited / mine,
                size: sc.s(72),
                center: Padding(
                  padding: const EdgeInsets.all(10),
                  child: FittedBox(
                    child: Text('$visited/$mine', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 16)),
                  ),
                ),
              ),
                ),
              ),
          ]),
          const SizedBox(height: 16),
          SizedBox(
            width: double.infinity,
            child: FilledButton.icon(
              style: FilledButton.styleFrom(backgroundColor: Colors.white, foregroundColor: Pal.brand),
              onPressed: () => _openMembers(myPending > 0 ? 'PENDING' : null),
              icon: const Icon(Icons.add_card_rounded),
              label: Text(myPending > 0 ? t('home.collect_pending', {'n': myPending}) : t('home.collect')),
            ),
          ),
        ]),
      ).animate().fadeIn(duration: 350.ms).slideY(begin: 0.06),
      const SizedBox(height: 12),
      TileRows(
        columns: sc.tiles,
        children: [
          // All four cards count everyone; the blue card above is the agent's own.
          StatTile(icon: Icons.account_balance_rounded, tint: const Color(0xFF0E9F6E), label: t('home.branch_today'), value: money(br['amount']),
              note: t('home.receipts', {'n': br['count'] ?? 0}), onTap: () => _openList(who: 'all')),
          StatTile(icon: Icons.pending_actions_rounded, tint: Pal.warn, label: t('home.pending_today'), value: '${br['pending'] ?? 0}',
              note: t('home.of_members', {'n': br['accounts'] ?? 0}), onTap: () => _openMembers('PENDING')),
          StatTile(icon: Icons.calendar_month_rounded, label: t('home.this_month'), value: money(br['monthAmount']),
              note: t('home.receipts', {'n': br['monthCount'] ?? 0}), onTap: () => _openList(who: 'all', month: true)),
          StatTile(icon: Icons.savings_rounded, tint: const Color(0xFF7C3AED), label: t('home.held'), value: money(br['held']),
              note: t('home.in_pigmy', {'n': br['accounts'] ?? 0}), onTap: () => _openMembers('ALL')),
        ],
      ).animate().fadeIn(delay: 120.ms, duration: 350.ms),
      SectionTitle(t('home.week').toUpperCase()),
      SoftCard(child: WeekBars(days: last7, onOpen: (d) => _openList(who: 'all', day: d))).animate().fadeIn(delay: 200.ms, duration: 350.ms),
      if (agents.isNotEmpty) ...[
        SectionTitle(t('home.agents').toUpperCase(), trailing: TextButton(onPressed: () => widget.args.goTo(2), child: Text(t('home.see_all')))),
        SoftCard(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: Column(children: [
            for (final a in agents.take(3))
              ListTile(
                onTap: () => _openList(who: a['userId'] == Api.instance.staff?.id ? 'mine' : '${a['userId']}', agents: agents),
                leading: Avatar('${a['name'] ?? ''}', size: 36),
                title: Text('${a['name'] ?? '-'}', style: Txt.title),
                subtitle: Text(t('home.receipts', {'n': a['count'] ?? 0}), style: Txt.sub),
                trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                  Text(money(a['amount']), style: Txt.figure),
                  Icon(Icons.chevron_right_rounded, color: Pal.ink3),
                ]),
              ),
          ]),
        ),
      ],
    ];
  }
}
