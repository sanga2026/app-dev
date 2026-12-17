/**
 * Filling a message template with real values, for every channel.
 *
 * Values are written {{group.field}} — the same as in printed forms. A value
 * that is missing becomes empty text, never "{{…}}", so a member never
 * receives a broken message.
 *
 * Email bodies may use three marks, all optional:
 *   **bold text**
 *   [link text](https://…)        a link
 *   [[Button text]](https://…)    a button
 * A blank line starts a new paragraph. SMS and WhatsApp are plain text.
 */

const TOKEN = /\{\{\s*([A-Za-z][\w.]*)\s*\}\}/g;

/** Keys used in a text, in order of first appearance. */
export function tokensIn(text: string): string[] {
  const seen: string[] = [];
  for (const m of (text ?? '').matchAll(TOKEN)) if (!seen.includes(m[1])) seen.push(m[1]);
  return seen;
}

/** Every use of a value, in order, repeats included — the SMS variables. */
export function tokenUses(text: string): string[] {
  return [...(text ?? '').matchAll(TOKEN)].map((m) => m[1]);
}

export function fill(text: string, values: Record<string, unknown>): string {
  return (text ?? '').replace(TOKEN, (_all, key: string) => {
    const v = values[key];
    return v === null || v === undefined ? '' : String(v);
  });
}

/** The text to register on the DLT portal: each value becomes {#var#}. */
export function dltText(text: string): string {
  return (text ?? '').replace(TOKEN, '{#var#}');
}

/** SMS values, in the order of the {#var#} slots. Not shortened: a link
 * must arrive whole (register it as a URL slot on the DLT portal). */
export function smsVars(text: string, values: Record<string, unknown>): string[] {
  return tokenUses(text).map((k) => {
    const v = values[k];
    return v === null || v === undefined ? '' : String(v);
  });
}

// GSM 03.38 basic set — anything else makes the whole SMS Unicode (70 a part).
const GSM = new Set(
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà^{}\\[~]|€'.split(''),
);

export function smsParts(text: string): { chars: number; parts: number; unicode: boolean } {
  const chars = [...(text ?? '')].length;
  const unicode = [...(text ?? '')].some((c) => !GSM.has(c));
  const single = unicode ? 70 : 160;
  const multi = unicode ? 67 : 153;
  const parts = chars === 0 ? 0 : chars <= single ? 1 : Math.ceil(chars / multi);
  return { chars, parts, unicode };
}

const esc = (v: string) =>
  v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Only http(s) and mailto/tel links are kept. */
const safeUrl = (u: string) => (/^(https?:\/\/|mailto:|tel:)/i.test(u.trim()) ? u.trim() : '');

/** Email body (already filled) → plain text. */
export function emailPlain(body: string): string {
  return (body ?? '')
    .replace(/\[\[([^\]]+)\]\]\(([^)\s]+)\)/g, (_a, label, url) => `${label}: ${url}`)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_a, label, url) => `${label} (${url})`)
    .replace(/\*\*([^*]+)\*\*/g, '$1');
}

function inline(line: string, accent: string): string {
  let out = esc(line);
  out = out.replace(/\[\[([^\]]+)\]\]\(([^)\s]+)\)/g, (_a, label, url) => {
    const href = safeUrl(url.replace(/&amp;/g, '&'));
    return href
      ? `<a href="${esc(href)}" style="display:inline-block;background:${accent};color:#fff;text-decoration:none;padding:9px 18px;border-radius:6px;font-weight:600">${label}</a>`
      : label;
  });
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_a, label, url) => {
    const href = safeUrl(url.replace(/&amp;/g, '&'));
    return href ? `<a href="${esc(href)}" style="color:${accent}">${label}</a>` : label;
  });
  return out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
}

export interface EmailBrand {
  /** Shown at the top of the email. */
  sender: string;
  accent?: string;
  footer?: string;
}

/** Email body (already filled) → HTML. */
export function emailHtml(subject: string, body: string, brand: EmailBrand): string {
  const accent = /^#[0-9a-f]{6}$/i.test(brand.accent ?? '') ? brand.accent! : '#2563eb';
  const paragraphs = (body ?? '')
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p style="margin:0 0 14px">${p.split('\n').map((l) => inline(l, accent)).join('<br>')}</p>`)
    .join('');
  return (
    `<div style="background:#f3f4f6;padding:24px 12px;font-family:Arial,Helvetica,sans-serif">` +
    `<div style="max-width:560px;margin:0 auto;background:#fff;border-radius:10px;overflow:hidden;border:1px solid #e5e7eb">` +
    `<div style="background:${accent};color:#fff;padding:14px 22px;font-size:15px;font-weight:700">${esc(brand.sender)}</div>` +
    `<div style="padding:22px;font-size:14px;color:#1f2937;line-height:1.6">` +
    `<h2 style="font-size:17px;margin:0 0 14px;color:#111827">${esc(subject)}</h2>${paragraphs}</div>` +
    `<div style="padding:12px 22px;background:#f9fafb;font-size:12px;color:#6b7280;border-top:1px solid #e5e7eb">` +
    `${esc(brand.footer ?? 'This is an automatic message. Please do not reply to it.')}</div>` +
    `</div></div>`
  );
}
