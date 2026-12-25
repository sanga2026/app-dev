// Collect from one member in a bottom sheet that slides up over the page:
//   1. amount (quick chips or typed, optional note)
//   2. confirm (who, which account, how much)
//   3. done: an animated tick with the receipt number and the new balance,
//      Share and View receipt; or "saved on this phone" when offline.
// Returns true when money was taken (posted or saved to send later).

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_animate/flutter_animate.dart';
import 'package:share_plus/share_plus.dart';
import 'package:uuid/uuid.dart';
import '../core/api.dart';
import '../core/i18n.dart';
import '../core/money.dart';
import '../core/queue.dart';
import '../ui/responsive.dart';
import '../ui/sheets.dart';
import '../ui/theme.dart';
import '../ui/widgets.dart';
import 'receipt_screen.dart';

/// [member] needs accountId, accountNumber, customerName; balance and
/// collectedToday are shown when present.
Future<bool> showCollectSheet(BuildContext context, Map<String, dynamic> member) async {
  final r = await showAppSheet<bool>(context: context, dismissible: true, builder: (_) => _CollectFlow(member: member));
  return r == true;
}

enum _Step { amount, confirm, busy, done, offline }

class _CollectFlow extends StatefulWidget {
  final Map<String, dynamic> member;
  const _CollectFlow({required this.member});
  @override
  State<_CollectFlow> createState() => _CollectFlowState();
}

class _CollectFlowState extends State<_CollectFlow> {
  static const _quick = [10, 20, 50, 100, 200, 500];
  final _amount = TextEditingController();
  final _note = TextEditingController();
  _Step _step = _Step.amount;
  String? _error;
  Map<String, dynamic>? _receipt;
  bool _taken = false;

  double get _value => double.tryParse(_amount.text.trim()) ?? 0;
  Map<String, dynamic> get m => widget.member;

  void _toConfirm() {
    if (_value <= 0) {
      setState(() => _error = t('collect.enter_amount'));
      return;
    }
    FocusScope.of(context).unfocus();
    setState(() {
      _error = null;
      _step = _Step.confirm;
    });
  }

  Future<void> _collect() async {
    setState(() => _step = _Step.busy);
    // One id per confirmed collection: sending it again is always safe.
    final ref = const Uuid().v4();
    final at = DateTime.now();
    final note = _note.text.trim().isEmpty ? null : _note.text.trim();
    try {
      final r = await Api.instance.collect(accountId: '${m['accountId']}', amount: _value, clientRef: ref, collectedAt: at, note: note);
      HapticFeedback.mediumImpact();
      OfflineQueue.instance.sentTick.value++;
      setState(() {
        _receipt = r;
        _taken = true;
        _step = _Step.done;
      });
    } on ApiError catch (e) {
      if (e.network) {
        await OfflineQueue.instance.add(PendingCollection(
            clientRef: ref, accountId: '${m['accountId']}', accountNumber: '${m['accountNumber']}', customerName: '${m['customerName']}',
            amount: _value, collectedAt: at, note: note));
        await Api.instance.markCollectedOnPhone('${m['accountId']}', _value);
        setState(() {
          _taken = true;
          _step = _Step.offline;
        });
      } else {
        setState(() {
          _error = e.message;
          _step = _Step.confirm;
        });
      }
    }
  }

  void _share() {
    final r = _receipt!;
    SharePlus.instance.share(ShareParams(
      subject: t('receipt.title'),
      text: t('receipt.share_text', {
        'bank': r['bankName'] ?? '', 'branch': r['branchName'] ?? '', 'number': r['transactionNumber'] ?? '-',
        'name': r['customerName'] ?? '', 'account': r['accountNumber'] ?? '', 'amount': moneyExact(r['amount']),
        'balance': r['balanceAfter'] == null ? '-' : moneyExact(r['balanceAfter']), 'when': dateTimeText(r['collectedAt']),
        'agent': r['collectedByName'] ?? Api.instance.staff?.name ?? '',
      }),
    ));
  }

  @override
  Widget build(BuildContext context) => PopScope(
        // While posting, the sheet stays open so the result is never missed.
        canPop: _step != _Step.busy,
        onPopInvokedWithResult: (did, _) {
          if (did) return;
        },
        child: AnimatedSize(
          duration: const Duration(milliseconds: 300),
          curve: Curves.easeOutCubic,
          alignment: Alignment.topCenter,
          child: AnimatedSwitcher(
            duration: const Duration(milliseconds: 280),
            transitionBuilder: (c, a) => FadeTransition(
              opacity: a,
              child: SlideTransition(position: Tween(begin: const Offset(0.06, 0), end: Offset.zero).animate(a), child: c),
            ),
            child: KeyedSubtree(key: ValueKey(_step), child: _body()),
          ),
        ),
      );

  Widget _header() => Row(children: [
        Avatar('${m['customerName'] ?? ''}', size: 46, done: numOf(m['collectedToday']) > 0),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('${m['customerName'] ?? ''}', maxLines: 1, overflow: TextOverflow.ellipsis, style: Txt.title.copyWith(fontSize: 16, fontWeight: FontWeight.w800)),
            Text('${m['accountNumber'] ?? ''}${m['balance'] != null ? ' · ${t('members.balance', {'amount': money(m['balance'])})}' : ''}', style: Txt.sub),
          ]),
        ),
      ]);

  /// Whose customer this is, when it is not the agent's own. Collecting is
  /// still allowed (refusing money a customer hands over is worse), but the
  /// agent is told, and the collection is recorded under whoever takes it.
  Widget? _otherAgent({bool big = false}) {
    if (m['assignedToMe'] == true || m['agentUserId'] == null) return null;
    final name = '${m['agentName'] ?? t('member.agent')}';
    return Container(
      margin: EdgeInsets.only(top: big ? 14 : 10),
      padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
      decoration: BoxDecoration(
        color: const Color(0xFFFFF4E2),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFFF5D7A6)),
      ),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Icon(Icons.swap_horiz_rounded, color: Pal.warn, size: 20),
        const SizedBox(width: 10),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(t('collect.other_agent_title', {'name': name}), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13, color: Color(0xFF7A4A00))),
            const SizedBox(height: 2),
            Text(t('collect.other_agent_body', {'name': name}), style: const TextStyle(fontSize: 12, height: 1.35, color: Color(0xFF8A5A10))),
          ]),
        ),
      ]),
    ).animate().fadeIn(duration: 300.ms).shakeX(hz: 3, amount: 2, duration: 400.ms);
  }

  Widget _body() {
    final sc = Screen.of(context);
    switch (_step) {
      case _Step.amount:
        final today = numOf(m['collectedToday']);
        return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          _header(),
          ?_otherAgent(),
          if (today > 0)
            Align(
              alignment: Alignment.centerLeft,
              child: Container(
                margin: const EdgeInsets.only(top: 10),
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                decoration: BoxDecoration(color: Pal.good.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(20)),
                child: Row(mainAxisSize: MainAxisSize.min, children: [
                  const Icon(Icons.check_circle_rounded, color: Pal.good, size: 15),
                  const SizedBox(width: 6),
                  Flexible(child: Text(t('collect.today_so_far', {'amount': money(today)}), style: Txt.sub.copyWith(color: Pal.good, fontWeight: FontWeight.w700))),
                ]),
              ),
            ),
          const SizedBox(height: 16),
          // The amount in a soft blue panel: a big figure with the rupee sign
          // in blue, typed or picked from the tiles under it.
          Container(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 14),
            decoration: BoxDecoration(color: Pal.brandSoft, borderRadius: BorderRadius.circular(20)),
            child: Column(children: [
              Text(t('collect.amount').toUpperCase(), style: Txt.section.copyWith(color: Pal.brand)),
              Row(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.center, children: [
                Text('₹', style: TextStyle(fontSize: sc.s(TypeScale.hero), fontWeight: FontWeight.w800, color: Pal.brand)),
                const SizedBox(width: 6),
                Flexible(
                  child: IntrinsicWidth(
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(minWidth: 40),
                      child: TextField(
                    controller: _amount,
                    autofocus: true,
                    textAlign: TextAlign.left,
                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                    inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'^\d{0,7}(\.\d{0,2})?'))],
                    onChanged: (_) => setState(() => _error = null),
                    onSubmitted: (_) => _toConfirm(),
                    style: TextStyle(fontSize: sc.s(TypeScale.hero + 8), fontWeight: FontWeight.w800, color: Pal.ink, letterSpacing: -0.5),
                    decoration: InputDecoration(
                      filled: false,
                      border: InputBorder.none,
                      enabledBorder: InputBorder.none,
                      focusedBorder: InputBorder.none,
                      isDense: true,
                      contentPadding: const EdgeInsets.symmetric(vertical: 6),
                      hintText: '0',
                      hintStyle: TextStyle(fontSize: sc.s(TypeScale.hero + 8), fontWeight: FontWeight.w800, color: Pal.ink3.withValues(alpha: 0.5)),
                    ),
                  ),
                    ),
                  ),
                ),
              ]),
            ]),
          ),
          const SizedBox(height: 14),
          Text(t('collect.quick').toUpperCase(), style: Txt.section),
          const SizedBox(height: 8),
          LayoutBuilder(builder: (_, box) {
            const gap = 8.0;
            final w = (box.maxWidth - gap * 2) / 3;
            return Wrap(spacing: gap, runSpacing: gap, children: [
              for (final q in _quick)
                SizedBox(
                  width: w,
                  child: Semantics(
                    button: true,
                    selected: _value == q,
                    label: money(q),
                    excludeSemantics: true,
                    child: Material(
                      color: _value == q ? Pal.brand : Pal.surface,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(14),
                        side: BorderSide(color: _value == q ? Pal.brand : Pal.line),
                      ),
                      child: InkWell(
                        borderRadius: BorderRadius.circular(14),
                        onTap: () {
                          HapticFeedback.selectionClick();
                          setState(() {
                            _amount.text = '$q';
                            _error = null;
                          });
                        },
                        child: SizedBox(
                          height: 46,
                          child: Center(
                            child: FittedBox(
                              fit: BoxFit.scaleDown,
                              child: Text(money(q),
                                  style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: _value == q ? Colors.white : Pal.ink)),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
            ]);
          }),
          const SizedBox(height: 14),
          TextField(controller: _note, maxLength: 200, decoration: InputDecoration(labelText: t('collect.note'), counterText: '', prefixIcon: const Icon(Icons.edit_note_rounded))),
          if (_error != null) Padding(padding: const EdgeInsets.only(top: 10), child: Text(_error!, style: const TextStyle(color: Pal.bad, fontWeight: FontWeight.w700))).animate().shakeX(hz: 4, amount: 3, duration: 350.ms),
          const SizedBox(height: 18),
          FilledButton.icon(
            onPressed: _toConfirm,
            icon: const Icon(Icons.arrow_forward_rounded),
            label: Text(_value > 0 ? t('collect.button', {'amount': money(_value)}) : t('collect.next')),
          ),
        ]);

      case _Step.confirm:
      case _Step.busy:
        final busy = _step == _Step.busy;
        return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Center(
            child: Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(color: Pal.brandSoft, shape: BoxShape.circle),
              child: const Icon(Icons.verified_user_rounded, color: Pal.brand, size: 30),
            ),
          ),
          const SizedBox(height: 12),
          Text(t('collect.confirm_title', {'amount': moneyExact(_value)}), textAlign: TextAlign.center, style: Txt.heading.copyWith(fontSize: sc.s(TypeScale.page))),
          const SizedBox(height: 6),
          Text(t('collect.confirm_body', {'name': m['customerName'], 'account': m['accountNumber']}), textAlign: TextAlign.center, style: Txt.body),
          ?_otherAgent(big: true),
          if (_note.text.trim().isNotEmpty) Padding(padding: const EdgeInsets.only(top: 6), child: Text('“${_note.text.trim()}”', textAlign: TextAlign.center, style: Txt.sub)),
          if (_error != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(_error!, textAlign: TextAlign.center, style: const TextStyle(color: Pal.bad, fontWeight: FontWeight.w700))),
          const SizedBox(height: 20),
          ButtonPair(
            secondary: SoftButton(label: t('collect.change'), onPressed: busy ? null : () => setState(() => _step = _Step.amount)),
            secondaryLabel: t('collect.change'),
            primary: FilledButton(
              onPressed: busy ? null : _collect,
              child: busy
                  ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.4, color: Colors.white))
                  : Text(t('collect.confirm'), maxLines: 1, overflow: TextOverflow.ellipsis),
            ),
            primaryLabel: t('collect.confirm'),
          ),
        ]);

      case _Step.done:
        final r = _receipt!;
        return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Center(
            child: Container(
              width: 84,
              height: 84,
              decoration: const BoxDecoration(color: Color(0xFFE3F5EA), shape: BoxShape.circle),
              child: const Icon(Icons.check_rounded, size: 50, color: Pal.good),
            ).animate().scale(begin: const Offset(0.3, 0.3), duration: 550.ms, curve: Curves.elasticOut),
          ),
          const SizedBox(height: 12),
          Text(r['duplicate'] == true ? t('receipt.duplicate') : t('receipt.success'), textAlign: TextAlign.center, style: Txt.heading),
          Text(moneyExact(r['amount']), textAlign: TextAlign.center, style: TextStyle(fontSize: sc.s(TypeScale.hero), fontWeight: FontWeight.w800, color: Pal.good))
              .animate().fadeIn(delay: 150.ms).slideY(begin: 0.2),
          const SizedBox(height: 14),
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(color: Pal.bg, borderRadius: BorderRadius.circular(16)),
            child: Column(children: [
              _kv(t('receipt.number'), '${r['transactionNumber'] ?? '-'}', bold: true),
              _kv(t('receipt.balance'), r['balanceAfter'] == null ? '-' : moneyExact(r['balanceAfter']), bold: true),
              _kv(t('receipt.when'), dateTimeText(r['collectedAt'])),
            ]),
          ).animate().fadeIn(delay: 250.ms),
          const SizedBox(height: 8),
          Text(t('receipt.message_note'), textAlign: TextAlign.center, style: Txt.meta),
          const SizedBox(height: 14),
          ButtonPair(
            secondary: SoftButton(label: t('receipt.share_short'), onPressed: _share),
            secondaryLabel: t('receipt.share_short'),
            primary: SoftButton(
              label: t('receipt.view'),
              onPressed: () {
                final nav = Navigator.of(context);
                nav.pop(true);
                nav.push(MaterialPageRoute(builder: (_) => ReceiptScreen(data: r)));
              },
            ),
            primaryLabel: t('receipt.view'),
          ),
          const SizedBox(height: 8),
          FilledButton(onPressed: () => Navigator.pop(context, true), child: Text(t('common.done'))),
        ]);

      case _Step.offline:
        return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Center(
            child: Container(
              width: 84,
              height: 84,
              decoration: const BoxDecoration(color: Color(0xFFFFF4E2), shape: BoxShape.circle),
              child: const Icon(Icons.cloud_queue_rounded, size: 46, color: Pal.warn),
            ).animate().scale(begin: const Offset(0.3, 0.3), duration: 550.ms, curve: Curves.elasticOut),
          ),
          const SizedBox(height: 12),
          Text(t('receipt.saved_offline'), textAlign: TextAlign.center, style: Txt.heading),
          Text(moneyExact(_value), textAlign: TextAlign.center, style: TextStyle(fontSize: sc.s(TypeScale.hero), fontWeight: FontWeight.w800, color: Pal.warn)),
          const SizedBox(height: 8),
          Text(t('receipt.saved_offline_body'), textAlign: TextAlign.center, style: Txt.body),
          const SizedBox(height: 18),
          FilledButton(onPressed: () => Navigator.pop(context, _taken), child: Text(t('common.done'))),
        ]);
    }
  }

  Widget _kv(String k, String v, {bool bold = false}) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 5),
        child: Row(children: [
          Expanded(child: Text(k, style: Txt.sub.copyWith(fontSize: 13))),
          Flexible(child: Text(v, textAlign: TextAlign.right, style: bold ? Txt.figure : Txt.title)),
        ]),
      );
}
