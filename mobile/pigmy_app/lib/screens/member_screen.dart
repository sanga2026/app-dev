// One pigmy member: a blue header with their round avatar and the money held
// in the pigmy account (counting up), today / this month / all collections,
// contact and account details, and the latest collections. A Collect button
// stays at the bottom and opens the collect sheet. Pull to refresh; live
// updates reload it.

import 'package:flutter/material.dart';
import 'package:flutter_animate/flutter_animate.dart';
import 'package:url_launcher/url_launcher.dart';
import '../core/api.dart';
import '../core/i18n.dart';
import '../core/live.dart';
import '../core/money.dart';
import '../core/queue.dart';
import '../ui/responsive.dart';
import '../ui/sheets.dart';
import '../ui/theme.dart';
import '../ui/widgets.dart';
import 'collect_sheet.dart';
import 'member_transactions_screen.dart';
import '../ui/toast.dart';

class MemberScreen extends StatefulWidget {
  final String accountId;
  const MemberScreen({super.key, required this.accountId});
  @override
  State<MemberScreen> createState() => _MemberScreenState();
}

class _MemberScreenState extends State<MemberScreen> {
  Map<String, dynamic>? _d;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
    Live.instance.tick.addListener(_load);
    OfflineQueue.instance.sentTick.addListener(_load);
  }

  @override
  void dispose() {
    Live.instance.tick.removeListener(_load);
    OfflineQueue.instance.sentTick.removeListener(_load);
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final d = await Api.instance.member(widget.accountId);
      if (mounted) setState(() {
        _d = d;
        _error = null;
      });
    } on ApiError catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  /// The manager picks who collects from this member (or no one).
  Future<void> _changeAgent(Map<String, dynamic> a) async {
    final c = Map<String, dynamic>.from(_d!['customer'] ?? {});
    List<Map<String, dynamic>> list;
    try {
      list = await Api.instance.agents();
    } on ApiError catch (e) {
      if (mounted) showToast(context, e.message, kind: e.network ? ToastKind.offline : ToastKind.error);
      return;
    }
    if (!mounted) return;
    final now = a['agentUserId'] as String?;
    // '' = no agent; null = closed without choosing.
    final pick = await showAppSheet<String>(
      context: context,
      builder: (ctx) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
        Text(t('member.choose_agent'), style: Txt.heading),
        const SizedBox(height: 10),
        Flexible(
          child: ListView(shrinkWrap: true, children: [
            // A pigmy account must have an agent, so there is no "none" choice.
            for (final g in list)
              ListTile(
                contentPadding: const EdgeInsets.symmetric(horizontal: 4),
                leading: g['id'] == '' ? CircleAvatar(backgroundColor: Pal.field, child: Icon(Icons.storefront_rounded, color: Pal.ink2, size: 20)) : Avatar('${g['name']}', size: 40),
                title: Text('${g['name']}', style: Txt.title),
                subtitle: g['roleName'] != null ? Text('${g['roleName']}', style: Txt.sub) : null,
                trailing: g['id'] == now ? Icon(Icons.check_circle_rounded, color: Pal.brand) : null,
                onTap: () => Navigator.pop(ctx, '${g['id']}'),
              ),
          ]),
        ),
      ]),
    );
    if (pick == null || pick.isEmpty || !mounted || pick == now) return;
    try {
      await Api.instance.setAgent(customerId: '${c['customerId']}', accountId: widget.accountId, agentUserId: pick);
      if (!mounted) return;
      final name = list.where((g) => g['id'] == pick).firstOrNull?['name'];
      showToast(context, t('member.agent_changed', {'name': name ?? ''}), kind: ToastKind.success);
      await _load();
    } on ApiError catch (e) {
      if (mounted) showToast(context, e.message, kind: e.network ? ToastKind.offline : ToastKind.error);
    }
  }

  Map<String, dynamic> get _forSheet {
    final a = Map<String, dynamic>.from(_d!['account']);
    final c = Map<String, dynamic>.from(_d!['customer']);
    final s = Map<String, dynamic>.from(_d!['stats'] ?? {});
    return {
      'accountId': a['accountId'], 'accountNumber': a['accountNumber'], 'customerName': c['name'],
      'balance': a['balance'], 'collectedToday': s['todayAmount'],
      'agentUserId': a['agentUserId'], 'agentName': a['agentName'], 'assignedToMe': a['assignedToMe'],
    };
  }

  @override
  Widget build(BuildContext context) {
    final sc = Screen.of(context);
    final d = _d;
    return Scaffold(
      body: d == null
          ? SafeArea(child: _error != null ? ErrorBox(_error!, onRetry: _load) : _skeleton(sc))
          : RefreshIndicator(
              onRefresh: _load,
              child: CustomScrollView(physics: const AlwaysScrollableScrollPhysics(), slivers: [
                SliverToBoxAdapter(child: _header(d, sc)),
                SliverPadding(padding: sc.page(top: 0, bottom: 110), sliver: SliverList.list(children: _details(d, sc))),
              ]),
            ),
      bottomNavigationBar: d == null
          ? null
          : SafeArea(
              child: Center(
                heightFactor: 1,
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: Screen.maxContent),
                  child: Padding(
                    padding: EdgeInsets.fromLTRB(sc.pad, 8, sc.pad, 10),
                    child: FilledButton.icon(
                      onPressed: () => showCollectSheet(context, _forSheet),
                      icon: const Icon(Icons.add_card_rounded),
                      label: Text(t('home.collect')),
                    ).animate().slideY(begin: 1, duration: 400.ms, curve: Curves.easeOutCubic),
                  ),
                ),
              ),
            ),
    );
  }

  Widget _skeleton(Screen sc) => Padding(
        padding: sc.page(top: 16),
        child: Column(children: const [
          Skeleton(height: 220, radius: 26),
          SizedBox(height: 14),
          Row(children: [Expanded(child: Skeleton(height: 80, radius: 18)), SizedBox(width: 10), Expanded(child: Skeleton(height: 80, radius: 18)), SizedBox(width: 10), Expanded(child: Skeleton(height: 80, radius: 18))]),
          SizedBox(height: 14),
          Skeleton(height: 180, radius: 20),
        ]),
      );

  Widget _header(Map<String, dynamic> d, Screen sc) {
    final a = Map<String, dynamic>.from(d['account']);
    final c = Map<String, dynamic>.from(d['customer']);
    final top = MediaQuery.paddingOf(context).top;
    return Container(
      padding: EdgeInsets.fromLTRB(sc.page().left, top + 4, sc.page().left, 26),
      decoration: const BoxDecoration(
        gradient: LinearGradient(colors: [Color(0xFF2952FF), Color(0xFF1B36A8)], begin: Alignment.topLeft, end: Alignment.bottomRight),
        borderRadius: BorderRadius.vertical(bottom: Radius.circular(30)),
      ),
      child: Column(children: [
        Row(children: [
          IconButton(
            tooltip: t('common.back'),
            onPressed: () => Navigator.of(context).maybePop(),
            icon: const Icon(Icons.arrow_back_rounded, color: Colors.white),
          ),
          Expanded(child: Text(t('member.title'), style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: TypeScale.large))),
          if (a['assignedToMe'] == true)
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
              decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.16), borderRadius: BorderRadius.circular(20)),
              child: Text(t('member.mine'), style: const TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.w700)),
            ),
        ]),
        const SizedBox(height: 8),
        Hero(tag: 'm-${a['accountId']}', child: Avatar('${c['name'] ?? ''}', size: sc.s(76), onBrand: true)),
        const SizedBox(height: 10),
        Text('${c['name'] ?? ''}', textAlign: TextAlign.center, style: TextStyle(color: Colors.white, fontSize: sc.s(TypeScale.headline), fontWeight: FontWeight.w800)),
        Text('${a['accountNumber'] ?? ''} · ${c['customerNumber'] ?? ''}', style: const TextStyle(color: Colors.white70, fontSize: 13)),
        const SizedBox(height: 16),
        Text(t('member.held').toUpperCase(), style: Txt.section.copyWith(color: Colors.white70)),
        const SizedBox(height: 4),
        CountUpMoney(numOf(a['balance']), style: TextStyle(color: Colors.white, fontSize: sc.s(TypeScale.hero + 8), fontWeight: FontWeight.w800, letterSpacing: -0.5)),
      ]).animate().fadeIn(duration: 300.ms),
    );
  }

  List<Widget> _details(Map<String, dynamic> d, Screen sc) {
    final a = Map<String, dynamic>.from(d['account']);
    final c = Map<String, dynamic>.from(d['customer']);
    final s = Map<String, dynamic>.from(d['stats'] ?? {});
    final phone = '${c['phoneNumber'] ?? ''}';
    return [
      Padding(
        padding: const EdgeInsets.only(top: 14),
        child: IntrinsicHeight(child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Expanded(child: _mini(t('member.today'), money(s['todayAmount']), t('home.receipts', {'n': s['todayCount'] ?? 0}), Pal.good)),
          const SizedBox(width: 8),
          Expanded(child: _mini(t('member.month'), money(s['monthAmount']), t('member.days', {'n': s['monthDays'] ?? 0}), Pal.brand)),
          const SizedBox(width: 8),
          Expanded(child: _mini(t('member.total'), money(s['amount']), t('home.receipts', {'n': s['count'] ?? 0}), const Color(0xFF7C3AED))),
        ])).animate().fadeIn(delay: 100.ms).slideY(begin: 0.2),
      ),
      if (s['lastCollectedAt'] != null) Text(t('member.last', {'when': dateTimeText(s['lastCollectedAt'])}), textAlign: TextAlign.center, style: Txt.sub),
      const SizedBox(height: 12),
      SoftCard(
        padding: EdgeInsets.zero,
        onTap: () => Navigator.of(context).push(MaterialPageRoute(
          builder: (_) => MemberTransactionsScreen(
            accountId: '${a['accountId']}',
            name: '${c['name'] ?? ''}',
            accountNumber: '${a['accountNumber'] ?? ''}',
            balance: a['balance'],
          ),
        )),
        child: ListTile(
          leading: Container(
            padding: const EdgeInsets.all(8),
            decoration: BoxDecoration(color: Pal.brandSoft, shape: BoxShape.circle),
            child: const Icon(Icons.receipt_long_rounded, color: Pal.brand, size: 20),
          ),
          title: Text(t('member.view_tx'), style: Txt.title),
          subtitle: Text(t('member.view_tx_sub'), style: Txt.sub),
          trailing: Icon(Icons.chevron_right_rounded, color: Pal.ink3),
        ),
      ),
      SectionTitle(t('member.contact').toUpperCase()),
      SoftCard(
        padding: const EdgeInsets.symmetric(vertical: 4),
        child: Column(children: [
          if (phone.isNotEmpty)
            _row(Icons.call_rounded, t('member.phone'), phone,
                trailing: IconButton.filledTonal(
                  tooltip: t('member.call'),
                  onPressed: () => launchUrl(Uri(scheme: 'tel', path: phone)),
                  icon: const Icon(Icons.call_rounded, size: 18),
                )),
          if (c['alternatePhoneNumber'] != null) _row(Icons.phone_android_rounded, t('member.phone2'), '${c['alternatePhoneNumber']}'),
          if (c['address'] != null) _row(Icons.home_rounded, t('member.address'), '${c['address']}'),
          if (c['email'] != null) _row(Icons.mail_outline_rounded, t('member.email'), '${c['email']}'),
          if (c['occupation'] != null) _row(Icons.work_outline_rounded, t('member.occupation'), '${c['occupation']}'),
          _row(Icons.verified_user_outlined, t('member.kyc'), t('member.kyc_${'${c['kycStatus'] ?? ''}'.toLowerCase()}')),
        ]),
      ),
      SectionTitle(t('member.account').toUpperCase()),
      SoftCard(
        padding: const EdgeInsets.symmetric(vertical: 4),
        child: Column(children: [
          _row(Icons.credit_card_rounded, t('receipt.account'), '${a['accountNumber'] ?? ''}'),
          _row(Icons.category_outlined, t('member.product'), '${a['productName'] ?? t('member.pigmy')}'),
          _row(Icons.percent_rounded, t('member.interest'), a['interestRate'] == null ? '0%' : '${a['interestRate']}%'),
          if (a['openedAt'] != null) _row(Icons.event_available_rounded, t('member.opened'), dateOnlyText(a['openedAt'])),
          if (a['maturityDate'] != null) _row(Icons.event_rounded, t('member.maturity'), dateOnlyText(a['maturityDate'])),
          if (a['agentName'] != null || a['canChangeAgent'] == true)
            _row(Icons.badge_outlined, t('member.agent'), '${a['agentName'] ?? t('member.agent_none')}',
                trailing: a['canChangeAgent'] == true
                    ? TextButton(onPressed: () => _changeAgent(a), child: Text(t('member.change_agent')))
                    : null),
          if (a['nomineeName'] != null) _row(Icons.family_restroom_rounded, t('member.nominee'), '${a['nomineeName']}'),
        ]),
      ),
    ];
  }

  Widget _mini(String label, String value, String note, Color tint) => Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: Pal.surface,
          borderRadius: BorderRadius.circular(18),
          border: Border.all(color: Pal.line),
          boxShadow: const [BoxShadow(color: Color(0x14101C3D), blurRadius: 14, offset: Offset(0, 6))],
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(label, maxLines: 2, overflow: TextOverflow.ellipsis, style: Txt.meta.copyWith(fontWeight: FontWeight.w700, color: tint)),
          const SizedBox(height: 4),
          FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: Text(value, style: Txt.figure.copyWith(fontSize: 16))),
          Text(note, maxLines: 2, overflow: TextOverflow.ellipsis, style: Txt.meta),
        ]),
      );

  Widget _row(IconData icon, String k, String v, {Widget? trailing}) => ListTile(
        leading: Icon(icon, color: Pal.brand, size: 20),
        title: Text(k, style: Txt.sub),
        subtitle: Text(v, style: Txt.title),
        trailing: trailing,
        dense: true,
      );
}
