// All transactions on one member's pigmy account: app collections and
// anything posted at the counter, newest first, grouped by day. Filter by
// period, scroll to load more, pull to refresh, tap a row for its details.

import 'package:flutter/material.dart';
import 'package:flutter_animate/flutter_animate.dart';
import 'package:intl/intl.dart';
import '../core/api.dart';
import '../core/i18n.dart';
import '../core/money.dart';
import '../ui/responsive.dart';
import '../ui/sheets.dart';
import '../ui/frame.dart';
import '../ui/theme.dart';
import '../ui/widgets.dart';

class MemberTransactionsScreen extends StatefulWidget {
  final String accountId;
  final String name;
  final String accountNumber;
  final Object? balance;
  const MemberTransactionsScreen({super.key, required this.accountId, required this.name, required this.accountNumber, this.balance});
  @override
  State<MemberTransactionsScreen> createState() => _MemberTransactionsScreenState();
}

enum _Period { all, today, month, last30, custom }

class _MemberTransactionsScreenState extends State<MemberTransactionsScreen> {
  final _scroll = ScrollController();
  _Period _period = _Period.all;
  DateTimeRange? _custom;
  List<Map<String, dynamic>> _items = [];
  int _total = 0, _seq = 0;
  bool _loading = false, _loaded = false, _failed = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  /// The server's dateTo is exclusive (value date < dateTo), so the end
  /// sent is tomorrow — otherwise today's collections would be left out.
  (String?, String?) get _range {
    final now = DateTime.now();
    final end = isoDay(DateTime(now.year, now.month, now.day + 1));
    return switch (_period) {
      _Period.all => (null, null),
      _Period.today => (isoDay(now), end),
      _Period.month => (isoDay(DateTime(now.year, now.month, 1)), end),
      _Period.last30 => (isoDay(now.subtract(const Duration(days: 29))), end),
      _Period.custom => (
          isoDay(_custom!.start),
          isoDay(DateTime(_custom!.end.year, _custom!.end.month, _custom!.end.day + 1)),
        ),
    };
  }

  /// The chosen period in words, for the chip and the summary card.
  String _periodText(_Period p) => switch (p) {
        _Period.all => t('tx.p_all'),
        _Period.today => t('cl.today'),
        _Period.month => t('tx.p_month'),
        _Period.last30 => t('tx.p_30'),
        _Period.custom => _custom == null ? t('cl.pick') : _rangeText(_custom!),
      };

  String _rangeText(DateTimeRange r) {
    final f = DateFormat('d MMM', appLanguage.value == 'en' ? 'en_IN' : appLanguage.value);
    return r.start == r.end ? f.format(r.start) : '${f.format(r.start)} – ${f.format(r.end)}';
  }

  Future<void> _load({bool more = false}) async {
    final seq = ++_seq;
    setState(() {
      _loading = true;
      _failed = false;
    });
    try {
      final (from, to) = _range;
      final d = await Api.instance.accountTransactions(widget.accountId, limit: 10, offset: more ? _items.length : 0, from: from, to: to);
      if (seq != _seq || !mounted) return;
      final got = ((d['data'] as List?) ?? []).map((e) => Map<String, dynamic>.from(e)).toList();
      setState(() {
        _items = more ? [..._items, ...got] : got;
        _total = (d['total'] ?? got.length) as int;
        if (got.isEmpty) _total = _items.length;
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

  Future<void> _setPeriod(_Period p) async {
    if (p == _Period.custom) {
      final now = DateTime.now();
      final picked = await showDateRangePicker(
        context: context,
        firstDate: DateTime(2020),
        lastDate: DateTime(now.year, now.month, now.day),
        initialDateRange: _custom,
      );
      if (picked == null || !mounted) return;
      _custom = DateTimeRange(
        start: DateTime(picked.start.year, picked.start.month, picked.start.day),
        end: DateTime(picked.end.year, picked.end.month, picked.end.day),
      );
    } else if (p == _period) {
      return;
    }
    setState(() {
      _period = p;
      _loaded = false;
      _items = [];
    });
    _load();
  }

  bool _isCredit(Map<String, dynamic> r) => '${r['type']}'.toUpperCase() == 'CREDIT';

  String _dayOf(Map<String, dynamic> r) => '${r['valueDate'] ?? r['createdAt'] ?? ''}'.substring(0, 10);

  String _dayHeading(String iso) {
    final today = isoDay(DateTime.now());
    final yesterday = isoDay(DateTime.now().subtract(const Duration(days: 1)));
    if (iso == today) return t('tx.today');
    if (iso == yesterday) return t('tx.yesterday');
    final d = DateTime.tryParse(iso);
    return d == null ? iso : DateFormat('EEE, d MMM yyyy', appLanguage.value == 'en' ? 'en_IN' : appLanguage.value).format(d);
  }

  String _what(Map<String, dynamic> r) {
    final ref = '${r['reference'] ?? ''}';
    if (ref.startsWith('PIGMY-')) return t('tx.pigmy');
    if ((r['note'] ?? '').toString().isNotEmpty) return '${r['note']}';
    return _isCredit(r) ? t('tx.deposit') : t('tx.withdrawal');
  }

  void _details(Map<String, dynamic> r) => showAppSheet(
        context: context,
        builder: (ctx) {
          final credit = _isCredit(r);
          Widget row(String k, String v) => Padding(
                padding: const EdgeInsets.symmetric(vertical: 7),
                child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Expanded(flex: 2, child: Text(k, style: Txt.sub)),
                  const SizedBox(width: 12),
                  Expanded(flex: 3, child: Text(v, textAlign: TextAlign.right, style: Txt.title)),
                ]),
              );
          return Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
            Center(
              child: Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(color: (credit ? Pal.good : Pal.bad).withValues(alpha: 0.1), shape: BoxShape.circle),
                child: Icon(credit ? Icons.south_west_rounded : Icons.north_east_rounded, color: credit ? Pal.good : Pal.bad, size: 26),
              ),
            ),
            const SizedBox(height: 10),
            FittedBox(
              fit: BoxFit.scaleDown,
              child: Text('${credit ? '+' : '−'}${moneyExact(r['amount'])}',
                  style: Txt.heading.copyWith(fontSize: TypeScale.hero, color: credit ? Pal.good : Pal.bad)),
            ),
            Text(_what(r), textAlign: TextAlign.center, style: Txt.sub),
            const SizedBox(height: 14),
            const Divider(height: 1),
            const SizedBox(height: 6),
            row(t('tx.number'), '${r['transactionNumber'] ?? '-'}'),
            row(t('receipt.when'), dateTimeText(r['createdAt'])),
            row(t('receipt.balance'), moneyExact(r['runningBalanceSnapshot'])),
            if (r['reversed'] == true) row(t('tx.status'), t('tx.reversed')),
            const SizedBox(height: 14),
            FilledButton(onPressed: () => Navigator.pop(ctx), child: Text(t('common.done'))),
          ]);
        },
      );

  @override
  Widget build(BuildContext context) {
    final sc = Screen.of(context);
    // Group rows by day, keeping the newest-first order.
    final groups = <String, List<Map<String, dynamic>>>{};
    for (final r in _items) {
      groups.putIfAbsent(_dayOf(r), () => []).add(r);
    }
    return Scaffold(
      body: BlueFixedPage(
        header: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          BlueTitle(t('tx.title'), subtitle: '${widget.name} · ${widget.accountNumber}', back: true),
          const SizedBox(height: 18),
          Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Expanded(
              child: BlueFigure(
                label: t('member.held'),
                figure: Text(money(widget.balance), style: Txt.hero.copyWith(fontSize: sc.s(TypeScale.hero + 4), color: Colors.white, fontWeight: FontWeight.w700)),
              ),
            ),
            const SizedBox(width: 12),
            Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
              Text(t('tx.count', {'n': _total}), style: Txt.title.copyWith(color: Colors.white)),
              Text(_periodText(_period), style: Txt.sub.copyWith(color: OnBlue.soft)),
            ]),
          ]),
        ]),
        body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(controller: _scroll, physics: const AlwaysScrollableScrollPhysics(), padding: sc.page(top: 0, bottom: 28), children: [
          const SizedBox(height: 14),
          const SizedBox(height: 12),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(children: [
              for (final p in _Period.values)
                Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ChoiceChip(
                    showCheckmark: false,
                    avatar: p == _Period.custom ? Icon(Icons.date_range_rounded, size: 16, color: _period == p ? Pal.ink : Pal.ink3) : null,
                    label: Text(_periodText(p).toUpperCase()),
                    selected: _period == p,
                    onSelected: (_) => _setPeriod(p),
                  ),
                ),
            ]),
          ),
          const SizedBox(height: 8),
          if (!_loaded && _error == null)
            const SkeletonRows(count: 6)
          else if (_error != null && _items.isEmpty)
            ErrorBox(_error!, onRetry: _load)
          else if (_items.isEmpty)
            EmptyState(icon: Icons.receipt_long_outlined, text: t('tx.empty'))
          else
            for (final e in groups.entries) ...[
              SectionTitle(_dayHeading(e.key).toUpperCase(),
                  trailing: Text('+${money(e.value.where(_isCredit).fold<double>(0, (s, r) => s + numOf(r['amount'])))}', style: Txt.meta)),
              // Flat rows with a hairline, as a bank statement on the phone.
              for (final r in e.value) _row(r),
            ],
          if (_loaded && _items.isNotEmpty)
            ListEnd(
              hasMore: _items.length < _total,
              loading: _loading,
              failed: _failed,
              showEnd: _total > 10,
              onMore: () => _load(more: true),
            ),
        ]),
      ),
      ),
    );
  }

  /// One entry: a small arrow (in = green, down-left; out = grey, up-left),
  /// what it was and when; the amount and the balance after it on the right.
  Widget _row(Map<String, dynamic> r) {
    final credit = _isCredit(r);
    return InkWell(
      onTap: () => _details(r),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Padding(
          padding: const EdgeInsets.only(top: 16, right: 16),
          child: Icon(credit ? Icons.south_east_rounded : Icons.north_west_rounded, color: credit ? Pal.good : Pal.ink, size: 22),
        ),
        Expanded(
          child: Container(
            padding: const EdgeInsets.symmetric(vertical: 14),
            decoration: BoxDecoration(border: Border(bottom: BorderSide(color: Pal.line))),
            child: Row(children: [
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(_what(r), maxLines: 1, overflow: TextOverflow.ellipsis,
                      style: Txt.title.copyWith(fontSize: 16, fontWeight: FontWeight.w400, decoration: r['reversed'] == true ? TextDecoration.lineThrough : null)),
                  const SizedBox(height: 3),
                  Text('${timeText(r['createdAt'])} · ${r['transactionNumber'] ?? ''}', maxLines: 1, overflow: TextOverflow.ellipsis, style: Txt.sub.copyWith(fontSize: 13.5)),
                ]),
              ),
              const SizedBox(width: 10),
              Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                Text('${credit ? '+' : ''}${money(r['amount'])}', style: Txt.figure.copyWith(fontSize: 16, color: credit ? Pal.good : Pal.ink)),
                const SizedBox(height: 3),
                Text(t('tx.bal', {'amount': money(r['runningBalanceSnapshot'])}), style: Txt.sub.copyWith(fontSize: 13)),
              ]),
            ]),
          ),
        ),
      ]),
    );
  }
}
