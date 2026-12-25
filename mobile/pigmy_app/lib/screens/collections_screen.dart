// Collections for a day: a blue card with the branch's total and my share
// (ring), every agent's amount as animated bars, and "View collections",
// which opens the full list with search and filters (collections_list_screen).
// Tapping an agent's bar opens that list for the agent. Collections still
// waiting on this phone show at the top. Pull to refresh; live updates reload
// it while the tab is shown.

import 'package:flutter/material.dart';
import 'package:flutter_animate/flutter_animate.dart';
import '../core/api.dart';
import '../core/i18n.dart';
import '../core/money.dart';
import '../core/queue.dart';
import '../ui/responsive.dart';
import '../ui/theme.dart';
import '../ui/widgets.dart';
import 'collections_list_screen.dart';
import 'shell.dart';

class CollectionsScreen extends StatefulWidget {
  final TabArgs args;
  const CollectionsScreen({super.key, required this.args});
  @override
  State<CollectionsScreen> createState() => _CollectionsScreenState();
}

class _CollectionsScreenState extends State<CollectionsScreen> with LiveTab {
  @override
  TabArgs get args => widget.args;

  DateTime _day = DateTime.now();
  bool _loaded = false;
  List<Map<String, dynamic>> _agents = [];
  int _branchCount = 0;
  double _branchAmount = 0, _myAmount = 0;
  String? _error;
  int _seq = 0;

  @override
  void didUpdateWidget(CollectionsScreen old) {
    super.didUpdateWidget(old);
    tabChanged(old.args);
  }

  bool get _isToday => isoDay(_day) == isoDay(DateTime.now());

  @override
  Future<void> reload() => _load();

  /// Only the day's totals and the split by agent; the list itself is on
  /// the View collections page.
  Future<void> _load() async {
    final seq = ++_seq;
    try {
      final d = await Api.instance.collections(date: isoDay(_day), mine: false, limit: 1);
      if (seq != _seq || !mounted) return;
      setState(() {
        if (d['agents'] is List) {
          _agents = (d['agents'] as List).map((e) => Map<String, dynamic>.from(e)).toList();
          _branchCount = (d['branch']?['count'] ?? 0) as int;
          _branchAmount = numOf(d['branch']?['amount']);
          final me = Api.instance.staff?.id;
          _myAmount = numOf(_agents.where((a) => a['userId'] == me).firstOrNull?['amount']);
        }
        _error = null;
        _loaded = true;
      });
    } on ApiError catch (e) {
      if (seq == _seq && mounted) setState(() => _error = e.message);
    }
  }

  void _openList({String? agentId}) => Navigator.of(context).push(MaterialPageRoute(
        builder: (_) => CollectionsListScreen(day: _day, agentId: agentId, agents: _agents),
      ));

  void _setDay(DateTime d) {
    if (d.isAfter(DateTime.now())) return;
    setState(() {
      _day = d;
      _loaded = false;
    });
    _load();
  }

  @override
  Widget build(BuildContext context) {
    final sc = Screen.of(context);
    return Scaffold(
      body: SafeArea(
        bottom: false,
        child: RefreshIndicator(
          onRefresh: _load,
          child: ListView(physics: const AlwaysScrollableScrollPhysics(), padding: sc.page(top: 12, bottom: 24), children: [
            Text(t('collections.title'), style: TextStyle(fontSize: sc.s(TypeScale.page), fontWeight: FontWeight.w800, color: Pal.ink)),
            Text(t('collections.subtitle'), style: Txt.sub),
            const SizedBox(height: 12),
            _dayStrip(),
            const SizedBox(height: 12),
            _pending(),
            if (!_loaded && _error == null) ...[
              const Skeleton(height: 150, radius: 24),
              const SizedBox(height: 14),
              const SkeletonRows(count: 4),
            ] else if (_error != null)
              ErrorBox(_error!, onRetry: _load)
            else ...[
              _hero(sc),
              // Right under the day's card so it is on screen on small phones too.
              const SizedBox(height: 12),
              _viewAll(),
              if (_agents.isNotEmpty) ...[
                SectionTitle(t('collections.by_agent').toUpperCase()),
                _board(),
              ],
            ],
          ]),
        ),
      ),
    );
  }

  /// The last 7 days as chips; the calendar for older days.
  Widget _dayStrip() {
    final today = DateTime.now();
    final days = [for (var i = 6; i >= 0; i--) DateTime(today.year, today.month, today.day).subtract(Duration(days: i))];
    return SizedBox(
      height: 64,
      child: Row(children: [
        Expanded(
          child: ListView(scrollDirection: Axis.horizontal, reverse: true, children: [
            for (final d in days.reversed)
              Padding(
                padding: const EdgeInsets.only(left: 8),
                child: _dayChip(d, isoDay(d) == isoDay(_day)),
              ),
          ]),
        ),
        const SizedBox(width: 8),
        IconButton.filledTonal(
          tooltip: t('collections.pick_day'),
          onPressed: () async {
            final p = await showDatePicker(context: context, initialDate: _day, firstDate: DateTime(2020), lastDate: DateTime.now());
            if (p != null) _setDay(p);
          },
          icon: const Icon(Icons.calendar_month_rounded),
        ),
      ]),
    );
  }

  Widget _dayChip(DateTime d, bool on) => GestureDetector(
        onTap: () => _setDay(d),
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 220),
          curve: Curves.easeOutCubic,
          width: 52,
          decoration: BoxDecoration(
            color: on ? Pal.brand : Pal.surface,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: on ? Pal.brand : Pal.line),
            boxShadow: on ? [BoxShadow(color: Pal.brand.withValues(alpha: 0.3), blurRadius: 12, offset: const Offset(0, 5))] : null,
          ),
          child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
            Text(weekdayShort(isoDay(d)), style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: on ? Colors.white70 : Pal.ink3)),
            Text('${d.day}', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: on ? Colors.white : Pal.ink)),
          ]),
        ),
      );

  /// The day's total for everyone, and under it what I collected myself.
  Widget _hero(Screen sc) {
    final me = Api.instance.staff?.id;
    final myCount = _agents.where((a) => a['userId'] == me).firstOrNull?['count'] ?? 0;
    return Container(
      padding: EdgeInsets.all(sc.s(18)),
      decoration: BoxDecoration(
        gradient: const LinearGradient(colors: [Color(0xFF2952FF), Color(0xFF1B36A8)], begin: Alignment.topLeft, end: Alignment.bottomRight),
        borderRadius: BorderRadius.circular(24),
        boxShadow: [BoxShadow(color: Pal.brand.withValues(alpha: 0.25), blurRadius: 22, offset: const Offset(0, 10))],
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text((_isToday ? t('collections.today') : dayText(_day)).toUpperCase(), style: Txt.section.copyWith(color: Colors.white70)),
        const SizedBox(height: 6),
        FittedBox(
          fit: BoxFit.scaleDown,
          alignment: Alignment.centerLeft,
          child: CountUpMoney(_branchAmount, style: TextStyle(color: Colors.white, fontSize: sc.s(TypeScale.hero), fontWeight: FontWeight.w800)),
        ),
        const SizedBox(height: 4),
        Text(t('collections.hero_note', {'n': _branchCount, 'agents': _agents.length}), style: const TextStyle(color: Colors.white70, fontSize: 12.5)),
        const SizedBox(height: 14),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(14)),
          child: Row(children: [
            const Icon(Icons.person_rounded, color: Colors.white, size: 18),
            const SizedBox(width: 8),
            Text(t('collections.you_label'), style: const TextStyle(color: Colors.white70, fontSize: 12.5, fontWeight: FontWeight.w600)),
            const SizedBox(width: 10),
            Expanded(
              child: Text('${money(_myAmount)} · ${t('home.receipts', {'n': myCount})}',
                  maxLines: 1, overflow: TextOverflow.ellipsis, textAlign: TextAlign.right,
                  style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 13.5)),
            ),
          ]),
        ),
      ]),
    ).animate().fadeIn(duration: 300.ms).slideY(begin: 0.06);
  }

  /// Every agent's amount for the day as a bar, longest first; mine in blue.
  Widget _board() {
    final top = _agents.isEmpty ? 1.0 : numOf(_agents.first['amount']).clamp(1, double.infinity).toDouble();
    final me = Api.instance.staff?.id;
    return SoftCard(
      child: Column(children: [
        for (var i = 0; i < _agents.length; i++)
          InkWell(
            borderRadius: BorderRadius.circular(12),
            onTap: () => _openList(agentId: '${_agents[i]['userId']}' == '${Api.instance.staff?.id}' ? null : '${_agents[i]['userId']}'),
            child: Padding(
            padding: EdgeInsets.only(bottom: i == _agents.length - 1 ? 0 : 14),
            child: Row(children: [
              Avatar('${_agents[i]['name'] ?? ''}', size: 36),
              const SizedBox(width: 10),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(children: [
                    Expanded(
                      child: Text(
                        _agents[i]['userId'] == me ? t('collections.you', {'name': '${_agents[i]['name'] ?? ''}'}) : '${_agents[i]['name'] ?? ''}',
                        maxLines: 1, overflow: TextOverflow.ellipsis, style: Txt.title,
                      ),
                    ),
                    Text(money(_agents[i]['amount']), style: Txt.figure),
                  ]),
                  const SizedBox(height: 6),
                  ClipRRect(
                    borderRadius: BorderRadius.circular(6),
                    child: TweenAnimationBuilder<double>(
                      key: ValueKey('${isoDay(_day)}-${_agents[i]['userId']}-${_agents[i]['amount']}'),
                      tween: Tween(begin: 0, end: numOf(_agents[i]['amount']) / top),
                      duration: Duration(milliseconds: 600 + i * 80),
                      curve: Curves.easeOutCubic,
                      builder: (_, v, __) => LinearProgressIndicator(
                        value: v,
                        minHeight: 8,
                        backgroundColor: Pal.line,
                        color: _agents[i]['userId'] == me ? Pal.brand : const Color(0xFF8FA6FF),
                      ),
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(t('home.receipts', {'n': _agents[i]['count'] ?? 0}), style: Txt.meta),
                ]),
              ),
            ]),
          ),
          ),
      ]),
    );
  }

  /// Opens the full list (search, periods, agents, 10 at a time).
  Widget _viewAll() => SoftCard(
        padding: EdgeInsets.zero,
        onTap: _openList,
        child: ListTile(
          leading: Container(
            padding: const EdgeInsets.all(8),
            decoration: BoxDecoration(color: Pal.brandSoft, shape: BoxShape.circle),
            child: const Icon(Icons.receipt_long_rounded, color: Pal.brand, size: 20),
          ),
          title: Text(t('collections.view'), style: Txt.title),
          subtitle: Text(t('collections.view_sub'), style: Txt.sub),
          trailing: Icon(Icons.chevron_right_rounded, color: Pal.ink3),
        ),
      ).animate().fadeIn(duration: 300.ms);

  /// Collections still on the phone: a banner that opens the Waiting page.
  Widget _pending() => const PendingBanner();
}
