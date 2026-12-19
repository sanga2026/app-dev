# Help page

One place for every guide and article, opened from **Help** in the sidebar (every role).

## What people see
- **Search** across titles, summaries, text and search words (several words must all match).
- **Section chips** (Getting started, Customers, Accounts, Loans, Ledger, Forms & reports, Communication, Without internet, Administration, Platform, Security, Your bank) with counts.
- **Article view**: formatted text (headings, steps, lists, tables, bold, links). Opening an article puts `?a=<web name>` in the address, so a link opens that article directly.
- **Languages**: titles and summaries of the standard articles are in English, Kannada and Hindi. Article text is English for now; a note says so on Kannada and Hindi screens.
- **Who sees what** (`audience`): ALL, BANK (bank staff, not the platform-only ones), BRANCH, PLATFORM (platform team only).

## Who can write
| Who | Can |
|---|---|
| Platform (help-articles create/update/delete) | Write and edit the **standard** articles every bank sees. |
| Bank admin (same permission) | Add the bank's **own** articles, or **write our own version** of a standard one (same web name → it replaces the standard one for that bank; deleting it brings the standard one back). Cannot edit or delete standard articles. |
| Everyone else | Read only. Drafts (not published) are hidden from them. |

Article text is shown safely: anything that looks like HTML or a script is shown as plain text.

## Data
- Table `help_articles` (migration `1787430000000-AddHelpArticles`), row-level security like the other bank tables.
- Standard articles: `api/src/database/seeds/51-help-articles.data.ts`, seeded by `51-help-articles.seed.ts`. The seed adds new ones and refreshes an existing one only while nobody has edited it on the Help page.
- Error messages in three languages: `52-system-messages-batch33.seed.ts`.

## Change log
- 2026-12-19: first version — 20 standard articles (getting around, keyboard, customers, accounts, loans and loan interest, ledger reports, closing a year / "Surplus of earlier years", adjustments, forms, messages, offline, approvers, users, support access, office servers, billing). Tests: API 28/28, browser 28/28 (en/kn/hi).
