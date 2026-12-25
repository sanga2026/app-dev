// The receipt the member gets: shown with a success animation and shared
// as text (WhatsApp, SMS, print app). Opens from a fresh collection, from a
// saved one by id, or as "saved on this phone" when there was no internet.

import 'package:flutter/material.dart';
import 'package:flutter_animate/flutter_animate.dart';
import 'package:share_plus/share_plus.dart';
import '../core/api.dart';
import '../core/i18n.dart';
import '../core/money.dart';
import '../ui/sheets.dart';
import '../ui/frame.dart';
import '../ui/theme.dart';
import '../ui/widgets.dart';

class ReceiptScreen extends StatefulWidget {
  final Map<String, dynamic>? data;
  final String? collectionId;
  final Map<String, dynamic>? offline;
  const ReceiptScreen({super.key, this.data, this.collectionId, this.offline});
  @override
  State<ReceiptScreen> createState() => _ReceiptScreenState();
}

class _ReceiptScreenState extends State<ReceiptScreen> {
  Map<String, dynamic>? _r;
  String? _error;

  @override
  void initState() {
    super.initState();
    _r = widget.data ?? widget.offline;
    if (_r == null && widget.collectionId != null) _load();
  }

  Future<void> _load() async {
    try {
      final r = await Api.instance.receipt(widget.collectionId!);
      if (mounted) setState(() => _r = r);
    } on ApiError catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  void _share() {
    final r = _r!;
    final text = t('receipt.share_text', {
      'bank': r['bankName'] ?? '',
      'branch': r['branchName'] ?? '',
      'number': r['transactionNumber'] ?? '-',
      'name': r['customerName'] ?? '',
      'account': r['accountNumber'] ?? '',
      'amount': moneyExact(r['amount']),
      'balance': r['balanceAfter'] == null ? '-' : moneyExact(r['balanceAfter']),
      'when': dateTimeText(r['collectedAt']),
      'agent': r['collectedByName'] ?? Api.instance.staff?.name ?? '',
    });
    SharePlus.instance.share(ShareParams(text: text, subject: t('receipt.title')));
  }

  @override
  Widget build(BuildContext context) {
    final r = _r;
    final offline = widget.offline != null;
    return Scaffold(
      body: BlueFixedPage(
        header: BlueTitle(t('receipt.title'), back: true),
        body: SafeArea(
        child: r == null
            ? (_error != null ? ErrorBox(_error!, onRetry: _load) : const Center(child: CircularProgressIndicator()))
            : ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 24), children: [
                Center(
                  child: Container(
                    width: 88,
                    height: 88,
                    decoration: BoxDecoration(color: offline ? const Color(0xFFFFF4E2) : const Color(0xFFE3F5EA), shape: BoxShape.circle),
                    child: Icon(offline ? Icons.cloud_queue_rounded : Icons.check_rounded, size: 50, color: offline ? Pal.warn : Pal.good),
                  ).animate().scale(begin: const Offset(0.4, 0.4), duration: 500.ms, curve: Curves.elasticOut),
                ),
                const SizedBox(height: 14),
                Text(offline ? t('receipt.saved_offline') : t('receipt.success'),
                    textAlign: TextAlign.center, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w600)),
                const SizedBox(height: 4),
                Text(moneyExact(r['amount']), textAlign: TextAlign.center,
                    style: TextStyle(fontSize: 34, fontWeight: FontWeight.w600, color: offline ? Pal.warn : Pal.good)).animate().fadeIn(delay: 200.ms),
                if (offline)
                  Padding(padding: const EdgeInsets.only(top: 6), child: Text(t('receipt.saved_offline_body'), textAlign: TextAlign.center, style: TextStyle(color: Pal.ink2))),
                if (r['duplicate'] == true)
                  Padding(padding: const EdgeInsets.only(top: 6), child: Text(t('receipt.duplicate'), textAlign: TextAlign.center, style: const TextStyle(color: Pal.warn, fontWeight: FontWeight.w600))),
                const SizedBox(height: 18),
                SoftCard(
                  child: Column(children: [
                    if (!offline) _row(t('receipt.number'), '${r['transactionNumber'] ?? '-'}', bold: true),
                    _row(t('receipt.member'), '${r['customerName'] ?? ''}'),
                    _row(t('receipt.account'), '${r['accountNumber'] ?? ''}'),
                    _row(t('receipt.amount'), moneyExact(r['amount'])),
                    if (!offline && r['balanceAfter'] != null) _row(t('receipt.balance'), moneyExact(r['balanceAfter']), bold: true),
                    _row(t('receipt.when'), dateTimeText(r['collectedAt'])),
                    _row(t('receipt.agent'), '${r['collectedByName'] ?? Api.instance.staff?.name ?? ''}'),
                    if (r['branchName'] != null) _row(t('receipt.branch'), '${r['branchName']}'),
                  ]),
                ).animate().fadeIn(delay: 250.ms).slideY(begin: 0.05),
                if (!offline) ...[
                  const SizedBox(height: 10),
                  Row(children: [
                    Icon(Icons.sms_outlined, size: 16, color: Pal.ink3),
                    const SizedBox(width: 6),
                    Expanded(child: Text(t('receipt.message_note'), style: TextStyle(color: Pal.ink3, fontSize: 12.5))),
                  ]),
                  const SizedBox(height: 16),
                  SoftButton(label: t('receipt.share'), onPressed: _share),
                ],
                const SizedBox(height: 10),
                FilledButton(onPressed: () => Navigator.of(context).pop(true), child: Text(t('common.done'))),
              ]),
      ),
      ),
    );
  }

  Widget _row(String k, String v, {bool bold = false}) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 7),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(flex: 4, child: Text(k, style: TextStyle(color: Pal.ink2))),
          Expanded(flex: 6, child: Text(v, textAlign: TextAlign.right, style: TextStyle(fontWeight: bold ? FontWeight.w600 : FontWeight.w600))),
        ]),
      );
}
