// Rupee amounts in Indian grouping (₹1,23,456.50) and short dates.

import 'package:intl/intl.dart';
import 'i18n.dart';

final _withPaise = NumberFormat.currency(locale: 'en_IN', symbol: '₹', decimalDigits: 2);
final _whole = NumberFormat.currency(locale: 'en_IN', symbol: '₹', decimalDigits: 0);

/// Reads a number that may arrive as int, double or a numeric string.
double numOf(Object? v) => v is num ? v.toDouble() : double.tryParse('${v ?? ''}') ?? 0;

/// ₹10 for whole rupees, ₹10.50 when there are paise.
String money(Object? v) {
  final n = numOf(v);
  return (n * 100).round() % 100 == 0 ? _whole.format(n) : _withPaise.format(n);
}

/// Always with paise, for receipts.
String moneyExact(Object? v) => _withPaise.format(numOf(v));

DateTime? dateOf(Object? v) => v == null ? null : DateTime.tryParse('$v')?.toLocal();

String _loc() => appLanguage.value == 'en' ? 'en_IN' : appLanguage.value;

String dateTimeText(Object? v) {
  final d = v is DateTime ? v : dateOf(v);
  return d == null ? '-' : DateFormat('d MMM yyyy, h:mm a', _loc()).format(d);
}

String timeText(Object? v) {
  final d = v is DateTime ? v : dateOf(v);
  return d == null ? '-' : DateFormat('h:mm a', _loc()).format(d);
}

String dayText(DateTime d) => DateFormat('EEE, d MMM', _loc()).format(d);

String weekdayShort(String isoDate) {
  final d = DateTime.tryParse(isoDate);
  return d == null ? '' : DateFormat('E', _loc()).format(d);
}

String isoDay(DateTime d) => DateFormat('yyyy-MM-dd').format(d);

/// 12 Mar 2026, for dates without a time (opened, maturity).
String dateOnlyText(Object? v) {
  final d = v is DateTime ? v : DateTime.tryParse('${v ?? ''}');
  return d == null ? '-' : DateFormat('d MMM yyyy', _loc()).format(d);
}
