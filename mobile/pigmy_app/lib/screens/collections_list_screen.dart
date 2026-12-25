// Every collection of the branch, newest first, on its own page: search a
// member, pick a period (today, yesterday, last 7 days, this month or any
// dates) and whose (mine, all agents or one agent). Loads 10 at a time as
// you scroll, pull to refresh, grouped by day, tap a row for the receipt.

import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_animate/flutter_animate.dart';
import 'package:intl/intl.dart';
import '../core/api.dart';
import '../core/i18n.dart';
import '../core/money.dart';
import '../ui/responsive.dart';
import '../ui/frame.dart';
import '../ui/theme.dart';
import '../ui/widgets.dart';
import 'receipt_screen.dart';

enum _Period { today, yesterday, week, month, custom }

class CollectionsListScreen extends StatefulWidget {
  /// Opened from the Collections tab: the day it showed (today if null) and,
  /// when an agent's bar was tapped, that agent.
  final DateTime? day;
  final String? agentId;
  final List<Map<String, dynamic>> agents;
  /// Open on "This month" instead of a day (from Home's month card).
  final bool month;
  const CollectionsListScreen({super.key, this.day, this.agentId, this.agents = const [], this.month = false});
  @override
  State<CollectionsListScreen> createState() => _CollectionsListScreenState();
}

class _CollectionsListScreenState extends State<CollectionsListScreen> {
  static const _page = 10;
  final _scroll = ScrollController();
  final _search = TextEditingController();
  Timer? _debounce;

  late _Period _period;
  late DateTimeRange _custom;
  /// 'mine', 'all' or an agent's user id.
  late String _who;
  List<Map<String, dynamic>> _agents = [];

  List<Map<String, dynamic>> _items = [];
  int _total = 0, _seq = 0;
  double _amount = 0;
  bool _loading = false, _loaded = false, _failed = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final today = _dateOnly(DateTime.now());
    final day = widget.day == null ? today : _dateOnly(widget.day!);
    _period = day == today ? _Period.today : (day == today.subtract(const Duration(days: 1)) ? _Period.yesterday : _Period.custom);
    _custom = DateTimeRange(start: day, end: day);
    if (widget.month) _period = _Period.month;
    _who = widget.agentId ?? 'mine';
    _agents = widget.agents;
    _load();
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _scroll.dispose();
    _search.dispose();
    super.dispose();
  }

  static DateTime _dateOnly(DateTime d) => DateTime(d.year, d.month, d.day);

  /// The period as from..to, both included.
  DateTimeRange get _range {
    final today = _dateOnly(DateTime.now());
    return switch (_period) {
      _Period.today => DateTimeRange(start: today, end: today),
      _Period.yesterday => DateTimeRange(start: today.subtract(const Duration(days: 1)), end: today.subtract(const Duration(days: 1))),
      _Period.week => DateTimeRange(start: today.subtract(const Duration(days: 6)), end: today),
      _Period.month => DateTimeRange(start: DateTime(today.year, today.month, 1), end: today),
      _Period.custom => _custom,
    };
  }

  Future<void> _load({bool more = false}) async {
    final seq = ++_seq;
    setState(() {
      _loading = true;
      _failed = false;
    });
    try {
      final r = _range;
      final d = await Api.instance.collections(
        from: isoDay(r.start),
        to: isoDay(r.end),
        mine: _who == 'mine',
        agentId: _who == 'mine' || _who == 'all' ? null : _who,
        search: _search.text.trim().isEmpty ? null : _search.text.trim(),
        limit: _page,
        offset: more ? _items.length : 0,
      );
      if (seq != _seq || !mounted) return;
      final got = ((d['items'] as List?) ?? []).map((e) => Map<String, dynamic>.from(e)).toList();
      setState(() {
        _items = more ? [..._items, ...got] : got;
        _total = (d['total'] ?? 0) as int;
        if (got.isEmpty) _total = _items.length;
        _amount = numOf(d['amount']);
        // The agents who collected in this period, for the agent chips.
        if (!more && d['agents'] is List) {
          final seen = (d['agents'] as List).map((e) => Map<String, dynamic>.from(e)).toList();
          final ids = seen.map((a) => a['userId']).toSet();
          _agents = [...seen, ..._agents.where((a) => !ids.contains(a['userId']))];
        }
        _error = null;
        _loaded = true;
      });
    } on ApiError catch (e) {
      if (seq == _seq && mounted) setState(() {
        _error = e.message;
        _failed = true;
      });
    } finally {
      if (seq == _seq && mounted) setState(() => _loading = false);
    }
  }

  /// A filter changed: start again from the top.
  void _restart() {
    setState(() {
      _loaded = false;
      _items = [];
    });
    if (_scroll.hasClients) _scroll.jumpTo(0);
    _load();
  }

  void _onSearch(String _) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 300), _restart);
  }

  Future<void> _setPeriod(_Period p) async {
    if (p == _Period.custom) {
      final picked = await showDateRangePicker(
        context: context,
        firstDate: DateTime(2020),
        lastDate: DateTime.now(),
        initialDateRange: _range,
      );
      if (picked == null) return;
      _custom = DateTimeRange(start: _dateOnly(picked.start), end: _dateOnly(picked.end));
    } else if (p == _period) {
      return;
    }
    _period = p;
    _restart();
  }

  void _setWho(String w) {
    if (w == _who) return;
    _who = w;
    _restart();
  }

  String _periodLabel(_Period p) => switch (p) {
        _Period.today => t('cl.today'),
        _Period.yesterday => t('cl.yesterday'),
        _Period.week => t('cl.week'),
        _Period.month => t('cl.month'),
        _Period.custom => _period == _Period.custom ? _rangeText(_custom) : t('cl.pick'),
      };

  String _rangeText(DateTimeRange r) {
    final f = DateFormat('d MMM', appLanguage.value == 'en' ? 'en_IN' : appLanguage.value);
    return r.start == r.end ? f.format(r.start) : '${f.format(r.start)} – ${f.format(r.end)}';
  }

  String _dayOf(Map<String, dynamic> r) {
    final d = DateTime.tryParse('${r['collectedAt'] ?? ''}');
    return d == null ? '' : isoDay(d.toLocal());
  }

  String _dayHeading(String iso) {
    final today = isoDay(DateTime.now());
    final yesterday = isoDay(DateTime.now().subtract(const Duration(days: 1)));
    if (iso == today) return t('tx.today');
    if (iso == yesterday) return t('tx.yesterday');
    final d = DateTime.tryParse(iso);
    return d == null ? iso : DateFormat('EEE, d MMM yyyy', appLanguage.value == 'en' ? 'en_IN' : appLanguage.value).format(d);
  }

  @override
  Widget build(BuildContext context) {
    final sc = Screen.of(context);
    final me = Api.instance.staff?.id;
    // Group rows by day, keeping the newest-first order.
    final groups = <String, List<Map<String, dynamic>>>{};
    for (final r in _items) {
      groups.putIfAbsent(_dayOf(r), () => []).add(r);
    }
    return Scaffold(
      body: BlueFixedPage(
        header: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          BlueTitle(t('cl.title'), subtitle: t('cl.sub'), back: true),
          const SizedBox(height: 14),
          SearchPill(
            controller: _search,
            onChanged: _onSearch,
            hint: t('cl.search'),
            onClear: () {
              _search.clear();
              _restart();
            },
          ),
        ]),
        body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(controller: _scroll, physics: const AlwaysScrollableScrollPhysics(), padding: sc.page(top: 0, bottom: 28), children: [
          const SizedBox(height: 14),
          _chips([
            for (final p in _Period.values)
              _chip(_periodLabel(p), _period == p, () => _setPeriod(p), icon: p == _Period.custom ? Icons.calendar_month_rounded : null),
          ]),
          const SizedBox(height: 8),
          _chips([
            _chip(t('collections.mine'), _who == 'mine', () => _setWho('mine')),
            _chip(t('collections.all'), _who == 'all', () => _setWho('all')),
            for (final a in _agents.where((a) => a['userId'] != me))
              _chip('${a['name'] ?? ''}', _who == a['userId'], () => _setWho('${a['userId']}')),
          ]),
          const SizedBox(height: 12),
          _summary(sc),
          if (!_loaded && _error == null) ...[
            const SizedBox(height: 14),
            const SkeletonRows(count: 6),
          ] else if (_error != null && _items.isEmpty)
            ErrorBox(_error!, onRetry: _load)
          else if (_items.isEmpty)
            EmptyState(icon: Icons.receipt_long_outlined, text: t('cl.empty'))
          else ...[
            for (final e in groups.entries) ...[
              SectionTitle(_dayHeading(e.key).toUpperCase(),
                  trailing: Text('+${money(e.value.fold<double>(0, (s, r) => s + numOf(r['amount'])))}', style: Txt.meta)),
              // Flat rows with a hairline, as a statement.
              for (final r in e.value) _row(r),
            ],
            ListEnd(
              hasMore: _items.length < _total,
              loading: _loading,
              failed: _failed,
              showEnd: _total > _page,
              onMore: () => _load(more: true),
            ),
          ],
        ]),
      ),
      ),
    );
  }

  /// One row of chips that scrolls sideways.
  Widget _chips(List<Widget> chips) => SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: Row(children: [
          for (var i = 0; i < chips.length; i++) Padding(padding: EdgeInsets.only(right: i == chips.length - 1 ? 0 : 8), child: chips[i]),
        ]),
      );

  /// A chosen chip scrolls itself into view, so a filter picked elsewhere
  /// (an agent from Home, "This month") is never hidden off the edge.
  Widget _chip(String label, bool on, VoidCallback onTap, {IconData? icon}) {
    final chip = ChoiceChip(
      showCheckmark: false,
      avatar: icon == null ? null : Icon(icon, size: 16, color: on ? Pal.ink : Pal.ink3),
      label: Text(label.toUpperCase()),
      selected: on,
      onSelected: (_) => onTap(),
    );
    return on ? _InView(key: ValueKey('on-$label'), child: chip) : chip;
  }

  /// What the current filters add up to.
  Widget _summary(Screen sc) => SoftCard(
        child: Row(children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(t('cl.total').toUpperCase(), style: Txt.section),
              const SizedBox(height: 4),
              FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.centerLeft,
                child: _loaded
                    ? CountUpMoney(_amount, style: Txt.hero.copyWith(fontSize: sc.s(TypeScale.page + 2)))
                    : const Skeleton(width: 120, height: 26),
              ),
            ]),
          ),
          const SizedBox(width: 12),
          Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Text(t('cl.found', {'n': _total}), style: Txt.title),
            Text(_period == _Period.custom ? _rangeText(_custom) : _periodLabel(_period), style: Txt.sub),
          ]),
        ]),
      );

  Widget _row(Map<String, dynamic> r) {
    final mine = r['collectedBy'] == Api.instance.staff?.id;
    return InkWell(
      onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => ReceiptScreen(collectionId: '${r['id']}'))),
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 14),
        decoration: BoxDecoration(border: Border(bottom: BorderSide(color: Pal.line))),
        child: Row(children: [
          Avatar('${r['customerName'] ?? ''}', size: 40),
          const SizedBox(width: 14),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('${r['customerName'] ?? ''}', maxLines: 1, overflow: TextOverflow.ellipsis, style: Txt.title.copyWith(fontSize: 16, fontWeight: FontWeight.w400)),
              const SizedBox(height: 2),
              Text(
                '${r['accountNumber'] ?? ''} · ${timeText(r['collectedAt'])}${_who == 'mine' || mine ? '' : ' · ${r['collectedByName'] ?? ''}'}',
                maxLines: 1, overflow: TextOverflow.ellipsis, style: Txt.sub,
              ),
            ]),
          ),
          const SizedBox(width: 10),
          Text('+${money(r['amount'])}', style: Txt.figure.copyWith(fontSize: 16, color: Pal.good)),
        ]),
      ),
    );
  }
}


class _InView extends StatefulWidget {
  final Widget child;
  const _InView({super.key, required this.child});
  @override
  State<_InView> createState() => _InViewState();
}

class _InViewState extends State<_InView> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      // Only the chip row moves, not the page around it.
      final box = context.findRenderObject();
      final row = Scrollable.maybeOf(context);
      if (box != null && row != null) row.position.ensureVisible(box, alignment: 0.5, duration: const Duration(milliseconds: 250));
    });
  }

  @override
  Widget build(BuildContext context) => widget.child;
}
