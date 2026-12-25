// Live updates: the same socket the web app uses (/realtime). When anyone in
// the branch posts a deposit — this agent, another agent, or the counter —
// the server sends "transactions changed" and every open screen reloads its
// figures. A 60-second refresh of the visible tab stays as a fallback.

import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:socket_io_client/socket_io_client.dart' as io;
import 'api.dart';

class Live {
  Live._() {
    connected.addListener(_mix);
    Api.instance.reachable.addListener(_mix);
  }
  static final Live instance = Live._();

  /// Goes up by one on every relevant change; screens listen and reload.
  final ValueNotifier<int> tick = ValueNotifier(0);
  /// True while the live connection is up (shown as a small dot on Home).
  final ValueNotifier<bool> connected = ValueNotifier(false);
  /// What the screens show: live link up AND the last request reached the
  /// server (a lost signal shows at once, not when the socket times out).
  final ValueNotifier<bool> online = ValueNotifier(false);
  void _mix() => online.value = connected.value && Api.instance.reachable.value;

  io.Socket? _socket;
  Timer? _retry, _fallback, _debounce;

  String _origin() {
    final base = Api.instance.baseUrl.replaceFirst(RegExp(r'/api/v\d+/?$'), '');
    if (base.startsWith('http')) return base;
    return Uri.base.origin; // web build served next to the API
  }

  void start() {
    stop();
    final token = Api.instance.accessToken;
    if (token == null) return;
    final s = io.io(
      '${_origin()}/realtime',
      io.OptionBuilder().setTransports(['websocket']).setAuth({'token': token}).disableAutoConnect().disableReconnection().build(),
    );
    s.onConnect((_) => connected.value = true);
    s.onDisconnect((_) {
      connected.value = false;
      _scheduleRetry();
    });
    s.onConnectError((_) {
      connected.value = false;
      _scheduleRetry();
    });
    s.on('change', (data) {
      if (data is! Map) return;
      final res = data['resource'];
      if (res != 'transactions' && res != 'collections' && res != 'accounts') return;
      final br = data['branchId'];
      if (br != null && br != Api.instance.staff?.branchId) return;
      _bump();
    });
    s.connect();
    _socket = s;
    // Fallback only while the live link is down; when it is up, changes arrive by themselves.
    _fallback = Timer.periodic(const Duration(seconds: 60), (_) {
      if (!connected.value) _bump();
    });
  }

  // Several events in a burst become one reload: 400 ms after the last
  // event, but at least every 3 s while a long burst keeps going.
  DateTime _burstStart = DateTime.fromMillisecondsSinceEpoch(0);
  void _bump() {
    final now = DateTime.now();
    if (!(_debounce?.isActive ?? false)) _burstStart = now;
    _debounce?.cancel();
    final waited = now.difference(_burstStart);
    final wait = waited >= const Duration(seconds: 3) ? Duration.zero : const Duration(milliseconds: 400);
    _debounce = Timer(wait, () => tick.value++);
  }

  // Reconnect with the newest token (the old one may have expired).
  void _scheduleRetry() {
    if (_retry?.isActive ?? false) return;
    _retry = Timer(const Duration(seconds: 8), () {
      if (Api.instance.signedIn.value) start();
    });
  }

  void stop() {
    _retry?.cancel();
    _fallback?.cancel();
    _debounce?.cancel();
    _socket?.dispose();
    _socket = null;
    connected.value = false;
  }
}
