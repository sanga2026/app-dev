---
name: banking-help
description: How to write and update Banking OS Help articles (the in-app Help page) for every new or changed feature - structure, worked example, audience, English/Kannada/Hindi text matching the screen labels, the seed rules. Use whenever a feature is added or corrected, and when the user asks for documentation customers will read.
---

# Help articles

**Every feature change updates its Help article in the same piece of work.**
Readers are bank and branch staff, not developers. Don't describe platform
internals or other banks' data ("the platform takes care of it" is enough).

## Where
- Standard articles: `api/src/database/seeds/51-help-articles.data.ts` (`STANDARD_HELP_ARTICLES`), seeded by `51-help-articles.seed.ts` with `npm run seed`.
- The seed adds new articles and refreshes an existing one **only while nobody has edited it on the Help page**. If a person edited it, tell the user the seed did not overwrite it.
- Page notes for developers: `docs/help-articles.md` (change log).

## Fields
`slug` (web name, stays the same), `category` (GETTING_STARTED, CUSTOMERS, ACCOUNTS, LOANS, LEDGER, REPORTS, COMMUNICATION, OFFLINE, ADMIN, SECURITY, BANK, PLATFORM), `audience` (ALL, BANK, BRANCH, PLATFORM), `sortOrder`, `tags` (search words, include local terms), `title` and `summary` in en/kn/hi, `body` (English markdown), `bodyI18n: { kn, hi }`.

## Structure of a body
1. **Who does what** — which role and level (branch / head office), which permission.
2. **What it covers** — a short list.
3. **Steps** — numbered, using the exact menu and button names.
4. **After / other actions** — a table "Button | Use it when".
5. **Example** — real-looking numbers in ₹ with Indian grouping, and for money the Dr/Cr lines.
6. **Checks / problems** — what a warning means and what to do.

Keep sentences short. Headings `##`, lists, tables, bold for button names.

## Three languages
- Write `bodyI18n.kn` and `bodyI18n.hi` with the same structure as English.
- **Button and menu names must match the screen labels** in `portal/public/assets/i18n/{kn,hi}.json`. Look them up with a node one-liner before writing; never invent a translation for a label.
- Numbers, ₹ amounts and Dr/Cr stay as digits.

## Done when
- [ ] Article added or updated (en, kn, hi), labels checked against the i18n files.
- [ ] `npx tsc --noEmit -p tsconfig.json` in `api/` passes, `npm run seed` run, seed output shows it added or refreshed.
- [ ] Opened on the Help page in English and one other language (screenshot looked at).
- [ ] `docs/help-articles.md` change log line added.
