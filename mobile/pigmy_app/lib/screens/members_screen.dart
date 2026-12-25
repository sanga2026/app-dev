// The branch's pigmy members (only this agent's branch). A rounded search
// box with live results, filter chips (All / Not collected today / Collected
// today / My members), pull to refresh, paging on scroll. Tap a member for
// their details; the Collect button opens the collect sheet right here.

import 'dart:async';
import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:flutter_animate/flutter_animate.dart';
import '../core/api.dart';
import '../core/i18n.dart';
import '../core/money.dart';
import '../ui/responsive.dart';
import '../ui/sheets.dart';
import '../ui/theme.dart';
import '../ui/widgets.dart';
import 'collect_sheet.dart';
import 'member_screen.dart';
import 'shell.dart';

class MembersScreen extends StatefulWidget {
  final TabArgs args;
  const MembersScreen({super.key, required this.args});

  /// Another tab can ask for a filter when it opens Members ('PENDING', 'COLLECTED', 'MINE').
  static final ValueNotifier<String?> preset = ValueNotifier(null);

  @override
  State<MembersScreen> createState() => _MembersScreenState();
}

class _MembersScreenState extends State<MembersScreen> with LiveTab {
  @override
  TabArgs get args => widget.args;

  final _search = TextEditingController();
  final _scroll = ScrollController();
  Timer? _debounce;
  String _filter = 'ALL'; // ALL | PENDING | COLLECTED | MINE
  bool _loading = false, _more = true, _first = true, _failed = false;
  /// A filter or search change starts again from 10 rows; a live update or
  /// pull-to-refresh reloads as many rows as are already shown, so the list
  /// does not shrink under your finger.
  bool _fresh = true;
  List<Map<String, dynamic>> _items = [];
  int _total = 0;
  String? _error;
  /// Set while showing the list saved on this phone (no internet).
  DateTime? _savedAt;
  int _seq = 0;

  @override
  void initState() {
    super.initState();
    _takePreset();
    MembersScreen.preset.addListener(_presetChanged);
  }

  void _takePreset() {
    final p = MembersScreen.preset.value;
    if (p != null) {
      _filter = p;
      MembersScreen.preset.value = null;
    }
  }

  void _presetChanged() {
    if (MembersScreen.preset.value == null) return;
    setState(_takePreset);
    reload();
  }

  @override
  void didUpdateWidget(MembersScreen old) {
    super.didUpdateWidget(old);
    tabChanged(old.args);
  }

  @override
  void dispose() {
    MembersScreen.preset.removeListener(_presetChanged);
    _debounce?.cancel();
    _scroll.dispose();
    super.dispose();
  }

  @override
  Future<void> reload() async {
    _more = true;
    await _page(reset: true);
  }

  /// A new filter or search: back to the first 10 rows.
  void _restart() {
    _fresh = true;
    reload();
  }

  Future<void> _page({bool reset = false}) async {
    if ((_loading && !reset) || (!_more && !reset)) return;
    final seq = ++_seq;
    final keep = reset && !_fresh ? math.min(100, math.max(10, _items.length)) : 10;
    _fresh = false;
    setState(() {
      _loading = true;
      _failed = false;
    });
    try {
      final d = await Api.instance.accounts(
        search: _search.text.trim(),
        mine: _filter == 'MINE',
        status: _filter == 'PENDING' || _filter == 'COLLECTED' ? _filter : null,
        limit: keep,
        offset: reset ? 0 : _items.length,
      );
      if (seq != _seq || !mounted) return;
      final got = ((d['items'] as List?) ?? []).map((e) => Map<String, dynamic>.from(e)).toList();
      if (_search.text.trim().isEmpty) Api.instance.rememberMembers(got);
      setState(() {
        _savedAt = null;
        _items = reset ? got : [..._items, ...got];
        _total = d['total'] ?? _items.length;
        // Stop when the server has no more, even if its count disagrees.
        _more = _items.length < _total && got.isNotEmpty;
        _error = null;
        _first = false;
      });
    } on ApiError catch (e) {
      if (seq == _seq && mounted && e.network && reset) {
        // No internet: show the members saved on this phone, filtered here.
        final saved = Api.instance.cachedMembers();
        final rows = Api.instance.searchSaved(_search.text, filter: _filter);
        if (saved.rows.isNotEmpty) {
          setState(() {
            _items = rows;
            _total = rows.length;
            _more = false;
            _error = null;
            _failed = false;
            _first = false;
            _savedAt = saved.at;
          });
          return;
        }
      }
      if (seq == _seq && mounted) setState(() {
        _error = e.message;
        _failed = true;
        _first = false;
      });
    } finally {
      if (seq == _seq && mounted) setState(() => _loading = false);
    }
  }

  void _onSearch(String _) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 300), _restart);
  }

  void _setFilter(String f) {
    if (f == _filter) return;
    setState(() => _filter = f);
    _restart();
  }

  @override
  Widget build(BuildContext context) {
    final sc = Screen.of(context);
    final side = sc.page().left;
    return Scaffold(
      body: SafeArea(
        bottom: false,
        child: Column(children: [
          Padding(
            padding: EdgeInsets.fromLTRB(side, 14, side, 0),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Expanded(child: Text(t('members.title'), style: Txt.page.copyWith(fontSize: sc.s(TypeScale.page)))),
              ]),
              Text(t('members.subtitle'), style: Txt.sub),
              const SizedBox(height: 12),
              SearchPill(controller: _search, onChanged: _onSearch, hint: t('members.search')),
              const SizedBox(height: 10),
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(children: [
                  for (final f in const ['ALL', 'PENDING', 'COLLECTED', 'MINE'])
                    Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: ChoiceChip(
                        label: Text(t('members.f_${f.toLowerCase()}')),
                        selected: _filter == f,
                        showCheckmark: false,
                        onSelected: (_) => _setFilter(f),
                      ),
                    ),
                ]),
              ),
              const SizedBox(height: 8),
              if (_savedAt != null)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Row(children: [
                    const Icon(Icons.save_alt_rounded, size: 16, color: Pal.warn),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(t('members.saved_list', {'time': dateTimeText(_savedAt!)}),
                          style: Txt.sub.copyWith(color: Pal.warn, fontWeight: FontWeight.w700)),
                    ),
                  ]),
                ).animate().fadeIn(duration: 250.ms),
            ]),
          ),
          Expanded(
            child: RefreshIndicator(
              onRefresh: reload,
              child: _first
                  ? ListView(physics: const AlwaysScrollableScrollPhysics(), padding: sc.page(top: 4), children: const [SkeletonRows()])
                  : _error != null && _items.isEmpty
                      ? ListView(physics: const AlwaysScrollableScrollPhysics(), children: [ErrorBox(_error!, onRetry: reload)])
                      : _items.isEmpty
                          ? ListView(physics: const AlwaysScrollableScrollPhysics(), children: [
                              EmptyState(
                                icon: Icons.person_search_rounded,
                                text: _filter == 'PENDING' ? t('members.all_done') : t('members.empty'),
                                action: _filter != 'ALL'
                                    ? SoftButton(label: t('members.f_all'), onPressed: () => _setFilter('ALL'))
                                    : null,
                              ),
                            ])
                          : ListView.separated(
                              controller: _scroll,
                              physics: const AlwaysScrollableScrollPhysics(),
                              padding: sc.page(top: 4),
                              itemCount: _items.length + 1,
                              separatorBuilder: (_, __) => const SizedBox(height: 10),
                              itemBuilder: (_, i) {
                                if (i >= _items.length) {
                                  return ListEnd(hasMore: _more, loading: _loading, failed: _failed, showEnd: _total > 10, onMore: _page);
                                }
                                final m = _items[i];
                                return MemberTile(
                                  m: m,
                                  onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => MemberScreen(accountId: '${m['accountId']}'))),
                                  onCollect: () => showCollectSheet(context, m),
                                ).animate().fadeIn(delay: (i < 10 ? 30 * i : 0).ms, duration: 250.ms).slideY(begin: 0.08);
                              },
                            ),
            ),
          ),
        ]),
      ),
    );
  }
}
