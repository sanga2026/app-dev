// Collections taken while the phone had no internet, kept on the phone until
// they reach the server. Newest first, with the total; "Send now" tries at
// once (the app also tries by itself every few seconds). A collection the
// server refused (account closed, amount not allowed) stays here with the
// reason until the agent removes it — removing asks first, because that cash
// must then be handed in at the counter.

import 'package:flutter/material.dart';
import 'package:flutter_animate/flutter_animate.dart';
import '../core/api.dart';
import '../core/i18n.dart';
import '../core/live.dart';
import '../core/money.dart';
import '../core/queue.dart';
import '../ui/responsive.dart';
import '../ui/sheets.dart';
import '../ui/theme.dart';
import '../ui/widgets.dart';
import '../ui/toast.dart';

class WaitingScreen extends StatefulWidget {
  const WaitingScreen({super.key});
  @override
  State<WaitingScreen> createState() => _WaitingScreenState();
}

class _WaitingScreenState extends State<WaitingScreen> {
  bool _sending = false;

  Future<void> _send() async {
    setState(() => _sending = true);
    final n = await OfflineQueue.instance.flush();
    if (!mounted) return;
    setState(() => _sending = false);
    showToast(context, n > 0 ? t('profile.sent', {'n': n}) : t('profile.not_sent'), kind: n > 0 ? ToastKind.success : ToastKind.offline);
  }

  Future<void> _remove(PendingCollection p) async {
    final ok = await confirmSheet(context,
        icon: Icons.delete_outline_rounded,
        title: t('waiting.remove_title'),
        body: t('waiting.remove_body', {'amount': moneyExact(p.amount), 'name': p.customerName}),
        yes: t('collections.remove'),
        tint: Pal.bad);
    if (ok) await OfflineQueue.instance.discard(p.clientRef);
  }

  @override
  Widget build(BuildContext context) {
    final sc = Screen.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(t('profile.waiting'))),
      body: ValueListenableBuilder<List<PendingCollection>>(
        valueListenable: OfflineQueue.instance.items,
        builder: (_, list, __) {
          final items = [...list]..sort((a, b) => b.collectedAt.compareTo(a.collectedAt));
          final waiting = items.where((p) => p.error == null).toList();
          final refused = items.length - waiting.length;
          final total = waiting.fold<double>(0, (s, p) => s + p.amount);
          return ListView.builder(
            padding: sc.page(top: 4, bottom: 28),
            itemCount: items.isEmpty ? 2 : items.length + 1,
            itemBuilder: (_, i) {
              if (i == 0) {
                final oldest = waiting.isEmpty ? null : waiting.map((p) => p.collectedAt).reduce((a, b) => a.isBefore(b) ? a : b);
                return _summary(waiting.length, refused, total, oldest);
              }
              if (items.isEmpty) {
                return Padding(
                  padding: const EdgeInsets.only(top: 24),
                  child: EmptyState(icon: Icons.cloud_done_rounded, text: t('waiting.empty')),
                );
              }
              final p = items[i - 1];
              final bad = p.error != null;
              return Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: SoftCard(
                  padding: const EdgeInsets.fromLTRB(14, 12, 6, 12),
                  child: Row(children: [
                    Icon(bad ? Icons.error_outline_rounded : Icons.schedule_send_rounded, color: bad ? Pal.bad : Pal.warn),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(p.customerName, maxLines: 1, overflow: TextOverflow.ellipsis, style: Txt.title),
                        Text('${p.accountNumber} · ${dateTimeText(p.collectedAt)}', maxLines: 1, overflow: TextOverflow.ellipsis, style: Txt.sub),
                        if (bad) Text(p.error!, style: Txt.sub.copyWith(color: Pal.bad, fontWeight: FontWeight.w600)),
                      ]),
                    ),
                    const SizedBox(width: 8),
                    Text(money(p.amount), style: Txt.figure),
                    if (bad)
                      IconButton(tooltip: t('collections.remove'), icon: const Icon(Icons.delete_outline_rounded), onPressed: () => _remove(p))
                    else
                      const SizedBox(width: 10),
                  ]),
                ).animate().fadeIn(duration: 200.ms),
              );
            },
          );
        },
      ),
    );
  }

  /// The status card: blue when online (with "all sent" or what is going
  /// out), amber while offline, with the amount waiting and Send now.
  Widget _summary(int waiting, int refused, double total, DateTime? oldest) => Padding(
        padding: const EdgeInsets.only(bottom: 14),
        child: ValueListenableBuilder<bool>(
          valueListenable: Api.instance.reachable,
          builder: (_, on, __) {
            final done = on && waiting == 0;
            final colors = on ? const [Color(0xFF3B6CF6), Color(0xFF1E3FBF)] : const [Color(0xFFF2A93B), Color(0xFFB86E00)];
            final icon = !on ? Icons.cloud_off_rounded : (done ? Icons.cloud_done_rounded : Icons.cloud_upload_rounded);
            final title = !on ? t('waiting.offline') : (done ? t('waiting.all_sent') : t('waiting.online'));
            return AnimatedContainer(
              duration: const Duration(milliseconds: 350),
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(22),
                gradient: LinearGradient(colors: colors, begin: Alignment.topLeft, end: Alignment.bottomRight),
                boxShadow: [BoxShadow(color: colors.last.withValues(alpha: 0.28), blurRadius: 18, offset: const Offset(0, 8))],
              ),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Row(children: [
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.18), shape: BoxShape.circle),
                    child: Icon(icon, color: Colors.white, size: 24),
                  )
                      .animate(key: ValueKey('$on$done'), onPlay: (c) => on ? c.forward() : c.repeat(reverse: true))
                      .scale(begin: const Offset(0.85, 0.85), end: const Offset(1, 1), duration: 700.ms, curve: Curves.easeOutBack),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(title, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 16)),
                      Text(t('profile.waiting_n', {'n': waiting}), style: const TextStyle(color: Colors.white70, fontSize: 12.5)),
                    ]),
                  ),
                  Text(money(total), style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 22)),
                ]),
                // Over a day on the phone: money the office cannot see yet.
                if (oldest != null && DateTime.now().difference(oldest) > const Duration(hours: 24)) ...[
                  const SizedBox(height: 10),
                  Container(
                    padding: const EdgeInsets.fromLTRB(10, 8, 10, 8),
                    decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.18), borderRadius: BorderRadius.circular(12)),
                    child: Row(children: [
                      const Icon(Icons.warning_amber_rounded, color: Colors.white, size: 18),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          t(Api.instance.onPremise ? 'waiting.old_office' : 'waiting.old', {'when': dateTimeText(oldest)}),
                          style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 12.5, height: 1.35),
                        ),
                      ),
                    ]),
                  ),
                ],
                if (refused > 0) ...[
                  const SizedBox(height: 8),
                  Text(t('waiting.refused', {'n': refused}), style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 12.5)),
                ],
                const SizedBox(height: 10),
                Text(done ? t('waiting.all_sent_body') : t('waiting.explain'), style: const TextStyle(color: Colors.white, fontSize: 12.5, height: 1.4)),
                if (waiting > 0 || !on) ...[
                  const SizedBox(height: 12),
                  FilledButton.icon(
                    style: FilledButton.styleFrom(backgroundColor: Colors.white, foregroundColor: colors.last),
                    onPressed: _sending ? null : (on ? _send : _check),
                    icon: _sending
                        ? SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: colors.last))
                        : Icon(on ? Icons.cloud_upload_rounded : Icons.refresh_rounded),
                    label: Text(on ? t('profile.send_now') : t('waiting.check')),
                  ),
                ],
              ]),
            ).animate().fadeIn(duration: 300.ms).slideY(begin: 0.05);
          },
        ),
      );

  /// Offline: ask the server once; if it answers, send what is waiting.
  Future<void> _check() async {
    setState(() => _sending = true);
    final ok = await Api.instance.ping();
    if (ok) await OfflineQueue.instance.flush();
    if (!mounted) return;
    setState(() => _sending = false);
    if (!ok) showToast(context, t('common.network'));
  }
}
