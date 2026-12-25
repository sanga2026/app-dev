// Colours and type for the app: the Banking OS blue on plain white. A light,
// quiet look: white pages, thin grey outlines instead of shadows, small
// spaced capital labels, large calm figures, label-left / value-right rows.

import 'package:flutter/cupertino.dart' show CupertinoPageTransitionsBuilder;
import 'package:flutter/material.dart';

/// Light or dark: 'light', 'dark' or 'system' (as the phone is). Saved per phone.
final ValueNotifier<String> appTheme = ValueNotifier('system');

class Pal {
  /// Set by the app from [appTheme] and the phone's setting.
  static bool dark = false;
  static const brand = Color(0xFF2952FF); // primary-600
  static const brandDark = Color(0xFF1B36A8); // primary-800
  static Color get brandSoft => dark ? const Color(0xFF1E2A5C) : const Color(0xFFEDF1FF);
  /// Pages and cards are the same white; cards are told apart by a thin outline.
  static Color get bg => dark ? const Color(0xFF121317) : const Color(0xFFF5F7FC); // a breath of blue so white cards stand out
  static Color get surface => dark ? const Color(0xFF1A1C22) : Colors.white;
  // Soft charcoal text, mid grey for labels, light grey for small notes.
  static Color get ink => dark ? const Color(0xFFF0F1F4) : const Color(0xFF2F3140);
  static Color get ink2 => dark ? const Color(0xFFC6C8D0) : const Color(0xFF5D6070);
  static Color get ink3 => dark ? const Color(0xFF9A9CA8) : const Color(0xFF7C7E8C);
  static Color get line => dark ? const Color(0xFF2A2D35) : const Color(0xFFE9E9EC);
  /// Search box, chosen chip, and fields at rest.
  static Color get field => dark ? const Color(0xFF1F2128) : const Color(0xFFF2F3F5);
  /// Around the phone-sized app when it opens in a wide browser window.
  static Color get frame => dark ? const Color(0xFF090B0F) : const Color(0xFFE9ECF3);
  static Color get shadow => dark ? const Color(0x66000000) : const Color(0x14101C3D);
  static const good = Color(0xFF00A36C);
  static const warn = Color(0xFFB86E00);
  static const bad = Color(0xFFE8553B);
}

/// The type scale, the same steps as our rider app (HogonaType): 14 for most
/// reading, 15–16 for buttons and fields, 18–24 for headings, 30 for what is
/// read at arm's length. Plus Jakarta Sans is wide, so each step sits one
/// below the usual.
class TypeScale {
  static const double micro = 11, caption = 12, small = 14, body = 15, large = 16;
  static const double title = 18, headline = 20, page = 24, hero = 30;
}

/// Text styles taken from the rider app's Profile pages (HogonaText): a small
/// spaced capital label over each group, a semibold title on every row with
/// a grey line under it, quiet grey for details. Screens use these instead of
/// writing a size and weight.
class Txt {
  static const _f = 'Jakarta';
  /// The label over a group or a card ("TODAY'S COLLECTION"); write it in capitals.
  static TextStyle get section => TextStyle(fontFamily: _f, fontSize: 12, fontWeight: FontWeight.w600, letterSpacing: 2.0, color: Pal.ink3);
  /// A row's or a card's title.
  static TextStyle get title => TextStyle(fontFamily: _f, fontSize: 15, fontWeight: FontWeight.w500, color: Pal.ink, height: 1.3);
  /// The line under a title.
  static TextStyle get sub => TextStyle(fontFamily: _f, fontSize: 13, color: Pal.ink3, height: 1.35);
  /// A paragraph to read.
  static TextStyle get body => TextStyle(fontFamily: _f, fontSize: 14, color: Pal.ink2, height: 1.45);
  /// Times, counts and small notes.
  static TextStyle get meta => TextStyle(fontFamily: _f, fontSize: 12, color: Pal.ink3);
  /// An amount or count in a row or tile.
  static TextStyle get figure => TextStyle(fontFamily: _f, fontSize: 15, fontWeight: FontWeight.w500, color: Pal.ink);
  /// The label on the left of a label / value row.
  static TextStyle get label => TextStyle(fontFamily: _f, fontSize: 15, fontWeight: FontWeight.w400, color: Pal.ink2);
  /// The big amount at the top of a card.
  static TextStyle get hero => TextStyle(fontFamily: _f, fontSize: TypeScale.hero, fontWeight: FontWeight.w600, color: Pal.ink, letterSpacing: -0.5);
  /// A page heading.
  static TextStyle get page => TextStyle(fontFamily: _f, fontSize: TypeScale.page, fontWeight: FontWeight.w600, color: Pal.ink, letterSpacing: -0.2);
  /// A sheet or card heading.
  static TextStyle get heading => TextStyle(fontFamily: _f, fontSize: TypeScale.title, fontWeight: FontWeight.w600, color: Pal.ink);
}

ThemeData buildTheme() {
  final base = ThemeData(
    useMaterial3: true,
    brightness: Pal.dark ? Brightness.dark : Brightness.light,
    fontFamily: 'Jakarta',
    colorScheme: ColorScheme.fromSeed(seedColor: Pal.brand, primary: Pal.brand, surface: Pal.surface, brightness: Pal.dark ? Brightness.dark : Brightness.light),
    scaffoldBackgroundColor: Pal.bg,
  );
  return base.copyWith(
    textTheme: base.textTheme.apply(bodyColor: Pal.ink, displayColor: Pal.ink),
    appBarTheme: AppBarTheme(backgroundColor: Pal.bg, foregroundColor: Pal.ink, elevation: 0, scrolledUnderElevation: 0, centerTitle: false,
        titleTextStyle: TextStyle(fontFamily: 'Jakarta', fontSize: 20, fontWeight: FontWeight.w600, color: Pal.ink)),
    dividerTheme: DividerThemeData(color: Pal.line, thickness: 1, space: 1),
    // Tabs: grey words, the chosen one dark with a thick dark bar under it.
    tabBarTheme: TabBarThemeData(
      labelColor: Pal.ink,
      unselectedLabelColor: Pal.ink3,
      dividerColor: Pal.line,
      indicatorSize: TabBarIndicatorSize.label,
      indicator: UnderlineTabIndicator(borderSide: BorderSide(color: Pal.ink, width: 3.5), borderRadius: const BorderRadius.vertical(top: Radius.circular(3))),
      labelStyle: const TextStyle(fontFamily: 'Jakarta', fontSize: 16, fontWeight: FontWeight.w600),
      unselectedLabelStyle: const TextStyle(fontFamily: 'Jakarta', fontSize: 16, fontWeight: FontWeight.w500),
    ),
    // Fields as in the rider app: soft grey at rest, a thin blue edge while typing.
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Pal.field,
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
      hintStyle: TextStyle(color: Pal.ink3, fontWeight: FontWeight.w500),
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
      enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
      focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: Pal.brand, width: 1.2)),
      errorBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: Pal.bad, width: 1.5)),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: Pal.brand,
        foregroundColor: Colors.white,
        // The main button: 52 high, 12 corners, 15 semibold.
        minimumSize: const Size.fromHeight(52),
        elevation: 0,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        textStyle: const TextStyle(fontFamily: 'Jakarta', fontSize: 15, fontWeight: FontWeight.w600, letterSpacing: 0.1),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: Pal.brand,
        minimumSize: const Size.fromHeight(52),
        side: BorderSide(color: Pal.line),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        textStyle: const TextStyle(fontFamily: 'Jakarta', fontSize: 15, fontWeight: FontWeight.w600),
      ),
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: Pal.surface,
      // A soft blue pill behind the chosen tab's icon.
      indicatorColor: Pal.brandSoft,
      elevation: 0,
      surfaceTintColor: Colors.transparent,
      iconTheme: WidgetStateProperty.resolveWith((s) => IconThemeData(size: 26, color: s.contains(WidgetState.selected) ? Pal.brand : Pal.ink3)),
      labelTextStyle: WidgetStateProperty.resolveWith((s) => TextStyle(
          fontFamily: 'Jakarta', fontSize: 12.5, fontWeight: s.contains(WidgetState.selected) ? FontWeight.w600 : FontWeight.w500,
          color: s.contains(WidgetState.selected) ? Pal.brand : Pal.ink3)),
    ),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: Pal.dark ? const Color(0xFF2E333D) : Pal.ink,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      contentTextStyle: const TextStyle(fontFamily: 'Jakarta', fontSize: 13, fontWeight: FontWeight.w600, color: Colors.white),
    ),
    // Filter chips: the chosen one sits on a soft grey pill in dark words,
    // the others are plain grey words. No outlines.
    chipTheme: base.chipTheme.copyWith(
      backgroundColor: Pal.surface,
      selectedColor: Pal.brand,
      showCheckmark: false,
      shape: const StadiumBorder(),
      side: WidgetStateBorderSide.resolveWith((st) => BorderSide(color: st.contains(WidgetState.selected) ? Pal.brand : Pal.line)),
      labelStyle: TextStyle(
        fontFamily: 'Jakarta',
        fontSize: 13,
        fontWeight: FontWeight.w600,
        letterSpacing: 0.8,
        color: WidgetStateColor.resolveWith((st) => st.contains(WidgetState.selected) ? Colors.white : Pal.ink2),
      ),
      secondaryLabelStyle: TextStyle(fontFamily: 'Jakarta', fontSize: 13, fontWeight: FontWeight.w600, letterSpacing: 0.8, color: Colors.white),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
    ),
    listTileTheme: ListTileThemeData(titleTextStyle: Txt.title, subtitleTextStyle: Txt.sub, iconColor: Pal.ink2),
    pageTransitionsTheme: const PageTransitionsTheme(builders: {
      TargetPlatform.android: FadeForwardsPageTransitionsBuilder(),
      TargetPlatform.iOS: CupertinoPageTransitionsBuilder(),
    }),
  );
}
