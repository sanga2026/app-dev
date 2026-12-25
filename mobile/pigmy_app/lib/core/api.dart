// Talks to the Banking OS API: sign-in, token refresh, and the pigmy
// endpoints (/banks/:bankId/pigmy/...). Everything the app shows comes from
// the same server and the same rules as the web app.

import 'dart:async';
import 'dart:convert';
import 'dart:math';
import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'i18n.dart';
import '../ui/theme.dart';

/// Default server: the web build is served next to the API (same origin);
/// a phone build gets it from --dart-define=API_URL=... or the login screen.
const _defaultApi = String.fromEnvironment('API_URL', defaultValue: kIsWeb ? '/api/v1' : 'http://192.168.1.6:3000/api/v1');

class ApiError implements Exception {
  final String message;
  final String? code;
  final int? status;
  /// True when the server could not be reached at all (no internet, server down).
  final bool network;
  ApiError(this.message, {this.code, this.status, this.network = false});
  @override
  String toString() => message;
}

/// A sign-in held until it is approved on another device.
class LoginPending implements Exception {
  final String id;
  final bool byManager;
  final int seconds;
  LoginPending(this.id, {required this.byManager, required this.seconds});
}

/// The signed-in staff member, from the login response.
class Staff {
  final String id, name, firstName, bankId, branchId, role;
  final bool canCollect;
  /// Ticked as a pigmy collector on their user page, or a manager who can
  /// change agents. Only these can use the app.
  final bool isCollector, canManage;
  Staff({required this.id, required this.name, required this.firstName, required this.bankId, required this.branchId, required this.role, required this.canCollect, this.isCollector = false, this.canManage = false});

  factory Staff.fromJson(Map<String, dynamic> j) {
    final perms = (j['permissions'] as Map?)?['accounting'] as Map?;
    return Staff(
      id: j['id'] ?? '',
      name: (j['fullName'] ?? '${j['firstName'] ?? ''} ${j['lastName'] ?? ''}').toString().trim(),
      firstName: (j['firstName'] ?? '').toString(),
      bankId: (j['bankId'] ?? '').toString(),
      branchId: (j['branchId'] ?? '').toString(),
      role: (j['roleName'] ?? j['role'] ?? '').toString(),
      canCollect: perms?['create'] == true,
      isCollector: j['isPigmyCollector'] == true,
      canManage: perms?['editConfig'] == true,
    );
  }
  Map<String, dynamic> toJson() => {
        'id': id, 'fullName': name, 'firstName': firstName, 'bankId': bankId, 'branchId': branchId,
        'roleName': role, 'isPigmyCollector': isCollector,
        'permissions': {'accounting': {'create': canCollect, 'editConfig': canManage}},
      };
}

class Api {
  Api._();
  static final Api instance = Api._();

  late SharedPreferences _prefs;
  late Dio _dio;
  String baseUrl = _defaultApi;
  String? _access, _refresh;
  Staff? staff;

  /// Fires when the session ends (signed out here, or the server revoked it).
  final ValueNotifier<bool> signedIn = ValueNotifier(false);

  Future<void> init() async {
    _prefs = await SharedPreferences.getInstance();
    baseUrl = _prefs.getString('api.base') ?? _defaultApi;
    deployment = _prefs.getString('app.deployment') ?? 'cloud';
    appLanguage.value = _prefs.getString('app.lang') ?? 'en';
    appTheme.value = _prefs.getString('app.theme') ?? 'system';
    _access = _prefs.getString('auth.access');
    _refresh = _prefs.getString('auth.refresh');
    final s = _prefs.getString('auth.staff');
    if (s != null && _access != null) {
      try {
        staff = Staff.fromJson(Map<String, dynamic>.from(_decode(s)));
        signedIn.value = true;
      } catch (_) {}
    }
    _build();
  }

  void _build() {
    _dio = Dio(BaseOptions(baseUrl: baseUrl, connectTimeout: const Duration(seconds: 12), receiveTimeout: const Duration(seconds: 20)));
    _dio.interceptors.add(InterceptorsWrapper(onRequest: (o, h) {
      if (_access != null) o.headers['Authorization'] = 'Bearer $_access';
      o.headers['X-Language'] = appLanguage.value;
      h.next(o);
    }));
  }

  Future<void> setBaseUrl(String url) async {
    var u = url.trim();
    while (u.endsWith('/')) {
      u = u.substring(0, u.length - 1);
    }
    if (u.isEmpty) u = _defaultApi;
    if (u != baseUrl) {
      // A different server: forget what kind the old one was until it answers.
      deployment = 'cloud';
      await _prefs.remove('app.deployment');
    }
    baseUrl = u;
    await _prefs.setString('api.base', u);
    _build();
  }

  Future<void> setLanguage(String code) async {
    appLanguage.value = code;
    await _prefs.setString('app.lang', code);
  }

  Future<void> setTheme(String code) async {
    appTheme.value = code;
    await _prefs.setString('app.theme', code);
  }

  SharedPreferences get prefs => _prefs;

  // ── Sign-in ──────────────────────────────────────────────────────────
  /// This phone's own random key. The server trusts it once the first
  /// sign-in (or an approval) allows it; it stays across sign-outs so the
  /// phone does not need approval again.
  String get deviceKey {
    var k = _prefs.getString('device.key');
    if (k == null || k.length < 16) {
      final r = Random.secure();
      k = List.generate(16, (_) => r.nextInt(256).toRadixString(16).padLeft(2, '0')).join();
      _prefs.setString('device.key', k);
    }
    return k;
  }

  String get _deviceName {
    if (kIsWeb) return 'Pigmy Collect (web)';
    return switch (defaultTargetPlatform) {
      TargetPlatform.android => 'Pigmy Collect (Android)',
      TargetPlatform.iOS => 'Pigmy Collect (iPhone)',
      _ => 'Pigmy Collect',
    };
  }

  /// Signs in. On a new device the server may hold the sign-in until it is
  /// approved: then this throws [LoginPending] and the screen waits with
  /// [pollLogin].
  Future<Staff> login(String identifier, String password) async {
    final r = await _send(
        () => _dio.post('/auth/login', data: {
              'identifier': identifier.trim(),
              'password': password,
              'deviceKey': deviceKey,
              'deviceName': _deviceName,
            }),
        retryAuth: false);
    if (r['pending'] == true) {
      throw LoginPending(
        r['pendingId'].toString(),
        byManager: r['approver'] == 'MANAGER',
        seconds: (r['expiresInSeconds'] as num?)?.toInt() ?? 60,
      );
    }
    return _finishLogin(r);
  }

  /// One check on a held sign-in: null while it still waits, the staff
  /// member once approved; throws with the reason when declined or expired.
  Future<Staff?> pollLogin(String pendingId) async {
    final r = await _send(() => _dio.get('/auth/login/pending/$pendingId'), retryAuth: false);
    switch (r['status']) {
      case 'pending':
        return null;
      case 'approved':
        return _finishLogin(r);
      case 'declined':
        throw ApiError(t('login.declined'));
      default:
        throw ApiError(t('login.approval_expired'));
    }
  }

  Future<Staff> _finishLogin(Map<String, dynamic> r) async {
    final user = Map<String, dynamic>.from(r['user'] ?? {});
    if (user['mustChangePassword'] == true) throw ApiError(t('login.change_password'));
    final s = Staff.fromJson(user);
    if (s.bankId.isEmpty || s.branchId.isEmpty) throw ApiError(t('login.no_branch'));
    if (!s.canCollect) throw ApiError(t('login.no_permission'));
    if (!s.isCollector && !s.canManage) throw ApiError(t('login.not_collector'));
    _access = r['access_token'];
    _refresh = r['refresh_token'];
    staff = s;
    await _prefs.setString('auth.access', _access!);
    await _prefs.setString('auth.refresh', _refresh ?? '');
    await _prefs.setString('auth.staff', _encode(s.toJson()));
    signedIn.value = true;
    return s;
  }

  Future<void> logout() async {
    try {
      await _dio.post('/auth/logout');
    } catch (_) {}
    await _clearSession();
    // Sign-out leaves nothing of this user on the phone: only the server
    // address, language, light/dark and "welcome seen" stay. Sign-out is
    // refused while collections wait, so no queue is ever thrown away here.
    const keep = {'api.base', 'app.deployment', 'app.lang', 'app.theme', 'welcome.seen', 'device.key'};
    for (final k in _prefs.getKeys().toList()) {
      if (!keep.contains(k)) await _prefs.remove(k);
    }
  }

  Future<void> _clearSession() async {
    _access = null;
    _refresh = null;
    staff = null;
    await _prefs.remove('auth.access');
    await _prefs.remove('auth.refresh');
    await _prefs.remove('auth.staff');
    signedIn.value = false;
  }

  // One refresh at a time: two parallel refreshes would reuse the same
  // refresh token, which the server treats as theft and ends the session.
  Completer<bool>? _refreshing;
  Future<bool> _refreshToken() async {
    if (_refreshing != null) return _refreshing!.future;
    final c = _refreshing = Completer<bool>();
    try {
      if (_refresh == null || _refresh!.isEmpty) {
        c.complete(false);
      } else {
        final r = await Dio(BaseOptions(baseUrl: baseUrl)).post('/auth/refresh', data: {'refreshToken': _refresh});
        _access = r.data['access_token'];
        _refresh = r.data['refresh_token'] ?? _refresh;
        await _prefs.setString('auth.access', _access!);
        await _prefs.setString('auth.refresh', _refresh ?? '');
        c.complete(true);
      }
    } catch (_) {
      c.complete(false);
    } finally {
      _refreshing = null;
    }
    return c.future;
  }

  /// Runs a request; on 401 refreshes once and retries; turns failures into ApiError.
  /// False after a request could not reach the server, true again after the
  /// next one that did. With the live link this tells the agent whether
  /// they are online (the live link alone notices a lost signal late).
  final ValueNotifier<bool> reachable = ValueNotifier(true);
  /// When the server last answered; the offline strip shows it.
  DateTime? lastOk;

  /// 'cloud' (reached over mobile data) or 'on-premise' (the bank's server
  /// sits in its office, usually reached on the office Wi-Fi). Learned from
  /// the server and kept on the phone, so offline screens still know it.
  String deployment = 'cloud';
  bool get onPremise => deployment == 'on-premise';

  /// The members last seen on this phone (up to 300, newest load first), so
  /// an agent can still find and collect from them without internet. Taken
  /// off the phone at sign-out like everything else of the user.
  Future<void> rememberMembers(List<Map<String, dynamic>> rows) async {
    if (rows.isEmpty) return;
    final old = cachedMembers().rows;
    final ids = rows.map((r) => '${r['accountId']}').toSet();
    final merged = [...rows, ...old.where((r) => !ids.contains('${r['accountId']}'))].take(5000).toList();
    await _prefs.setString('cache.members', jsonEncode(merged));
    await _prefs.setString('cache.members.at', DateTime.now().toIso8601String());
  }

  DateTime? _lastSync;
  bool _syncing = false;

  /// Downloads every active member of the branch to the phone (one light
  /// call), so search and collecting work without signal. Runs after the Home
  /// figures load: at once when the phone has no list, else at most every 10
  /// minutes. Failures are quiet; the old list stays.
  Future<void> syncMembers({bool force = false}) async {
    if (_syncing || staff == null) return;
    final have = _prefs.getString('cache.members') != null;
    if (!force && have && _lastSync != null && DateTime.now().difference(_lastSync!) < const Duration(minutes: 10)) return;
    _syncing = true;
    try {
      final d = Map<String, dynamic>.from((await _send(() => _dio.get('$_b/offline-members')))['data'] ?? {});
      final rows = ((d['items'] as List?) ?? []).map((e) => Map<String, dynamic>.from(e)).toList();
      await _prefs.setString('cache.members', jsonEncode(rows));
      await _prefs.setString('cache.members.at', DateTime.now().toIso8601String());
      _lastSync = DateTime.now();
    } catch (_) {
      // Keep the list already on the phone.
    } finally {
      _syncing = false;
    }
  }

  /// A collection saved offline marks the member as collected on the phone,
  /// so "To visit" stays right until the server answers.
  Future<void> markCollectedOnPhone(String accountId, num amount) async {
    final raw = _prefs.getString('cache.members');
    if (raw == null) return;
    try {
      final rows = (jsonDecode(raw) as List).map((e) => Map<String, dynamic>.from(e)).toList();
      for (final r in rows) {
        if ('${r['accountId']}' == accountId) {
          r['collectedToday'] = ((r['collectedToday'] ?? 0) as num) + amount;
          r['collectionsToday'] = ((r['collectionsToday'] ?? 0) as num) + 1;
        }
      }
      await _prefs.setString('cache.members', jsonEncode(rows));
    } catch (_) {}
  }

  /// The saved list, filtered like the server would: ALL | PENDING |
  /// COLLECTED | MINE and a name, account or phone search. Not yet collected first.
  List<Map<String, dynamic>> searchSaved(String search, {String filter = 'ALL', int? limit}) {
    final q = search.trim().toLowerCase();
    final rows = cachedMembers().rows.where((m) {
      if (filter == 'MINE' && m['assignedToMe'] != true) return false;
      final done = ((m['collectedToday'] ?? 0) as num) > 0;
      if (filter == 'PENDING' && done) return false;
      if (filter == 'COLLECTED' && !done) return false;
      if (q.isEmpty) return true;
      return '${m['customerName']} ${m['accountNumber']} ${m['phoneNumber'] ?? ''}'.toLowerCase().contains(q);
    }).toList()
      ..sort((a, b) => (((a['collectedToday'] ?? 0) as num) > 0 ? 1 : 0).compareTo(((b['collectedToday'] ?? 0) as num) > 0 ? 1 : 0));
    return limit == null ? rows : rows.take(limit).toList();
  }

  bool get hasSavedMembers => _prefs.getString('cache.members') != null;

  ({List<Map<String, dynamic>> rows, DateTime? at}) cachedMembers() {
    final raw = _prefs.getString('cache.members');
    final at = DateTime.tryParse(_prefs.getString('cache.members.at') ?? '');
    if (raw == null) return (rows: const [], at: null);
    try {
      final now = DateTime.now();
      final sameDay = at != null && at.year == now.year && at.month == now.month && at.day == now.day;
      final rows = (jsonDecode(raw) as List).map((e) {
        final m = Map<String, dynamic>.from(e);
        // Saved on another day: nobody is collected "today" yet.
        if (!sameDay) m['collectedToday'] = 0;
        return m;
      }).toList();
      return (rows: rows, at: at);
    } catch (_) {
      return (rows: const [], at: null);
    }
  }

  /// A cheap "is the server there?" check for the offline screens. Any HTTP
  /// answer counts; only no answer at all means offline.
  Future<bool> ping() async {
    try {
      await Dio(BaseOptions(baseUrl: baseUrl, connectTimeout: const Duration(seconds: 6), receiveTimeout: const Duration(seconds: 6))).get('/health');
    } on DioException catch (e) {
      if (e.response == null) {
        reachable.value = false;
        return false;
      }
    } catch (_) {
      reachable.value = false;
      return false;
    }
    reachable.value = true;
    lastOk = DateTime.now();
    return true;
  }

  Future<Map<String, dynamic>> _send(Future<Response> Function() call, {bool retryAuth = true}) async {
    try {
      final r = await call();
      reachable.value = true;
      lastOk = DateTime.now();
      final d = r.data;
      return d is Map ? Map<String, dynamic>.from(d) : {'data': d};
    } on DioException catch (e) {
      final status = e.response?.statusCode;
      if (status == 401 && retryAuth) {
        if (await _refreshToken()) return _send(call, retryAuth: false);
        await _clearSession();
      }
      if (e.response == null) {
        reachable.value = false;
        throw ApiError(t('common.network'), network: true);
      }
      reachable.value = true;
      final body = e.response?.data;
      String msg = t('common.error');
      String? code;
      if (body is Map) {
        final m = body['message'];
        msg = (m is List ? m.join('\n') : (m?.toString() ?? msg));
        code = body['messageCode']?.toString();
      }
      throw ApiError(msg, code: code, status: status);
    }
  }

  String get _b => '/banks/${staff!.bankId}/pigmy';

  // ── Pigmy ────────────────────────────────────────────────────────────
  Future<Map<String, dynamic>> summary() async {
    final d = Map<String, dynamic>.from((await _send(() => _dio.get('$_b/summary')))['data'] ?? {});
    final mode = d['deployment'] == 'on-premise' ? 'on-premise' : 'cloud';
    if (mode != deployment || _prefs.getString('app.deployment') == null) {
      deployment = mode;
      await _prefs.setString('app.deployment', mode);
    }
    syncMembers(); // not awaited: Home shows at once
    return d;
  }

  /// [status]: PENDING (not collected today) or COLLECTED (collected today).
  Future<Map<String, dynamic>> accounts({String search = '', bool mine = false, String? status, int limit = 20, int offset = 0}) async =>
      (await _send(() => _dio.get('$_b/accounts', queryParameters: {
                if (search.isNotEmpty) 'search': search,
                if (mine) 'mine': 'true',
                if (status != null) 'status': status,
                'limit': limit,
                'offset': offset,
              })))['data'];

  /// One member: customer details, the pigmy account, totals and the latest 10 collections.
  Future<Map<String, dynamic>> member(String accountId) async => (await _send(() => _dio.get('$_b/accounts/$accountId')))['data'];

  /// Staff of this office who may take collections (the agent pick list).
  Future<List<Map<String, dynamic>>> agents() async {
    final r = await _send(() => _dio.get('$_b/agents', queryParameters: {'branchId': staff!.branchId}));
    return ((r['data'] as List?) ?? const []).map((e) => Map<String, dynamic>.from(e)).toList();
  }

  /// Moves a member to another agent, or to none (null). Only for staff
  /// allowed to edit accounts; the server checks the agent and keeps the
  /// change in the account's history.
  Future<void> setAgent({required String customerId, required String accountId, String? agentUserId}) async =>
      await _send(() => _dio.patch('/banks/${staff!.bankId}/branches/${staff!.branchId}/customers/$customerId/accounts/$accountId',
          data: {'agentUserId': agentUserId}));

  /// Every transaction on one account (app collections and counter entries),
  /// newest first, with paging and an optional date range (yyyy-MM-dd).
  Future<Map<String, dynamic>> accountTransactions(String accountId, {int limit = 20, int offset = 0, String? from, String? to}) async =>
      await _send(() => _dio.get('/banks/${staff!.bankId}/branches/${staff!.branchId}/accounts/$accountId/transactions', queryParameters: {
                'limit': limit,
                'offset': offset,
                if (from != null) 'dateFrom': from,
                if (to != null) 'dateTo': to,
              }));

  /// The current access token, for the live-updates connection.
  String? get accessToken => _access;

  /// Collections newest first: one day (date) or a range (from..to, both
  /// included), mine / one agent, a member search; paged.
  Future<Map<String, dynamic>> collections(
          {String? date, String? from, String? to, bool mine = true, String? agentId, String? search, int limit = 20, int offset = 0}) async =>
      (await _send(() => _dio.get('$_b/collections', queryParameters: {
                if (date != null) 'date': date,
                if (from != null) 'from': from,
                if (to != null) 'to': to,
                if (mine) 'mine': 'true',
                if (!mine && agentId != null) 'agentId': agentId,
                if (search != null) 'search': search,
                'limit': limit,
                'offset': offset,
              })))['data'];

  Future<Map<String, dynamic>> receipt(String id) async => (await _send(() => _dio.get('$_b/collections/$id')))['data'];

  /// Posts one collection. [clientRef] makes a resend safe: the server returns the first receipt.
  Future<Map<String, dynamic>> collect({required String accountId, required double amount, required String clientRef, DateTime? collectedAt, String? note}) async =>
      (await _send(() => _dio.post('$_b/collections', data: {
                'accountId': accountId,
                'amount': amount,
                'clientRef': clientRef,
                if (collectedAt != null) 'collectedAt': collectedAt.toUtc().toIso8601String(),
                if (note != null && note.trim().isNotEmpty) 'note': note.trim(),
              })))['data'];
}

String _encode(Object o) => jsonEncode(o);
dynamic _decode(String s) => jsonDecode(s);
