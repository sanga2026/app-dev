// The agent's own page: a blue header (round avatar, name, role, office),
// three figures (today, this month, my members with how many are still to
// visit), then Settings: how the app looks (light, dark or as the phone is)
// and its language, each a row that opens a sheet, then the app itself: collections waiting on this phone
// (send now), live updates, server (phone builds), how the app works and
// the version. Sign out asks first, is refused while collections still
// wait on the phone (so none is ever lost), and clears what this phone kept
// for the user.

import 'package:flutter/foundation.dart';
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
import 'collections_list_screen.dart';
import 'members_screen.dart';
import 'shell.dart';
import 'waiting_screen.dart';
import '../ui/toast.dart';

const appVersion = '1.0.0'; // keep the same as pubspec.yaml

/// Each language in its own script, with its English name under it.
const _languageNames = {'en': 'English', 'kn': 'Kannada', 'hi': 'Hindi'};

class ProfileScreen extends StatefulWidget {
  final TabArgs args;
  const ProfileScreen({super.key, required this.args});
  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen> with LiveTab {
  @override
  TabArgs get args => widget.args;
  Map<String, dynamic>? _s;
  bool _sending = false;

  @override
  void didUpdateWidget(ProfileScreen old) {
    super.didUpdateWidget(old);
    tabChanged(old.args);
  }

  @override
  Future<void> reload() async {
    try {
      final s = await Api.instance.summary();
      if (mounted) setState(() => _s = s);
    } on ApiError catch (_) {
      // Figures are a bonus here; the settings still work offline.
    }
  }

  Future<void> _signOut() async {
    final waiting = OfflineQueue.instance.items.value.length;
    if (waiting > 0) {
      await confirmSheet(context,
          icon: Icons.cloud_upload_outlined,
          title: t('profile.signout_blocked'),
          body: t('profile.signout_pending', {'n': waiting}),
          yes: t('common.done'),
          tint: Pal.warn);
      return;
    }
    final ok = await confirmSheet(context,
        icon: Icons.logout_rounded,
        title: t('profile.signout_title'),
        body: t('profile.signout_confirm'),
        yes: t('profile.signout'),
        tint: Pal.bad);
    if (!ok) return;
    Live.instance.stop();
    OfflineQueue.instance.stop();
    MembersScreen.preset.value = null;
    PaintingBinding.instance.imageCache.clear();
    await Api.instance.logout();
  }

  Future<void> _sendNow() async {
    setState(() => _sending = true);
    final n = await OfflineQueue.instance.flush();
    if (!mounted) return;
    setState(() => _sending = false);
    showToast(context, n > 0 ? t('profile.sent', {'n': n}) : t('profile.not_sent'), kind: n > 0 ? ToastKind.success : ToastKind.offline);
  }

  void _help() => showAppSheet(
        context: context,
        builder: (ctx) => Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
          Text(t('profile.help_title'), style: Txt.heading),
          const SizedBox(height: 12),
          for (final k in ['one', 'two', 'three', 'four'])
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Icon(Icons.check_circle_rounded, color: Pal.brand, size: 20),
                const SizedBox(width: 10),
                Expanded(child: Text(t('profile.help_$k'), style: Txt.body)),
              ]),
            ),
          const SizedBox(height: 6),
          FilledButton(onPressed: () => Navigator.pop(ctx), child: Text(t('common.done'))),
        ]),
      );

  @override
  Widget build(BuildContext context) {
    final sc = Screen.of(context);
    final staff = Api.instance.staff!;
    final me = Map<String, dynamic>.from(_s?['me'] ?? {});
    final br = Map<String, dynamic>.from(_s?['branch'] ?? {});
    final top = MediaQuery.paddingOf(context).top;
    return Scaffold(
      body: RefreshIndicator(
        onRefresh: reload,
        child: ListView(physics: const AlwaysScrollableScrollPhysics(), padding: EdgeInsets.zero, children: [
          _header(sc, staff, top),
          Padding(
            padding: sc.page(top: 0, bottom: 28),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Transform.translate(
                offset: const Offset(0, -18),
                child: _s == null
                    ? const Skeleton(height: 78, radius: 18)
                    : IntrinsicHeight(child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                        Expanded(child: _mini(t('profile.today'), money(me['amount']), t('home.receipts', {'n': me['count'] ?? 0}), () => _openList())),
                        const SizedBox(width: 8),
                        Expanded(child: _mini(t('home.this_month'), money(me['monthAmount']), t('home.receipts', {'n': me['monthCount'] ?? 0}), () => _openList(month: true))),
                        const SizedBox(width: 8),
                        Expanded(child: _mini(t('profile.my_members'), '${br['myAccounts'] ?? 0}', t('profile.to_visit', {'n': br['myPending'] ?? 0}), _openMine)),
                      ])).animate().fadeIn(delay: 80.ms).slideY(begin: 0.2),
              ),
              SectionTitle(t('profile.settings').toUpperCase()),
              SoftCard(
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: Column(children: [
                  ValueListenableBuilder<String>(
                    valueListenable: appTheme,
                    builder: (_, now, __) => ListTile(
                      onTap: _pickTheme,
                      leading: _icon(Icons.palette_outlined, Pal.brand),
                      title: Text(t('profile.appearance'), style: Txt.title),
                      subtitle: Text(t('theme.$now'), style: Txt.sub),
                      trailing: Icon(Icons.chevron_right_rounded, color: Pal.ink3),
                    ),
                  ),
                  ValueListenableBuilder<String>(
                    valueListenable: appLanguage,
                    builder: (_, lang, __) => ListTile(
                      onTap: _pickLanguage,
                      leading: _icon(Icons.translate_rounded, Pal.brand),
                      title: Text(t('profile.language'), style: Txt.title),
                      subtitle: Text(supportedLanguages[lang] ?? lang, style: Txt.sub),
                      trailing: Icon(Icons.chevron_right_rounded, color: Pal.ink3),
                    ),
                  ),
                ]),
              ),
              SectionTitle(t('profile.app').toUpperCase()),
              SoftCard(
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: Column(children: [
                  ValueListenableBuilder<List<PendingCollection>>(
                    valueListenable: OfflineQueue.instance.items,
                    builder: (_, list, __) => ListTile(
                      onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const WaitingScreen())),
                      leading: _icon(Icons.cloud_upload_outlined, list.isEmpty ? Pal.good : Pal.warn),
                      title: Text(t('profile.waiting'), style: Txt.title),
                      subtitle: Text(list.isEmpty ? t('profile.waiting_none') : t('profile.waiting_n', {'n': list.length}), style: Txt.sub),
                      trailing: list.isEmpty
                          ? Row(mainAxisSize: MainAxisSize.min, children: [Icon(Icons.check_circle_rounded, color: Pal.good), Icon(Icons.chevron_right_rounded, color: Pal.ink3)])
                          : FilledButton.tonal(
                              onPressed: _sending ? null : _sendNow,
                              style: FilledButton.styleFrom(minimumSize: const Size(0, 38)),
                              child: _sending
                                  ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                                  : Text(t('profile.send_now')),
                            ),
                    ),
                  ),
                  ValueListenableBuilder<bool>(
                    valueListenable: Live.instance.online,
                    builder: (_, on, __) => ListTile(
                      onTap: _liveHelp,
                      leading: _icon(on ? Icons.bolt_rounded : Icons.bolt_outlined, on ? Pal.good : Pal.ink3),
                      title: Text(t('profile.live'), style: Txt.title),
                      subtitle: Text(on ? t('profile.live_on') : t('profile.live_off'), style: Txt.sub),
                      trailing: Row(mainAxisSize: MainAxisSize.min, children: [const LiveDot(), Icon(Icons.chevron_right_rounded, color: Pal.ink3)]),
                    ),
                  ),
                  if (!kIsWeb)
                    ListTile(
                      leading: _icon(Icons.dns_outlined, Pal.brand),
                      title: Text(t('profile.server'), style: Txt.title),
                      subtitle: Text(Api.instance.baseUrl, maxLines: 1, overflow: TextOverflow.ellipsis, style: Txt.sub),
                    ),
                  ListTile(
                    onTap: _help,
                    leading: _icon(Icons.help_outline_rounded, Pal.brand),
                    title: Text(t('profile.help_title'), style: Txt.title),
                    trailing: Icon(Icons.chevron_right_rounded, color: Pal.ink3),
                  ),
                  ListTile(
                    leading: _icon(Icons.info_outline_rounded, Pal.brand),
                    title: Text(t('app.name'), style: Txt.title),
                    subtitle: Text(t('profile.version', {'v': appVersion}), style: Txt.sub),
                  ),
                ]),
              ),
              const SizedBox(height: 22),
              FilledButton.icon(
                style: FilledButton.styleFrom(backgroundColor: Pal.bad),
                onPressed: _signOut,
                icon: const Icon(Icons.logout_rounded),
                label: Text(t('profile.signout')),
              ),
            ]),
          ),
        ]),
      ),
    );
  }

  Widget _header(Screen sc, Staff staff, double top) => Container(
        padding: EdgeInsets.fromLTRB(sc.page().left, top + 20, sc.page().left, 30),
        decoration: const BoxDecoration(
          gradient: LinearGradient(colors: [Color(0xFF2952FF), Color(0xFF1B36A8)], begin: Alignment.topLeft, end: Alignment.bottomRight),
          borderRadius: BorderRadius.vertical(bottom: Radius.circular(30)),
        ),
        child: Column(children: [
          Avatar(staff.name, size: sc.s(80), onBrand: true),
          const SizedBox(height: 12),
          Text(staff.name, textAlign: TextAlign.center, style: TextStyle(color: Colors.white, fontSize: sc.s(TypeScale.headline), fontWeight: FontWeight.w800)),
          const SizedBox(height: 2),
          Text(staff.role, style: const TextStyle(color: Colors.white70, fontSize: 13)),
          if (_s != null) ...[
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
              decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.16), borderRadius: BorderRadius.circular(20)),
              child: Row(mainAxisSize: MainAxisSize.min, children: [
                const Icon(Icons.account_balance_rounded, color: Colors.white, size: 15),
                const SizedBox(width: 6),
                Flexible(
                  child: Text('${_s!['branchName'] ?? ''} · ${_s!['bankName'] ?? ''}',
                      maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white, fontSize: 12.5, fontWeight: FontWeight.w600)),
                ),
              ]),
            ),
          ],
        ]).animate().fadeIn(duration: 300.ms),
      );

  /// Light / Dark / as the phone is, picked from a sheet; applied at once.
  Future<void> _pickTheme() async {
    final pick = await showAppSheet<String>(
      context: context,
      builder: (ctx) => _choices(ctx, t('profile.appearance'), appTheme.value, [
        ('light', Icons.light_mode_rounded, t('theme.light'), null),
        ('dark', Icons.dark_mode_rounded, t('theme.dark'), null),
        ('system', Icons.phone_android_rounded, t('theme.system'), null),
      ]),
    );
    if (pick != null) await Api.instance.setTheme(pick);
  }

  /// Each language in its own script, its English name under it.
  Future<void> _pickLanguage() async {
    final pick = await showAppSheet<String>(
      context: context,
      builder: (ctx) => _choices(ctx, t('profile.language'), appLanguage.value, [
        for (final e in supportedLanguages.entries)
          (e.key, Icons.translate_rounded, e.value, e.value != _languageNames[e.key] ? _languageNames[e.key] : null),
      ]),
    );
    if (pick != null) await Api.instance.setLanguage(pick);
  }

  Widget _choices(BuildContext ctx, String title, String now, List<(String, IconData, String, String?)> items) =>
      Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
        Text(title, style: Txt.heading),
        const SizedBox(height: 8),
        for (final (code, icon, label, sub) in items)
          ListTile(
            contentPadding: const EdgeInsets.symmetric(horizontal: 4),
            onTap: () => Navigator.pop(ctx, code),
            leading: _icon(icon, code == now ? Pal.brand : Pal.ink2),
            title: Text(label, style: Txt.title.copyWith(color: code == now ? Pal.brand : Pal.ink)),
            subtitle: sub == null ? null : Text(sub, style: Txt.sub),
            trailing: code == now ? Icon(Icons.check_circle_rounded, color: Pal.brand) : Icon(Icons.circle_outlined, color: Pal.line),
          ),
      ]);

  Widget _icon(IconData i, Color c) => Container(
        padding: const EdgeInsets.all(8),
        decoration: BoxDecoration(color: c.withValues(alpha: 0.1), shape: BoxShape.circle),
        child: Icon(i, color: c, size: 20),
      );

  void _openList({bool month = false}) => Navigator.of(context).push(MaterialPageRoute(
        builder: (_) => CollectionsListScreen(agentId: 'mine', month: month),
      ));

  void _openMine() {
    MembersScreen.preset.value = 'MINE';
    widget.args.goTo(1);
  }

  /// What "live" means and what happens without internet.
  void _liveHelp() => showAppSheet(
        context: context,
        builder: (ctx) => Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
          Text(t('profile.live'), style: Txt.heading),
          const SizedBox(height: 12),
          for (final (icon, key) in [
            (Icons.bolt_rounded, 'live.one'),
            (Icons.wifi_off_rounded, 'live.two'),
            (Icons.cloud_upload_outlined, 'live.three'),
            (Icons.refresh_rounded, 'live.four'),
          ])
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Icon(icon, color: Pal.brand, size: 20),
                const SizedBox(width: 10),
                Expanded(child: Text(t(key), style: Txt.body)),
              ]),
            ),
          const SizedBox(height: 6),
          FilledButton(onPressed: () => Navigator.pop(ctx), child: Text(t('common.done'))),
        ]),
      );

  Widget _mini(String label, String value, String note, VoidCallback onTap) => Material(
        color: Colors.transparent,
        child: InkWell(
          borderRadius: BorderRadius.circular(18),
          onTap: onTap,
          child: Ink(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: Pal.surface,
          borderRadius: BorderRadius.circular(18),
          border: Border.all(color: Pal.line),
          boxShadow: [BoxShadow(color: Pal.shadow, blurRadius: 14, offset: const Offset(0, 6))],
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(label, maxLines: 2, overflow: TextOverflow.ellipsis, style: Txt.meta.copyWith(fontWeight: FontWeight.w700, color: Pal.brand)),
          const SizedBox(height: 4),
          FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: Text(value, style: Txt.figure.copyWith(fontSize: 16))),
          Text(note, maxLines: 2, overflow: TextOverflow.ellipsis, style: Txt.meta),
        ]),
          ),
        ),
      );
}
