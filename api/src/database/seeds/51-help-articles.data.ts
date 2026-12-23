/**
 * Standard Help articles (Help page). Titles and summaries in en/kn/hi; the
 * article text is English for now — a language without text shows English.
 * They can be edited on the Help page by the platform; the seed never
 * overwrites one a person has edited (see 51-help-articles.seed.ts).
 */
export interface StdArticle {
  slug: string;
  category: string;
  audience?: 'ALL' | 'PLATFORM' | 'BANK' | 'BRANCH';
  sortOrder: number;
  tags: string;
  title: { en: string; kn: string; hi: string };
  summary: { en: string; kn: string; hi: string };
  body: string;
  /** Article text in other languages; a language left out shows English. */
  bodyI18n?: { kn?: string; hi?: string };
}

export const STANDARD_HELP_ARTICLES: StdArticle[] = [
  {
    slug: 'getting-around', category: 'GETTING_STARTED', sortOrder: 10, tags: 'menu sidebar language search start',
    title: { en: 'Getting around Banking OS', kn: 'ಬ್ಯಾಂಕಿಂಗ್ OS ನಲ್ಲಿ ಸಂಚರಿಸುವುದು', hi: 'बैंकिंग OS में इधर-उधर जाना' },
    summary: { en: 'The menu, the working date, language, notifications and where to find things.', kn: 'ಮೆನು, ಕೆಲಸದ ದಿನಾಂಕ, ಭಾಷೆ, ಅಧಿಸೂಚನೆಗಳು ಮತ್ತು ಯಾವುದು ಎಲ್ಲಿದೆ.', hi: 'मेनू, कार्य तिथि, भाषा, सूचनाएँ और चीज़ें कहाँ मिलती हैं।' },
    body: `## The menu
The menu on the left shows only what your role is allowed to use. Its sections are fixed: **Banking** (customers, accounts, loans, ledger) and **Admin** (users, approvers, logs).

- Collapse it with the arrow at the top, or **Alt+B**. It remembers your choice on every computer you sign in on.
- **About** and **Help** are always at the bottom.

## The top bar
- **Branch name**: where you are working.
- **Today / working date**: the date your entries are posted on. If your bank allows back-dated work, a coloured strip says so.
- **Bell**: your notifications. Clicking one opens the exact record it is about.
- **Your name**: profile, language (English, ಕನ್ನಡ, हिन्दी) and sign out.

## Lists
Every list has filters in one row above it and loads more rows as you scroll down. The counter shows how many are loaded out of the total.

## Need more?
Search this Help page, or raise a **Support Ticket** from the menu.`,
  },
  {
    slug: 'keyboard-shortcuts', category: 'GETTING_STARTED', sortOrder: 20, tags: 'keyboard keys shortcuts arrows mouse',
    title: { en: 'Using the keyboard', kn: 'ಕೀಬೋರ್ಡ್ ಬಳಸುವುದು', hi: 'कीबोर्ड का उपयोग' },
    summary: { en: 'Move through menus, lists and tabs without the mouse. Press ? anywhere.', kn: 'ಮೌಸ್ ಇಲ್ಲದೆ ಮೆನು, ಪಟ್ಟಿ, ಟ್ಯಾಬ್‌ಗಳಲ್ಲಿ ಸಂಚರಿಸಿ. ಎಲ್ಲಿಯಾದರೂ ? ಒತ್ತಿ.', hi: 'माउस के बिना मेनू, सूची और टैब में चलें। कहीं भी ? दबाएँ।' },
    body: `Press **?** on any page to see this list.

| Keys | What they do |
|---|---|
| Alt+S | Go to the menu |
| ↑ / ↓ in the menu | Move between items; Enter opens |
| → | From the menu into the page |
| ↓ on a page | Into the list |
| ↑ / ↓ in a list | Move between rows; Enter opens the row |
| Home / End | First / last row |
| ← | From a list back to the menu |
| ← / → on tabs | Previous / next tab |
| / | The page's search box |
| Alt+M | Go to the page |
| Alt+B | Collapse or expand the menu |
| Esc | Close a window |

Inside a text box or a drop-down the arrow keys work as usual.`,
  },
  {
    slug: 'add-customer', category: 'CUSTOMERS', sortOrder: 10, tags: 'customer member kyc new cif documents',
    title: { en: 'Adding a customer and KYC', kn: 'ಗ್ರಾಹಕರನ್ನು ಸೇರಿಸುವುದು ಮತ್ತು KYC', hi: 'ग्राहक जोड़ना और KYC' },
    summary: { en: 'Create a member, upload their documents and get KYC verified.', kn: 'ಸದಸ್ಯರನ್ನು ರಚಿಸಿ, ದಾಖಲೆಗಳನ್ನು ಅಪ್‌ಲೋಡ್ ಮಾಡಿ ಮತ್ತು KYC ಪರಿಶೀಲಿಸಿ.', hi: 'सदस्य बनाएँ, दस्तावेज़ अपलोड करें और KYC सत्यापित कराएँ।' },
    body: `1. **Customers → New Customer.** Fill in the name, date of birth, phone and address. The address lists (District, Taluk, Village) follow each other; a list with only one choice fills itself.
2. Add the identity documents (Aadhaar, PAN, voter ID…) and upload clear photos or scans.
3. **Save.** The customer gets a CIF number and KYC shows *Pending*.
4. A **KYC officer** (or whoever your bank allows) opens the customer and verifies or rejects the KYC with a note. The maker is told in the bell.

Accounts and loans can only be opened for a customer whose KYC is verified (unless your bank set otherwise).

**No internet?** The form still saves on this computer and is created when the line returns — see *Working without internet*.`,
  },
  {
    slug: 'open-account', category: 'ACCOUNTS', sortOrder: 10, tags: 'account open savings fd rd pigmy nominee',
    title: { en: 'Opening an account', kn: 'ಖಾತೆ ತೆರೆಯುವುದು', hi: 'खाता खोलना' },
    summary: { en: 'Savings, fixed, recurring and pigmy accounts: products, nominees and the opening deposit.', kn: 'ಉಳಿತಾಯ, ನಿಶ್ಚಿತ, ಆವರ್ತ ಮತ್ತು ಪಿಗ್ಮಿ ಖಾತೆಗಳು: ಉತ್ಪನ್ನ, ನಾಮಿನಿ, ಆರಂಭಿಕ ಠೇವಣಿ.', hi: 'बचत, सावधि, आवर्ती और पिग्मी खाते: उत्पाद, नामिती और शुरुआती जमा।' },
    body: `1. Open the customer and press **Open Account**, or use **Accounts → Open Account**.
2. Pick the **product**. Its rate, minimum balance and interest rules come with it and are shown before you save.
3. Add a **nominee** if the product needs one.
4. Enter the **opening deposit** (at least the product's minimum).
5. Save. The account number is given straight away and the deposit appears in the account's transactions and in the Day Book.

Fixed and recurring deposits show their maturity date and amount before you save.`,
  },
  {
    slug: 'deposits-withdrawals', category: 'ACCOUNTS', sortOrder: 20, tags: 'credit debit deposit withdrawal cash receipt transfer',
    title: { en: 'Deposits, withdrawals and transfers', kn: 'ಠೇವಣಿ, ಹಿಂಪಡೆಯುವಿಕೆ ಮತ್ತು ವರ್ಗಾವಣೆ', hi: 'जमा, निकासी और ट्रांसफ़र' },
    summary: { en: 'Credit and Debit on an account, printing the receipt, and transfers between accounts.', kn: 'ಖಾತೆಗೆ ಜಮಾ ಮತ್ತು ಖರ್ಚು, ರಸೀದಿ ಮುದ್ರಣ, ಖಾತೆಗಳ ನಡುವೆ ವರ್ಗಾವಣೆ.', hi: 'खाते में क्रेडिट और डेबिट, रसीद छापना, खातों के बीच ट्रांसफ़र।' },
    body: `- **Credit** puts money in; **Debit** takes it out. Open the account (or use the buttons on the dashboard), enter the amount and a note, and confirm.
- A **receipt** opens after saving; print it or save it as PDF.
- **Transfer** moves money between two accounts in one step.
- A debit needs enough balance above the product's minimum. Large amounts may need a second person's approval if your bank set limits.
- A wrong entry is never deleted: a manager **reverses** it, which posts the opposite entry and keeps both on record.

Without internet, deposits are saved on the computer and posted when the line returns; withdrawals and transfers need the internet so a balance is never paid out twice.`,
  },
  {
    slug: 'loan-process', category: 'LOANS', sortOrder: 10, tags: 'loan apply approve disburse guarantor deduction',
    title: { en: 'Loans: apply, approve and pay out', kn: 'ಸಾಲ: ಅರ್ಜಿ, ಅನುಮೋದನೆ ಮತ್ತು ವಿತರಣೆ', hi: 'ऋण: आवेदन, स्वीकृति और वितरण' },
    summary: { en: 'From the application to the money in the member’s account, with guarantors and deductions.', kn: 'ಅರ್ಜಿಯಿಂದ ಸದಸ್ಯರ ಖಾತೆಗೆ ಹಣದವರೆಗೆ, ಜಾಮೀನುದಾರರು ಮತ್ತು ಕಡಿತಗಳೊಂದಿಗೆ.', hi: 'आवेदन से सदस्य के खाते में पैसे तक, जमानतदार और कटौतियों के साथ।' },
    body: `1. **Apply.** On the customer, press **Apply for Loan**. Pick the loan product; its rate, interest frequency and penalty come with it. Enter the amount and the term. The box shows the **total to repay by the due date** and the interest schedule before you submit.
2. Add **guarantors** — their amounts must cover the loan — and any **other deductions** (fees, share money).
3. **Approve.** The loan goes to the approvers for that amount (see *Approvers and limits*). If none are set, it is approved at once.
4. **Pay out (disburse).** The money goes to the member's savings account, less the deductions. Interest starts from that moment.

The loan account page then shows *What this loan will cost* — what was lent, repaid, owed today, and the next interest date.`,
  },
  {
    slug: 'loan-interest', category: 'LOANS', sortOrder: 20, tags: 'interest daily monthly quarterly penalty due date calculation',
    title: { en: 'How loan interest is worked out', kn: 'ಸಾಲದ ಬಡ್ಡಿ ಹೇಗೆ ಲೆಕ್ಕ ಹಾಕಲಾಗುತ್ತದೆ', hi: 'ऋण पर ब्याज कैसे निकाला जाता है' },
    summary: { en: 'Every day is charged; the frequency only decides when interest is added. Penalty after the due date.', kn: 'ಪ್ರತಿ ದಿನಕ್ಕೂ ಬಡ್ಡಿ; ಆವರ್ತನವು ಬಡ್ಡಿ ಯಾವಾಗ ಸೇರುತ್ತದೆ ಎಂದು ಮಾತ್ರ ತಿಳಿಸುತ್ತದೆ. ಗಡುವಿನ ನಂತರ ದಂಡ.', hi: 'हर दिन का ब्याज; आवृत्ति सिर्फ़ यह तय करती है कि ब्याज कब जुड़े। देय तिथि के बाद दंड।' },
    body: `**Interest = principal × rate × days ÷ 365**, for every day the money is out.

- The **accrual frequency** (daily, weekly, monthly, quarterly, half-yearly, yearly) only decides **when** interest is added to the loan. A daily and a monthly loan at the same rate cost the same per day.
- **Simple** interest is on the principal; **compound** on principal plus interest owed.
- **Penalty**: after the due date the penal rate is added, only for the days after it.
- **Owed today** always includes the days since the last posting.

### Payments
Every payment first clears the interest up to that day, then the principal. After a part payment the next interest is worked out on the lower principal.

### Changing terms
**Edit terms** (rate, penalty, frequency, due date) charges the old terms up to the change and the new ones from that day. Changing something and changing it back leaves the total unchanged.`,
  },
  {
    slug: 'loan-repay-settle', category: 'LOANS', sortOrder: 30, tags: 'repayment settle close interest only principal foreclosure',
    title: { en: 'Repayments and closing a loan', kn: 'ಮರುಪಾವತಿ ಮತ್ತು ಸಾಲ ಮುಚ್ಚುವುದು', hi: 'चुकौती और ऋण बंद करना' },
    summary: { en: 'Part payment, interest only, principal only and full settlement.', kn: 'ಭಾಗಶಃ ಪಾವತಿ, ಬಡ್ಡಿ ಮಾತ್ರ, ಅಸಲು ಮಾತ್ರ ಮತ್ತು ಪೂರ್ಣ ಮುಕ್ತಾಯ.', hi: 'आंशिक भुगतान, केवल ब्याज, केवल मूलधन और पूरा निपटान।' },
    body: `On the loan account press **Settle loan** and choose:

| Option | What it does |
|---|---|
| Part payment | Any amount: interest first, then principal. |
| Interest only | Pays the interest owed today; principal stays. |
| Principal only | Reduces the principal; interest owed stays. |
| Full settlement | Pays principal + interest to today (+ any foreclosure charge, rounded to the rupee) and closes the loan. |

The amounts are worked out by the system; if you type a different figure you must give a reason, and it is recorded.

**Send reminder** on an overdue loan messages the member and tells the branch staff.`,
  },
  {
    slug: 'ledger-reports', category: 'LEDGER', sortOrder: 10, tags: 'balance sheet profit loss trial balance day book pdf financial year',
    title: { en: 'Reading the ledger reports', kn: 'ಲೆಡ್ಜರ್ ವರದಿಗಳನ್ನು ಓದುವುದು', hi: 'लेजर रिपोर्ट पढ़ना' },
    summary: { en: 'Balance Sheet, Profit & Loss, Trial Balance and Day Book; financial years and PDFs.', kn: 'ಆಸ್ತಿ-ಹೊಣೆ ಪಟ್ಟಿ, ಲಾಭ-ನಷ್ಟ, ಟ್ರಯಲ್ ಬ್ಯಾಲೆನ್ಸ್, ದಿನಪುಸ್ತಕ; ಆರ್ಥಿಕ ವರ್ಷ ಮತ್ತು PDF.', hi: 'बैलेंस शीट, लाभ-हानि, ट्रायल बैलेंस और डे बुक; वित्त वर्ष और PDF।' },
    body: `**General Ledger** has a tab per report. At the top of each:

- **Financial year**: the current year and earlier ones (1 April – 31 March). A new year appears by itself on 1 April.
- **As on / From–To**: the date or range.
- **Preview PDF**: every tab opens as a PDF in the bank's form, in your language; print or save it from the preview.
- **Help**: the button next to Preview PDF opens the article for that tab, explaining every figure on it (*Ledger: Balance Sheet*, *Ledger: Day Book* and so on).

| Report | Answers |
|---|---|
| Balance Sheet | What the branch owns and owes on a date. Both sides must be equal. |
| Profit & Loss | Income and expenditure for the period, and the net profit. |
| Trial Balance | Every head's debit or credit balance; the totals must be equal. |
| Day Book | Every entry of a day, in order. |

Amounts use Indian grouping (₹1,23,456.00). Only a branch manager can correct figures (see *Year-end adjustments*); everyone else views.`,
  },
  {
    slug: 'year-end-closing', category: 'LEDGER', sortOrder: 20, tags: 'close year surplus earlier years reserve appropriation closing',
    title: { en: 'Closing a financial year (“Surplus of earlier years”)', kn: 'ಆರ್ಥಿಕ ವರ್ಷ ಮುಚ್ಚುವುದು (“ಹಿಂದಿನ ವರ್ಷಗಳ ಹೆಚ್ಚುವರಿ”)', hi: 'वित्त वर्ष बंद करना (“पिछले वर्षों का अधिशेष”)' },
    summary: { en: 'Why the Balance Sheet shows “An earlier financial year has not been closed” and how to clear it.', kn: 'ಆಸ್ತಿ-ಹೊಣೆ ಪಟ್ಟಿಯಲ್ಲಿ “ಹಿಂದಿನ ವರ್ಷ ಮುಚ್ಚಿಲ್ಲ” ಏಕೆ ಬರುತ್ತದೆ ಮತ್ತು ಅದನ್ನು ಹೇಗೆ ತೆರವುಗೊಳಿಸುವುದು.', hi: 'बैलेंस शीट पर “पिछला वित्त वर्ष बंद नहीं हुआ” क्यों दिखता है और इसे कैसे हटाएँ।' },
    body: `### Why the notice appears
When a financial year ends (31 March), its profit has to be **closed**: moved into the reserves and funds. Until that happens, the Balance Sheet shows the old year's profit on its own line, **“Surplus of earlier years”**, so both sides stay equal. The entries are fine — the year just has not been closed.

### What to do
1. **Check** that year's Profit & Loss (the notice has a link). Make sure all income and expenditure is in, especially anything posted on a back-dated working date.
2. **Close the year** — a bank admin, or anyone allowed to close periods: **General Ledger → Closing → Close year**, pick the year end (31 March).
3. **Share the surplus**: choose how much goes to Statutory Reserve and the other funds. Whatever is not shared stays as Retained Surplus.
4. **Done**: the notice disappears and the amount shows under Reserves.

**Branch staff and managers** who cannot close periods only need to tell the bank admin. Nothing else is needed at the branch.

Once a year is closed nobody can post or adjust entries in it.`,
  },
  {
    slug: 'ledger-adjustments', category: 'LEDGER', sortOrder: 30, tags: 'adjustment voucher correct change remove approval preview',
    title: { en: 'Year-end adjustments (branch manager)', kn: 'ವರ್ಷಾಂತ್ಯದ ಹೊಂದಾಣಿಕೆಗಳು (ಶಾಖಾ ವ್ಯವಸ್ಥಾಪಕ)', hi: 'वर्षांत समायोजन (शाखा प्रबंधक)' },
    summary: { en: 'Add, change or remove vouchers with a preview and approval, until the year is closed.', kn: 'ವರ್ಷ ಮುಚ್ಚುವವರೆಗೆ ಮುನ್ನೋಟ ಮತ್ತು ಅನುಮೋದನೆಯೊಂದಿಗೆ ವೋಚರ್ ಸೇರಿಸಿ, ಬದಲಿಸಿ ಅಥವಾ ತೆಗೆಯಿರಿ.', hi: 'वर्ष बंद होने तक पूर्वावलोकन और स्वीकृति के साथ वाउचर जोड़ें, बदलें या हटाएँ।' },
    body: `A branch manager can correct a year's books until it is closed:

- **Add** a new voucher, **Change** an existing one, or **Remove** one. Nothing is deleted: a change reverses the original and posts the corrected one, both on record.
- Start from **Adjustments → New adjustment**, or from the **Edit / Remove / Adjust** buttons on the report rows.
- **Review** shows how each head and the Balance Sheet will look after approval, with Dr/Cr for each change.
- Tick *I have checked*, confirm again, and save. It goes to the **approvers** (your own adjustments post at once if you are an approver within your limit).
- The **register** lists every adjustment of the year with its status.`,
  },
  {
    slug: 'forms-and-reports', category: 'REPORTS', sortOrder: 10, tags: 'forms passbook statement certificate pdf designer print',
    title: { en: 'Printed forms (passbook, statements, certificates)', kn: 'ಮುದ್ರಿತ ನಮೂನೆಗಳು (ಪಾಸ್‌ಬುಕ್, ಹೇಳಿಕೆ, ಪ್ರಮಾಣಪತ್ರ)', hi: 'छपे फ़ॉर्म (पासबुक, विवरण, प्रमाणपत्र)' },
    summary: { en: 'Standard forms, your own custom copies, and the drag-and-drop designer.', kn: 'ಪ್ರಮಾಣಿತ ನಮೂನೆಗಳು, ನಿಮ್ಮ ಸ್ವಂತ ಪ್ರತಿಗಳು ಮತ್ತು ಡ್ರ್ಯಾಗ್-ಅಂಡ್-ಡ್ರಾಪ್ ವಿನ್ಯಾಸಕ.', hi: 'मानक फ़ॉर्म, आपकी अपनी कस्टम प्रतियाँ और ड्रैग-एंड-ड्रॉप डिज़ाइनर।' },
    body: `Every report opens as a **PDF preview** first; from there you print it or save it.

- **Standard forms** come ready with the system (passbook, statement, interest certificate, FD certificate, ledger reports…). They cannot be edited.
- **Copy** a standard form (your copy is marked *Custom*), or start from scratch, in **Forms & Reports**. Drag blocks anywhere on the page, resize them, colour them, add tables, values (name, amount, account…) and calculations.
- Choose which form each page prints with (**Use for**). Until you choose, the standard form is used.`,
  },
  {
    slug: 'communication', category: 'COMMUNICATION', sortOrder: 10, tags: 'sms email whatsapp alerts bell notifications templates',
    title: { en: 'Messages and alerts', kn: 'ಸಂದೇಶಗಳು ಮತ್ತು ಎಚ್ಚರಿಕೆಗಳು', hi: 'संदेश और अलर्ट' },
    summary: { en: 'Email, SMS, WhatsApp and bell alerts: who gets what, switching them off, and own wording.', kn: 'ಇಮೇಲ್, SMS, WhatsApp ಮತ್ತು ಗಂಟೆ ಎಚ್ಚರಿಕೆಗಳು: ಯಾರಿಗೆ ಏನು, ಆಫ್ ಮಾಡುವುದು, ಸ್ವಂತ ಪದಗಳು.', hi: 'ईमेल, SMS, WhatsApp और घंटी अलर्ट: किसे क्या, बंद करना, अपने शब्द।' },
    body: `**Communication** lists every message the system sends — to members, branch staff and banks — by channel.

- All are **on** when a bank starts. A bank admin can switch off the ones it does not want (SMS and WhatsApp cost money per message; see *Billing & Usage*). A few, such as security alerts, cannot be switched off.
- The **standard wording** supplied with the system cannot be edited; **copy** it to write your bank's own (marked *Custom*), and choose which one is sent.
- **Preview** shows how it looks on a phone, in WhatsApp, in an email or as a bell alert.
- **Bell alerts** go only to the people concerned, and only if their role can open the page they link to.`,
  },
  {
    slug: 'offline-mode', category: 'OFFLINE', sortOrder: 10, tags: 'offline internet down sync waiting entries',
    title: { en: 'Working without internet', kn: 'ಇಂಟರ್ನೆಟ್ ಇಲ್ಲದೆ ಕೆಲಸ', hi: 'इंटरनेट के बिना काम' },
    summary: { en: 'What works offline, the yellow strip, waiting entries and what happens when the line returns.', kn: 'ಆಫ್‌ಲೈನ್‌ನಲ್ಲಿ ಏನು ಕೆಲಸ ಮಾಡುತ್ತದೆ, ಹಳದಿ ಪಟ್ಟಿ, ಕಾಯುತ್ತಿರುವ ನಮೂದುಗಳು.', hi: 'ऑफ़लाइन क्या चलता है, पीली पट्टी, प्रतीक्षारत प्रविष्टियाँ और लाइन लौटने पर क्या होता है।' },
    body: `When the internet drops, a **yellow strip** appears on every page.

**Still works** (saved on this computer): deposits, pigmy collections, loan repayments, new customers and new accounts. You get a receipt with a temporary number.

**Needs internet** (buttons are dimmed): withdrawals, transfers, approvals — so a balance can never be paid out twice.

When the line returns, entries are sent by themselves, dated the day they were taken. **Waiting entries** shows what is still on the computer. Anything the bank's rules refuse goes to the manager to review.

Do not clear the browser or replace the computer while entries are waiting.

If your branch is often without internet for days, ask us about the **office-server** edition: everything then runs on a small server in your own office.`,
  },
  {
    slug: 'approvers-and-limits', category: 'ADMIN', sortOrder: 10, tags: 'approver limit loan kyc voucher adjustment maker checker',
    title: { en: 'Approvers and limits', kn: 'ಅನುಮೋದಕರು ಮತ್ತು ಮಿತಿಗಳು', hi: 'स्वीकर्ता और सीमाएँ' },
    summary: { en: 'Who approves loans, KYC, vouchers and adjustments, and up to what amount.', kn: 'ಸಾಲ, KYC, ವೋಚರ್ ಮತ್ತು ಹೊಂದಾಣಿಕೆಗಳನ್ನು ಯಾರು, ಎಷ್ಟು ಮೊತ್ತದವರೆಗೆ ಅನುಮೋದಿಸುತ್ತಾರೆ.', hi: 'ऋण, KYC, वाउचर और समायोजन कौन और कितनी राशि तक स्वीकृत करता है।' },
    body: `**Approvers & limits** has a tab each for loans, KYC, vouchers and ledger adjustments.

- A person can be picked only if the matching flag is on in their user page (e.g. *Loan approver*).
- Each approver can have an **up to ₹** limit; above it the item goes to someone with a higher limit or the bank admin.
- The **branch manager** keeps his branch's lists, but cannot change his own entry — the bank admin does that.
- Nobody approves their own request (except an approver's own adjustment within the limit).`,
  },
  {
    slug: 'users-and-roles', category: 'ADMIN', sortOrder: 20, tags: 'users roles permissions password reset menu',
    title: { en: 'Users, roles and permissions', kn: 'ಬಳಕೆದಾರರು, ಪಾತ್ರಗಳು ಮತ್ತು ಅನುಮತಿಗಳು', hi: 'उपयोगकर्ता, भूमिकाएँ और अनुमतियाँ' },
    summary: { en: 'Adding staff, what each role can do, and resetting a password.', kn: 'ಸಿಬ್ಬಂದಿ ಸೇರಿಸುವುದು, ಪ್ರತಿ ಪಾತ್ರ ಏನು ಮಾಡಬಹುದು, ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸುವುದು.', hi: 'स्टाफ़ जोड़ना, हर भूमिका क्या कर सकती है, पासवर्ड रीसेट।' },
    body: `- **Manage Users → Add user**: name, email, phone, branch and role. They get an email to set their password.
- A **role** is a set of permissions (view, create, edit, delete… per area) and which menu items show. Standard roles: Bank Admin, Branch Manager, Loan Officer, KYC Officer, Branch Staff, Auditor.
- Copy a role to make the bank's own variant.
- **Reset password** on the user's page sends a new link. One person can be signed in on one device at a time; a second sign-in asks the first device to approve.`,
  },
  {
    slug: 'support-access-bank', category: 'SECURITY', audience: 'BANK', sortOrder: 10, tags: 'support access view approve security request',
    title: { en: 'When our support team asks to view your bank', kn: 'ನಮ್ಮ ಬೆಂಬಲ ತಂಡ ನಿಮ್ಮ ಬ್ಯಾಂಕ್ ನೋಡಲು ಕೇಳಿದಾಗ', hi: 'जब हमारी सहायता टीम आपका बैंक देखना माँगे' },
    summary: { en: 'Support access: you approve it, it is view-only, time-limited and every page opened is recorded.', kn: 'ಬೆಂಬಲ ಪ್ರವೇಶ: ನೀವು ಅನುಮೋದಿಸುತ್ತೀರಿ, ನೋಡಲು ಮಾತ್ರ, ಸಮಯ ಮಿತಿ, ತೆರೆದ ಪ್ರತಿ ಪುಟ ದಾಖಲಾಗುತ್ತದೆ.', hi: 'सहायता पहुँच: आप स्वीकृत करते हैं, केवल देखना, समय-सीमित, हर खोला पेज दर्ज।' },
    body: `Our support team can never see your data without your approval.

1. When support needs to look at something, they send a request with the reason and the areas they need. You get a bell alert.
2. Your bank admin (or the branch manager for one branch) opens **Access Requests** and approves or refuses, with a note.
3. While it is open they can only **view** — nothing can be changed — and only the areas you approved, for the hours you allowed.
4. **What was opened** lists every page they looked at, and any refused attempt. You can end the access at any time.`,
  },
  {
    slug: 'billing', category: 'BANK', audience: 'BANK', sortOrder: 10, tags: 'billing plan invoice sms charges usage features switch yearly quarterly reminder due',
    title: { en: 'Your plan, billing and payment', kn: 'ನಿಮ್ಮ ಯೋಜನೆ, ಬಿಲ್ಲಿಂಗ್ ಮತ್ತು ಪಾವತಿ', hi: 'आपका प्लान, बिलिंग और भुगतान' },
    summary: { en: 'What your plan includes, what you pay for, changing plan, and when bills are due.', kn: 'ನಿಮ್ಮ ಯೋಜನೆಯಲ್ಲಿ ಏನಿದೆ, ಯಾವುದಕ್ಕೆ ಪಾವತಿ, ಯೋಜನೆ ಬದಲಾವಣೆ, ಬಿಲ್ ಯಾವಾಗ ಬಾಕಿ.', hi: 'आपके प्लान में क्या है, आप किसका भुगतान करते हैं, प्लान बदलना, और बिल कब देय है।' },
    body: `**Billing & Usage** shows your plan, what it includes, this period's bill and every payment.

**What every plan includes:** members and KYC, accounts and deposits, loans, the ledger, reports and forms, branches, staff and roles, support, backups and security.

**What depends on your plan:** customer notifications, email, SMS and WhatsApp messages, staff chat, custom fields, job scheduling, the offline counter and investments. **Your plan** lists each one as included or not. A feature that is not in your plan does not appear in the app.

**What you pay for:**
- The plan price, for the frequency you chose (monthly, quarterly, half-yearly or yearly). Paying less often costs less per month.
- Branches and users above the number your plan includes, at the plan's price for each extra one.
- SMS and WhatsApp messages above the free amount each month, at the plan's price per message. Email and bell alerts are free.
- Branches have no plan of their own: they are covered by the bank's plan.

**Onboarding deposit:** a one-time amount set by your plan, paid before your bank goes live. Part payments are added together; the Billing tab shows how much is due and paid.

**Opening another branch:** your first branch (head office) is covered by the deposit. When you open a branch, the last step of the form shows whether it is included in your plan or not:
- **Included**: no extra cost.
- **Extra**: a one-time setup fee (on your next bill) and a monthly price. Tick **I accept these charges** to finish, or change to a bigger plan instead.
- **At your plan's limit**: change plan first.
An extra branch is charged from the day it opens (only its days in the first period) and then renews with your plan on the same due date, on the same bill.

**Users:** your plan may set how many users the head office can have and how many each branch can have, or one number for the whole bank. Only active users count. Switch off a user you no longer need, or change plan, to add more.

**Changing plan:** press **Compare plans or change**, pick a plan and frequency, then choose when it starts:
- **When this period ends** (recommended): nothing changes until then, and you can cancel the planned change.
- **Straight away**: the current period is billed for the days used, and the new plan starts now.
You see what you gain, what you lose and the new price before you confirm twice.

**When to pay:** the bill is raised at the end of each period. Reminders come 7 days and 1 day before the due date, on the day, and every day while it is unpaid. If a bill is still unpaid 5 days after its due date, the bank is paused until it is paid. To spend less on messages, switch off the ones you do not need in **Communication**.

**Need more time to pay?** Ask the platform team, for example if your bank pays its bills after the March audit. They can give you a set number of days to pay after every period, or extra time for one bill. Your service carries on as usual; the reminders and the pause move to the new date, and **Your bill** shows the date and the reason. If your bank was paused for an unpaid bill, it is switched back on.

**Paying in advance:** you can pay before a bill is raised. The money is kept as credit and used for your next bills automatically; **Your bill** shows how much is left.`,
  },
  {
    slug: 'home-dashboard', category: 'GETTING_STARTED', sortOrder: 15, tags: 'home dashboard tiles today cash',
    title: { en: 'Home and the dashboard', kn: 'ಮುಖಪುಟ ಮತ್ತು ಡ್ಯಾಶ್‌ಬೋರ್ಡ್', hi: 'होम और डैशबोर्ड' },
    summary: { en: 'What the tiles and charts show, and where each one takes you.', kn: 'ಟೈಲ್‌ಗಳು ಮತ್ತು ಚಾರ್ಟ್‌ಗಳು ಏನು ತೋರಿಸುತ್ತವೆ, ಪ್ರತಿಯೊಂದೂ ಎಲ್ಲಿಗೆ ಕರೆದೊಯ್ಯುತ್ತದೆ.', hi: 'टाइल और चार्ट क्या दिखाते हैं, और हर एक कहाँ ले जाता है।' },
    body: `- **Home** (branch) has the day's work in one place: quick Credit / Debit, new customer, open account, and the counts of what is waiting for you.
- **Dashboard** (bank) shows the whole bank: deposits, loans given and recovered, the cash position and each branch.
- Every figure comes straight from the books, so it matches the ledger reports.
- Click a tile to open its list with the matching filter already set.`,
  },
  {
    slug: 'profile-password-language', category: 'GETTING_STARTED', sortOrder: 30, tags: 'profile password language sign in device approve',
    title: { en: 'Your profile, password and language', kn: 'ನಿಮ್ಮ ಪ್ರೊಫೈಲ್, ಪಾಸ್‌ವರ್ಡ್ ಮತ್ತು ಭಾಷೆ', hi: 'आपकी प्रोफ़ाइल, पासवर्ड और भाषा' },
    summary: { en: 'Change your password and language, and approve a sign-in from another device.', kn: 'ಪಾಸ್‌ವರ್ಡ್ ಮತ್ತು ಭಾಷೆ ಬದಲಿಸಿ, ಇನ್ನೊಂದು ಸಾಧನದ ಸೈನ್-ಇನ್ ಅನುಮೋದಿಸಿ.', hi: 'पासवर्ड और भाषा बदलें, और दूसरे डिवाइस से साइन-इन स्वीकृत करें।' },
    body: `- Click your name at the top right → **Profile**.
- **Language**: English, ಕನ್ನಡ or हिन्दी. Screens, messages and printed forms follow it.
- **Password**: change it any time. Use at least 8 characters with a number and a symbol. Never share it.
- **One device at a time**: if you sign in somewhere else, the first device is asked to approve. If you did not try to sign in, refuse it and tell your admin.
- Forgot your password? Ask your bank admin to send a reset link.`,
  },
  {
    slug: 'notifications-bell', category: 'GETTING_STARTED', sortOrder: 40, tags: 'bell notifications alerts unread',
    title: { en: 'Notifications (the bell)', kn: 'ಅಧಿಸೂಚನೆಗಳು (ಗಂಟೆ)', hi: 'सूचनाएँ (घंटी)' },
    summary: { en: 'What reaches your bell, and opening the record it is about.', kn: 'ನಿಮ್ಮ ಗಂಟೆಗೆ ಏನು ಬರುತ್ತದೆ, ಸಂಬಂಧಿಸಿದ ದಾಖಲೆಯನ್ನು ತೆರೆಯುವುದು.', hi: 'घंटी में क्या आता है, और उससे जुड़ा रिकॉर्ड खोलना।' },
    body: `- The bell shows alerts meant for you: something waiting for your approval, a decision on your request, an overdue loan in your branch, a reply on your ticket.
- You only get alerts for work your role can open.
- Click an alert to open that exact record. **Notifications** lists them all, with read and unread.`,
  },
  {
    slug: 'working-date', category: 'GETTING_STARTED', sortOrder: 50, tags: 'working date back dated today posting date',
    title: { en: 'The working date (back-dated work)', kn: 'ಕೆಲಸದ ದಿನಾಂಕ (ಹಿಂದಿನ ದಿನಾಂಕದ ಕೆಲಸ)', hi: 'कार्य तिथि (पिछली तारीख़ का काम)' },
    summary: { en: 'Posting entries for an earlier day, and how interest follows it.', kn: 'ಹಿಂದಿನ ದಿನದ ನಮೂದುಗಳನ್ನು ದಾಖಲಿಸುವುದು ಮತ್ತು ಬಡ್ಡಿ ಹೇಗೆ ಅನುಸರಿಸುತ್ತದೆ.', hi: 'पिछले दिन की प्रविष्टियाँ दर्ज करना, और ब्याज कैसे उसका पालन करता है।' },
    body: `- The date at the top (**Today**) is the date your entries are posted on.
- If your bank allows it, a manager can pick an earlier **working date** to enter missed work. A coloured strip shows while you work on an earlier date.
- Interest is worked out again from that date, so balances stay right.
- A closed year can never be posted to.`,
  },
  {
    slug: 'install-app', category: 'GETTING_STARTED', sortOrder: 60, tags: 'install app desktop icon chrome edge update',
    title: { en: 'Installing the app on a computer', kn: 'ಕಂಪ್ಯೂಟರ್‌ನಲ್ಲಿ ಆ್ಯಪ್ ಸ್ಥಾಪಿಸುವುದು', hi: 'कंप्यूटर पर ऐप इंस्टॉल करना' },
    summary: { en: 'A desktop icon and its own window, from Chrome or Edge. Updates come by themselves.', kn: 'Chrome ಅಥವಾ Edge ನಿಂದ ಡೆಸ್ಕ್‌ಟಾಪ್ ಐಕಾನ್ ಮತ್ತು ಸ್ವಂತ ವಿಂಡೋ. ಅಪ್‌ಡೇಟ್‌ಗಳು ತಾನಾಗಿ ಬರುತ್ತವೆ.', hi: 'Chrome या Edge से डेस्कटॉप आइकन और अपनी विंडो। अपडेट अपने आप आते हैं।' },
    body: `1. Open the app in **Chrome** or **Edge** and press **Install app** at the top (or on the sign-in page).
2. Confirm. An icon appears on the desktop and the app opens in its own window.
3. When a new version is ready, a bar says so; press **Reload**.

Nothing extra is installed on the computer. To remove it, right-click the icon → Uninstall.`,
  },
  {
    slug: 'customer-detail', category: 'CUSTOMERS', sortOrder: 20, tags: 'customer page accounts documents history edit',
    title: { en: 'The customer page', kn: 'ಗ್ರಾಹಕರ ಪುಟ', hi: 'ग्राहक पेज' },
    summary: { en: 'Profile, KYC, accounts, loans, documents and every transaction of one member.', kn: 'ಒಬ್ಬ ಸದಸ್ಯರ ಪ್ರೊಫೈಲ್, KYC, ಖಾತೆಗಳು, ಸಾಲಗಳು, ದಾಖಲೆಗಳು ಮತ್ತು ಎಲ್ಲಾ ವಹಿವಾಟುಗಳು.', hi: 'एक सदस्य की प्रोफ़ाइल, KYC, खाते, ऋण, दस्तावेज़ और हर लेन-देन।' },
    body: `- **Profile**: personal and address details. Changes are recorded with who made them and when (**History**).
- **Accounts** and **Loans**: everything the member holds, with balances.
- **Documents**: the uploaded proofs. Only staff of the member's bank can open them.
- **Transactions**: every credit and debit across the member's accounts.
- **Print**: passbook, account summary, balance confirmation and other forms open as a PDF preview.`,
  },
  {
    slug: 'account-detail', category: 'ACCOUNTS', sortOrder: 30, tags: 'account page statement passbook interest freeze close',
    title: { en: 'The account page', kn: 'ಖಾತೆ ಪುಟ', hi: 'खाता पेज' },
    summary: { en: 'Balance, transactions, interest, statements and closing an account.', kn: 'ಬಾಕಿ, ವಹಿವಾಟುಗಳು, ಬಡ್ಡಿ, ಹೇಳಿಕೆಗಳು ಮತ್ತು ಖಾತೆ ಮುಚ್ಚುವುದು.', hi: 'शेष, लेन-देन, ब्याज, विवरण और खाता बंद करना।' },
    body: `- The top shows the balance, the product, the rate and the status.
- **Transactions** lists every entry; a manager can reverse a wrong one (the reversal is kept on record).
- **Interest**: when interest was last added and what has built up since.
- **Statement / Passbook**: pick a period; it opens as a PDF preview to print or save.
- **Close** an account: the system works out the final interest and the amount to pay out.`,
  },
  {
    slug: 'deposit-interest', category: 'ACCOUNTS', sortOrder: 40, tags: 'interest savings fd rd pigmy credit maturity renewal',
    title: { en: 'Interest on savings, FD, RD and pigmy', kn: 'ಉಳಿತಾಯ, FD, RD ಮತ್ತು ಪಿಗ್ಮಿ ಮೇಲಿನ ಬಡ್ಡಿ', hi: 'बचत, FD, RD और पिग्मी पर ब्याज' },
    summary: { en: 'When deposit interest is added, maturity, and automatic renewal.', kn: 'ಠೇವಣಿ ಬಡ್ಡಿ ಯಾವಾಗ ಸೇರುತ್ತದೆ, ಮುಕ್ತಾಯ ಮತ್ತು ಸ್ವಯಂ ನವೀಕರಣ.', hi: 'जमा पर ब्याज कब जुड़ता है, परिपक्वता और अपने आप नवीनीकरण।' },
    body: `- Each product sets the **rate**, whether interest is **simple or compound**, and how often it is added (monthly, quarterly, yearly…).
- Interest is added by the system on those dates; you do not need to do anything.
- **Fixed deposits** show the maturity date and amount. If the product allows **auto-renewal**, it renews on maturity at the current rate.
- **Closing early** uses the product's premature-closure rule.
- The account page shows what has built up since the last time interest was added.`,
  },
  {
    slug: 'transactions-list', category: 'ACCOUNTS', sortOrder: 50, tags: 'transactions list filter channel reverse search',
    title: { en: 'Finding transactions', kn: 'ವಹಿವಾಟುಗಳನ್ನು ಹುಡುಕುವುದು', hi: 'लेन-देन खोजना' },
    summary: { en: 'Every credit and debit at your branch, with filters and a PDF.', kn: 'ನಿಮ್ಮ ಶಾಖೆಯ ಎಲ್ಲಾ ಜಮಾ ಮತ್ತು ಖರ್ಚು, ಫಿಲ್ಟರ್‌ಗಳು ಮತ್ತು PDF ನೊಂದಿಗೆ.', hi: 'आपकी शाखा का हर क्रेडिट और डेबिट, फ़िल्टर और PDF के साथ।' },
    body: `- **Transactions** lists every entry at your branch, newest first. More load as you scroll.
- Filter by date, type, channel or account, or search by account number or name.
- **Preview** turns the filtered list into a PDF to print or save.
- Bank staff see all branches in **Accounting**.`,
  },
  {
    slug: 'loan-approvals-tasks', category: 'LOANS', sortOrder: 15, tags: 'my tasks approve reject pending kyc loan voucher',
    title: { en: 'My Tasks: approving and sending back', kn: 'ನನ್ನ ಕಾರ್ಯಗಳು: ಅನುಮೋದಿಸುವುದು ಮತ್ತು ಹಿಂದಿರುಗಿಸುವುದು', hi: 'मेरे कार्य: स्वीकृत करना और वापस भेजना' },
    summary: { en: 'Everything waiting for your decision — loans, KYC, vouchers, adjustments — in one list.', kn: 'ನಿಮ್ಮ ನಿರ್ಧಾರಕ್ಕೆ ಕಾಯುತ್ತಿರುವ ಎಲ್ಲವೂ — ಸಾಲ, KYC, ವೋಚರ್, ಹೊಂದಾಣಿಕೆ — ಒಂದೇ ಪಟ್ಟಿಯಲ್ಲಿ.', hi: 'आपके निर्णय की प्रतीक्षा में सब कुछ — ऋण, KYC, वाउचर, समायोजन — एक सूची में।' },
    body: `- **My Tasks** shows the items waiting for you, and your past decisions.
- Open one to see its details. **Approve**, or **send it back** with a note saying what to fix — the person who raised it is told.
- You only see items within your approval limit; larger ones go to someone with a higher limit.
- Nobody can approve their own request.`,
  },
  {
    slug: 'investments', category: 'LEDGER', sortOrder: 40, tags: 'investments fixed deposit other bank interest earned maturity',
    title: { en: 'Investments', kn: 'ಹೂಡಿಕೆಗಳು', hi: 'निवेश' },
    summary: { en: 'Where the society’s own money is placed and what it earns.', kn: 'ಸಂಘದ ಸ್ವಂತ ಹಣ ಎಲ್ಲಿ ಇಟ್ಟಿದೆ ಮತ್ತು ಅದು ಎಷ್ಟು ಗಳಿಸುತ್ತಿದೆ.', hi: 'समिति का अपना पैसा कहाँ लगा है और कितना कमा रहा है।' },
    body: `- Record deposits the society keeps with other banks (FDs, shares, bonds) with amount, rate and maturity.
- Interest earned is posted to the books; the Balance Sheet shows the investments under assets.
- On maturity, record the amount received; the difference goes to income.`,
  },
  {
    slug: 'reports-page', category: 'REPORTS', sortOrder: 20, tags: 'reports interest summary npa register tds auditor',
    title: { en: 'The Reports page', kn: 'ವರದಿಗಳ ಪುಟ', hi: 'रिपोर्ट पेज' },
    summary: { en: 'Interest summary, loan interest register, NPA list and certificates for your auditor.', kn: 'ಲೆಕ್ಕಪರಿಶೋಧಕರಿಗೆ ಬಡ್ಡಿ ಸಾರಾಂಶ, ಸಾಲ ಬಡ್ಡಿ ರಿಜಿಸ್ಟರ್, NPA ಪಟ್ಟಿ ಮತ್ತು ಪ್ರಮಾಣಪತ್ರಗಳು.', hi: 'लेखा परीक्षक के लिए ब्याज सारांश, ऋण ब्याज रजिस्टर, NPA सूची और प्रमाणपत्र।' },
    body: `- **Reports** has the bank- and branch-wide documents your CA or auditor asks for.
- Pick the report, the period and (for bank staff) the branch.
- **Preview PDF** shows it first; print or save it from the preview.`,
  },
  {
    slug: 'pdf-preview', category: 'REPORTS', sortOrder: 5, tags: 'pdf preview print save download',
    title: { en: 'Previewing, printing and saving PDFs', kn: 'PDF ಮುನ್ನೋಟ, ಮುದ್ರಣ ಮತ್ತು ಉಳಿಸುವುದು', hi: 'PDF पूर्वावलोकन, प्रिंट और सहेजना' },
    summary: { en: 'Every report and form opens in a preview first; then print it or save it.', kn: 'ಪ್ರತಿ ವರದಿ ಮತ್ತು ನಮೂನೆ ಮೊದಲು ಮುನ್ನೋಟದಲ್ಲಿ ತೆರೆಯುತ್ತದೆ; ನಂತರ ಮುದ್ರಿಸಿ ಅಥವಾ ಉಳಿಸಿ.', hi: 'हर रिपोर्ट और फ़ॉर्म पहले पूर्वावलोकन में खुलता है; फिर प्रिंट करें या सहेजें।' },
    body: `- Pressing **Preview** (statements, passbook, ledger reports, certificates…) opens the PDF in a window.
- Check it: zoom, search and move between pages there.
- **Print** sends it to the printer; **Save PDF** keeps a copy on the computer.
- Close the window if you only needed to look.`,
  },
  {
    slug: 'standard-and-custom', category: 'ADMIN', audience: 'BANK', sortOrder: 5, tags: 'standard custom copy products forms messages roles',
    title: { en: 'Standard and Custom items', kn: 'ಪ್ರಮಾಣಿತ ಮತ್ತು ಸ್ವಂತ ಅಂಶಗಳು', hi: 'मानक और कस्टम चीज़ें' },
    summary: { en: 'What comes ready with the system, and making your own copy to change it.', kn: 'ವ್ಯವಸ್ಥೆಯೊಂದಿಗೆ ಸಿದ್ಧವಾಗಿ ಬರುವುದು, ಮತ್ತು ಬದಲಿಸಲು ನಿಮ್ಮದೇ ನಕಲು ಮಾಡುವುದು.', hi: 'सिस्टम के साथ तैयार क्या आता है, और बदलने के लिए अपनी प्रति बनाना।' },
    body: `Products, forms, messages, roles, custom fields and help articles come ready with the system. These are marked **Standard**.

- A standard item can be used as it is, but not edited or deleted — other banks use it too.
- Press **Copy** to make your own version. Your copy is marked **Custom**; change anything in it.
- Where it applies (forms, messages), choose your custom one to be used instead of the standard one.
- Buttons you are not allowed to use are not shown at all.`,
  },
  {
    slug: 'branches', category: 'ADMIN', audience: 'BANK', sortOrder: 30, tags: 'branch add close ifsc address reasons',
    title: { en: 'Branches', kn: 'ಶಾಖೆಗಳು', hi: 'शाखाएँ' },
    summary: { en: 'Adding a branch, its details, and closing it with a reason.', kn: 'ಶಾಖೆ ಸೇರಿಸುವುದು, ಅದರ ವಿವರಗಳು ಮತ್ತು ಕಾರಣದೊಂದಿಗೆ ಮುಚ್ಚುವುದು.', hi: 'शाखा जोड़ना, उसका विवरण, और कारण के साथ बंद करना।' },
    body: `- **Branches → Add branch**: name, code, IFSC, address and contact. The branch gets its own books in the ledger.
- Each branch has its own users, approvers and data-entry language.
- **Deactivate** a branch with a reason; its records stay, and it can be switched on again. Every change is kept in its history.`,
  },
  {
    slug: 'bank-products', category: 'ADMIN', audience: 'BANK', sortOrder: 40, tags: 'products savings fd rd loan rate penalty copy',
    title: { en: 'Bank products', kn: 'ಬ್ಯಾಂಕ್ ಉತ್ಪನ್ನಗಳು', hi: 'बैंक उत्पाद' },
    summary: { en: 'Savings, deposit and loan products: rates, limits and rules.', kn: 'ಉಳಿತಾಯ, ಠೇವಣಿ ಮತ್ತು ಸಾಲ ಉತ್ಪನ್ನಗಳು: ದರಗಳು, ಮಿತಿಗಳು ಮತ್ತು ನಿಯಮಗಳು.', hi: 'बचत, जमा और ऋण उत्पाद: दरें, सीमाएँ और नियम।' },
    body: `- **Bank Products** lists every product your branches can open: standard ones and your own (**Custom**).
- **New product** walks through the type, interest (rate, simple/compound, frequency), limits, fees and penalty, with a calculator to test it.
- **Copy** a standard product to start from its settings.
- A product already used by accounts cannot be deleted; switch it **Inactive** instead.`,
  },
  {
    slug: 'number-ranges', category: 'ADMIN', audience: 'BANK', sortOrder: 50, tags: 'number ranges account number cif prefix sequence',
    title: { en: 'Number ranges', kn: 'ಸಂಖ್ಯೆ ಶ್ರೇಣಿಗಳು', hi: 'नंबर रेंज' },
    summary: { en: 'How customer, account and voucher numbers are made.', kn: 'ಗ್ರಾಹಕ, ಖಾತೆ ಮತ್ತು ವೋಚರ್ ಸಂಖ್ಯೆಗಳು ಹೇಗೆ ರಚಿಸಲ್ಪಡುತ್ತವೆ.', hi: 'ग्राहक, खाता और वाउचर नंबर कैसे बनते हैं।' },
    body: `- Each kind of number (customer, savings, FD, loan, voucher…) has a prefix and a running number, e.g. SB001006.
- Change the prefix or the length for numbers given from now on; numbers already given never change.
- A number is never given twice, even when two people save at the same moment.`,
  },
  {
    slug: 'bank-profile', category: 'ADMIN', audience: 'BANK', sortOrder: 60, tags: 'bank profile logo address registration settings',
    title: { en: 'Bank profile and settings', kn: 'ಬ್ಯಾಂಕ್ ಪ್ರೊಫೈಲ್ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್‌ಗಳು', hi: 'बैंक प्रोफ़ाइल और सेटिंग' },
    summary: { en: 'Name, logo, registration, address and the rules that apply to all branches.', kn: 'ಹೆಸರು, ಲೋಗೋ, ನೋಂದಣಿ, ವಿಳಾಸ ಮತ್ತು ಎಲ್ಲಾ ಶಾಖೆಗಳಿಗೆ ಅನ್ವಯಿಸುವ ನಿಯಮಗಳು.', hi: 'नाम, लोगो, पंजीकरण, पता और सभी शाखाओं पर लागू नियम।' },
    body: `- **Bank Profile** holds the name, logo, registration details and head-office address. They print on every form.
- Bank-wide rules (back-dated work, voucher approval, data-entry language) are set here and apply to every branch.`,
  },
  {
    slug: 'chat-teams', category: 'GETTING_STARTED', sortOrder: 45, tags: 'chat message team group reply forward edit delete support colleague',
    title: { en: 'Chat and teams', kn: 'ಚಾಟ್ ಮತ್ತು ತಂಡಗಳು', hi: 'चैट और टीमें' },
    summary: { en: 'Message colleagues and platform support, make teams, reply and forward.', kn: 'ಸಹೋದ್ಯೋಗಿಗಳು ಮತ್ತು ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಬೆಂಬಲಕ್ಕೆ ಸಂದೇಶ, ತಂಡ ರಚನೆ, ಉತ್ತರ ಮತ್ತು ಫಾರ್ವರ್ಡ್.', hi: 'सहकर्मियों और प्लेटफ़ॉर्म सहायता को संदेश, टीम बनाना, जवाब और फ़ॉरवर्ड।' },
    body: `Open chat with the round button at the bottom right. It has three tabs:
- **Chats**: your one-to-one chats. Star a person to keep them under Favourites.
- **Teams**: group chats. Press **New**, give the team a name and tick the people to add. You become its **organiser**.
- **People**: everyone at your bank (head office and every branch), and **Platform support**. Write to platform support when you need urgent help.

**In a chat**, point at a message to:
- **Reply**: your answer shows the message you replied to. Click the quote to jump to it.
- **Forward**: send it to up to 10 chats or people of your bank. The copy is marked *Forwarded*.
- **Edit** or **Delete** your own messages. A deleted message leaves "This message was deleted" for everyone.

**Team organiser** (open the team name or the ⓘ button):
- Rename the team and change its description.
- **Add people**, **Remove** someone, or **Make organiser** to hand the team to someone else.
- **Delete team** removes it and its messages for everyone.

Anyone can **Leave team**. If the organiser leaves, the longest-standing member becomes the organiser. Every change shows as a notice in the chat ("Meena added Tara").

Chats stay inside your bank: other banks never see them. Platform support only sees chats it is part of.`,
    bodyI18n: {
      kn: `ಕೆಳಗಿನ ಬಲಭಾಗದ ದುಂಡು ಬಟನ್‌ನಿಂದ ಚಾಟ್ ತೆರೆಯಿರಿ. ಇದರಲ್ಲಿ ಮೂರು ಟ್ಯಾಬ್‌ಗಳಿವೆ:
- **ಚಾಟ್‌ಗಳು**: ಒಬ್ಬರೊಂದಿಗಿನ ಚಾಟ್‌ಗಳು. ಮೆಚ್ಚಿನವುಗಳಲ್ಲಿ ಇಡಲು ವ್ಯಕ್ತಿಗೆ ನಕ್ಷತ್ರ ಹಾಕಿ.
- **ತಂಡಗಳು**: ಗುಂಪು ಚಾಟ್‌ಗಳು. **ಹೊಸದು** ಒತ್ತಿ, ತಂಡಕ್ಕೆ ಹೆಸರು ನೀಡಿ, ಸೇರಿಸಬೇಕಾದವರನ್ನು ಆಯ್ಕೆಮಾಡಿ. ನೀವು ಅದರ **ಸಂಘಟಕ** ಆಗುತ್ತೀರಿ.
- **ಜನರು**: ನಿಮ್ಮ ಬ್ಯಾಂಕಿನ ಎಲ್ಲರೂ (ಮುಖ್ಯ ಕಚೇರಿ ಮತ್ತು ಎಲ್ಲಾ ಶಾಖೆಗಳು), ಮತ್ತು **ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಬೆಂಬಲ**. ತುರ್ತು ಸಹಾಯ ಬೇಕಾದಾಗ ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಬೆಂಬಲಕ್ಕೆ ಬರೆಯಿರಿ.

**ಚಾಟ್‌ನಲ್ಲಿ** ಸಂದೇಶದ ಮೇಲೆ ಮೌಸ್ ಇಟ್ಟು:
- **ಉತ್ತರಿಸಿ**: ನಿಮ್ಮ ಉತ್ತರದಲ್ಲಿ ಮೂಲ ಸಂದೇಶ ಕಾಣುತ್ತದೆ. ಅದನ್ನು ಒತ್ತಿದರೆ ಮೂಲ ಸಂದೇಶಕ್ಕೆ ಹೋಗುತ್ತದೆ.
- **ಫಾರ್ವರ್ಡ್**: ನಿಮ್ಮ ಬ್ಯಾಂಕಿನ 10 ಚಾಟ್‌ಗಳು ಅಥವಾ ಜನರಿಗೆ ಕಳುಹಿಸಿ. ಪ್ರತಿಯಲ್ಲಿ *ಫಾರ್ವರ್ಡ್ ಮಾಡಲಾಗಿದೆ* ಎಂದಿರುತ್ತದೆ.
- ನಿಮ್ಮ ಸಂದೇಶಗಳನ್ನು **ಬದಲಿಸಿ** ಅಥವಾ **ಅಳಿಸಿ**. ಅಳಿಸಿದ ಸಂದೇಶದ ಜಾಗದಲ್ಲಿ ಎಲ್ಲರಿಗೂ "ಈ ಸಂದೇಶವನ್ನು ಅಳಿಸಲಾಗಿದೆ" ಕಾಣುತ್ತದೆ.

**ತಂಡದ ಸಂಘಟಕರು** (ತಂಡದ ಹೆಸರು ಅಥವಾ ⓘ ಬಟನ್ ಒತ್ತಿ):
- ತಂಡದ ಹೆಸರು ಮತ್ತು ವಿವರಣೆ ಬದಲಿಸಿ.
- **ಜನರನ್ನು ಸೇರಿಸಿ**, ಯಾರನ್ನಾದರೂ **ತೆಗೆಯಿರಿ**, ಅಥವಾ ತಂಡವನ್ನು ಇನ್ನೊಬ್ಬರಿಗೆ ನೀಡಲು **ಸಂಘಟಕರನ್ನಾಗಿ ಮಾಡಿ**.
- **ತಂಡ ಅಳಿಸಿ** ಎಲ್ಲರಿಗೂ ತಂಡ ಮತ್ತು ಅದರ ಸಂದೇಶಗಳನ್ನು ಅಳಿಸುತ್ತದೆ.

ಯಾರಾದರೂ **ತಂಡ ತೊರೆಯಬಹುದು**. ಸಂಘಟಕರು ತೊರೆದರೆ ಅತಿ ಹಳೆಯ ಸದಸ್ಯರು ಸಂಘಟಕರಾಗುತ್ತಾರೆ. ಪ್ರತಿ ಬದಲಾವಣೆ ಚಾಟ್‌ನಲ್ಲಿ ಸೂಚನೆಯಾಗಿ ಕಾಣುತ್ತದೆ.

ಚಾಟ್‌ಗಳು ನಿಮ್ಮ ಬ್ಯಾಂಕಿನೊಳಗೇ ಇರುತ್ತವೆ: ಇತರ ಬ್ಯಾಂಕುಗಳು ಅವನ್ನು ನೋಡುವುದಿಲ್ಲ. ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಬೆಂಬಲ ತಾನು ಇರುವ ಚಾಟ್‌ಗಳನ್ನು ಮಾತ್ರ ನೋಡುತ್ತದೆ.`,
      hi: `नीचे दाईं ओर के गोल बटन से चैट खोलें। इसमें तीन टैब हैं:
- **चैट**: आपकी एक-से-एक चैट। किसी व्यक्ति को पसंदीदा में रखने के लिए तारा लगाएँ।
- **टीमें**: समूह चैट। **नई** दबाएँ, टीम का नाम दें और जोड़ने वाले लोगों को चुनें। आप उसके **आयोजक** बनते हैं।
- **लोग**: आपके बैंक के सभी लोग (मुख्य कार्यालय और हर शाखा), और **प्लेटफ़ॉर्म सहायता**। तुरंत मदद चाहिए तो प्लेटफ़ॉर्म सहायता को लिखें।

**चैट में** किसी संदेश पर माउस रखकर:
- **जवाब दें**: आपके जवाब में मूल संदेश दिखता है। उसे दबाने पर मूल संदेश पर पहुँचते हैं।
- **फ़ॉरवर्ड**: अपने बैंक की 10 तक चैट या लोगों को भेजें। कॉपी पर *फ़ॉरवर्ड किया गया* लिखा होता है।
- अपने संदेश **बदलें** या **हटाएँ**। हटाए गए संदेश की जगह सबको "यह संदेश हटा दिया गया" दिखता है।

**टीम आयोजक** (टीम का नाम या ⓘ बटन दबाएँ):
- टीम का नाम और विवरण बदलें।
- **लोग जोड़ें**, किसी को **हटाएँ**, या टीम किसी और को देने के लिए **आयोजक बनाएँ**।
- **टीम हटाएँ** सबके लिए टीम और उसके संदेश हटा देता है।

कोई भी **टीम छोड़** सकता है। आयोजक छोड़ें तो सबसे पुराने सदस्य आयोजक बनते हैं। हर बदलाव चैट में सूचना के रूप में दिखता है।

चैट आपके बैंक के अंदर ही रहती हैं: दूसरे बैंक इन्हें नहीं देखते। प्लेटफ़ॉर्म सहायता केवल वही चैट देखती है जिनमें वह शामिल है।`,
    },
  },
  {
    slug: 'support-tickets', category: 'SECURITY', sortOrder: 20, tags: 'support ticket help problem raise reply attachment',
    title: { en: 'Getting support (tickets)', kn: 'ಬೆಂಬಲ ಪಡೆಯುವುದು (ಟಿಕೆಟ್‌ಗಳು)', hi: 'सहायता पाना (टिकट)' },
    summary: { en: 'Raise a ticket, attach a screenshot and follow the replies.', kn: 'ಟಿಕೆಟ್ ಎತ್ತಿ, ಸ್ಕ್ರೀನ್‌ಶಾಟ್ ಲಗತ್ತಿಸಿ ಮತ್ತು ಉತ್ತರಗಳನ್ನು ಅನುಸರಿಸಿ.', hi: 'टिकट बनाएँ, स्क्रीनशॉट जोड़ें और जवाब देखें।' },
    body: `1. **Support Tickets → Raise a ticket**. Give a short title, the category and priority.
2. Describe what happened, what you expected and any message you saw. Attach a screenshot if you can.
3. You get a bell alert on every reply; answer in the ticket.
4. The ticket is closed once it is solved; you can reopen it if the problem returns.`,
  },
  {
    slug: 'logs-and-locks', category: 'SECURITY', audience: 'BANK', sortOrder: 30, tags: 'system logs audit record locks who changed',
    title: { en: 'System logs and record locks', kn: 'ಸಿಸ್ಟಂ ಲಾಗ್‌ಗಳು ಮತ್ತು ದಾಖಲೆ ಲಾಕ್‌ಗಳು', hi: 'सिस्टम लॉग और रिकॉर्ड लॉक' },
    summary: { en: 'Who did what and when, and freeing a record left open for editing.', kn: 'ಯಾರು ಏನು ಯಾವಾಗ ಮಾಡಿದರು, ಮತ್ತು ತಿದ್ದಲು ತೆರೆದಿಟ್ಟ ದಾಖಲೆಯನ್ನು ಬಿಡಿಸುವುದು.', hi: 'किसने क्या कब किया, और संपादन के लिए खुला छोड़ा रिकॉर्ड छुड़ाना।' },
    body: `- **System Logs** records important actions: sign-ins, approvals, changes to settings. Filter by person, date or kind.
- **Record Locks**: while someone edits a record, others cannot change it at the same time. If a lock is left behind (e.g. a closed browser), an admin can release it here.`,
  },
  {
    slug: 'office-server-system', category: 'ADMIN', audience: 'BANK', sortOrder: 70, tags: 'office server system updates backup licence usb',
    title: { en: 'Office-server banks: the System page', kn: 'ಕಚೇರಿ-ಸರ್ವರ್ ಬ್ಯಾಂಕ್‌ಗಳು: ಸಿಸ್ಟಂ ಪುಟ', hi: 'ऑफ़िस-सर्वर बैंक: सिस्टम पेज' },
    summary: { en: 'Licence, updates and backups when the app runs on your own server.', kn: 'ಆ್ಯಪ್ ನಿಮ್ಮದೇ ಸರ್ವರ್‌ನಲ್ಲಿ ಚಲಿಸುವಾಗ ಪರವಾನಗಿ, ಅಪ್‌ಡೇಟ್ ಮತ್ತು ಬ್ಯಾಕಪ್.', hi: 'जब ऐप आपके अपने सर्वर पर चले तो लाइसेंस, अपडेट और बैकअप।' },
    body: `Only for banks whose app runs on a server in their own office.

- **Licence**: upload the licence file we give you. A banner warns before it ends.
- **Updates**: check online, or upload the update file from a USB stick, then **Install**. A backup is taken first, and the old version comes back by itself if anything goes wrong.
- **Backups**: one is taken every night on the server. Copy them to a USB disk regularly and keep it somewhere else.
- **Support file**: if something is wrong, download it and send it to us; it holds what we need without remote access.`,
  },
];
