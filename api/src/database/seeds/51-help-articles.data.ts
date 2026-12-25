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
    summary: { en: 'Create a customer, upload their documents and get KYC verified.', kn: 'ಗ್ರಾಹಕರನ್ನು ರಚಿಸಿ, ದಾಖಲೆಗಳನ್ನು ಅಪ್‌ಲೋಡ್ ಮಾಡಿ ಮತ್ತು KYC ಪರಿಶೀಲಿಸಿ.', hi: 'ग्राहक बनाएँ, दस्तावेज़ अपलोड करें और KYC सत्यापित कराएँ।' },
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
- Cash paid out from the branch cannot be more than the cash in hand.
- A wrong entry is never deleted: a manager **reverses** it, which posts the opposite entry and keeps both on record.

Without internet, deposits are saved on the computer and posted when the line returns; withdrawals and transfers need the internet so a balance is never paid out twice.`,
  },
  {
    slug: 'loan-process', category: 'LOANS', sortOrder: 10, tags: 'loan apply approve disburse guarantor deduction',
    title: { en: 'Loans: apply, approve and pay out', kn: 'ಸಾಲ: ಅರ್ಜಿ, ಅನುಮೋದನೆ ಮತ್ತು ವಿತರಣೆ', hi: 'ऋण: आवेदन, स्वीकृति और वितरण' },
    summary: { en: 'From the application to the money in the customer’s account, with guarantors and deductions.', kn: 'ಅರ್ಜಿಯಿಂದ ಗ್ರಾಹಕರ ಖಾತೆಗೆ ಹಣದವರೆಗೆ, ಜಾಮೀನುದಾರರು ಮತ್ತು ಕಡಿತಗಳೊಂದಿಗೆ.', hi: 'आवेदन से ग्राहक के खाते में पैसे तक, जमानतदार और कटौतियों के साथ।' },
    body: `1. **Apply.** On the customer, press **Apply for Loan**. Pick the loan product; its rate, interest frequency and penalty come with it. Enter the amount and the term. The box shows the **total to repay by the due date** and the interest schedule before you submit.
2. Add **guarantors** — their amounts must cover the loan — and any **other deductions** (fees, share money).
3. **Money check at apply.** The form shows the branch's money. If the amount is more than the branch has **free to lend** (cash plus the branch's bank account, less loan money still waiting in customers' savings), an amber note appears and **Submit Application** stays off. Bring money into the branch first (deposits, repayments or a transfer).
4. **Approve.** The loan goes to the approvers for that amount (see *Approvers and limits*). If none are set, it is approved at once. On the loan's page, **Approve Loan** asks you to confirm, and stays off while the branch cannot cover the loan.
5. **Pay out (disburse).** The money goes to the customer's savings account, less the deductions. Interest starts from that moment. The same money check runs again here.

## The loan's page
- **Status bar**: Applied → Approved → Disbursed → Closed. The line fills to where the loan is now, each step shows the date it happened, and the current step pulses. A rejected or withdrawn loan shows Applied and how it ended.
- **Branch money for this loan**: while the loan waits for approval or pay out, the card shows cash, the branch's bank account, what is free to lend and what is left after this loan, with *Enough to lend* or *Not enough*.

## Example
Kittur Fort has ₹20,000 cash and ₹5,000 in its bank account, and ₹2,000 of an earlier loan is still in a customer's savings. It has ₹23,000 free to lend. A ₹25,000 application cannot be submitted; a ₹20,000 one can, and after it ₹3,000 is left.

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

**Paid by:** choose how the money came in. **Cash at counter** goes into *Cash in Hand*. **UPI, NEFT, IMPS, RTGS** or **Online** go into the branch's bank account (*Balance with Apex / Scheduled Banks*), not the drawer. The review step shows your choice before you confirm.

*Example:* a customer owes ₹800 and pays ₹100 by UPI. The loan drops to ₹700, the branch's bank balance rises by ₹100, and Cash in Hand stays the same.

**Send reminder** on an overdue loan messages the customer and tells the branch staff.`,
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
    slug: 'cash-count', category: 'ACCOUNTS', sortOrder: 25, tags: 'cash count tally drawer denomination notes coins day end short excess',
    title: { en: 'Day-end cash count', kn: 'ದಿನಾಂತ್ಯದ ನಗದು ಎಣಿಕೆ', hi: 'दिन के अंत की नकद गिनती' },
    summary: { en: 'Count the drawer note by note and compare it with Cash in Hand in the books.', kn: 'ಡ್ರಾಯರ್‌ನ ನೋಟುಗಳನ್ನು ಎಣಿಸಿ ಪುಸ್ತಕದ ಕೈಯಲ್ಲಿರುವ ನಗದಿನೊಂದಿಗೆ ಹೋಲಿಸಿ.', hi: 'दराज़ के नोट गिनें और खाते के हाथ में नकद से मिलाएँ।' },
    body: `Open **Cash count** from the branch home page.

- Type how many of each **note and coin** are in the drawer. The total adds up as you type.
- The window shows **Cash in Hand** from the books for your branch, and whether the drawer **matches**, is **short** or has **excess** cash.
- **Review**, then **Save count**. A saved count cannot be changed; count again to record a new one. Every count of the day is kept.
- Saving does **not** change the books. If there is a difference, recount or look for a slip not yet entered; the branch manager decides any correction.
- **Earlier counts** lists past counts, with who counted and the notes and coins of each.`,
  },
  {
    slug: 'pigmy-collect-app', category: 'ACCOUNTS', sortOrder: 26, tags: 'pigmy daily deposit agent collection mobile app door step receipt offline',
    title: { en: 'Pigmy collections with the Pigmy Collect app', kn: 'ಪಿಗ್ಮಿ ಸಂಗ್ರಹ ಆ್ಯಪ್‌ನಿಂದ ಪಿಗ್ಮಿ ಸಂಗ್ರಹ', hi: 'पिग्मी संग्रह ऐप से पिग्मी संग्रह' },
    summary: { en: 'Agents collect daily deposits at the customer\'s door on a phone; each one posts to the pigmy account at once.', kn: 'ಏಜೆಂಟರು ಫೋನ್‌ನಲ್ಲಿ ಗ್ರಾಹಕರ ಮನೆ ಬಾಗಿಲಲ್ಲಿ ದೈನಂದಿನ ಠೇವಣಿ ಸಂಗ್ರಹಿಸುತ್ತಾರೆ; ಪ್ರತಿಯೊಂದೂ ತಕ್ಷಣ ಪಿಗ್ಮಿ ಖಾತೆಗೆ ಜಮೆಯಾಗುತ್ತದೆ.', hi: 'एजेंट फ़ोन पर ग्राहक के घर पर दैनिक जमा लेते हैं; हर जमा तुरंत पिग्मी खाते में जाता है।' },
    body: `A **pigmy account** is a savings-type account for small daily deposits (₹10, ₹100…). The **Pigmy Collect** app (Android and iPhone) replaces the pigmy machine.

**Set up (once)**
- The bank admin creates a pigmy product under **Account products**: choose *Savings / Current* and tick **Pigmy**. Set the interest (0% is allowed).
- Open a pigmy account for the customer and choose the **collecting agent** who will call on them. Only users marked **Pigmy collector** can be chosen; it can be changed later on the account, and every change is kept in its history.
- The agent signs in to the app with their normal branch login. Signing in on the phone signs them out of the web on another device.

**Collecting**
- **Customers** lists the branch's pigmy accounts. *My customers* are the ones assigned to you; customers not yet collected today come first. Search by name, phone, customer or account number.
- Tap the customer, enter the amount (or tap ₹10, ₹20, ₹50…), check, and confirm. The deposit posts to the account straight away; the customer gets an SMS or WhatsApp if the bank has turned that message on.
- The **receipt** shows the receipt number and the balance. **Share receipt** sends it by WhatsApp, SMS or a printer app.

**No internet?** The collection is saved on the phone and sent automatically when the internet is back (or tap **Send now**). It is never posted twice. You cannot sign out while collections are waiting.

**At the branch**: each collection is a normal deposit on the customer's account (see the account's transactions) and in the ledger under **Pigmy Deposit** against **Cash in Hand**. The branch home page shows **Pigmy collections today**, in total and per agent. The agent hands the cash in at the counter as usual.`,
  },
  {
    slug: 'quick-search-follow-ups', category: 'GETTING_STARTED', sortOrder: 25, tags: 'search ctrl k find customer account follow ups maturing overdue kyc',
    title: { en: 'Quick search and today\'s follow-ups', kn: 'ತ್ವರಿತ ಹುಡುಕಾಟ ಮತ್ತು ಇಂದಿನ ಅನುಸರಣೆಗಳು', hi: 'त्वरित खोज और आज के फ़ॉलो-अप' },
    summary: { en: 'Find any customer or account from any page, and see who to call today.', kn: 'ಯಾವುದೇ ಪುಟದಿಂದ ಗ್ರಾಹಕ ಅಥವಾ ಖಾತೆಯನ್ನು ಹುಡುಕಿ, ಇಂದು ಯಾರನ್ನು ಸಂಪರ್ಕಿಸಬೇಕು ನೋಡಿ.', hi: 'किसी भी पेज से ग्राहक या खाता खोजें, और देखें आज किससे संपर्क करना है।' },
    body: `**Quick search**: press **Ctrl + K** (or click **Search** in the top bar) on any page.

- Type a name, phone number, customer number or account number. Use **↑ / ↓** to move, **Enter** to open, **Esc** to close.
- An exact account number goes straight to that account.

**Today's follow-ups** on the branch home page lists:
- deposits **maturing** in the next 7 days,
- loans **past their due date**, with the days late,
- customers whose **KYC is waiting**.

Click a row to open the record.`,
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
    body: `**Communication** lists every message the system sends — to customers, branch staff and banks — by channel.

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
    slug: 'users-and-roles', category: 'ADMIN', sortOrder: 20, tags: 'users roles permissions copy standard custom level menu billing home password reset',
    title: { en: 'Users, roles and permissions', kn: 'ಬಳಕೆದಾರರು, ಪಾತ್ರಗಳು ಮತ್ತು ಅನುಮತಿಗಳು', hi: 'उपयोगकर्ता, भूमिकाएँ और अनुमतियाँ' },
    summary: { en: 'What a role is, making your own role, who can change whom, adding staff and their duties.', kn: 'ಪಾತ್ರ ಎಂದರೇನು, ನಿಮ್ಮ ಸ್ವಂತ ಪಾತ್ರ ಮಾಡುವುದು, ಯಾರು ಯಾರನ್ನು ಬದಲಾಯಿಸಬಹುದು, ಸಿಬ್ಬಂದಿ ಸೇರಿಸುವುದು.', hi: 'भूमिका क्या है, अपनी भूमिका बनाना, कौन किसे बदल सकता है, और स्टाफ़ जोड़ना।' },
    body: `## What a role is
A **role** is a list of permissions (View, Create, Edit, Delete, Approve… for each area) plus the menu items it shows. **Everything a person can see and do comes only from the permissions switched on in their role** — the role's name decides nothing. This includes the Home page: money figures and charts need *Dashboard → finance*, the follow-up list needs *Dashboard → follow-ups*, and the Billing page needs the *Billing* permissions (view bill, pay bill, change plan).

## The Roles page
**Roles** shows a card for each role with **Standard** (from the platform) or **Custom** (made by your bank), the number of users, *Permissions on* and its level (*Manager level*, *Must belong to a branch*). Filter by All / Standard / Custom.

Open a role to see its permissions in sections (Customers, Accounts & Cash, Loans, Ledger, Bank & Branches…). Use the search box, a section chip, or **Switched on only** to read a role quickly. A switch with a lock is one you cannot give, because you do not have it yourself.

## Making your own role
Standard roles cannot be changed. Press **Copy** on a role, give it a name and adjust the copy. The copy gets only the permissions you yourself have; anything left out is listed, so you know what is missing.
- Branch managers can copy roles for their branch staff.
- Head office (bank admin) can copy any role, change custom roles, switch them on or off, and delete a custom role that no one uses. A role in use cannot be deleted — give its users another role first.

## Who can change whom
- Branch users change only users of their own branch; head office users can be viewed but not changed.
- A more senior level manages a more junior one, never the reverse. At the same level you can change someone only if your permissions cover theirs.
- Platform roles are given only by the platform.

## Adding staff
**Manage Users → New User** opens five steps: where the person works, their name and contact, their role, who they report to, and their duties. Press **Create user**. The person gets an email link to set their own password. **Reset password** on the user's page sends a new link. The list starts on your own branch; choose another branch or *All* in the branch box.

**Choosing a role.** Every role shows its level and how many permissions it has. A role you cannot give is greyed out with a lock and the reason, for example *Has permissions you don't have*. A branch user can give only roles whose permissions their own role also has; head office gives the rest (Bank Administrator, Auditor). The same rule applies when you **Edit** someone's role.

## Duties
Duties are ticks that make a person eligible for a job: **Loan Approver**, **KYC Approver**, **Voucher Approver**, **Ledger Adjustment Approver**, **Pigmy collector** and **Manager (Reports-To)**. A tick works only if the role allows that work, for example *Loan Approver* needs *Loans → Approve* in the role. A duty the role does not allow is locked and says what the role needs. If someone's role is changed later and no longer allows a tick, their page shows it in amber; switch it off or give a role that allows it.

## Example
Meena, a branch manager, wants a cashier who cannot open loans. She opens **Roles**, presses **Copy** on *Branch Staff*, names it *Cashier*, switches off *Loans → Create* and saves. She gives the new role to Ravi in **Manage Users**. Ravi's Home page and menu now show only what *Cashier* allows.`,
    bodyI18n: {
      kn: `## ಪಾತ್ರ ಎಂದರೇನು
**ಪಾತ್ರ** ಎಂದರೆ ಅನುಮತಿಗಳ ಪಟ್ಟಿ (ಪ್ರತಿ ವಿಭಾಗಕ್ಕೆ ನೋಡು, ರಚಿಸು, ಸಂಪಾದಿಸು, ಅಳಿಸು, ಅನುಮೋದಿಸು…) ಮತ್ತು ಅದು ತೋರಿಸುವ ಮೆನು ಐಟಂಗಳು. **ಒಬ್ಬರು ಏನು ನೋಡಬಹುದು ಮತ್ತು ಮಾಡಬಹುದು ಎಂಬುದು ಅವರ ಪಾತ್ರದಲ್ಲಿ ಆನ್ ಇರುವ ಅನುಮತಿಗಳಿಂದ ಮಾತ್ರ ನಿರ್ಧಾರವಾಗುತ್ತದೆ** — ಪಾತ್ರದ ಹೆಸರಿನಿಂದ ಅಲ್ಲ. ಮುಖಪುಟಕ್ಕೂ ಇದೇ ನಿಯಮ: ಹಣದ ಅಂಕಿಗಳು ಮತ್ತು ಚಾರ್ಟ್‌ಗಳಿಗೆ *ಡ್ಯಾಶ್‌ಬೋರ್ಡ್ → ಹಣಕಾಸು*, ಫಾಲೋ-ಅಪ್ ಪಟ್ಟಿಗೆ *ಡ್ಯಾಶ್‌ಬೋರ್ಡ್ → ಫಾಲೋ-ಅಪ್*, ಬಿಲ್ಲಿಂಗ್ ಪುಟಕ್ಕೆ *ಬಿಲ್ಲಿಂಗ್* ಅನುಮತಿಗಳು (ಬಿಲ್ ನೋಡು, ಬಿಲ್ ಪಾವತಿಸು, ಯೋಜನೆ ಬದಲಿಸು) ಬೇಕು.

## ಪಾತ್ರಗಳು ಪುಟ
**ಪಾತ್ರಗಳು** ಪುಟದಲ್ಲಿ ಪ್ರತಿ ಪಾತ್ರಕ್ಕೆ ಒಂದು ಕಾರ್ಡ್ ಇದೆ: **ಪ್ರಮಾಣಿತ** (ಪ್ಲಾಟ್‌ಫಾರ್ಮ್‌ನಿಂದ) ಅಥವಾ **ಸ್ವಂತ** (ನಿಮ್ಮ ಬ್ಯಾಂಕ್ ಮಾಡಿದ್ದು), ಬಳಕೆದಾರರ ಸಂಖ್ಯೆ, *ಆನ್ ಇರುವ ಅನುಮತಿಗಳು* ಮತ್ತು ಮಟ್ಟ (*ಮ್ಯಾನೇಜರ್ ಮಟ್ಟ*, *ಶಾಖೆಗೆ ಸೇರಿರಬೇಕು*). ಎಲ್ಲಾ / ಪ್ರಮಾಣಿತ / ಸ್ವಂತ ಎಂದು ಫಿಲ್ಟರ್ ಮಾಡಿ.

ಪಾತ್ರವನ್ನು ತೆರೆದರೆ ಅನುಮತಿಗಳು ವಿಭಾಗಗಳಲ್ಲಿ ಕಾಣುತ್ತವೆ (ಗ್ರಾಹಕರು, ಖಾತೆಗಳು ಮತ್ತು ನಗದು, ಸಾಲಗಳು, ಲೆಡ್ಜರ್, ಬ್ಯಾಂಕ್ ಮತ್ತು ಶಾಖೆಗಳು…). ಹುಡುಕಾಟ ಪೆಟ್ಟಿಗೆ, ವಿಭಾಗದ ಚಿಪ್ ಅಥವಾ **ಆನ್ ಆಗಿರುವುದು ಮಾತ್ರ** ಬಳಸಿ ಬೇಗ ಓದಿ. ಬೀಗದ ಗುರುತಿರುವ ಸ್ವಿಚ್ ನಿಮಗೇ ಇಲ್ಲದ ಕಾರಣ ನೀವು ಅದನ್ನು ಕೊಡಲಾಗುವುದಿಲ್ಲ.

## ನಿಮ್ಮ ಸ್ವಂತ ಪಾತ್ರ ಮಾಡುವುದು
ಪ್ರಮಾಣಿತ ಪಾತ್ರಗಳನ್ನು ಬದಲಾಯಿಸಲಾಗುವುದಿಲ್ಲ. ಪಾತ್ರದ ಮೇಲೆ **ನಕಲಿಸಿ** ಒತ್ತಿ, ಹೆಸರು ಕೊಟ್ಟು ನಕಲನ್ನು ಹೊಂದಿಸಿ. ನಕಲಿಗೆ ನಿಮಗೆ ಇರುವ ಅನುಮತಿಗಳು ಮಾತ್ರ ಬರುತ್ತವೆ; ಬಿಟ್ಟುಹೋದವುಗಳ ಪಟ್ಟಿ ತೋರಿಸಲಾಗುತ್ತದೆ.
- ಶಾಖಾ ವ್ಯವಸ್ಥಾಪಕರು ತಮ್ಮ ಶಾಖೆಯ ಸಿಬ್ಬಂದಿಗಾಗಿ ಪಾತ್ರಗಳನ್ನು ನಕಲಿಸಬಹುದು.
- ಮುಖ್ಯ ಕಚೇರಿ (ಬ್ಯಾಂಕ್ ಅಡ್ಮಿನ್) ಯಾವುದೇ ಪಾತ್ರವನ್ನು ನಕಲಿಸಬಹುದು, ಸ್ವಂತ ಪಾತ್ರಗಳನ್ನು ಬದಲಿಸಬಹುದು, ಆನ್/ಆಫ್ ಮಾಡಬಹುದು ಮತ್ತು ಯಾರೂ ಬಳಸದ ಸ್ವಂತ ಪಾತ್ರವನ್ನು ಅಳಿಸಬಹುದು. ಬಳಕೆಯಲ್ಲಿರುವ ಪಾತ್ರವನ್ನು ಅಳಿಸಲಾಗದು — ಮೊದಲು ಅದರ ಬಳಕೆದಾರರಿಗೆ ಬೇರೆ ಪಾತ್ರ ಕೊಡಿ.

## ಯಾರು ಯಾರನ್ನು ಬದಲಾಯಿಸಬಹುದು
- ಶಾಖೆಯ ಬಳಕೆದಾರರು ತಮ್ಮ ಶಾಖೆಯ ಬಳಕೆದಾರರನ್ನು ಮಾತ್ರ ಬದಲಿಸಬಹುದು; ಮುಖ್ಯ ಕಚೇರಿಯ ಬಳಕೆದಾರರನ್ನು ನೋಡಬಹುದು, ಬದಲಿಸಲಾಗದು.
- ಹಿರಿಯ ಮಟ್ಟದವರು ಕಿರಿಯ ಮಟ್ಟದವರನ್ನು ನಿರ್ವಹಿಸುತ್ತಾರೆ, ಅದರ ವಿರುದ್ಧವಲ್ಲ. ಒಂದೇ ಮಟ್ಟದಲ್ಲಿ, ನಿಮ್ಮ ಅನುಮತಿಗಳು ಅವರದನ್ನು ಒಳಗೊಂಡಿದ್ದರೆ ಮಾತ್ರ ಬದಲಿಸಬಹುದು.
- ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಪಾತ್ರಗಳನ್ನು ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಮಾತ್ರ ನೀಡುತ್ತದೆ.

## ಸಿಬ್ಬಂದಿ ಸೇರಿಸುವುದು
**ಬಳಕೆದಾರರನ್ನು ನಿರ್ವಹಿಸಿ → ಹೊಸ ಬಳಕೆದಾರ** ಐದು ಹಂತಗಳನ್ನು ತೆರೆಯುತ್ತದೆ: ವ್ಯಕ್ತಿ ಎಲ್ಲಿ ಕೆಲಸ ಮಾಡುತ್ತಾರೆ, ಹೆಸರು ಮತ್ತು ಸಂಪರ್ಕ, ಪಾತ್ರ, ಯಾರಿಗೆ ವರದಿ ಮಾಡುತ್ತಾರೆ, ಮತ್ತು ಕರ್ತವ್ಯಗಳು. **ಬಳಕೆದಾರರನ್ನು ರಚಿಸಿ** ಒತ್ತಿ. ತಮ್ಮದೇ ಪಾಸ್‌ವರ್ಡ್ ಹೊಂದಿಸಲು ಅವರಿಗೆ ಇಮೇಲ್ ಲಿಂಕ್ ಬರುತ್ತದೆ. ಬಳಕೆದಾರರ ಪುಟದಲ್ಲಿ **ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸಿ** ಹೊಸ ಲಿಂಕ್ ಕಳುಹಿಸುತ್ತದೆ. ಪಟ್ಟಿ ನಿಮ್ಮ ಶಾಖೆಯಿಂದ ಆರಂಭವಾಗುತ್ತದೆ; ಬೇರೆ ಶಾಖೆ ಅಥವಾ *ಎಲ್ಲಾ* ಆಯ್ಕೆಮಾಡಿ.

**ಪಾತ್ರ ಆರಿಸುವುದು.** ಪ್ರತಿ ಪಾತ್ರ ಅದರ ಮಟ್ಟ ಮತ್ತು ಅನುಮತಿಗಳ ಸಂಖ್ಯೆಯನ್ನು ತೋರಿಸುತ್ತದೆ. ನೀವು ಕೊಡಲಾಗದ ಪಾತ್ರ ಬೀಗದೊಂದಿಗೆ ಮಸುಕಾಗಿ ಕಾಣುತ್ತದೆ ಮತ್ತು ಕಾರಣ ತೋರಿಸುತ್ತದೆ. ಶಾಖೆಯ ಬಳಕೆದಾರರು ತಮ್ಮ ಪಾತ್ರದಲ್ಲಿರುವ ಅನುಮತಿಗಳನ್ನು ಮಾತ್ರ ಹೊಂದಿರುವ ಪಾತ್ರಗಳನ್ನು ಕೊಡಬಹುದು; ಉಳಿದವು (ಬ್ಯಾಂಕ್ ನಿರ್ವಾಹಕ, ಲೆಕ್ಕಪರಿಶೋಧಕ) ಮುಖ್ಯ ಕಚೇರಿ ಕೊಡುತ್ತದೆ. ಯಾರದಾದರೂ ಪಾತ್ರವನ್ನು **ಸಂಪಾದಿಸಿ** ಮಾಡುವಾಗಲೂ ಇದೇ ನಿಯಮ.

## ಕರ್ತವ್ಯಗಳು
ಕರ್ತವ್ಯಗಳು ವ್ಯಕ್ತಿಯನ್ನು ಒಂದು ಕೆಲಸಕ್ಕೆ ಅರ್ಹರನ್ನಾಗಿಸುವ ಗುರುತುಗಳು: **ಸಾಲ ಅನುಮೋದಕ**, **ಕೆವೈಸಿ ಅನುಮೋದಕ**, **ವೋಚರ್ ಅನುಮೋದಕರು**, **ಲೆಡ್ಜರ್ ಹೊಂದಾಣಿಕೆ ಅನುಮೋದಕರು**, **ಪಿಗ್ಮಿ ಸಂಗ್ರಹಕಾರ** ಮತ್ತು **ವ್ಯವಸ್ಥಾಪಕ (ವರದಿ-ಮಾಡುವಿಕೆ)**. ಪಾತ್ರ ಆ ಕೆಲಸವನ್ನು ಅನುಮತಿಸಿದರೆ ಮಾತ್ರ ಗುರುತು ಕೆಲಸ ಮಾಡುತ್ತದೆ; ಉದಾಹರಣೆಗೆ *ಸಾಲ ಅನುಮೋದಕ* ಕ್ಕೆ ಪಾತ್ರದಲ್ಲಿ *ಸಾಲಗಳು → ಅನುಮೋದಿಸು* ಬೇಕು. ಪಾತ್ರ ಅನುಮತಿಸದ ಕರ್ತವ್ಯ ಬೀಗ ಹಾಕಿರುತ್ತದೆ ಮತ್ತು ಪಾತ್ರಕ್ಕೆ ಏನು ಬೇಕು ಎಂದು ಹೇಳುತ್ತದೆ. ನಂತರ ಪಾತ್ರ ಬದಲಾಗಿ ಗುರುತನ್ನು ಅನುಮತಿಸದಿದ್ದರೆ, ಅವರ ಪುಟದಲ್ಲಿ ಅದು ಕಿತ್ತಳೆ ಬಣ್ಣದಲ್ಲಿ ಕಾಣುತ್ತದೆ; ಅದನ್ನು ಆಫ್ ಮಾಡಿ ಅಥವಾ ಅನುಮತಿಸುವ ಪಾತ್ರ ಕೊಡಿ.

## ಉದಾಹರಣೆ
ಶಾಖಾ ವ್ಯವಸ್ಥಾಪಕಿ ಮೀನಾ ಸಾಲ ತೆರೆಯಲಾಗದ ಕ್ಯಾಷಿಯರ್ ಪಾತ್ರ ಬಯಸುತ್ತಾರೆ. **ಪಾತ್ರಗಳು** ತೆರೆದು *ಶಾಖಾ ಸಿಬ್ಬಂದಿ* ಮೇಲೆ **ನಕಲಿಸಿ** ಒತ್ತಿ, *ಕ್ಯಾಷಿಯರ್* ಎಂದು ಹೆಸರಿಸಿ, *ಸಾಲಗಳು → ರಚಿಸು* ಆಫ್ ಮಾಡಿ ಉಳಿಸುತ್ತಾರೆ. **ಬಳಕೆದಾರರನ್ನು ನಿರ್ವಹಿಸಿ** ಯಲ್ಲಿ ರವಿಗೆ ಹೊಸ ಪಾತ್ರ ಕೊಡುತ್ತಾರೆ. ಈಗ ರವಿಯ ಮುಖಪುಟ ಮತ್ತು ಮೆನುವಿನಲ್ಲಿ *ಕ್ಯಾಷಿಯರ್* ಅನುಮತಿಸುವುದು ಮಾತ್ರ ಕಾಣುತ್ತದೆ.`,
      hi: `## भूमिका क्या है
**भूमिका** अनुमतियों की सूची है (हर क्षेत्र के लिए देखना, बनाना, संपादित करना, हटाना, स्वीकृत करना…) और वे मेनू आइटम जो वह दिखाती है। **कोई व्यक्ति क्या देख और कर सकता है, यह केवल उसकी भूमिका में चालू अनुमतियों से तय होता है** — भूमिका के नाम से नहीं। होम पेज पर भी यही नियम है: पैसों के आँकड़ों और चार्ट के लिए *डैशबोर्ड → वित्त*, फ़ॉलो-अप सूची के लिए *डैशबोर्ड → फ़ॉलो-अप*, और बिलिंग पेज के लिए *बिलिंग* अनुमतियाँ (बिल देखें, बिल चुकाएँ, प्लान बदलें) चाहिए।

## भूमिकाएँ पेज
**भूमिकाएँ** पेज पर हर भूमिका का एक कार्ड है: **मानक** (प्लेटफ़ॉर्म से) या **कस्टम** (आपके बैंक ने बनाई), उपयोगकर्ताओं की संख्या, *चालू अनुमतियाँ* और स्तर (*प्रबंधक स्तर*, *शाखा से जुड़ा होना ज़रूरी*)। सभी / मानक / कस्टम से फ़िल्टर करें।

भूमिका खोलने पर अनुमतियाँ खंडों में दिखती हैं (ग्राहक, खाते और नकद, ऋण, लेजर, बैंक और शाखाएँ…)। जल्दी पढ़ने के लिए खोज बॉक्स, खंड चिप या **केवल चालू** का उपयोग करें। ताले वाला स्विच आप नहीं दे सकते, क्योंकि वह आपके पास खुद नहीं है।

## अपनी भूमिका बनाना
मानक भूमिकाएँ बदली नहीं जा सकतीं। किसी भूमिका पर **कॉपी करें** दबाएँ, नाम दें और कॉपी में बदलाव करें। कॉपी को केवल वही अनुमतियाँ मिलती हैं जो आपके पास हैं; छूटी हुई अनुमतियों की सूची दिखाई जाती है।
- शाखा प्रबंधक अपनी शाखा के स्टाफ़ के लिए भूमिकाएँ कॉपी कर सकते हैं।
- मुख्य कार्यालय (बैंक एडमिन) कोई भी भूमिका कॉपी कर सकता है, कस्टम भूमिकाएँ बदल सकता है, चालू/बंद कर सकता है और ऐसी कस्टम भूमिका हटा सकता है जिसे कोई उपयोग नहीं करता। उपयोग में चल रही भूमिका हटाई नहीं जा सकती — पहले उसके उपयोगकर्ताओं को दूसरी भूमिका दें।

## कौन किसे बदल सकता है
- शाखा के उपयोगकर्ता केवल अपनी शाखा के उपयोगकर्ताओं को बदल सकते हैं; मुख्य कार्यालय के उपयोगकर्ता केवल देखे जा सकते हैं।
- ऊँचा स्तर निचले स्तर को संभालता है, उल्टा नहीं। एक ही स्तर पर आप तभी बदल सकते हैं जब आपकी अनुमतियाँ उनकी अनुमतियों को शामिल करती हों।
- प्लेटफ़ॉर्म भूमिकाएँ केवल प्लेटफ़ॉर्म देता है।

## स्टाफ़ जोड़ना
**उपयोगकर्ता प्रबंधन → नया उपयोगकर्ता** पाँच चरण खोलता है: व्यक्ति कहाँ काम करता है, नाम और संपर्क, भूमिका, किसे रिपोर्ट करता है, और कर्तव्य। **उपयोगकर्ता बनाएँ** दबाएँ। अपना पासवर्ड सेट करने के लिए उन्हें ईमेल लिंक मिलता है। उपयोगकर्ता के पेज पर **पासवर्ड रीसेट** नया लिंक भेजता है। सूची आपकी अपनी शाखा से शुरू होती है; दूसरी शाखा या *सभी* चुनें।

**भूमिका चुनना।** हर भूमिका अपना स्तर और अनुमतियों की संख्या दिखाती है। जो भूमिका आप नहीं दे सकते वह ताले के साथ धुंधली दिखती है और कारण बताती है। शाखा उपयोगकर्ता केवल वही भूमिकाएँ दे सकते हैं जिनकी सारी अनुमतियाँ उनकी अपनी भूमिका में हों; बाकी (बैंक प्रशासक, ऑडिटर) मुख्य कार्यालय देता है। किसी की भूमिका **संपादित करें** करते समय भी यही नियम है।

## कर्तव्य
कर्तव्य ऐसे निशान हैं जो व्यक्ति को किसी काम के योग्य बनाते हैं: **ऋण मंज़ूरकर्ता**, **KYC मंज़ूरकर्ता**, **वाउचर अनुमोदक**, **लेजर समायोजन अनुमोदक**, **पिग्मी संग्राहक** और **प्रबंधक (रिपोर्ट लेने वाला)**। निशान तभी काम करता है जब भूमिका वह काम करने दे; जैसे *ऋण मंज़ूरकर्ता* के लिए भूमिका में *ऋण → स्वीकृत करें* चाहिए। जो कर्तव्य भूमिका नहीं देती वह बंद रहता है और बताता है कि भूमिका में क्या चाहिए। बाद में भूमिका बदलने पर निशान की अनुमति न रहे तो उनके पेज पर वह नारंगी रंग में दिखता है; उसे बंद करें या ऐसी भूमिका दें जो अनुमति दे।

## उदाहरण
शाखा प्रबंधक मीना ऐसा कैशियर चाहती हैं जो ऋण न खोल सके। वे **भूमिकाएँ** खोलकर *शाखा स्टाफ़* पर **कॉपी करें** दबाती हैं, नाम *कैशियर* रखती हैं, *ऋण → बनाएँ* बंद करके सहेजती हैं। **उपयोगकर्ता प्रबंधन** में रवि को नई भूमिका देती हैं। अब रवि के होम पेज और मेनू में केवल वही दिखता है जो *कैशियर* अनुमति देता है।`,
    },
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
    summary: { en: 'Each branch’s plan: what it includes, what it costs, changing it, and paying bills.', kn: 'ಪ್ರತಿ ಶಾಖೆಯ ಯೋಜನೆ: ಏನು ಸೇರಿದೆ, ಎಷ್ಟು ವೆಚ್ಚ, ಬದಲಿಸುವುದು ಮತ್ತು ಬಿಲ್ ಪಾವತಿ.', hi: 'हर शाखा का प्लान: क्या शामिल है, कितना लगता है, बदलना और बिल चुकाना।' },
    body: `## Who pays
- **Each branch has its own plan**, chosen when the branch is opened. The bank's head office has no plan and pays nothing; head-office users are free.
- The **branch manager** gets the branch's bills and reminders and pays them from the branch's **Billing** tab.
- **Head office** sees every branch's plan, bills and payments under **Branch plans**, and can pay for any branch.
- Banks running on their own office server have one plan for the whole bank; the platform team sets it up.

## What every plan includes
Customers and KYC, accounts and deposits, loans, the ledger, reports and forms, staff and roles, support, backups and security.

## What depends on the plan
Customer notifications, email, SMS and WhatsApp messages, staff chat, custom fields, job scheduling, working without internet and investments. **Your plan** lists each one as included or not. A feature not in the plan does not appear in the app.

## What a branch pays
- **Deposit**: a one-time amount, paid before the branch opens.
- **Plan price** for the frequency chosen (monthly, quarterly, half-yearly or yearly). Paying less often costs less per month.
- **Extra users**: users above the number the plan includes for a branch, at the plan's price for each.
- **Messages**: SMS and WhatsApp above the free amount each month, at the plan's price per message. Email and bell alerts are free.

## Changing plan
On the branch's **Billing** tab press **Change plan**, pick a plan and frequency, then choose when it starts:
- **When this period ends** (the usual choice): the period running now stays on the current plan; the new plan, price and features start on that date. A blue note *Plan change planned* shows on the page until then, with **Cancel change**.
- **Right away**: features and user limits change today, and the bill for the period running now is worked out on the new plan.

You see what you gain, what you lose and the new price, and confirm twice.

## Offers
An offer's discount is taken off each bill as its own line, starting with the next bill, for the number of bills the offer allows. Bills already raised do not change.

## When to pay
- The bill is raised at the end of each period.
- Reminders come 7 days and 1 day before the pay-by date, on the day, and every day while it is unpaid.
- If a bill is still unpaid the day after its pay-by date, the branch is stopped until it is paid. Paying opens it again straight away.
- To spend less on messages, switch off the ones you do not need in **Communication**.

## How to pay
Press **Pay bill** (the bar at the top also shows it when a bill is due). **Pay bill** shows only when something is owed; otherwise the page says *No dues — all bills are paid*. Bills and payments are listed 10 to a page. Pay online by UPI, card, net banking or wallet when your bank has online payment, or pay the platform team in cash or by transfer; they record it. Each payment has an invoice to preview and save.

## Example
A branch on a plan of ₹6,000 a year that includes 5 users adds a 6th user at ₹100 a month. Its yearly bill is ₹6,000 + ₹1,200 = ₹7,200, plus any messages above the free amount.

## More time to pay, or paying in advance
- Ask the platform team for more time, for example if your bank pays after the March audit. Service carries on; reminders and the stop move to the new date, and **Your bill** shows the date and the reason.
- Money paid before a bill is raised is kept as credit and used for the next bills automatically. **Your bill** shows the credit left.`,
  },
  {
    slug: 'home-dashboard', category: 'GETTING_STARTED', sortOrder: 15, tags: 'home dashboard tiles today cash',
    title: { en: 'Home and the dashboard', kn: 'ಮುಖಪುಟ ಮತ್ತು ಡ್ಯಾಶ್‌ಬೋರ್ಡ್', hi: 'होम और डैशबोर्ड' },
    summary: { en: 'What the tiles and charts show, and where each one takes you.', kn: 'ಟೈಲ್‌ಗಳು ಮತ್ತು ಚಾರ್ಟ್‌ಗಳು ಏನು ತೋರಿಸುತ್ತವೆ, ಪ್ರತಿಯೊಂದೂ ಎಲ್ಲಿಗೆ ಕರೆದೊಯ್ಯುತ್ತದೆ.', hi: 'टाइल और चार्ट क्या दिखाते हैं, और हर एक कहाँ ले जाता है।' },
    body: `- **Home** (branch) has the day's work in one place: quick Credit / Debit, new customer, open account, and the counts of what is waiting for you.
- **Dashboard** (bank) shows the whole bank: deposits, loans given and recovered, the cash position and each branch.
- Every figure comes straight from the books, so it matches the ledger reports.
- Click a tile to open its list with the matching filter already set.
- **Pigmy collections today** (branch): today's total and this month's, and a card for every collector with today's amount, a bar for *x of y customers visited* and the month so far.`,
  },
  {
    slug: 'profile-password-language', category: 'GETTING_STARTED', sortOrder: 30, tags: 'profile password language sign in device approve',
    title: { en: 'Your profile, password and language', kn: 'ನಿಮ್ಮ ಪ್ರೊಫೈಲ್, ಪಾಸ್‌ವರ್ಡ್ ಮತ್ತು ಭಾಷೆ', hi: 'आपकी प्रोफ़ाइल, पासवर्ड और भाषा' },
    summary: { en: 'Change your password and language, and approve a sign-in from another device.', kn: 'ಪಾಸ್‌ವರ್ಡ್ ಮತ್ತು ಭಾಷೆ ಬದಲಿಸಿ, ಇನ್ನೊಂದು ಸಾಧನದ ಸೈನ್-ಇನ್ ಅನುಮೋದಿಸಿ.', hi: 'पासवर्ड और भाषा बदलें, और दूसरे डिवाइस से साइन-इन स्वीकृत करें।' },
    body: `- Click your name at the top right → **Profile**.
- **Language**: English, ಕನ್ನಡ or हिन्दी. Screens, messages and printed forms follow it. The language button in the top bar changes it too.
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
    summary: { en: 'Profile, KYC, accounts, loans, documents and every transaction of one customer.', kn: 'ಒಬ್ಬ ಗ್ರಾಹಕರ ಪ್ರೊಫೈಲ್, KYC, ಖಾತೆಗಳು, ಸಾಲಗಳು, ದಾಖಲೆಗಳು ಮತ್ತು ಎಲ್ಲಾ ವಹಿವಾಟುಗಳು.', hi: 'एक ग्राहक की प्रोफ़ाइल, KYC, खाते, ऋण, दस्तावेज़ और हर लेन-देन।' },
    body: `- **Profile**: personal and address details. Changes are recorded with who made them and when (**History**).
- **Accounts** and **Loans**: everything the customer holds, with balances.
- **Documents**: the uploaded proofs. Only staff of the customer's bank can open them.
- **Transactions**: every credit and debit across the customer's accounts.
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
- Filter by date, type, channel or account, or search by account number or name. Click a row to open that transaction.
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
    slug: 'investments', category: 'LEDGER', sortOrder: 40, tags: 'investments fixed deposit recurring bonds shares mutual fund treasury post office interest tds dividend maturity renew ledger',
    title: { en: 'Investments', kn: 'ಹೂಡಿಕೆಗಳು', hi: 'निवेश' },
    summary: { en: 'Placing the branch’s own money with other banks, societies or schemes, and booking what it earns.', kn: 'ಶಾಖೆಯ ಸ್ವಂತ ಹಣವನ್ನು ಬೇರೆ ಬ್ಯಾಂಕ್, ಸಂಘ ಅಥವಾ ಯೋಜನೆಗಳಲ್ಲಿ ಇಡುವುದು ಮತ್ತು ಅದರ ಗಳಿಕೆ ದಾಖಲಿಸುವುದು.', hi: 'शाखा का अपना पैसा दूसरे बैंक, समिति या योजना में लगाना और उसकी कमाई दर्ज करना।' },
    body: `## Who does what
- Each **branch** places and manages its own investments. Staff need the Investments permission.
- **Head office** sees every branch's investments (pick a branch at the top) but cannot change them.

## What you can invest in
Term deposits, recurring deposits, savings with another bank, government securities, treasury bills, bonds and debentures, post-office schemes, mutual funds, shares in an institution, and others.

## Placing money
1. **Investments → Place investment.**
2. Choose the type and **Held with** (the bank or society). Not in the list? Press **New institution** and add it there.
3. Enter the amount, rate, date placed, maturity date and how often interest is paid.
4. Choose **Paid out of**: Cash in hand, the branch's bank account, or an account the branch keeps with another institution. Each shows its balance; you cannot pay more than it holds.
5. Press **Check the entry**. You see the ledger lines. Press **Confirm and post**.

The institution gets its own head under **Investments** and its own interest-income head, so the Balance Sheet shows exactly where the money is.

## After placing — open the investment
| Button | Use it when |
|---|---|
| Interest / dividend received | Interest or a dividend arrives. Enter the gross amount and any TDS cut. You can also reinvest it. |
| Book interest earned | At month or year end, to book interest earned but not yet paid. |
| Add money | You put more into the same deposit. |
| Take part out | You sell some units or withdraw part. A gain or loss is booked for you. |
| Renew | It matures and is placed again. The old one is marked Renewed and linked to the new one. |
| Close (money back) | The money comes back in full. |
| Market value | Note today's value of shares or funds. No ledger entry. |
| Withdraw (entered in error) | Undo a wrong placing. Only possible if nothing else was recorded on it. |

## Example
The branch places **₹1,00,000** in a 1-year deposit with the DCC Bank at 7.5%, paid from Cash in hand:
- Debit *DCC Bank Deposit* ₹1,00,000 · Credit *Cash in Hand* ₹1,00,000.

After three months, **₹1,875** interest arrives, with **₹188** TDS cut, so ₹1,687 reaches cash:
- Debit *Cash in Hand* ₹1,687 · Debit *TDS receivable* ₹188 · Credit *Interest received on deposit – DCC Bank* ₹1,875.

At maturity, **Close** brings back ₹1,00,000 and the last interest the same way.

## Checking the books
The **Books check** card compares the Investments heads in the ledger with this list, to the paisa. If it shows a difference, open the ledger and look for an entry made by hand on those heads.`,
    bodyI18n: {
      kn: `## ಯಾರು ಏನು ಮಾಡುತ್ತಾರೆ
- ಪ್ರತಿ **ಶಾಖೆ** ತನ್ನ ಹೂಡಿಕೆಗಳನ್ನು ತಾನೇ ಇಡುತ್ತದೆ ಮತ್ತು ನಿರ್ವಹಿಸುತ್ತದೆ. ಸಿಬ್ಬಂದಿಗೆ ಹೂಡಿಕೆ ಅನುಮತಿ ಬೇಕು.
- **ಮುಖ್ಯ ಕಚೇರಿ** ಎಲ್ಲ ಶಾಖೆಗಳ ಹೂಡಿಕೆಗಳನ್ನು ನೋಡಬಹುದು (ಮೇಲೆ ಶಾಖೆ ಆರಿಸಿ), ಆದರೆ ಬದಲಿಸಲಾಗದು.

## ಯಾವುದರಲ್ಲಿ ಹೂಡಬಹುದು
ಅವಧಿ ಠೇವಣಿ, ಆವರ್ತ ಠೇವಣಿ, ಬೇರೆ ಬ್ಯಾಂಕಿನಲ್ಲಿ ಉಳಿತಾಯ, ಸರ್ಕಾರಿ ಭದ್ರತೆಗಳು, ಖಜಾನೆ ಬಿಲ್‌ಗಳು, ಬಾಂಡ್ ಮತ್ತು ಡಿಬೆಂಚರ್‌ಗಳು, ಅಂಚೆ ಕಚೇರಿ ಯೋಜನೆಗಳು, ಮ್ಯೂಚುವಲ್ ಫಂಡ್‌ಗಳು, ಸಂಸ್ಥೆಯ ಷೇರುಗಳು ಮತ್ತು ಇತರೆ.

## ಹಣ ಇಡುವುದು
1. **ಹೂಡಿಕೆಗಳು → ಹೂಡಿಕೆ ಮಾಡಿ.**
2. ಪ್ರಕಾರ ಮತ್ತು **ಎಲ್ಲಿ ಇಟ್ಟಿದೆ** (ಬ್ಯಾಂಕ್ ಅಥವಾ ಸಂಘ) ಆರಿಸಿ. ಪಟ್ಟಿಯಲ್ಲಿ ಇಲ್ಲವೇ? **ಹೊಸ ಸಂಸ್ಥೆ** ಒತ್ತಿ ಅಲ್ಲಿಯೇ ಸೇರಿಸಿ.
3. ಮೊತ್ತ, ಬಡ್ಡಿ ದರ, ಇಟ್ಟ ದಿನಾಂಕ, ಮುಕ್ತಾಯ ದಿನಾಂಕ ಮತ್ತು ಬಡ್ಡಿ ಎಷ್ಟು ಸಲ ಸಿಗುತ್ತದೆ ಎಂದು ನಮೂದಿಸಿ.
4. **ಯಾವ ಖಾತೆಯಿಂದ** ಆರಿಸಿ: ಕೈಯಲ್ಲಿನ ನಗದು, ಶಾಖೆಯ ಬ್ಯಾಂಕ್ ಖಾತೆ, ಅಥವಾ ಬೇರೆ ಸಂಸ್ಥೆಯಲ್ಲಿರುವ ಶಾಖೆಯ ಖಾತೆ. ಪ್ರತಿಯೊಂದರ ಬಾಕಿ ಕಾಣುತ್ತದೆ; ಅದಕ್ಕಿಂತ ಹೆಚ್ಚು ಪಾವತಿಸಲಾಗದು.
5. **ನಮೂದು ಪರಿಶೀಲಿಸಿ** ಒತ್ತಿ. ಲೆಡ್ಜರ್ ಸಾಲುಗಳು ಕಾಣುತ್ತವೆ. **ಖಚಿತಪಡಿಸಿ ದಾಖಲಿಸಿ** ಒತ್ತಿ.

ಸಂಸ್ಥೆಗೆ **ಹೂಡಿಕೆಗಳು** ಅಡಿಯಲ್ಲಿ ತನ್ನದೇ ಖಾತೆ ಶೀರ್ಷಿಕೆ ಮತ್ತು ಬಡ್ಡಿ ಆದಾಯ ಶೀರ್ಷಿಕೆ ತೆರೆಯುತ್ತದೆ. ಆದ್ದರಿಂದ ಆಸ್ತಿ-ಹೊಣೆ ಪಟ್ಟಿಯಲ್ಲಿ ಹಣ ನಿಖರವಾಗಿ ಎಲ್ಲಿದೆ ಎಂದು ಕಾಣುತ್ತದೆ.

## ಇಟ್ಟ ನಂತರ — ಹೂಡಿಕೆಯನ್ನು ತೆರೆಯಿರಿ
| ಬಟನ್ | ಯಾವಾಗ ಬಳಸಬೇಕು |
|---|---|
| ಬಡ್ಡಿ / ಲಾಭಾಂಶ ಬಂದಿದೆ | ಬಡ್ಡಿ ಅಥವಾ ಲಾಭಾಂಶ ಬಂದಾಗ. ಒಟ್ಟು ಮೊತ್ತ ಮತ್ತು ಕಡಿತಗೊಂಡ TDS ನಮೂದಿಸಿ. ಮರುಹೂಡಿಕೆಯೂ ಮಾಡಬಹುದು. |
| ಗಳಿಸಿದ ಬಡ್ಡಿ ದಾಖಲಿಸಿ | ತಿಂಗಳು ಅಥವಾ ವರ್ಷದ ಕೊನೆಯಲ್ಲಿ, ಗಳಿಸಿದರೂ ಇನ್ನೂ ಬರದ ಬಡ್ಡಿಗಾಗಿ. |
| ಹಣ ಸೇರಿಸಿ | ಅದೇ ಠೇವಣಿಗೆ ಇನ್ನಷ್ಟು ಹಣ ಇಟ್ಟಾಗ. |
| ಭಾಗ ಹಿಂಪಡೆಯಿರಿ | ಕೆಲವು ಯೂನಿಟ್ ಮಾರಿದಾಗ ಅಥವಾ ಭಾಗ ಹಿಂಪಡೆದಾಗ. ಲಾಭ ಅಥವಾ ನಷ್ಟ ತಾನಾಗಿಯೇ ದಾಖಲಾಗುತ್ತದೆ. |
| ನವೀಕರಿಸಿ | ಮುಕ್ತಾಯವಾಗಿ ಮತ್ತೆ ಇಟ್ಟಾಗ. ಹಳೆಯದು "ನವೀಕರಿಸಲಾಗಿದೆ" ಆಗಿ ಹೊಸದಕ್ಕೆ ಜೋಡಣೆಯಾಗುತ್ತದೆ. |
| ಮುಕ್ತಾಯ (ಹಣ ವಾಪಸ್) | ಹಣ ಪೂರ್ತಿ ವಾಪಸ್ ಬಂದಾಗ. |
| ಮಾರುಕಟ್ಟೆ ಮೌಲ್ಯ | ಷೇರು ಅಥವಾ ಫಂಡ್‌ನ ಇಂದಿನ ಮೌಲ್ಯ ಬರೆದಿಡಲು. ಲೆಡ್ಜರ್ ನಮೂದು ಇಲ್ಲ. |
| ಹಿಂಪಡೆಯಿರಿ (ತಪ್ಪಾಗಿ ನಮೂದು) | ತಪ್ಪು ನಮೂದು ರದ್ದುಮಾಡಲು. ಅದರ ಮೇಲೆ ಬೇರೇನೂ ದಾಖಲಾಗದಿದ್ದರೆ ಮಾತ್ರ. |

## ಉದಾಹರಣೆ
ಶಾಖೆ ಕೈಯಲ್ಲಿನ ನಗದಿನಿಂದ **₹1,00,000** ಅನ್ನು DCC ಬ್ಯಾಂಕಿನಲ್ಲಿ 7.5% ದರದ 1 ವರ್ಷದ ಠೇವಣಿಯಾಗಿ ಇಡುತ್ತದೆ:
- ಖರ್ಚು (Dr) *DCC ಬ್ಯಾಂಕ್ ಠೇವಣಿ* ₹1,00,000 · ಜಮಾ (Cr) *ಕೈಯಲ್ಲಿನ ನಗದು* ₹1,00,000.

ಮೂರು ತಿಂಗಳ ನಂತರ **₹1,875** ಬಡ್ಡಿ ಬರುತ್ತದೆ, **₹188** TDS ಕಡಿತ, ಆದ್ದರಿಂದ ₹1,687 ನಗದಿಗೆ:
- Dr *ಕೈಯಲ್ಲಿನ ನಗದು* ₹1,687 · Dr *TDS ಬರಬೇಕಾದದ್ದು* ₹188 · Cr *ಠೇವಣಿ ಬಡ್ಡಿ – DCC ಬ್ಯಾಂಕ್* ₹1,875.

ಮುಕ್ತಾಯದಂದು **ಮುಕ್ತಾಯ (ಹಣ ವಾಪಸ್)** ಒತ್ತಿದರೆ ₹1,00,000 ಮತ್ತು ಕೊನೆಯ ಬಡ್ಡಿ ಇದೇ ರೀತಿ ವಾಪಸ್ ಬರುತ್ತದೆ.

## ಲೆಕ್ಕಪುಸ್ತಕ ಪರಿಶೀಲನೆ
**ಲೆಕ್ಕಪುಸ್ತಕ ಪರಿಶೀಲನೆ** ಕಾರ್ಡ್ ಲೆಡ್ಜರ್‌ನ ಹೂಡಿಕೆ ಶೀರ್ಷಿಕೆಗಳನ್ನು ಈ ಪಟ್ಟಿಯೊಂದಿಗೆ ಪೈಸೆವರೆಗೆ ಹೋಲಿಸುತ್ತದೆ. ವ್ಯತ್ಯಾಸ ಕಂಡರೆ, ಲೆಡ್ಜರ್ ತೆರೆದು ಆ ಶೀರ್ಷಿಕೆಗಳಲ್ಲಿ ಕೈಯಿಂದ ಮಾಡಿದ ನಮೂದು ಹುಡುಕಿ.`,
      hi: `## कौन क्या करता है
- हर **शाखा** अपने निवेश खुद रखती और संभालती है। कर्मचारियों को निवेश की अनुमति चाहिए।
- **मुख्य कार्यालय** सभी शाखाओं के निवेश देख सकता है (ऊपर शाखा चुनें), पर बदल नहीं सकता।

## किसमें निवेश कर सकते हैं
सावधि जमा, आवर्ती जमा, दूसरे बैंक में बचत, सरकारी प्रतिभूतियाँ, ट्रेज़री बिल, बॉन्ड और डिबेंचर, डाकघर योजनाएँ, म्यूचुअल फ़ंड, किसी संस्था के शेयर, और अन्य।

## पैसा लगाना
1. **निवेश → निवेश करें।**
2. प्रकार और **कहाँ रखा** (बैंक या समिति) चुनें। सूची में नहीं है? **नई संस्था** दबाकर वहीं जोड़ें।
3. राशि, ब्याज दर, लगाने की तारीख, परिपक्वता तारीख और ब्याज कितनी बार मिलता है, भरें।
4. **किस खाते से** चुनें: हाथ में नकद, शाखा का बैंक खाता, या किसी दूसरी संस्था में शाखा का खाता। हर एक का शेष दिखता है; उससे ज़्यादा नहीं दे सकते।
5. **प्रविष्टि जाँचें** दबाएँ। लेजर की पंक्तियाँ दिखती हैं। **पुष्टि करें और दर्ज करें** दबाएँ।

संस्था को **निवेश** के नीचे अपना खाता-शीर्ष और अपना ब्याज-आय शीर्ष मिलता है, इसलिए तुलन-पत्र में साफ़ दिखता है कि पैसा कहाँ है।

## लगाने के बाद — निवेश खोलें
| बटन | कब इस्तेमाल करें |
|---|---|
| ब्याज / लाभांश मिला | ब्याज या लाभांश आने पर। कुल राशि और कटा TDS भरें। दोबारा निवेश भी कर सकते हैं। |
| कमाया ब्याज दर्ज करें | महीने या साल के अंत में, कमाया पर अभी न मिला ब्याज दर्ज करने के लिए। |
| पैसा जोड़ें | उसी जमा में और पैसा डालने पर। |
| कुछ हिस्सा निकालें | कुछ यूनिट बेचने या हिस्सा निकालने पर। लाभ या हानि अपने-आप दर्ज होती है। |
| नवीनीकरण करें | परिपक्व होकर फिर से लगाने पर। पुराना "नवीनीकृत" होकर नए से जुड़ जाता है। |
| बंद करें (पैसा वापस) | पूरा पैसा वापस आने पर। |
| बाज़ार मूल्य | शेयर या फ़ंड का आज का मूल्य लिखने के लिए। कोई लेजर प्रविष्टि नहीं। |
| हटाएँ (गलती से दर्ज) | गलत निवेश प्रविष्टि रद्द करने के लिए। तभी, जब उस पर और कुछ दर्ज न हुआ हो। |

## उदाहरण
शाखा हाथ के नकद से **₹1,00,000** DCC बैंक में 7.5% पर 1 साल की जमा में लगाती है:
- नामे (Dr) *DCC बैंक जमा* ₹1,00,000 · जमा (Cr) *हाथ में नकद* ₹1,00,000.

तीन महीने बाद **₹1,875** ब्याज आता है, **₹188** TDS कटकर ₹1,687 नकद में:
- Dr *हाथ में नकद* ₹1,687 · Dr *TDS प्राप्य* ₹188 · Cr *जमा पर ब्याज – DCC बैंक* ₹1,875.

परिपक्वता पर **बंद करें** से ₹1,00,000 और आख़िरी ब्याज इसी तरह वापस आते हैं।

## खातों की जाँच
**खाता जाँच** कार्ड लेजर के निवेश शीर्षों की इस सूची से पैसे तक तुलना करता है। अंतर दिखे तो लेजर खोलकर उन शीर्षों पर हाथ से की गई प्रविष्टि देखें।`,
    },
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
- Each branch has its own users, approvers, data-entry language and plan.
- **Deactivate** a branch with a reason; its records stay, and it can be switched on again. Every change is kept in its history.
- **Head office view**: open a branch to see its **Transactions**, **Ledger** and **Investments** tabs, read only. Each tab shows only if your role can view that area; nothing can be posted or changed from head office.`,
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
    slug: 'number-ranges', category: 'ADMIN', sortOrder: 50, tags: 'number ranges account number cif prefix sequence branch code year voucher journal',
    title: { en: 'Number ranges', kn: 'ಸಂಖ್ಯೆ ಶ್ರೇಣಿಗಳು', hi: 'संख्या श्रेणियाँ' },
    summary: { en: 'Each branch numbers its own customers, accounts, loans and ledger entries. See the last and next number and change the pattern.', kn: 'ಪ್ರತಿ ಶಾಖೆ ತನ್ನ ಗ್ರಾಹಕರು, ಖಾತೆಗಳು, ಸಾಲಗಳು ಮತ್ತು ಲೆಡ್ಜರ್ ನಮೂದುಗಳಿಗೆ ತನ್ನದೇ ಸಂಖ್ಯೆ ನೀಡುತ್ತದೆ. ಕೊನೆಯ ಮತ್ತು ಮುಂದಿನ ಸಂಖ್ಯೆ ನೋಡಿ, ಮಾದರಿ ಬದಲಿಸಿ.', hi: 'हर शाखा अपने ग्राहकों, खातों, ऋणों और खाता-बही प्रविष्टियों को अपनी संख्या देती है। अंतिम और अगली संख्या देखें, ढंग बदलें।' },
    body: `## What it is
Every customer, account, loan and ledger entry gets a number. **Each branch has its own number series**, so two branches never give the same number. A number is made of parts joined by the separator: **prefix – branch code – year – running number**, for example **CUS-003-000001** (customer) or **JV-003-2026-000001** (ledger entry, financial year 2026-27).

## Who does it
- **Branch manager**: sees and changes the series of their own branch.
- **Head office**: picks any branch, or **Head office** for head office's own series (branch codes, and numbers for entries made at head office).
- **Other staff**: can only look, if their role allows it.

## The cards
Open **Number Ranges** in the menu (head office: also the **Number ranges** tab on a branch's page). Each card shows **Last issued**, **Next**, how many were issued and how many are left. Series that start again each year show the current financial year.

## When a branch is added
In the last step of **Onboard Branch**, keep **Create this branch's number series now** ticked. All series are made with the branch in the same step. If any are missing later, the page shows them with **Create missing**, and the branch's set-up checklist lists them.

## Changing the pattern
1. Press the pencil on a card.
2. Change the **Prefix** (letters and digits), **Separator**, **Digits in the number**, **Next number** or **Last number of the range**.
3. Tick or untick **Show the branch code**, **Show the financial year** and **Start again from the first number each financial year**.
4. Check **The next number will be** at the top, then press **Save changes**.

Numbers already given never change. The next number can only go up. If you hide the branch code, the prefix must not be one another branch uses for the same kind.

## Example
Meena at Kittur Fort Branch (code part 003) wants savings accounts to look like **FSB/003/00001**. She edits **Account: Savings**, sets the prefix to FSB, the separator to /, and digits to 5. The preview shows FSB/003/00001; she saves. The next savings account opened at Fort gets that number, while old accounts keep theirs.`,
    bodyI18n: {
      kn: `## ಇದು ಏನು
ಪ್ರತಿ ಗ್ರಾಹಕ, ಖಾತೆ, ಸಾಲ ಮತ್ತು ಲೆಡ್ಜರ್ ನಮೂದಿಗೆ ಒಂದು ಸಂಖ್ಯೆ ಸಿಗುತ್ತದೆ. **ಪ್ರತಿ ಶಾಖೆಗೆ ತನ್ನದೇ ಸಂಖ್ಯೆ ಸರಣಿಗಳಿವೆ**, ಆದ್ದರಿಂದ ಎರಡು ಶಾಖೆಗಳು ಒಂದೇ ಸಂಖ್ಯೆ ನೀಡುವುದಿಲ್ಲ. ಸಂಖ್ಯೆಯ ಭಾಗಗಳು ವಿಭಾಜಕದಿಂದ ಸೇರುತ್ತವೆ: **ಪೂರ್ವಪ್ರತ್ಯಯ – ಶಾಖೆ ಕೋಡ್ – ವರ್ಷ – ಕ್ರಮ ಸಂಖ್ಯೆ**, ಉದಾಹರಣೆಗೆ **CUS-003-000001** (ಗ್ರಾಹಕ) ಅಥವಾ **JV-003-2026-000001** (ಲೆಡ್ಜರ್ ನಮೂದು, ಹಣಕಾಸು ವರ್ಷ 2026-27).

## ಯಾರು ಮಾಡುತ್ತಾರೆ
- **ಶಾಖಾ ವ್ಯವಸ್ಥಾಪಕರು**: ತಮ್ಮ ಶಾಖೆಯ ಸರಣಿಗಳನ್ನು ನೋಡುತ್ತಾರೆ ಮತ್ತು ಬದಲಾಯಿಸುತ್ತಾರೆ.
- **ಮುಖ್ಯ ಕಚೇರಿ**: ಯಾವುದೇ ಶಾಖೆ ಅಥವಾ ತನ್ನ ಸ್ವಂತ ಸರಣಿಗಳಿಗಾಗಿ **ಮುಖ್ಯ ಕಚೇರಿ** ಆರಿಸುತ್ತದೆ (ಶಾಖೆ ಕೋಡ್‌ಗಳು ಮತ್ತು ಮುಖ್ಯ ಕಚೇರಿಯಲ್ಲಿ ಮಾಡಿದ ನಮೂದುಗಳ ಸಂಖ್ಯೆಗಳು).
- **ಇತರ ಸಿಬ್ಬಂದಿ**: ಪಾತ್ರ ಅನುಮತಿಸಿದರೆ ನೋಡಲು ಮಾತ್ರ.

## ಕಾರ್ಡ್‌ಗಳು
ಮೆನುವಿನಲ್ಲಿ **ಸಂಖ್ಯೆ ಶ್ರೇಣಿಗಳು** ತೆರೆಯಿರಿ (ಮುಖ್ಯ ಕಚೇರಿ: ಶಾಖೆಯ ಪುಟದ **ಸಂಖ್ಯೆ ಶ್ರೇಣಿಗಳು** ಟ್ಯಾಬ್ ಕೂಡ). ಪ್ರತಿ ಕಾರ್ಡ್ **ಕೊನೆಯದಾಗಿ ನೀಡಿದ್ದು**, **ಮುಂದಿನದು**, ಎಷ್ಟು ನೀಡಲಾಗಿದೆ ಮತ್ತು ಎಷ್ಟು ಉಳಿದಿವೆ ಎಂದು ತೋರಿಸುತ್ತದೆ. ಪ್ರತಿ ವರ್ಷ ಮತ್ತೆ ಆರಂಭವಾಗುವ ಸರಣಿಗಳು ಪ್ರಸ್ತುತ ಹಣಕಾಸು ವರ್ಷ ತೋರಿಸುತ್ತವೆ.

## ಶಾಖೆ ಸೇರಿಸುವಾಗ
**ಶಾಖೆ ಸೇರಿಸಿ** ಕೊನೆಯ ಹಂತದಲ್ಲಿ **ಈ ಶಾಖೆಯ ಸಂಖ್ಯೆ ಸರಣಿಗಳನ್ನು ಈಗಲೇ ರಚಿಸಿ** ಗುರುತು ಹಾಗೆಯೇ ಇರಿಸಿ. ಎಲ್ಲಾ ಸರಣಿಗಳು ಶಾಖೆಯೊಂದಿಗೆ ಅದೇ ಹಂತದಲ್ಲಿ ರಚನೆಯಾಗುತ್ತವೆ. ನಂತರ ಯಾವುದಾದರೂ ಇಲ್ಲದಿದ್ದರೆ ಪುಟ ಅವುಗಳನ್ನು **ಇಲ್ಲದವನ್ನು ರಚಿಸಿ** ಜೊತೆ ತೋರಿಸುತ್ತದೆ, ಮತ್ತು ಶಾಖೆಯ ಸಿದ್ಧತಾ ಪಟ್ಟಿಯಲ್ಲೂ ಕಾಣುತ್ತವೆ.

## ಮಾದರಿ ಬದಲಿಸುವುದು
1. ಕಾರ್ಡ್‌ನ ಪೆನ್ಸಿಲ್ ಒತ್ತಿ.
2. **ಪೂರ್ವಪ್ರತ್ಯಯ** (ಅಕ್ಷರ ಮತ್ತು ಅಂಕಿ), **ವಿಭಾಜಕ**, **ಸಂಖ್ಯೆಯಲ್ಲಿ ಅಂಕಿಗಳು**, **ಮುಂದಿನ ಸಂಖ್ಯೆ** ಅಥವಾ **ಶ್ರೇಣಿಯ ಕೊನೆಯ ಸಂಖ್ಯೆ** ಬದಲಿಸಿ.
3. **ಶಾಖೆ ಕೋಡ್ ತೋರಿಸಿ**, **ಹಣಕಾಸು ವರ್ಷ ತೋರಿಸಿ** ಮತ್ತು **ಪ್ರತಿ ಹಣಕಾಸು ವರ್ಷ ಮೊದಲ ಸಂಖ್ಯೆಯಿಂದ ಮತ್ತೆ ಆರಂಭಿಸಿ** ಗುರುತು ಹಾಕಿ ಅಥವಾ ತೆಗೆಯಿರಿ.
4. ಮೇಲಿನ **ಮುಂದಿನ ಸಂಖ್ಯೆ ಹೀಗಿರುತ್ತದೆ** ನೋಡಿ, ನಂತರ **ಬದಲಾವಣೆ ಉಳಿಸಿ** ಒತ್ತಿ.

ಈಗಾಗಲೇ ನೀಡಿದ ಸಂಖ್ಯೆಗಳು ಎಂದಿಗೂ ಬದಲಾಗುವುದಿಲ್ಲ. ಮುಂದಿನ ಸಂಖ್ಯೆ ಏರಬಹುದು ಮಾತ್ರ. ಶಾಖೆ ಕೋಡ್ ಮರೆಮಾಡಿದರೆ, ಅದೇ ರೀತಿಗೆ ಬೇರೆ ಶಾಖೆ ಬಳಸುವ ಪೂರ್ವಪ್ರತ್ಯಯ ಬಳಸಬಾರದು.

## ಉದಾಹರಣೆ
ಕಿತ್ತೂರು ಫೋರ್ಟ್ ಶಾಖೆಯ (ಕೋಡ್ ಭಾಗ 003) ಮೀನಾ ಉಳಿತಾಯ ಖಾತೆಗಳು **FSB/003/00001** ರೀತಿ ಇರಬೇಕೆಂದು ಬಯಸುತ್ತಾರೆ. ಅವರು **ಖಾತೆ: ಉಳಿತಾಯ** ಸಂಪಾದಿಸಿ, ಪೂರ್ವಪ್ರತ್ಯಯ FSB, ವಿಭಾಜಕ / ಮತ್ತು ಅಂಕಿಗಳು 5 ಮಾಡುತ್ತಾರೆ. ಮುನ್ನೋಟ FSB/003/00001 ತೋರಿಸುತ್ತದೆ; ಅವರು ಉಳಿಸುತ್ತಾರೆ. ಫೋರ್ಟ್‌ನಲ್ಲಿ ತೆರೆಯುವ ಮುಂದಿನ ಉಳಿತಾಯ ಖಾತೆಗೆ ಆ ಸಂಖ್ಯೆ ಸಿಗುತ್ತದೆ; ಹಳೆಯ ಖಾತೆಗಳ ಸಂಖ್ಯೆ ಹಾಗೆಯೇ ಇರುತ್ತದೆ.`,
      hi: `## यह क्या है
हर ग्राहक, खाते, ऋण और खाता-बही प्रविष्टि को एक संख्या मिलती है। **हर शाखा की अपनी संख्या श्रृंखलाएँ होती हैं**, इसलिए दो शाखाएँ कभी एक ही संख्या नहीं देतीं। संख्या के भाग विभाजक से जुड़ते हैं: **उपसर्ग – शाखा कोड – वर्ष – क्रम संख्या**, जैसे **CUS-003-000001** (ग्राहक) या **JV-003-2026-000001** (खाता-बही प्रविष्टि, वित्तीय वर्ष 2026-27)।

## कौन करता है
- **शाखा प्रबंधक**: अपनी शाखा की श्रृंखलाएँ देखते और बदलते हैं।
- **मुख्य कार्यालय**: कोई भी शाखा, या अपनी श्रृंखलाओं के लिए **मुख्य कार्यालय** चुनता है (शाखा कोड, और मुख्य कार्यालय में की गई प्रविष्टियों की संख्याएँ)।
- **अन्य कर्मचारी**: भूमिका अनुमति दे तो केवल देख सकते हैं।

## कार्ड
मेनू में **संख्या श्रेणियाँ** खोलें (मुख्य कार्यालय: शाखा के पेज पर **संख्या श्रेणियाँ** टैब भी)। हर कार्ड **अंतिम जारी**, **अगली**, कितनी जारी हुईं और कितनी बाकी हैं, दिखाता है। हर वर्ष फिर शुरू होने वाली श्रृंखलाएँ चालू वित्तीय वर्ष दिखाती हैं।

## शाखा जोड़ते समय
**शाखा जोड़ें** के अंतिम चरण में **इस शाखा की संख्या श्रृंखलाएँ अभी बनाएँ** पर निशान रहने दें। सभी श्रृंखलाएँ शाखा के साथ उसी चरण में बन जाती हैं। बाद में कोई न हो तो पेज उसे **जो नहीं हैं, बनाएँ** के साथ दिखाता है, और शाखा की तैयारी सूची में भी दिखती है।

## ढंग बदलना
1. कार्ड की पेंसिल दबाएँ।
2. **उपसर्ग** (अक्षर और अंक), **विभाजक**, **संख्या में अंक**, **अगली संख्या** या **श्रेणी की अंतिम संख्या** बदलें।
3. **शाखा कोड दिखाएँ**, **वित्तीय वर्ष दिखाएँ** और **हर वित्तीय वर्ष पहली संख्या से फिर शुरू करें** पर निशान लगाएँ या हटाएँ।
4. ऊपर **अगली संख्या ऐसी होगी** देखें, फिर **बदलाव सहेजें** दबाएँ।

पहले दी गई संख्याएँ कभी नहीं बदलतीं। अगली संख्या केवल बढ़ सकती है। शाखा कोड छिपाएँ तो उसी प्रकार के लिए किसी दूसरी शाखा का उपसर्ग न लें।

## उदाहरण
कित्तूर फोर्ट शाखा (कोड भाग 003) की मीना चाहती हैं कि बचत खाते **FSB/003/00001** जैसे दिखें। वे **खाता: बचत** बदलती हैं, उपसर्ग FSB, विभाजक / और अंक 5 रखती हैं। पूर्वावलोकन FSB/003/00001 दिखाता है; वे सहेजती हैं। फोर्ट में खुलने वाले अगले बचत खाते को वह संख्या मिलती है; पुराने खातों की संख्या वैसी ही रहती है।`,
    },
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
    body: `- **System Logs** records important actions: sign-ins, approvals, changes to settings. Filter by person, date or kind. A branch sees only its own logs; the bank sees its own and every branch's.
- **Record Locks**: while someone edits a record, others cannot change it at the same time. If a lock is left behind (e.g. a closed browser), an admin can release it here at once.`,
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
