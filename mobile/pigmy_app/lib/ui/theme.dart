// Colours and type for the app: the same blue and white as the Banking OS
// web app (portal tailwind.config.js: primary-600 #2952ff, ink-900 navy text,
// blue-tinted greys), so staff see one product on the counter and in the field.

import 'package:flutter/cupertino.dart' show CupertinoPageTransitionsBuilder;
import 'package:flutter/material.dart';

/// Light or dark: 'light', 'dark' or 'system' (as the phone is). Saved per phone.
final ValueNotifier<String> appTheme = ValueNotifier('system');

class Pal {
  /// Set by the app from [appTheme] and the phone's setting.
  static bool dark = false;
  static const brand = Color(0xFF2952FF); // primary-600
  static const brandDark = Color(0xFF1B36A8); // primary-800
  static Color get brandSoft => dark ? const Color(0xFF1E2A5C) : const Color(0xFFEAEFFF); // primary-100
  static Color get bg => dark ? const Color(0xFF0F1115) : const Color(0xFFF4F6FB); // ink-100
  static Color get surface => dark ? const Color(0xFF1A1D24) : Colors.white;
  // Text greys as in the rider app (true neutrals, readable on white and on
  // the page colour); blue stays for buttons, chosen chips and links.
  static Color get ink => dark ? const Color(0xFFF2F2F2) : const Color(0xFF111111);
  static Color get ink2 => dark ? const Color(0xFFC4C4C4) : const Color(0xFF545454);
  static Color get ink3 => dark ? const Color(0xFF9A9A9A) : const Color(0xFF6B6B6B);
  static Color get line => dark ? const Color(0xFF2A2E37) : const Color(0xFFE8E8E8);
  /// Inside search boxes and text fields at rest.
  static Color get field => dark ? const Color(0xFF22262E) : const Color(0xFFF3F3F3);
  /// Around the phone-sized app when it opens in a wide browser window.
  static Color get frame => dark ? const Color(0xFF090B0F) : const Color(0xFFE3E8F5);
  /// Navy-tinted shadow, as on the web cards.
  static Color get shadow => dark ? const Color(0x66000000) : const Color(0x2E101C3D);
  static const good = Color(0xFF1C8B4B);
  static const warn = Color(0xFFB86E00);
  static const bad = Color(0xFFC43D3D);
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
  /// The label over a group of rows ("TODAY", "ACCOUNT"); write it in capitals.
  static TextStyle get section => TextStyle(fontFamily: _f, fontSize: 11, fontWeight: FontWeight.w700, letterSpacing: 1.2, color: Pal.ink3);
  /// A row's or a card's title.
  static TextStyle get title => TextStyle(fontFamily: _f, fontSize: 14, fontWeight: FontWeight.w600, color: Pal.ink, height: 1.3);
  /// The line under a title.
  static TextStyle get sub => TextStyle(fontFamily: _f, fontSize: 12, color: Pal.ink3, height: 1.35);
  /// A paragraph to read.
  static TextStyle get body => TextStyle(fontFamily: _f, fontSize: 13, color: Pal.ink2, height: 1.4);
  /// Times, counts and small notes.
  static TextStyle get meta => TextStyle(fontFamily: _f, fontSize: 11, color: Pal.ink3);
  /// An amount or count in a row or tile.
  static TextStyle get figure => TextStyle(fontFamily: _f, fontSize: 14, fontWeight: FontWeight.w700, color: Pal.ink);
  /// A page heading.
  static TextStyle get page => TextStyle(fontFamily: _f, fontSize: TypeScale.page, fontWeight: FontWeight.w800, color: Pal.ink, letterSpacing: -0.3);
  /// A sheet or card heading.
  static TextStyle get heading => TextStyle(fontFamily: _f, fontSize: TypeScale.title, fontWeight: FontWeight.w800, color: Pal.ink);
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
        titleTextStyle: TextStyle(fontFamily: 'Jakarta', fontSize: 20, fontWeight: FontWeight.w700, color: Pal.ink)),
    // Fields as in the rider app: soft grey at rest, a thin blue edge while typing.
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Pal.field,
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
      hintStyle: TextStyle(color: Pal.ink3, fontWeight: FontWeight.w500),
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
      enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
      focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: Pal.brand, width: 1.5)),
      errorBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: Pal.bad, width: 1.5)),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: Pal.brand,
        foregroundColor: Colors.white,
        // The rider app's main button: 56 high, 16 corners, 15 semibold.
        minimumSize: const Size.fromHeight(56),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        textStyle: const TextStyle(fontFamily: 'Jakarta', fontSize: 15, fontWeight: FontWeight.w600, letterSpacing: 0.1),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: Pal.brand,
        minimumSize: const Size.fromHeight(56),
        side: BorderSide(color: Pal.line),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        textStyle: const TextStyle(fontFamily: 'Jakarta', fontSize: 15, fontWeight: FontWeight.w600),
      ),
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: Pal.surface,
      indicatorColor: Pal.brandSoft,
      elevation: 0,
      labelTextStyle: WidgetStateProperty.resolveWith((s) => TextStyle(
          fontFamily: 'Jakarta', fontSize: 12, fontWeight: s.contains(WidgetState.selected) ? FontWeight.w700 : FontWeight.w500,
          color: s.contains(WidgetState.selected) ? Pal.brand : Pal.ink2)),
    ),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: Pal.dark ? const Color(0xFF2E333D) : Pal.ink,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      contentTextStyle: const TextStyle(fontFamily: 'Jakarta', fontSize: 13, fontWeight: FontWeight.w600, color: Colors.white),
    ),
    // Chips as the rider app's filters: white, a thin grey edge; chosen = a
    // thin blue outline with blue words.
    chipTheme: base.chipTheme.copyWith(
      backgroundColor: Pal.surface,
      selectedColor: Pal.surface,
      showCheckmark: false,
      shape: const StadiumBorder(),
      side: WidgetStateBorderSide.resolveWith(
          (st) => st.contains(WidgetState.selected) ? const BorderSide(color: Pal.brand, width: 1.5) : BorderSide(color: Pal.line)),
      labelStyle: TextStyle(
        fontFamily: 'Jakarta',
        fontSize: 13,
        fontWeight: FontWeight.w600,
        color: WidgetStateColor.resolveWith((st) => st.contains(WidgetState.selected) ? Pal.brand : Pal.ink),
      ),
      secondaryLabelStyle: const TextStyle(fontFamily: 'Jakarta', fontSize: 13, fontWeight: FontWeight.w700, color: Pal.brand),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
    ),
    listTileTheme: ListTileThemeData(titleTextStyle: Txt.title, subtitleTextStyle: Txt.sub, iconColor: Pal.ink2),
    pageTransitionsTheme: const PageTransitionsTheme(builders: {
      TargetPlatform.android: FadeForwardsPageTransitionsBuilder(),
      TargetPlatform.iOS: CupertinoPageTransitionsBuilder(),
    }),
  );
}
