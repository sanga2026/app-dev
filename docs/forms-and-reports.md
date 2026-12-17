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

The seed (`42-standard-document-templates.seed.ts`) adds a form only if it is missing. It never overwrites a standard form the platform has edited.

## The designer

- **Blocks:** heading, text, boxed text, label & value list, table, two columns, signatures, line, space, page break. Drag a block onto the page, or click it to add it below the selected one. Blocks can be moved by dragging, or with the arrows on their toolbar.
- **Values:** grouped by what they belong to (bank, branch, customer, account, loan, period, totals, this document), and named in the user's language. Drag a value into any text box, or click it to insert it at the cursor. A value written as `{{customer.fullName}}` shows as a named chip on the page.
- **Formats:** `{{account.balance | money}}` prints ₹ 1,234.50; `| words` prints "Rupees One Thousand … Only". The others are `amount`, `date`, `number`, `percent`, `upper` and `lower`. Amounts and dates get a sensible format even without one.
- **Tables:** rows come from the document's list: transactions for passbook, statements and certificates, or the customer's accounts for summaries and letters. Each column has a heading, a value such as `{{row.credit}}`, an alignment and a width. An optional totals row can use values such as `{{totals.credits}}`.
- **Page setup:** A4, A5, Letter, Legal, passbook page or a custom size; portrait or landscape; margins; font; colours; watermark (e.g. DUPLICATE); a header for page 2 onwards; footer; page numbers.
- **Preview:** **Preview** fills the form with sample values, without saving it.
- **Read-only forms:** a bank sees a standard form with a lock and a **Copy to edit** button.

## Data and rules (API)

- Tables `document_templates` (RLS tier C: standard forms have `bankId` NULL, readable by everyone, writable only by the platform) and `document_template_defaults` (tier A: one choice per bank per document).
- The form that prints is chosen in this order: the one asked for, then the bank's choice, then the standard default.
- A form can't be deleted while it prints for the bank. The 9 delivered standard forms can't be deleted at all.
- Layouts are cleaned before saving (`sanitizeLayout`): unknown blocks and keys are dropped, numbers are kept within limits, and text length is capped.
- Lists that used to be CSV (account, customer, branch and all-bank transactions; interest summary; loan interest register; NPA list) are printed by `table-pdf.ts`.
- Offline, the waiting-entries list opens in a print window ("Save as PDF"), because the PC has no internet then.

## Fonts

Kannada, Hindi and ₹ need a Unicode font (`DOCUMENT_FONT_FILE`). See `deploy/DEPLOY.md` → *Printed forms*. Dev on Windows uses Nirmala UI. The Docker image ships Noto Kannada by default, which hasn't been tested on Linux yet.

## Change log

- **2026-12-17:** first version. 9 standard forms, designer, bank copies and defaults, printing from account and customer pages, all CSV exports replaced by PDF.
