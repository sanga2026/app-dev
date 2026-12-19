import { TranslateService } from '@ngx-translate/core';
import { MessageCatalog, MessageChannel } from '../../shared/services/message-templates.service';

/**
 * Names on the Messages pages in the screen's language. The API sends
 * English names; a translation key wins when it exists.
 */
function pick(t: TranslateService, key: string, fallback: string): string {
  const v = t.instant(key);
  return v === key ? fallback : v;
}

export function eventLabel(t: TranslateService, cat: MessageCatalog | null, key: string): string {
  return pick(t, `MSG.EVENT.${key}.LABEL`, cat?.events.find((e) => e.key === key)?.label ?? key);
}

export function eventDescription(t: TranslateService, cat: MessageCatalog | null, key: string): string {
  return pick(t, `MSG.EVENT.${key}.DESC`, cat?.events.find((e) => e.key === key)?.description ?? '');
}

export function valueLabel(t: TranslateService, key: string, fallback: string): string {
  return pick(t, `MSG.VALUE.${key.replace('.', '_').toUpperCase()}`, fallback);
}

export function sectionLabel(t: TranslateService, cat: MessageCatalog | null, key: string): string {
  return pick(t, `MSG.SECTION.${key.toUpperCase()}`, cat?.sections.find((s) => s.key === key)?.label ?? key);
}

export const CHANNEL_ICON: Record<MessageChannel, { icon: string; tone: string; bar: string }> = {
  EMAIL: { icon: 'pi-envelope', tone: 'bg-sky-50 text-sky-600 dark:bg-sky-900/30 dark:text-sky-400', bar: 'bg-sky-500' },
  SMS: { icon: 'pi-mobile', tone: 'bg-violet-50 text-violet-600 dark:bg-violet-900/30 dark:text-violet-400', bar: 'bg-violet-500' },
  WHATSAPP: { icon: 'pi-whatsapp', tone: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400', bar: 'bg-emerald-500' },
  IN_APP: { icon: 'pi-bell', tone: 'bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400', bar: 'bg-amber-500' },
};

/** In-app alerts: who sends it, who gets it, which page it opens — in the screen's language. */
export function alertPart(t: TranslateService, cat: MessageCatalog | null, key: string, part: 'from' | 'to' | 'opens'): string {
  return pick(t, `MSG.EVENT.${key}.${part.toUpperCase()}`, cat?.events.find((e) => e.key === key)?.inApp?.[part] ?? '');
}

/** Is this an in-app alert? */
export const isInApp = (e: { channels?: string[] } | null | undefined): boolean => !!e?.channels?.includes('IN_APP');

export const LANGUAGE_NAME: Record<string, string> = { en: 'English', kn: 'ಕನ್ನಡ', hi: 'हिन्दी' };

/** A delivered template's name in the screen's language ("Money credited — SMS (ಕನ್ನಡ)"); own templates keep their name. */
export function templateName(
  t: TranslateService, cat: MessageCatalog | null,
  tpl: { name: string; delivered?: boolean; eventKey: string; channel: MessageChannel; language: string },
): string {
  if (!tpl.delivered) return tpl.name;
  return `${eventLabel(t, cat, tpl.eventKey)} — ${t.instant('MSG.CHANNEL.' + tpl.channel)} (${LANGUAGE_NAME[tpl.language] ?? tpl.language})`;
}
