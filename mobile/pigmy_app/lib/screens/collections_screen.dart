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
import '../ui/frame.dart';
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
    final me = Api.instance.staff?.id;
    final myCount = _agents.where((a) => a['userId'] == me).firstOrNull?['count'] ?? 0;
    return Scaffold(
      body: BlueScrollPage(
        onRefresh: _load,
        header: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          BlueTitle(t('collections.title'), subtitle: t('collections.subtitle')),
          const SizedBox(height: 22),
          if (!_loaded && _error == null)
            const Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Skeleton(height: 12, width: 120, radius: 6, onBlue: true),
              SizedBox(height: 12),
              Skeleton(height: 38, width: 170, radius: 10, onBlue: true),
            ])
          else
            BlueFigure(
              label: _isToday ? t('collections.today') : dayText(_day),
              figure: CountUpMoney(_branchAmount, style: Txt.hero.copyWith(fontSize: sc.s(TypeScale.hero + 8), color: Colors.white, fontWeight: FontWeight.w700)),
              under: Wrap(spacing: 8, runSpacing: 8, children: [
                _pill(Icons.person_rounded, '${t('collections.you_label')} ${money(_myAmount)} · ${t('home.receipts', {'n': myCount})}'),
                _pill(Icons.groups_rounded, '${t('collections.hero_agents')} ${_agents.length} · ${t('home.receipts', {'n': _branchCount})}'),
              ]),
            ),
        ]),
        children: [
          const SizedBox(height: 12),
          _dayStrip(),
          const SizedBox(height: 12),
          _pending(),
          if (!_loaded && _error == null) ...[
            const SkeletonRows(count: 4),
          ] else if (_error != null)
            ErrorBox(_error!, onRetry: _load)
          else ...[
            _viewAll(),
            if (_agents.isNotEmpty) ...[
              SectionTitle(t('collections.by_agent').toUpperCase()),
              _board(),
            ],
          ],
        ],
      ),
    );
  }

  /// A see-through pill on the blue top.
  Widget _pill(IconData icon, String text) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
        decoration: BoxDecoration(color: OnBlue.glass, borderRadius: BorderRadius.circular(20)),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          Icon(icon, size: 15, color: Colors.white),
          const SizedBox(width: 6),
          Flexible(child: Text(text, maxLines: 1, overflow: TextOverflow.ellipsis, style: Txt.meta.copyWith(color: Colors.white, fontWeight: FontWeight.w500))),
        ]),
      ).animate().fadeIn(duration: 300.ms);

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
            // The chosen day sits on a soft grey pill, as the chosen filter.
            color: on ? Pal.brand : Pal.surface,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: on ? Pal.brand : Pal.line),
          ),
          child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
            Text(weekdayShort(isoDay(d)).toUpperCase(), style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w600, letterSpacing: 1.2, color: on ? Colors.white70 : Pal.ink3)),
            const SizedBox(height: 2),
            Text('${d.day}', style: TextStyle(fontSize: 18, fontWeight: on ? FontWeight.w600 : FontWeight.w500, color: on ? Colors.white : Pal.ink)),
          ]),
        ),
      );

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
          trailing: Icon(Icons.chevron_right_rounded, color: Pal.ink3),
        ),
      ).animate().fadeIn(duration: 300.ms);

  /// Collections still on the phone: a banner that opens the Waiting page.
  Widget _pending() => const PendingBanner();
}
