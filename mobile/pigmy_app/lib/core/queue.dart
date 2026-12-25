// Collections taken while the phone had no internet. Each keeps the id
// (clientRef) made when the agent pressed Collect; sending it again returns
// the first receipt instead of posting twice, so a retry never loses or
// doubles a single paisa.

import 'dart:async';
import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'api.dart';

class PendingCollection {
  final String clientRef, accountId, accountNumber, customerName;
  final double amount;
  final DateTime collectedAt;
  final String? note;
  /// Set when the server refused it (not a network problem): the agent must look at it.
  String? error;

  PendingCollection({required this.clientRef, required this.accountId, required this.accountNumber, required this.customerName, required this.amount, required this.collectedAt, this.note, this.error});

  Map<String, dynamic> toJson() => {
        'clientRef': clientRef, 'accountId': accountId, 'accountNumber': accountNumber, 'customerName': customerName,
        'amount': amount, 'collectedAt': collectedAt.toIso8601String(), 'note': note, 'error': error,
      };

  factory PendingCollection.fromJson(Map<String, dynamic> j) => PendingCollection(
        clientRef: j['clientRef'], accountId: j['accountId'], accountNumber: j['accountNumber'] ?? '', customerName: j['customerName'] ?? '',
        amount: (j['amount'] as num).toDouble(), collectedAt: DateTime.parse(j['collectedAt']), note: j['note'], error: j['error'],
      );
}

class OfflineQueue {
  OfflineQueue._();
  static final OfflineQueue instance = OfflineQueue._();

  /// The waiting list; screens listen to it.
  final ValueNotifier<List<PendingCollection>> items = ValueNotifier(const []);
  /// Fires after one or more were sent, so screens can reload their figures.
  final ValueNotifier<int> sentTick = ValueNotifier(0);

  bool _sending = false;
  Timer? _timer;

  String get _key => 'queue.${Api.instance.staff?.id ?? 'none'}';

  void load() {
    final raw = Api.instance.prefs.getString(_key);
    if (raw == null) {
      items.value = const [];
    } else {
      try {
        items.value = (jsonDecode(raw) as List).map((e) => PendingCollection.fromJson(Map<String, dynamic>.from(e))).toList();
      } catch (_) {
        items.value = const [];
      }
    }
    // Try every minute while something waits.
    _timer?.cancel();
    _timer = Timer.periodic(const Duration(minutes: 1), (_) {
      if (items.value.any((p) => p.error == null)) flush();
    });
  }

  void stop() => _timer?.cancel();

  Future<void> _save() async {
    await Api.instance.prefs.setString(_key, jsonEncode(items.value.map((e) => e.toJson()).toList()));
  }

  Future<void> add(PendingCollection p) async {
    items.value = [...items.value, p];
    await _save();
  }

  Future<void> discard(String clientRef) async {
    items.value = items.value.where((p) => p.clientRef != clientRef).toList();
    await _save();
  }

  /// Sends what waits, oldest first. Stops at the first network failure.
  /// Returns how many were posted.
  Future<int> flush() async {
    if (_sending || Api.instance.staff == null) return 0;
    _sending = true;
    var sent = 0;
    try {
      for (final p in [...items.value]) {
        if (p.error != null) continue;
        try {
          await Api.instance.collect(accountId: p.accountId, amount: p.amount, clientRef: p.clientRef, collectedAt: p.collectedAt, note: p.note);
          items.value = items.value.where((x) => x.clientRef != p.clientRef).toList();
          sent++;
        } on ApiError catch (e) {
          if (e.network || e.status == 401) break;
          p.error = e.message;
          items.value = [...items.value];
        }
        await _save();
      }
    } finally {
      _sending = false;
    }
    if (sent > 0) sentTick.value++;
    return sent;
  }
}
