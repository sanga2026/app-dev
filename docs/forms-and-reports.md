# Forms & Reports

Printed documents (passbook, statements, certificates, letters) are built from **forms**. A form is a page setup plus blocks that flow from top to bottom, like a word-processor page. Long statements therefore run onto more pages on their own.

Every download in the app is a PDF. The old CSV exports are gone.

## Who does what

| | Platform (Platform Owner) | Bank (Bank Admin) | Branch staff |
|---|---|---|---|
| Standard forms | create, edit, delete (except the 9 delivered ones), choose the standard default | view, preview, **copy** | — |
| Bank's own forms | — (never sees or edits a bank's forms) | create from scratch, edit, delete, switch off | — |
| Which form prints | the standard default per document | the bank's own choice per document; "back to standard" follows the platform again | — |
| Printing | — | from account / customer pages | from account / customer pages |

- **Permission:** `document-templates` (read / create / update / delete). Platform Owner and Bank Admin have full access. Support, Auditor, Branch Manager, Loan Officer, KYC Officer and Staff can read.
- **Sidebar:** shown on platform and bank screens, not to the support team.
- **Printing:** needs `accounting` → read, and the usual bank and branch checks. A teller in one branch cannot print another branch's passbook.

## Delivered standard forms

| Code | Document | Printed from |
|---|---|---|
| STD_PASSBOOK | Passbook | Account → Download → Passbook (savings/current types) |
| STD_ACCOUNT_STATEMENT | Account statement | Account → Download → Statement (pick a period) |
| STD_LOAN_STATEMENT | Loan statement | Loan account → Download → Loan statement |
| STD_ACCOUNT_SUMMARY | Account summary | Customer → Transactions → Download → Account summary |
| STD_INTEREST_CERTIFICATE | Interest certificate | Account → Download → Interest certificate (pick a year) |
| STD_FD_CERTIFICATE | Fixed deposit receipt | FD / RD account → Download → Fixed deposit receipt |
| STD_LOAN_INTEREST_CERTIFICATE | Loan interest certificate | Loan account → Download → Loan interest certificate |
| STD_BALANCE_CONFIRMATION | Balance confirmation | Account → Download → Balance confirmation |
| STD_CUSTOMER_LETTER | Letter to a customer | Customer → Transactions → Download → Letter |

Each form is also delivered in **Kannada** (code ending `_KN`, e.g. `STD_PASSBOOK_KN`, named "ಪಾಸ್‌ಬುಕ್ (ಕನ್ನಡ)") and **Hindi** (`_HI`, "पासबुक (हिंदी)"): 27 standard forms in all. A bank picks the language it wants per page under **Which form prints**, or copies one. The language versions are built from the English forms with the phrase lists in `42-standard-document-templates-languages.ts`, so they keep the same layout and values. A new English line without a translation stops the seed with a clear message. Customer names, addresses, product names and narrations print as they were entered. Dates ("16 Dec 2026") and amounts in words ("Rupees … Only") print in English in every language.

On a Kannada or Hindi screen, the English standard forms are listed by their translated name with "(English)" after it, so nobody mistakes which language a form prints in. If the platform renames a standard form, its own name is shown instead.

The seed (`42-standard-document-templates.seed.ts`) adds a form only if it is missing. It never overwrites a standard form the platform has edited.

## The designer

- **Blocks:** heading, text, boxed text, label & value list, table, two columns, signatures, line, space, page break. Drag a block onto the page, or click it to add it below the selected one. Blocks can be moved by dragging, or with the arrows on their toolbar.
- **Values:** grouped by what they belong to (bank, branch, customer, account, loan, period, totals, this document), and named in the user's language. Drag a value into any text box, or click it to insert it at the cursor. A value written as `{{customer.fullName}}` shows as a named chip on the page.
- **Formats:** `{{account.balance | money}}` prints ₹ 1,234.50; `| words` prints "Rupees One Thousand … Only". The others are `amount`, `date`, `number`, `percent`, `upper` and `lower`. Amounts and dates get a sensible format even without one.
- **Tables:** rows come from the document's list: transactions for passbook, statements and certificates, or the customer's accounts for summaries and letters. Each column has a heading, a value such as `{{row.credit}}`, an alignment and a width. An optional totals row can use values such as `{{totals.credits}}`.
- **Page setup:** A4, A5, Letter, Legal, passbook page or a custom size; portrait or landscape; margins; font; colours; watermark (e.g. DUPLICATE); a header for page 2 onwards; footer; page numbers, with their own wording (`{page}` and `{pages}`, e.g. "ಪುಟ {page} / {pages}").
- **Size and side by side:** select a block and drag the blue handle on its right edge, or use the **Width** slider (10–100 %, in steps of 5). **Beside the block before** puts it on the same line as the previous block when their widths add up to 100 % or less. A narrower block can sit left, centre or right.
- **Put anywhere (pinned):** drag a block by the ✥ grip on its toolbar and drop it at any spot. It leaves the top-to-bottom flow and stays at that place, in mm from the page's top-left corner; it snaps to the margins and the centre. A full-width block starts at 40 % width when pinned. The corner buttons move it into a corner. **Print on** chooses first page only, every page, pages after the first, or last page only. **Back into the page flow** undoes it. Body drag still reorders a block in the flow.
- **First page and later pages:** **Top space on later pages** gives pages 2+ their own top margin (room for a block pinned on "Pages after the first"). The footer and page number can print on every page, the first, the later ones or the last. The header for page 2 onwards still works as before.
- **Colours and borders:** every block can have a fill, a border colour and thickness, rounded corners and inner space. Tables also have a heading fill and heading text colour, and **Lines around every cell**.
- **Your own tables:** choose **Your own rows** as a table's rows: type the columns and rows yourself (values and calculations allowed in any cell). One row is fine. The heading row can be hidden.
- **Calculations:** in the Values tab, **Calculations → New**. Give it a name and a formula, e.g. `account.balance - loan.totalOutstanding` or `round(account.principal * account.interestRate / 100, 2)`. Buttons add + − × ÷, brackets, `sum`, `min`, `max`, `avg`, `count`, `round` and `if(test, then, else)`. `sum(transactions.credit)` adds up a table column. The result with sample values shows as you type, and unknown values are pointed out. The calculation is then a value like any other (`{{calc.<name>}}`). In a table's total line, the Σ button writes `{{= sum(row.credit) | amount}}`. A formula can also be typed straight into text as `{{= ... }}` (without `|` or `||`). Formulas never run code: they are read by a small parser (`document-formula.ts`, copied in the portal as `formula.ts`); dividing by zero gives 0.
- **More values:** besides the hand-picked values, every stored field of the bank, branch, customer, account and loan is offered under "<record> – more fields" (secrets, internal ids and nested data are left out). The bank's own customer fields (Custom Fields page) appear under "Your customer fields". These extra field names show in English on Kannada and Hindi screens.
- **Print only when:** a block can be left out when a chosen value is empty or zero (e.g. the nominee line).
- **End the page after the last block:** for slips and receipts: one page, exactly as tall as what is on it.
- **Preview:** **Preview** fills the form with sample values, without saving it.
- **Read-only forms:** a bank sees a standard form with a lock and a **Copy to edit** button.

## Data and rules (API)

- Tables `document_templates` (RLS tier C: standard forms have `bankId` NULL, readable by everyone, writable only by the platform) and `document_template_defaults` (tier A: one choice per bank per document).
- The form that prints is chosen in this order: the one asked for, then the bank's choice, then the standard default.
- A form can't be deleted while it prints for the bank. The delivered standard forms can't be deleted at all.
- Layouts are cleaned before saving (`sanitizeLayout`): unknown blocks and keys are dropped, numbers are kept within limits, and text length is capped.
- Lists that used to be CSV (account, customer, branch and all-bank transactions; interest summary; loan interest register; NPA list) are printed by `table-pdf.ts`.
- Offline, the waiting-entries list opens in a print window ("Save as PDF"), because the PC has no internet then.

## Fonts

Kannada, Hindi and ₹ need Unicode fonts. Each text block picks a font by its script (`DOCUMENT_FONT_KANNADA_FILE`, `DOCUMENT_FONT_DEVANAGARI_FILE`, or one `DOCUMENT_FONT_FILE` for everything). Any character the chosen font lacks goes to the next font that has it, and finally to the built-in font, so nothing prints as a box. Dev on Windows uses Nirmala UI; the Docker image ships Noto Sans Kannada and Devanagari. See `deploy/DEPLOY.md` → *Printed forms*.

## PDF preview window and file names (2026-12-25)
- **Window:** every PDF opens in the shared preview (`shared/components/ui/pdf-preview`). **Download** and **Print** are in the top bar beside ✕; the Close / Save PDF / Print row under the PDF is gone. The browser viewer keeps its own bar (zoom, pages, search); its save icon still uses a random name, so **Download** is the one that keeps the proper name.
- **Title:** made from the file name: "Trial balance · BR003 · 01 Apr 2026 – 25 Dec 2026". The file name shows under it.
- **File names** (server, `pdfFileName` + `dateSpan` in `document-templates/table-pdf.ts`; forms in `document-context.service.ts`):
  - statement / transactions: `statement-SB001011-2026-04-01-to-2026-12-25.pdf`, `transactions-BR003-…`;
  - passbook: `passbook-SB001011.pdf` (runs from opening, no dates);
  - ledger: `trial-balance-BR003-2026-04-01-to-2026-12-25.pdf`, `balance-sheet-BR003-as-on-2026-12-25.pdf`, `…-all-branches-…` for head office;
  - as-of forms: `balance-confirmation-SB001011-as-on-2026-12-25.pdf`; customer forms: `customer-letter-CUS001019.pdf`; invoices: `invoice-<number>.pdf`;
  - reports: `interest-summary-<branch|all-branches>-<dates>.pdf`, `npa-overdue-loans-<branch>-<date>.pdf`, `loan-interest-certificate-<loan>-<dates>.pdf`.
- **CORS** now exposes `Content-Disposition`, so the web app reads the name on any setup.
- **Checks:** API name test 10/10 (statement, passbook, account and branch transactions, trial balance, balance sheet, balance confirmation, customer letter, header exposed). Screen test 18/18 as Meena at Fort (trial balance, balance confirmation and a Forms-page sample: buttons in the top bar, none below, viewer bar kept, Download saves under the shown name; Kannada label). The Forms list and the designer's sample now open in the same shared window (`<form-name>-sample.pdf`).

## Change log

- **2026-12-17 (night):** 12 standard ledger forms, one per Ledger tab (Balance Sheet, Profit & Loss, Trial Balance, Day Book, Cash & Bank, Chart of accounts, Schedule summary, Schedule of one head, Reconciliation, Voucher approvals, Closing register, Adjustment register); the words the system fills in follow the form's language (`page.language`, or the script of the form's text) with the Ledger field group and Ledger rows table; printed from the PDF button on each Ledger tab. See `docs/ledger-adjustments.md`.
- **2026-12-17 (evening):** designer: resize handle and widths, blocks side by side, pin a block anywhere with per-page printing (first / every / later / last), later-page top space and footer pages, fill/border/corners/inner space on every block, own table rows with grid lines and heading colours, calculations (named and typed), every stored field and the bank's custom fields as values, print-only-when, end the page after the last block. Choosing the platform's default standard form again clears the bank's saved choice.
- **2026-12-17 (later):** Kannada and Hindi versions of all 9 standard forms; page number wording setting; standard form names translated on the screen; label-and-value rows measured in the font each part is drawn in (a long English name under a Kannada or Hindi label no longer overlaps the next row); a branch's IFSC can be filled in once if it was left empty.
- **2026-12-17:** first version. 9 standard forms, designer, bank copies and defaults, printing from account and customer pages, all CSV exports replaced by PDF.
