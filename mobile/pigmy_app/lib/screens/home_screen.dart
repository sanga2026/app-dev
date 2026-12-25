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
import '../core/queue.dart';
import '../ui/frame.dart';
import '../ui/responsive.dart';
import '../ui/theme.dart';
import '../ui/widgets.dart';
import 'collect_sheet.dart';
import 'member_screen.dart';
import 'collections_list_screen.dart';
import 'members_screen.dart';
import 'shell.dart';
import 'help_sheet.dart';
import 'waiting_screen.dart';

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
    final me = Map<String, dynamic>.from(d?['me'] ?? {});
    final br = Map<String, dynamic>.from(d?['branch'] ?? {});
    final mine = (br['myAccounts'] ?? 0) as int;
    final myPending = (me['pending'] ?? 0) as int;
    final visited = (mine - myPending).clamp(0, mine);
    return Scaffold(
      body: BlueScrollPage(
        onRefresh: reload,
        header: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          // Greeting on the left; the round profile circle on the right → Profile.
          Row(children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(t(_greetingKey()), style: Txt.sub.copyWith(color: OnBlue.soft)),
                const SizedBox(height: 2),
                Text(staff.firstName.isEmpty ? staff.name : staff.firstName,
                    maxLines: 1, overflow: TextOverflow.ellipsis, style: Txt.page.copyWith(color: Colors.white, fontSize: sc.s(TypeScale.page))),
              ]),
            ),
            const SizedBox(width: 10),
            _ProfileCircle(name: staff.name, size: sc.s(46), onTap: () => widget.args.goTo(3)),
          ]).animate().fadeIn(duration: 300.ms),
          const SizedBox(height: 6),
          Row(children: [
            Flexible(
              child: Text('${d?['branchName'] ?? ''}${d?['branchName'] != null ? ' · ' : ''}${dayText(DateTime.now())}',
                  maxLines: 1, overflow: TextOverflow.ellipsis, style: Txt.sub.copyWith(color: OnBlue.soft)),
            ),
            const SizedBox(width: 8),
            const LiveDot(onBlue: true),
          ]),
          const SizedBox(height: 16),
          SearchPill(controller: _q, onChanged: _onType, hint: t('home.search')),
          _suggestions(),
          const SizedBox(height: 22),
          // What I collected today, big and white; the bar fills to how many
          // of my customers I have visited.
          if (d == null && _error == null)
            const Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Skeleton(height: 12, width: 140, radius: 6, onBlue: true),
              SizedBox(height: 12),
              Skeleton(height: 38, width: 180, radius: 10, onBlue: true),
            ])
          else if (d != null) ...[
            BlueFigure(
              label: t('home.today'),
              figure: CountUpMoney(numOf(me['amount']), style: Txt.hero.copyWith(fontSize: sc.s(TypeScale.hero + 8), color: Colors.white, fontWeight: FontWeight.w700)),
              under: Semantics(
                button: true,
                label: '${t('nav.collections')} ${t('home.receipts', {'n': me['count'] ?? 0})}',
                child: InkWell(
                  onTap: () => _openList(who: 'mine'),
                  child: Row(mainAxisSize: MainAxisSize.min, children: [
                    Text(t('home.receipts', {'n': me['count'] ?? 0}), style: Txt.sub.copyWith(color: OnBlue.soft)),
                    const Icon(Icons.chevron_right_rounded, size: 18, color: OnBlue.soft),
                  ]),
                ),
              ),
            ),
            if (mine > 0) ...[
              const SizedBox(height: 16),
              Semantics(
                button: true,
                label: '${t('nav.members')} $visited / $mine',
                child: InkWell(
                  onTap: () => _openMembers('MINE'),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    BlueBar(mine == 0 ? 0 : visited / mine),
                    const SizedBox(height: 6),
                    Text(myPending > 0 ? t('home.visited_left', {'n': visited, 'm': mine, 'left': myPending}) : t('home.visited', {'n': visited, 'm': mine}),
                        style: Txt.meta.copyWith(color: OnBlue.soft)),
                  ]),
                ),
              ),
            ],
          ],
        ]),
        children: [
          const PendingBanner(),
          if (d == null && _error != null)
            ErrorBox(_error!, onRetry: reload)
          else if (d == null)
            _skeleton()
          else
            ..._body(d, sc),
        ],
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

  Widget _skeleton() => Column(children: const [
        SizedBox(height: 16),
        Skeleton(height: 80, radius: 18),
        SizedBox(height: 28),
        Skeleton(height: 12, width: 120),
        SizedBox(height: 12),
        Skeleton(height: 200, radius: 18),
      ]);

  List<Widget> _body(Map<String, dynamic> d, Screen sc) {
    final me = Map<String, dynamic>.from(d['me'] ?? {});
    final br = Map<String, dynamic>.from(d['branch'] ?? {});
    final last7 = ((d['last7'] as List?) ?? []).map((e) => Map<String, dynamic>.from(e)).toList();
    final agents = ((d['agents'] as List?) ?? []).map((e) => Map<String, dynamic>.from(e)).toList();
    final myPending = (me['pending'] ?? 0) as int;
    return [
      // The things done most, as round buttons.
      QuickActions([
        QuickAction(icon: Icons.add_rounded, label: t('qa.collect'), badge: myPending, onTap: () => _openMembers(myPending > 0 ? 'PENDING' : null)),
        // Collections saved on this phone and not yet sent show as the badge.
        ValueListenableBuilder<List<PendingCollection>>(
          valueListenable: OfflineQueue.instance.items,
          builder: (_, list, __) => QuickAction(
            icon: Icons.cloud_sync_rounded,
            label: t('qa.sync'),
            tint: const Color(0xFFE68A00),
            badge: list.length,
            onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const WaitingScreen())),
          ),
        ),
        QuickAction(icon: Icons.help_outline_rounded, label: t('qa.help'), tint: const Color(0xFF7B5CF5), onTap: () => showHelpSheet(context)),
      ]),

      // The branch today, in the order staff asked for: today, still to
      // visit, this month, money held. Every row opens its list.
      SectionTitle(t('home.branch_today').toUpperCase()),
      SoftCard(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
        child: Column(children: [
          KvRow(t('home.branch_today'), money(br['amount']), icon: Icons.today_rounded, note: t('home.receipts', {'n': br['count'] ?? 0}), onTap: () => _openList(who: 'all')),
          Divider(color: Pal.line, indent: 54),
          KvRow(t('home.pending_today'), '${br['pending'] ?? 0}', icon: Icons.directions_walk_rounded,
              tint: (br['pending'] ?? 0) == 0 ? Pal.good : const Color(0xFFE68A00),
              valueColor: (br['pending'] ?? 0) == 0 ? Pal.good : Pal.warn,
              note: t('home.of_members', {'n': br['accounts'] ?? 0}), onTap: () => _openMembers('PENDING')),
          Divider(color: Pal.line, indent: 54),
          KvRow(t('home.this_month'), money(br['monthAmount']), icon: Icons.calendar_month_rounded, tint: const Color(0xFF7B5CF5),
              note: t('home.receipts', {'n': br['monthCount'] ?? 0}), onTap: () => _openList(who: 'all', month: true)),
          Divider(color: Pal.line, indent: 54),
          KvRow(t('home.held'), money(br['held']), icon: Icons.savings_rounded, tint: const Color(0xFF0E9F8E),
              note: t('home.in_pigmy', {'n': br['accounts'] ?? 0}), onTap: () => _openMembers('ALL')),
        ]),
      ).animate().fadeIn(delay: 160.ms, duration: 350.ms).slideY(begin: 0.05),
      SectionTitle(t('home.week').toUpperCase()),
      SoftCard(child: WeekBars(days: last7, onOpen: (d) => _openList(who: 'all', day: d))).animate().fadeIn(delay: 200.ms, duration: 350.ms),
      if (agents.isNotEmpty) ...[
        SectionTitle(t('home.agents').toUpperCase(), trailing: TextButton(onPressed: () => widget.args.goTo(2), child: Text(t('home.see_all')))),
        // Each agent with a bar for their share of the branch today.
        SoftCard(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
          child: Column(children: [
            for (var i = 0; i < agents.take(3).length; i++)
              InkWell(
                onTap: () => _openList(who: agents[i]['userId'] == Api.instance.staff?.id ? 'mine' : '${agents[i]['userId']}', agents: agents),
                child: Container(
                  padding: const EdgeInsets.symmetric(vertical: 12),
                  decoration: BoxDecoration(border: i == 2 || i == agents.length - 1 ? null : Border(bottom: BorderSide(color: Pal.line))),
                  child: Row(children: [
                    Avatar('${agents[i]['name'] ?? ''}', size: 40),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Row(children: [
                          Expanded(child: Text('${agents[i]['name'] ?? '-'}', maxLines: 1, overflow: TextOverflow.ellipsis, style: Txt.title)),
                          Text(money(agents[i]['amount']), style: Txt.figure.copyWith(fontWeight: FontWeight.w600)),
                        ]),
                        const SizedBox(height: 6),
                        ClipRRect(
                          borderRadius: BorderRadius.circular(4),
                          child: TweenAnimationBuilder<double>(
                            tween: Tween(begin: 0, end: numOf(br['amount']) <= 0 ? 0 : (numOf(agents[i]['amount']) / numOf(br['amount'])).clamp(0, 1).toDouble()),
                            duration: 900.ms,
                            curve: Curves.easeOutCubic,
                            builder: (_, v, __) => LinearProgressIndicator(value: v, minHeight: 5, backgroundColor: Pal.field, color: Pal.brand),
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(t('home.receipts', {'n': agents[i]['count'] ?? 0}), style: Txt.meta),
                      ]),
                    ),
                  ]),
                ),
              ),
          ]),
        ).animate().fadeIn(delay: 260.ms, duration: 350.ms),
      ],
      const SizedBox(height: 24),
    ];
  }
}

/// The round profile circle at the top right: solid blue, white initials.
class _ProfileCircle extends StatelessWidget {
  final String name;
  final double size;
  final VoidCallback onTap;
  const _ProfileCircle({required this.name, required this.size, required this.onTap});
  @override
  Widget build(BuildContext context) => Semantics(
        button: true,
        label: t('nav.profile'),
        child: Material(
          color: Colors.white,
          shape: const CircleBorder(),
          child: InkWell(
            customBorder: const CircleBorder(),
            onTap: onTap,
            child: SizedBox(
              width: size,
              height: size,
              child: Center(child: Text(Avatar.initials(name), style: TextStyle(color: Pal.brand, fontSize: size * 0.4, fontWeight: FontWeight.w700))),
            ),
          ),
        ),
      );
}
