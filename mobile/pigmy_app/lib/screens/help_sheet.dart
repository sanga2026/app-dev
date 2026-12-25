// "How the app works": four short steps in a sheet. Opened from Home's
// Help button and from Profile.

import 'package:flutter/material.dart';
import 'package:flutter_animate/flutter_animate.dart';
import '../core/i18n.dart';
import '../ui/sheets.dart';
import '../ui/theme.dart';

void showHelpSheet(BuildContext context) => showAppSheet(
      context: context,
      builder: (ctx) => Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
        Text(t('profile.help_title'), style: Txt.heading),
        const SizedBox(height: 12),
        for (final (i, k) in const ['one', 'two', 'three', 'four'].indexed)
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Container(
                width: 26,
                height: 26,
                alignment: Alignment.center,
                decoration: BoxDecoration(color: Pal.brandSoft, shape: BoxShape.circle),
                child: Text('${i + 1}', style: const TextStyle(color: Pal.brand, fontWeight: FontWeight.w700, fontSize: 13)),
              ),
              const SizedBox(width: 12),
              Expanded(child: Text(t('profile.help_$k'), style: Txt.body)),
            ]),
          ).animate().fadeIn(delay: (60 * i).ms, duration: 250.ms).slideX(begin: 0.06),
        const SizedBox(height: 6),
        FilledButton(onPressed: () => Navigator.pop(ctx), child: Text(t('common.done'))),
      ]),
    );
