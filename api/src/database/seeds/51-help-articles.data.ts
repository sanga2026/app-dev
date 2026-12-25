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
    slug: 'add-customer', category: 'CUSTOMERS', sortOrder: 10, tags: 'customer kyc new cif documents duplicate id pan phone cards filter blocked',
    title: { en: 'Customers and KYC', kn: 'ಗ್ರಾಹಕರು ಮತ್ತು KYC', hi: 'ग्राहक और KYC' },
    summary: { en: 'The customer list and its cards, adding a customer, the ID, PAN and phone checks, and KYC.', kn: 'ಗ್ರಾಹಕರ ಪಟ್ಟಿ ಮತ್ತು ಕಾರ್ಡ್‌ಗಳು, ಗ್ರಾಹಕರನ್ನು ಸೇರಿಸುವುದು, ಗುರುತು, PAN ಮತ್ತು ಫೋನ್ ಪರಿಶೀಲನೆ, ಮತ್ತು KYC.', hi: 'ग्राहक सूची और उसके कार्ड, ग्राहक जोड़ना, पहचान, पैन और फ़ोन की जाँच, और KYC।' },
    body: `## What it is
**Customers** is the list of everyone who banks with your branch. Each person is one customer in the whole bank, with one CIF number, and every account and loan hangs off that record.

## Who does it
Branch staff whose role allows adding customers. A **KYC officer** (anyone on the branch's KYC approver list) verifies the documents. Head office sees the customers of every branch on its own **Customers** page.

## The list
- The cards at the top count **All customers**, **Active**, **KYC pending**, **Inactive** and **Blocked** (blacklisted or locked). Press a card to show only those customers; press **All customers** to see everyone again.
- The **Status** and **KYC** filters do the same by hand; the search box finds a name, phone number, CIF or ID number. Each row shows the date the customer joined.

## Adding a customer
1. Press **New Customer**. The window **Onboard New Customer** opens.
2. **Personal Details**: name, date of birth, gender and so on. Press **Next**.
3. **Contact & Address**: phone and address. A list with only one choice (Country, State, District, Taluk) fills itself. Press **Next**.
4. **Identity & KYC**: the document type and **Document Number**, and the **PAN Number** if they have one. Press **Next**.
5. **Review** everything and press **Save Customer**. The customer gets a CIF number. KYC shows *Pending* until a KYC officer verifies it (or *Verified* straight away if the branch has no KYC approver).

## Checks while you type
- **Next** on Identity & KYC checks the **Document Number** and **PAN Number** against every customer of the bank, at every branch, including deleted ones. If one is already used, a red message under the box says where, and the window stays on that step:
  - at this branch, it names the customer's CIF, so you can open that customer instead;
  - at another branch, it names only the branch: one person is one customer in the bank;
  - on a deleted customer, ask head office before adding them again.
- **Next** on Contact & Address checks the **Phone Number**. If other customers already use it, an amber note says how many. That is often fine (one family shares a phone). Check it is not the same person, then press **Next** again to go on.
- The same checks run again when you save, so nothing is ever created twice.

## Example
Basavva comes to the Mudalgi branch to open a savings account. The clerk types her Aadhaar number on Identity & KYC and presses Next. The window says the number is already on customer CUS-003-000041 at this branch: Basavva joined last year. The clerk closes the window, searches CUS-003-000041 and opens the new account under her existing record.

**No internet?** The window still saves the customer on this computer; it is created, and checked, when the line returns. See *Working without internet*.`,
    bodyI18n: {
      kn: `## ಇದು ಏನು
**ಗ್ರಾಹಕರು** ನಿಮ್ಮ ಶಾಖೆಯಲ್ಲಿ ವ್ಯವಹರಿಸುವ ಎಲ್ಲರ ಪಟ್ಟಿ. ಒಬ್ಬ ವ್ಯಕ್ತಿ ಇಡೀ ಬ್ಯಾಂಕಿನಲ್ಲಿ ಒಬ್ಬನೇ ಗ್ರಾಹಕ, ಒಂದೇ CIF ಸಂಖ್ಯೆ; ಎಲ್ಲಾ ಖಾತೆ ಮತ್ತು ಸಾಲಗಳು ಆ ದಾಖಲೆಗೆ ಸೇರುತ್ತವೆ.

## ಯಾರು ಮಾಡುತ್ತಾರೆ
ಗ್ರಾಹಕರನ್ನು ಸೇರಿಸಲು ಪಾತ್ರ ಅನುಮತಿಸಿರುವ ಶಾಖೆಯ ಸಿಬ್ಬಂದಿ. **KYC ಅಧಿಕಾರಿ** (ಶಾಖೆಯ KYC ಅನುಮೋದಕರ ಪಟ್ಟಿಯಲ್ಲಿರುವವರು) ದಾಖಲೆಗಳನ್ನು ಪರಿಶೀಲಿಸುತ್ತಾರೆ. ಮುಖ್ಯ ಕಚೇರಿ ತನ್ನ **ಗ್ರಾಹಕರು** ಪುಟದಲ್ಲಿ ಎಲ್ಲಾ ಶಾಖೆಗಳ ಗ್ರಾಹಕರನ್ನು ನೋಡುತ್ತದೆ.

## ಪಟ್ಟಿ
- ಮೇಲಿನ ಕಾರ್ಡ್‌ಗಳು **ಎಲ್ಲಾ ಗ್ರಾಹಕರು**, **ಸಕ್ರಿಯ**, **KYC ಬಾಕಿ**, **ನಿಷ್ಕ್ರಿಯ** ಮತ್ತು **ತಡೆಹಿಡಿದ** (ಕಪ್ಪುಪಟ್ಟಿ ಅಥವಾ ಲಾಕ್) ಗ್ರಾಹಕರನ್ನು ಎಣಿಸುತ್ತವೆ. ಕಾರ್ಡ್ ಒತ್ತಿದರೆ ಆ ಗ್ರಾಹಕರು ಮಾತ್ರ ಕಾಣುತ್ತಾರೆ; ಮತ್ತೆ ಎಲ್ಲರನ್ನೂ ನೋಡಲು **ಎಲ್ಲಾ ಗ್ರಾಹಕರು** ಒತ್ತಿ.
- **ಸ್ಥಿತಿ** ಮತ್ತು **KYC** ಫಿಲ್ಟರ್‌ಗಳು ಇದನ್ನೇ ಕೈಯಾರೆ ಮಾಡುತ್ತವೆ; ಹುಡುಕಾಟ ಪೆಟ್ಟಿಗೆ ಹೆಸರು, ಫೋನ್, CIF ಅಥವಾ ಗುರುತಿನ ಸಂಖ್ಯೆಯಿಂದ ಹುಡುಕುತ್ತದೆ. ಪ್ರತಿ ಸಾಲಿನಲ್ಲಿ ಗ್ರಾಹಕರು ಸೇರಿದ ದಿನಾಂಕ ಇರುತ್ತದೆ.

## ಗ್ರಾಹಕರನ್ನು ಸೇರಿಸುವುದು
1. **ಹೊಸ ಗ್ರಾಹಕ** ಒತ್ತಿ. **ಹೊಸ ಗ್ರಾಹಕರನ್ನು ಸೇರಿಸಿ** ಕಿಟಕಿ ತೆರೆಯುತ್ತದೆ.
2. **ವೈಯಕ್ತಿಕ ವಿವರಗಳು**: ಹೆಸರು, ಹುಟ್ಟಿದ ದಿನಾಂಕ, ಲಿಂಗ ಇತ್ಯಾದಿ. **ಮುಂದೆ** ಒತ್ತಿ.
3. **ಸಂಪರ್ಕ ಮತ್ತು ವಿಳಾಸ**: ಫೋನ್ ಮತ್ತು ವಿಳಾಸ. ಒಂದೇ ಆಯ್ಕೆ ಇರುವ ಪಟ್ಟಿ (ದೇಶ, ರಾಜ್ಯ, ಜಿಲ್ಲೆ, ತಾಲೂಕು) ತಾನಾಗಿ ತುಂಬುತ್ತದೆ. **ಮುಂದೆ** ಒತ್ತಿ.
4. **ಗುರುತು ಮತ್ತು KYC**: ದಾಖಲೆಯ ಪ್ರಕಾರ ಮತ್ತು **ದಾಖಲೆ ಸಂಖ್ಯೆ**, ಇದ್ದರೆ **PAN ಸಂಖ್ಯೆ**. **ಮುಂದೆ** ಒತ್ತಿ.
5. **ಪರಿಶೀಲನೆ**ಯಲ್ಲಿ ಎಲ್ಲವನ್ನೂ ನೋಡಿ **ಗ್ರಾಹಕರನ್ನು ಉಳಿಸಿ** ಒತ್ತಿ. ಗ್ರಾಹಕರಿಗೆ CIF ಸಂಖ್ಯೆ ಸಿಗುತ್ತದೆ. KYC ಅಧಿಕಾರಿ ಪರಿಶೀಲಿಸುವವರೆಗೆ KYC *ಬಾಕಿ* ಎಂದು ಇರುತ್ತದೆ (ಶಾಖೆಗೆ KYC ಅನುಮೋದಕರು ಇಲ್ಲದಿದ್ದರೆ ಕೂಡಲೇ *ಪರಿಶೀಲಿಸಲಾಗಿದೆ*).

## ನಮೂದಿಸುವಾಗಲೇ ಪರಿಶೀಲನೆ
- ಗುರುತು ಮತ್ತು KYC ಹಂತದಲ್ಲಿ **ಮುಂದೆ** ಒತ್ತಿದಾಗ **ದಾಖಲೆ ಸಂಖ್ಯೆ** ಮತ್ತು **PAN ಸಂಖ್ಯೆ**ಯನ್ನು ಬ್ಯಾಂಕಿನ ಎಲ್ಲಾ ಶಾಖೆಗಳ ಎಲ್ಲಾ ಗ್ರಾಹಕರೊಂದಿಗೆ (ಅಳಿಸಿದವರೂ ಸೇರಿ) ಹೋಲಿಸಲಾಗುತ್ತದೆ. ಈಗಾಗಲೇ ಬಳಸಿದ್ದರೆ ಪೆಟ್ಟಿಗೆಯ ಕೆಳಗೆ ಕೆಂಪು ಸಂದೇಶ ಎಲ್ಲಿ ಎಂದು ಹೇಳುತ್ತದೆ ಮತ್ತು ಕಿಟಕಿ ಅದೇ ಹಂತದಲ್ಲಿ ಉಳಿಯುತ್ತದೆ:
  - ಈ ಶಾಖೆಯಲ್ಲಿ ಇದ್ದರೆ ಆ ಗ್ರಾಹಕರ CIF ತೋರಿಸುತ್ತದೆ, ಆ ಗ್ರಾಹಕರನ್ನೇ ತೆರೆಯಿರಿ;
  - ಇನ್ನೊಂದು ಶಾಖೆಯಲ್ಲಿ ಇದ್ದರೆ ಶಾಖೆಯ ಹೆಸರು ಮಾತ್ರ: ಬ್ಯಾಂಕಿನಲ್ಲಿ ಒಬ್ಬ ವ್ಯಕ್ತಿ ಒಬ್ಬನೇ ಗ್ರಾಹಕ;
  - ಅಳಿಸಿದ ಗ್ರಾಹಕರದಾದರೆ ಮತ್ತೆ ಸೇರಿಸುವ ಮೊದಲು ಮುಖ್ಯ ಕಚೇರಿಯನ್ನು ಕೇಳಿ.
- ಸಂಪರ್ಕ ಮತ್ತು ವಿಳಾಸ ಹಂತದಲ್ಲಿ **ಮುಂದೆ** ಒತ್ತಿದಾಗ **ಫೋನ್ ಸಂಖ್ಯೆ** ಪರಿಶೀಲಿಸಲಾಗುತ್ತದೆ. ಇತರ ಗ್ರಾಹಕರು ಅದನ್ನು ಬಳಸುತ್ತಿದ್ದರೆ ಎಷ್ಟು ಜನ ಎಂದು ಹಳದಿ ಸೂಚನೆ ಹೇಳುತ್ತದೆ. ಒಂದೇ ಕುಟುಂಬವಾದರೆ ಸರಿ. ಅದೇ ವ್ಯಕ್ತಿ ಅಲ್ಲವೆಂದು ನೋಡಿ, ಮುಂದುವರಿಯಲು ಮತ್ತೆ **ಮುಂದೆ** ಒತ್ತಿ.
- ಉಳಿಸುವಾಗ ಇದೇ ಪರಿಶೀಲನೆ ಮತ್ತೆ ನಡೆಯುತ್ತದೆ; ಯಾವುದೂ ಎರಡು ಬಾರಿ ರಚನೆಯಾಗುವುದಿಲ್ಲ.

## ಉದಾಹರಣೆ
ಬಸವ್ವ ಉಳಿತಾಯ ಖಾತೆ ತೆರೆಯಲು ಮೂಡಲಗಿ ಶಾಖೆಗೆ ಬರುತ್ತಾರೆ. ಗುಮಾಸ್ತರು ಗುರುತು ಮತ್ತು KYC ಹಂತದಲ್ಲಿ ಅವರ ಆಧಾರ್ ಸಂಖ್ಯೆ ನಮೂದಿಸಿ ಮುಂದೆ ಒತ್ತುತ್ತಾರೆ. ಈ ಸಂಖ್ಯೆ ಈ ಶಾಖೆಯ ಗ್ರಾಹಕ CUS-003-000041 ಅವರಿಗೆ ಈಗಾಗಲೇ ಇದೆ ಎಂದು ಕಿಟಕಿ ಹೇಳುತ್ತದೆ: ಬಸವ್ವ ಕಳೆದ ವರ್ಷವೇ ಸೇರಿದ್ದರು. ಗುಮಾಸ್ತರು ಕಿಟಕಿ ಮುಚ್ಚಿ CUS-003-000041 ಹುಡುಕಿ ಅದೇ ದಾಖಲೆಯಡಿ ಹೊಸ ಖಾತೆ ತೆರೆಯುತ್ತಾರೆ.

**ಇಂಟರ್ನೆಟ್ ಇಲ್ಲವೇ?** ಕಿಟಕಿ ಗ್ರಾಹಕರನ್ನು ಈ ಕಂಪ್ಯೂಟರ್‌ನಲ್ಲಿ ಉಳಿಸುತ್ತದೆ; ಸಂಪರ್ಕ ಮರಳಿದಾಗ ಪರಿಶೀಲಿಸಿ ರಚಿಸಲಾಗುತ್ತದೆ. *ಇಂಟರ್ನೆಟ್ ಇಲ್ಲದೆ ಕೆಲಸ* ನೋಡಿ.`,
      hi: `## यह क्या है
**ग्राहक** आपकी शाखा में लेन-देन करने वाले सभी लोगों की सूची है। एक व्यक्ति पूरे बैंक में एक ही ग्राहक होता है, एक ही CIF नंबर के साथ; सारे खाते और ऋण उसी रिकॉर्ड से जुड़ते हैं।

## कौन करता है
वे शाखा कर्मचारी जिनकी भूमिका ग्राहक जोड़ने की अनुमति देती है। **KYC अधिकारी** (शाखा की KYC अनुमोदक सूची में शामिल व्यक्ति) दस्तावेज़ सत्यापित करता है। मुख्य कार्यालय अपने **ग्राहक** पेज पर सभी शाखाओं के ग्राहक देखता है।

## सूची
- ऊपर के कार्ड **सभी ग्राहक**, **सक्रिय**, **KYC लंबित**, **निष्क्रिय** और **रोके गए** (काली सूची या लॉक) गिनते हैं। कार्ड दबाने पर केवल वही ग्राहक दिखते हैं; फिर से सबको देखने के लिए **सभी ग्राहक** दबाएँ।
- **स्थिति** और **KYC** फ़िल्टर यही काम हाथ से करते हैं; खोज बॉक्स नाम, फ़ोन, CIF या पहचान संख्या से ढूँढता है। हर पंक्ति में ग्राहक के जुड़ने की तारीख दिखती है।

## ग्राहक जोड़ना
1. **नया ग्राहक** दबाएँ। **नया ग्राहक जोड़ें** खिड़की खुलती है।
2. **व्यक्तिगत विवरण**: नाम, जन्म तिथि, लिंग आदि। **अगला** दबाएँ।
3. **संपर्क और पता**: फ़ोन और पता। जिस सूची में एक ही विकल्प हो (देश, राज्य, ज़िला, तालुका) वह अपने आप भर जाती है। **अगला** दबाएँ।
4. **पहचान और KYC**: दस्तावेज़ का प्रकार और **दस्तावेज़ संख्या**, और हो तो **पैन नंबर**। **अगला** दबाएँ।
5. **समीक्षा** में सब देखकर **ग्राहक सहेजें** दबाएँ। ग्राहक को CIF नंबर मिलता है। KYC अधिकारी के सत्यापन तक KYC *लंबित* रहता है (शाखा में KYC अनुमोदक न हो तो तुरंत *सत्यापित*)।

## भरते समय जाँच
- पहचान और KYC पर **अगला** दबाने पर **दस्तावेज़ संख्या** और **पैन नंबर** की तुलना बैंक की हर शाखा के हर ग्राहक से (हटाए गए ग्राहक भी) होती है। पहले से इस्तेमाल हो तो बॉक्स के नीचे लाल संदेश बताता है कहाँ, और खिड़की उसी चरण पर रहती है:
  - इसी शाखा में हो तो उस ग्राहक का CIF दिखता है, उसी ग्राहक को खोलें;
  - दूसरी शाखा में हो तो केवल शाखा का नाम: बैंक में एक व्यक्ति एक ही ग्राहक होता है;
  - हटाए गए ग्राहक का हो तो दोबारा जोड़ने से पहले मुख्य कार्यालय से पूछें।
- संपर्क और पता पर **अगला** दबाने पर **फ़ोन नंबर** जाँचा जाता है। दूसरे ग्राहक उसे इस्तेमाल करते हों तो पीला संदेश बताता है कितने। एक ही परिवार हो तो ठीक है। जाँचें कि वही व्यक्ति तो नहीं, फिर आगे बढ़ने के लिए दोबारा **अगला** दबाएँ।
- सहेजते समय यही जाँच फिर होती है, इसलिए कुछ भी दो बार नहीं बनता।

## उदाहरण
बसव्वा बचत खाता खोलने मूडलगी शाखा आती हैं। क्लर्क पहचान और KYC पर उनका आधार नंबर भरकर अगला दबाता है। खिड़की बताती है कि यह नंबर इसी शाखा के ग्राहक CUS-003-000041 पर पहले से है: बसव्वा पिछले साल ही जुड़ी थीं। क्लर्क खिड़की बंद करके CUS-003-000041 खोजता है और उसी रिकॉर्ड पर नया खाता खोलता है।

**इंटरनेट नहीं है?** खिड़की ग्राहक को इसी कंप्यूटर पर सहेज लेती है; लाइन लौटने पर जाँच कर उसे बनाया जाता है। *इंटरनेट के बिना काम* देखें।`,
    },
  },
  {
    slug: 'open-account', category: 'ACCOUNTS', sortOrder: 10, tags: 'account open savings fd rd pigmy nominee cards dormant frozen maturing closed kyc duplicate',
    title: { en: 'Accounts and opening an account', kn: 'ಖಾತೆಗಳು ಮತ್ತು ಖಾತೆ ತೆರೆಯುವುದು', hi: 'खाते और खाता खोलना' },
    summary: { en: 'The account list and its cards, opening an account, and the checks that run as you pick the customer and product.', kn: 'ಖಾತೆಗಳ ಪಟ್ಟಿ ಮತ್ತು ಕಾರ್ಡ್‌ಗಳು, ಖಾತೆ ತೆರೆಯುವುದು, ಮತ್ತು ಗ್ರಾಹಕ ಹಾಗೂ ಉತ್ಪನ್ನ ಆರಿಸುವಾಗ ನಡೆಯುವ ಪರಿಶೀಲನೆಗಳು.', hi: 'खातों की सूची और उसके कार्ड, खाता खोलना, और ग्राहक व उत्पाद चुनते समय होने वाली जाँच।' },
    body: `## What it is
**Accounts** lists every account at your branch: savings, current, fixed and recurring deposits, pigmy, shares and loans. Each account belongs to one customer and gets its number from the branch's number range.

## Who does it
Branch staff whose role allows opening accounts. Head office sees the accounts of every branch on its **Accounting** page, tab **Accounts**.

## The list
- The cards at the top count **All accounts**, **Active**, **Maturing in 30 days** (deposits that end within a month), **Dormant**, **Frozen or blocked**, **NPA** and **Closed**. Press a card to show only those accounts; press **All accounts** to see everything again.
- The cards follow the **Account type** filter, so picking Fixed Deposit counts only fixed deposits.
- **Status** filters by hand; the search box finds an account number or customer name.

## Opening an account
1. Press **Open Account** (or open the customer and press it there).
2. Search for the customer and pick them.
3. Pick the **Account Product**. Its rate, minimum balance and interest rules come with it.
4. Add a **nominee** if the product needs one, and enter the **Opening Deposit Amount**.
5. Press **Open Account**. The account number is given straight away and the deposit appears in the account's transactions and in the Day Book.

## Checks while you pick
- As soon as you pick the customer, a red message says if no account can be opened for them: KYC not verified, blacklisted, record locked, or customer inactive. Fix that on the customer's page first.
- When you pick the product, a red message says if the customer already has an active account under it (it names that account), or if the product is only for senior citizens or NRI customers. An amber note shows the product's minimum opening deposit.
- While a red message shows, **Open Account** stays off. The same checks run again when you save.

## Example
Basavva already has savings account SB001011 at the Mudalgi branch. She asks for a second "Standard Savings" account. When the clerk picks the product, the window says she already has SB001011 under it, so the clerk opens a recurring deposit for her instead.`,
    bodyI18n: {
      kn: `## ಇದು ಏನು
**ಖಾತೆಗಳು** ನಿಮ್ಮ ಶಾಖೆಯ ಎಲ್ಲಾ ಖಾತೆಗಳ ಪಟ್ಟಿ: ಉಳಿತಾಯ, ಚಾಲ್ತಿ, ನಿಶ್ಚಿತ ಮತ್ತು ಆವರ್ತ ಠೇವಣಿ, ಪಿಗ್ಮಿ, ಷೇರು ಮತ್ತು ಸಾಲ. ಪ್ರತಿ ಖಾತೆ ಒಬ್ಬ ಗ್ರಾಹಕರದು, ಅದರ ಸಂಖ್ಯೆ ಶಾಖೆಯ ಸಂಖ್ಯಾ ಶ್ರೇಣಿಯಿಂದ ಬರುತ್ತದೆ.

## ಯಾರು ಮಾಡುತ್ತಾರೆ
ಖಾತೆ ತೆರೆಯಲು ಪಾತ್ರ ಅನುಮತಿಸಿರುವ ಶಾಖೆಯ ಸಿಬ್ಬಂದಿ. ಮುಖ್ಯ ಕಚೇರಿ ಎಲ್ಲಾ ಶಾಖೆಗಳ ಖಾತೆಗಳನ್ನು **ಲೆಕ್ಕಪತ್ರ** ಪುಟದ **ಖಾತೆಗಳು** ಟ್ಯಾಬ್‌ನಲ್ಲಿ ನೋಡುತ್ತದೆ.

## ಪಟ್ಟಿ
- ಮೇಲಿನ ಕಾರ್ಡ್‌ಗಳು **ಎಲ್ಲಾ ಖಾತೆಗಳು**, **ಸಕ್ರಿಯ**, **30 ದಿನಗಳಲ್ಲಿ ಮುಕ್ತಾಯ** (ಒಂದು ತಿಂಗಳೊಳಗೆ ಮುಗಿಯುವ ಠೇವಣಿಗಳು), **ನಿಷ್ಕ್ರಿಯ (ಡಾರ್ಮೆಂಟ್)**, **ಸ್ಥಗಿತ ಅಥವಾ ನಿರ್ಬಂಧಿತ**, **NPA** ಮತ್ತು **ಮುಚ್ಚಲಾಗಿದೆ** ಎಣಿಸುತ್ತವೆ. ಕಾರ್ಡ್ ಒತ್ತಿದರೆ ಆ ಖಾತೆಗಳು ಮಾತ್ರ; **ಎಲ್ಲಾ ಖಾತೆಗಳು** ಒತ್ತಿದರೆ ಎಲ್ಲವೂ ಮತ್ತೆ ಕಾಣುತ್ತವೆ.
- ಕಾರ್ಡ್‌ಗಳು **ಖಾತೆ ಪ್ರಕಾರ** ಫಿಲ್ಟರ್ ಅನುಸರಿಸುತ್ತವೆ; ನಿಶ್ಚಿತ ಠೇವಣಿ ಆರಿಸಿದರೆ ಅವುಗಳನ್ನು ಮಾತ್ರ ಎಣಿಸುತ್ತವೆ.
- **ಸ್ಥಿತಿ** ಫಿಲ್ಟರ್ ಕೈಯಿಂದ ಆರಿಸಲು; ಹುಡುಕಾಟ ಪೆಟ್ಟಿಗೆ ಖಾತೆ ಸಂಖ್ಯೆ ಅಥವಾ ಗ್ರಾಹಕರ ಹೆಸರನ್ನು ಹುಡುಕುತ್ತದೆ.

## ಖಾತೆ ತೆರೆಯುವುದು
1. **ಖಾತೆ ತೆರೆಯಿರಿ** ಒತ್ತಿ (ಅಥವಾ ಗ್ರಾಹಕರ ಪುಟದಲ್ಲಿ ಒತ್ತಿ).
2. ಗ್ರಾಹಕರನ್ನು ಹುಡುಕಿ ಆರಿಸಿ.
3. **ಖಾತೆ ಉತ್ಪನ್ನ** ಆರಿಸಿ. ಅದರ ಬಡ್ಡಿ ದರ, ಕನಿಷ್ಠ ಬಾಕಿ ಮತ್ತು ಬಡ್ಡಿ ನಿಯಮಗಳು ಜೊತೆಗೇ ಬರುತ್ತವೆ.
4. ಉತ್ಪನ್ನಕ್ಕೆ ಬೇಕಿದ್ದರೆ **ನಾಮಿನಿ** ಸೇರಿಸಿ, **ಆರಂಭಿಕ ಠೇವಣಿ ಮೊತ್ತ** ನಮೂದಿಸಿ.
5. **ಖಾತೆ ತೆರೆಯಿರಿ** ಒತ್ತಿ. ಖಾತೆ ಸಂಖ್ಯೆ ಕೂಡಲೇ ಸಿಗುತ್ತದೆ; ಠೇವಣಿ ಖಾತೆಯ ವಹಿವಾಟುಗಳಲ್ಲಿ ಮತ್ತು ದಿನಚರಿ ಪುಸ್ತಕದಲ್ಲಿ ಕಾಣುತ್ತದೆ.

## ಆರಿಸುವಾಗ ಪರಿಶೀಲನೆಗಳು
- ಗ್ರಾಹಕರನ್ನು ಆರಿಸಿದ ಕೂಡಲೇ, ಅವರಿಗೆ ಖಾತೆ ತೆರೆಯಲು ಆಗದಿದ್ದರೆ ಕೆಂಪು ಸಂದೇಶ ಕಾರಣ ಹೇಳುತ್ತದೆ: KYC ಪರಿಶೀಲನೆ ಆಗಿಲ್ಲ, ಕಪ್ಪುಪಟ್ಟಿ, ದಾಖಲೆ ಲಾಕ್, ಅಥವಾ ಗ್ರಾಹಕರು ನಿಷ್ಕ್ರಿಯ. ಮೊದಲು ಗ್ರಾಹಕರ ಪುಟದಲ್ಲಿ ಅದನ್ನು ಸರಿಪಡಿಸಿ.
- ಉತ್ಪನ್ನ ಆರಿಸಿದಾಗ, ಗ್ರಾಹಕರಿಗೆ ಅದೇ ಉತ್ಪನ್ನದ ಸಕ್ರಿಯ ಖಾತೆ ಈಗಾಗಲೇ ಇದ್ದರೆ (ಆ ಖಾತೆಯ ಸಂಖ್ಯೆಯೊಂದಿಗೆ), ಅಥವಾ ಉತ್ಪನ್ನ ಹಿರಿಯ ನಾಗರಿಕರು ಅಥವಾ NRI ಗ್ರಾಹಕರಿಗೆ ಮಾತ್ರವಾದರೆ ಕೆಂಪು ಸಂದೇಶ ಬರುತ್ತದೆ. ಹಳದಿ ಸೂಚನೆ ಉತ್ಪನ್ನದ ಕನಿಷ್ಠ ಆರಂಭಿಕ ಠೇವಣಿಯನ್ನು ತೋರಿಸುತ್ತದೆ.
- ಕೆಂಪು ಸಂದೇಶ ಇರುವಾಗ **ಖಾತೆ ತೆರೆಯಿರಿ** ಬಟನ್ ನಿಷ್ಕ್ರಿಯವಾಗಿರುತ್ತದೆ. ಉಳಿಸುವಾಗ ಇದೇ ಪರಿಶೀಲನೆಗಳು ಮತ್ತೆ ನಡೆಯುತ್ತವೆ.

## ಉದಾಹರಣೆ
ಬಸವ್ವ ಅವರಿಗೆ ಮೂಡಲಗಿ ಶಾಖೆಯಲ್ಲಿ ಈಗಾಗಲೇ SB001011 ಉಳಿತಾಯ ಖಾತೆ ಇದೆ. ಅವರು ಇನ್ನೊಂದು "Standard Savings" ಖಾತೆ ಕೇಳುತ್ತಾರೆ. ಗುಮಾಸ್ತರು ಉತ್ಪನ್ನ ಆರಿಸಿದಾಗ, ಅವರಿಗೆ ಅದರಡಿ SB001011 ಈಗಾಗಲೇ ಇದೆ ಎಂದು ವಿಂಡೋ ಹೇಳುತ್ತದೆ; ಆದ್ದರಿಂದ ಗುಮಾಸ್ತರು ಬದಲಿಗೆ ಆವರ್ತ ಠೇವಣಿ ತೆರೆಯುತ್ತಾರೆ.`,
      hi: `## यह क्या है
**खाते** आपकी शाखा के सभी खातों की सूची है: बचत, चालू, सावधि और आवर्ती जमा, पिग्मी, शेयर और ऋण। हर खाता एक ग्राहक का होता है, और उसका नंबर शाखा की नंबर श्रृंखला से आता है।

## कौन करता है
शाखा के वे कर्मचारी जिनकी भूमिका खाता खोलने की अनुमति देती है। मुख्य कार्यालय सभी शाखाओं के खाते **लेखा** पेज के **खाते** टैब में देखता है।

## सूची
- ऊपर के कार्ड **सभी खाते**, **सक्रिय**, **30 दिनों में परिपक्व** (एक महीने में समाप्त होने वाली जमा), **निष्क्रिय (डॉर्मेंट)**, **फ़्रीज़ या ब्लॉक**, **NPA** और **बंद** गिनते हैं। कार्ड दबाएँ तो केवल वे खाते दिखते हैं; **सभी खाते** दबाएँ तो सब फिर दिखते हैं।
- कार्ड **खाते का प्रकार** फ़िल्टर के अनुसार गिनते हैं; सावधि जमा चुनें तो केवल वही गिने जाते हैं।
- **स्थिति** से हाथ से छाँटें; खोज बॉक्स खाता नंबर या ग्राहक का नाम ढूँढता है।

## खाता खोलना
1. **खाता खोलें** दबाएँ (या ग्राहक के पेज पर दबाएँ)।
2. ग्राहक खोजकर चुनें।
3. **खाता उत्पाद** चुनें। उसकी ब्याज दर, न्यूनतम शेष और ब्याज के नियम साथ आते हैं।
4. उत्पाद को चाहिए तो **नामिती** जोड़ें, और **शुरुआती जमा राशि** भरें।
5. **खाता खोलें** दबाएँ। खाता नंबर तुरंत मिलता है, और जमा खाते के लेनदेन और रोज़नामचे में दिखती है।

## चुनते समय जाँच
- ग्राहक चुनते ही, अगर उनका खाता नहीं खुल सकता तो लाल संदेश कारण बताता है: KYC सत्यापित नहीं, काली सूची, रिकॉर्ड लॉक, या ग्राहक निष्क्रिय। पहले ग्राहक के पेज पर उसे ठीक करें।
- उत्पाद चुनने पर, अगर ग्राहक के पास उसी उत्पाद का सक्रिय खाता पहले से है (उस खाते का नंबर बताया जाता है), या उत्पाद केवल वरिष्ठ नागरिकों या NRI ग्राहकों के लिए है, तो लाल संदेश आता है। पीला नोट उत्पाद की न्यूनतम शुरुआती जमा दिखाता है।
- लाल संदेश रहते **खाता खोलें** बटन बंद रहता है। सहेजते समय यही जाँच फिर होती है।

## उदाहरण
बसव्वा का मूडलगी शाखा में पहले से SB001011 बचत खाता है। वे दूसरा "Standard Savings" खाता माँगती हैं। क्लर्क उत्पाद चुनता है तो विंडो बताती है कि उनके पास इसके तहत SB001011 पहले से है, इसलिए क्लर्क उनकी जगह आवर्ती जमा खोलता है।`,
    },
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

Open a role to see its permissions in sections (Customers, Accounts & Cash, Loans, Ledger, Bank & Branches…). Use the search box, a section chip, or **Switched on only** to read a role quickly. A switch with a lock is one you cannot give.

## Who makes roles
**Roles belong to the whole bank.** Head office (the bank admin) makes and changes them once, and every branch uses the same roles. Branches can view roles and give them to their staff in **Manage Users**, but cannot create, copy, change or delete a role; to get a new one, ask head office.

Standard roles cannot be changed. Head office presses **Copy** on a role, gives it a name and adjusts the copy. It can switch on any permission a bank role can have, including counter work such as deposits and withdrawals, even if the bank admin does not do that work. Platform-only switches are never shown. Head office can also switch custom roles on or off and delete one that no one uses. A role in use cannot be deleted; give its users another role first.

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
Meena, the manager at Fort, wants a cashier who cannot open loans. She asks head office. The bank admin opens **Roles**, presses **Copy** on *Branch Staff*, names it *Cashier*, switches off *Loans → Create* and saves. *Cashier* now appears at every branch. Meena gives it to Ravi in **Manage Users**, and the Mudalgi branch manager can give it to their cashier too.`,
    bodyI18n: {
      kn: `## ಪಾತ್ರ ಎಂದರೇನು
**ಪಾತ್ರ** ಎಂದರೆ ಅನುಮತಿಗಳ ಪಟ್ಟಿ (ಪ್ರತಿ ವಿಭಾಗಕ್ಕೆ ನೋಡು, ರಚಿಸು, ಸಂಪಾದಿಸು, ಅಳಿಸು, ಅನುಮೋದಿಸು…) ಮತ್ತು ಅದು ತೋರಿಸುವ ಮೆನು ಐಟಂಗಳು. **ಒಬ್ಬರು ಏನು ನೋಡಬಹುದು ಮತ್ತು ಮಾಡಬಹುದು ಎಂಬುದು ಅವರ ಪಾತ್ರದಲ್ಲಿ ಆನ್ ಇರುವ ಅನುಮತಿಗಳಿಂದ ಮಾತ್ರ ನಿರ್ಧಾರವಾಗುತ್ತದೆ** — ಪಾತ್ರದ ಹೆಸರಿನಿಂದ ಅಲ್ಲ. ಮುಖಪುಟಕ್ಕೂ ಇದೇ ನಿಯಮ: ಹಣದ ಅಂಕಿಗಳು ಮತ್ತು ಚಾರ್ಟ್‌ಗಳಿಗೆ *ಡ್ಯಾಶ್‌ಬೋರ್ಡ್ → ಹಣಕಾಸು*, ಫಾಲೋ-ಅಪ್ ಪಟ್ಟಿಗೆ *ಡ್ಯಾಶ್‌ಬೋರ್ಡ್ → ಫಾಲೋ-ಅಪ್*, ಬಿಲ್ಲಿಂಗ್ ಪುಟಕ್ಕೆ *ಬಿಲ್ಲಿಂಗ್* ಅನುಮತಿಗಳು (ಬಿಲ್ ನೋಡು, ಬಿಲ್ ಪಾವತಿಸು, ಯೋಜನೆ ಬದಲಿಸು) ಬೇಕು.

## ಪಾತ್ರಗಳು ಪುಟ
**ಪಾತ್ರಗಳು** ಪುಟದಲ್ಲಿ ಪ್ರತಿ ಪಾತ್ರಕ್ಕೆ ಒಂದು ಕಾರ್ಡ್ ಇದೆ: **ಪ್ರಮಾಣಿತ** (ಪ್ಲಾಟ್‌ಫಾರ್ಮ್‌ನಿಂದ) ಅಥವಾ **ಸ್ವಂತ** (ನಿಮ್ಮ ಬ್ಯಾಂಕ್ ಮಾಡಿದ್ದು), ಬಳಕೆದಾರರ ಸಂಖ್ಯೆ, *ಆನ್ ಇರುವ ಅನುಮತಿಗಳು* ಮತ್ತು ಮಟ್ಟ (*ಮ್ಯಾನೇಜರ್ ಮಟ್ಟ*, *ಶಾಖೆಗೆ ಸೇರಿರಬೇಕು*). ಎಲ್ಲಾ / ಪ್ರಮಾಣಿತ / ಸ್ವಂತ ಎಂದು ಫಿಲ್ಟರ್ ಮಾಡಿ.

ಪಾತ್ರವನ್ನು ತೆರೆದರೆ ಅನುಮತಿಗಳು ವಿಭಾಗಗಳಲ್ಲಿ ಕಾಣುತ್ತವೆ (ಗ್ರಾಹಕರು, ಖಾತೆಗಳು ಮತ್ತು ನಗದು, ಸಾಲಗಳು, ಲೆಡ್ಜರ್, ಬ್ಯಾಂಕ್ ಮತ್ತು ಶಾಖೆಗಳು…). ಹುಡುಕಾಟ ಪೆಟ್ಟಿಗೆ, ವಿಭಾಗದ ಚಿಪ್ ಅಥವಾ **ಆನ್ ಆಗಿರುವುದು ಮಾತ್ರ** ಬಳಸಿ ಬೇಗ ಓದಿ. ಬೀಗದ ಗುರುತಿರುವ ಸ್ವಿಚ್ ನಿಮಗೇ ಇಲ್ಲದ ಕಾರಣ ನೀವು ಅದನ್ನು ಕೊಡಲಾಗುವುದಿಲ್ಲ.

## ಪಾತ್ರಗಳನ್ನು ಯಾರು ಮಾಡುತ್ತಾರೆ
**ಪಾತ್ರಗಳು ಇಡೀ ಬ್ಯಾಂಕಿಗೆ ಸೇರಿದವು.** ಮುಖ್ಯ ಕಚೇರಿ (ಬ್ಯಾಂಕ್ ಅಡ್ಮಿನ್) ಅವುಗಳನ್ನು ಒಮ್ಮೆ ಮಾಡಿ ಬದಲಿಸುತ್ತದೆ; ಎಲ್ಲಾ ಶಾಖೆಗಳೂ ಅದೇ ಪಾತ್ರಗಳನ್ನು ಬಳಸುತ್ತವೆ. ಶಾಖೆಗಳು ಪಾತ್ರಗಳನ್ನು ನೋಡಬಹುದು ಮತ್ತು **ಬಳಕೆದಾರರನ್ನು ನಿರ್ವಹಿಸಿ** ಯಲ್ಲಿ ತಮ್ಮ ಸಿಬ್ಬಂದಿಗೆ ನೀಡಬಹುದು, ಆದರೆ ಪಾತ್ರವನ್ನು ರಚಿಸಲು, ನಕಲಿಸಲು, ಬದಲಿಸಲು ಅಥವಾ ಅಳಿಸಲು ಆಗದು; ಹೊಸ ಪಾತ್ರಕ್ಕಾಗಿ ಮುಖ್ಯ ಕಚೇರಿಯನ್ನು ಕೇಳಿ.

ಪ್ರಮಾಣಿತ ಪಾತ್ರಗಳನ್ನು ಬದಲಾಯಿಸಲಾಗುವುದಿಲ್ಲ. ಮುಖ್ಯ ಕಚೇರಿ ಪಾತ್ರದ ಮೇಲೆ **ನಕಲಿಸಿ** ಒತ್ತಿ, ಹೆಸರು ಕೊಟ್ಟು ನಕಲನ್ನು ಹೊಂದಿಸುತ್ತದೆ. ಬ್ಯಾಂಕ್ ಪಾತ್ರಕ್ಕೆ ಇರಬಹುದಾದ ಯಾವುದೇ ಅನುಮತಿಯನ್ನು ಆನ್ ಮಾಡಬಹುದು, ಠೇವಣಿ ಮತ್ತು ಹಿಂಪಡೆಯುವಿಕೆಯಂತಹ ಕೌಂಟರ್ ಕೆಲಸವನ್ನೂ ಸೇರಿಸಿ, ಬ್ಯಾಂಕ್ ಅಡ್ಮಿನ್ ಆ ಕೆಲಸ ಮಾಡದಿದ್ದರೂ. ಪ್ಲಾಟ್‌ಫಾರ್ಮ್‌ಗೆ ಮಾತ್ರ ಇರುವ ಸ್ವಿಚ್‌ಗಳು ಕಾಣುವುದಿಲ್ಲ. ಸ್ವಂತ ಪಾತ್ರಗಳನ್ನು ಆನ್/ಆಫ್ ಮಾಡಬಹುದು ಮತ್ತು ಯಾರೂ ಬಳಸದ ಪಾತ್ರವನ್ನು ಅಳಿಸಬಹುದು. ಬಳಕೆಯಲ್ಲಿರುವ ಪಾತ್ರವನ್ನು ಅಳಿಸಲಾಗದು — ಮೊದಲು ಅದರ ಬಳಕೆದಾರರಿಗೆ ಬೇರೆ ಪಾತ್ರ ಕೊಡಿ.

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
ಫೋರ್ಟ್ ಶಾಖೆಯ ವ್ಯವಸ್ಥಾಪಕಿ ಮೀನಾ ಸಾಲ ತೆರೆಯಲಾಗದ ಕ್ಯಾಷಿಯರ್ ಪಾತ್ರ ಬಯಸುತ್ತಾರೆ ಮತ್ತು ಮುಖ್ಯ ಕಚೇರಿಯನ್ನು ಕೇಳುತ್ತಾರೆ. ಬ್ಯಾಂಕ್ ಅಡ್ಮಿನ್ **ಪಾತ್ರಗಳು** ತೆರೆದು *ಶಾಖಾ ಸಿಬ್ಬಂದಿ* ಮೇಲೆ **ನಕಲಿಸಿ** ಒತ್ತಿ, *ಕ್ಯಾಷಿಯರ್* ಎಂದು ಹೆಸರಿಸಿ, *ಸಾಲಗಳು → ರಚಿಸು* ಆಫ್ ಮಾಡಿ ಉಳಿಸುತ್ತಾರೆ. ಈಗ *ಕ್ಯಾಷಿಯರ್* ಎಲ್ಲಾ ಶಾಖೆಗಳಲ್ಲಿ ಕಾಣುತ್ತದೆ. ಮೀನಾ **ಬಳಕೆದಾರರನ್ನು ನಿರ್ವಹಿಸಿ** ಯಲ್ಲಿ ರವಿಗೆ ಅದನ್ನು ಕೊಡುತ್ತಾರೆ; ಮೂಡಲಗಿ ಶಾಖೆಯ ವ್ಯವಸ್ಥಾಪಕರೂ ತಮ್ಮ ಕ್ಯಾಷಿಯರ್‌ಗೆ ಕೊಡಬಹುದು.`,
      hi: `## भूमिका क्या है
**भूमिका** अनुमतियों की सूची है (हर क्षेत्र के लिए देखना, बनाना, संपादित करना, हटाना, स्वीकृत करना…) और वे मेनू आइटम जो वह दिखाती है। **कोई व्यक्ति क्या देख और कर सकता है, यह केवल उसकी भूमिका में चालू अनुमतियों से तय होता है** — भूमिका के नाम से नहीं। होम पेज पर भी यही नियम है: पैसों के आँकड़ों और चार्ट के लिए *डैशबोर्ड → वित्त*, फ़ॉलो-अप सूची के लिए *डैशबोर्ड → फ़ॉलो-अप*, और बिलिंग पेज के लिए *बिलिंग* अनुमतियाँ (बिल देखें, बिल चुकाएँ, प्लान बदलें) चाहिए।

## भूमिकाएँ पेज
**भूमिकाएँ** पेज पर हर भूमिका का एक कार्ड है: **मानक** (प्लेटफ़ॉर्म से) या **कस्टम** (आपके बैंक ने बनाई), उपयोगकर्ताओं की संख्या, *चालू अनुमतियाँ* और स्तर (*प्रबंधक स्तर*, *शाखा से जुड़ा होना ज़रूरी*)। सभी / मानक / कस्टम से फ़िल्टर करें।

भूमिका खोलने पर अनुमतियाँ खंडों में दिखती हैं (ग्राहक, खाते और नकद, ऋण, लेजर, बैंक और शाखाएँ…)। जल्दी पढ़ने के लिए खोज बॉक्स, खंड चिप या **केवल चालू** का उपयोग करें। ताले वाला स्विच आप नहीं दे सकते, क्योंकि वह आपके पास खुद नहीं है।

## भूमिकाएँ कौन बनाता है
**भूमिकाएँ पूरे बैंक की होती हैं।** मुख्य कार्यालय (बैंक एडमिन) इन्हें एक बार बनाता और बदलता है, और हर शाखा वही भूमिकाएँ उपयोग करती है। शाखाएँ भूमिकाएँ देख सकती हैं और **उपयोगकर्ता प्रबंधन** में अपने स्टाफ़ को दे सकती हैं, पर भूमिका बना, कॉपी कर, बदल या हटा नहीं सकतीं; नई भूमिका के लिए मुख्य कार्यालय से कहें।

मानक भूमिकाएँ बदली नहीं जा सकतीं। मुख्य कार्यालय किसी भूमिका पर **कॉपी करें** दबाकर नाम देता है और कॉपी में बदलाव करता है। वह बैंक भूमिका में हो सकने वाली कोई भी अनुमति चालू कर सकता है, जमा और निकासी जैसे काउंटर के काम भी, भले ही बैंक एडमिन खुद वह काम न करता हो। केवल प्लेटफ़ॉर्म वाले स्विच कभी नहीं दिखते। वह कस्टम भूमिकाएँ चालू/बंद कर सकता है और ऐसी भूमिका हटा सकता है जिसे कोई उपयोग नहीं करता। उपयोग में चल रही भूमिका हटाई नहीं जा सकती — पहले उसके उपयोगकर्ताओं को दूसरी भूमिका दें।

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
फ़ोर्ट शाखा की प्रबंधक मीना ऐसा कैशियर चाहती हैं जो ऋण न खोल सके, और मुख्य कार्यालय से कहती हैं। बैंक एडमिन **भूमिकाएँ** खोलकर *शाखा स्टाफ़* पर **कॉपी करें** दबाते हैं, नाम *कैशियर* रखते हैं, *ऋण → बनाएँ* बंद करके सहेजते हैं। अब *कैशियर* हर शाखा में दिखती है। मीना **उपयोगकर्ता प्रबंधन** में रवि को यह भूमिका देती हैं, और मूडलगी शाखा के प्रबंधक भी अपने कैशियर को दे सकते हैं।`,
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

## Unpaid deposit
A branch that is already running but has not paid its onboarding deposit is treated like an unpaid bill:
- **Your bill** shows **Deposit due** (not *Paid up*), how much is still owed, the pay-by date and the day the branch stops.
- The pay-by date is the branch's next bill date. Reminders come 7 days and 1 day before it, on the day, and every day after.
- If it is still unpaid after the pay-by date (and any grace days the platform allows), the branch stops until it is paid. Paying it starts the branch again straight away, as long as no bill is overdue.
- Pay it with **Pay bill**, or pay the platform team; they record it.

**Example:** Kittur Hill went live without paying its ₹5,000 deposit. Its next bill date is 5 Jan 2027, so the card says *Deposit due* and *pay ₹5,000 by 5 Jan 2027*. If nothing is paid, the branch stops on 6 Jan 2027; once the ₹5,000 is paid it opens again.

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
    slug: 'transactions-list', category: 'ACCOUNTS', sortOrder: 50, tags: 'transactions list filter channel reverse search deposits withdrawals net totals period',
    title: { en: 'Transactions: totals and filters', kn: 'ವಹಿವಾಟುಗಳು: ಮೊತ್ತಗಳು ಮತ್ತು ಫಿಲ್ಟರ್‌ಗಳು', hi: 'लेनदेन: कुल और फ़िल्टर' },
    summary: { en: 'Every deposit and withdrawal at your branch, the totals for any period, filters and a PDF.', kn: 'ನಿಮ್ಮ ಶಾಖೆಯ ಎಲ್ಲಾ ಠೇವಣಿ ಮತ್ತು ಹಿಂಪಡೆಯುವಿಕೆ, ಯಾವುದೇ ಅವಧಿಯ ಮೊತ್ತಗಳು, ಫಿಲ್ಟರ್‌ಗಳು ಮತ್ತು PDF.', hi: 'आपकी शाखा की हर जमा और निकासी, किसी भी अवधि का कुल, फ़िल्टर और PDF।' },
    body: `## What it is
**Transactions** lists every entry posted at your branch, newest first; more load as you scroll. Click a row to see that transaction and open its account or customer.

## Who sees it
Branch staff whose role allows viewing accounts. Head office sees every branch on the **Accounting** page, tab **Transactions**.

## The cards
- **All entries**, **Deposits**, **Withdrawals**, **Net** (deposits minus withdrawals) and **Reversed** are worked out for the filters you have set: the **Period**, **Channel**, **Account type** and the search.
- A mistake that was reversed is left out of Deposits and Withdrawals, so it is not counted twice; both entries show under **Reversed**.
- Press **Deposits**, **Withdrawals** or **Reversed** to list only those entries; press **All entries** to see everything again.

## Filters
- **Type** (deposits or withdrawals), **Channel** (branch counter, UPI, NEFT, system postings and so on), **Account type** and **Period**.
- **Preview** turns the filtered list into a PDF to print or save.

## Example
At the end of December the Mudalgi branch manager sets the Period to 1–31 December and Channel to Branch. The cards show ₹2,45,000 deposited and ₹38,500 withdrawn at the counter, net ₹2,06,500, with 3 reversed entries to check.`,
    bodyI18n: {
      kn: `## ಇದು ಏನು
**ವಹಿವಾಟುಗಳು** ನಿಮ್ಮ ಶಾಖೆಯಲ್ಲಿ ದಾಖಲಾದ ಎಲ್ಲಾ ನಮೂದುಗಳನ್ನು, ಹೊಸದು ಮೊದಲು, ತೋರಿಸುತ್ತದೆ; ಕೆಳಗೆ ಸರಿಸಿದಂತೆ ಇನ್ನಷ್ಟು ಬರುತ್ತವೆ. ಸಾಲು ಒತ್ತಿದರೆ ಆ ವಹಿವಾಟು ಕಾಣುತ್ತದೆ; ಅಲ್ಲಿಂದ ಖಾತೆ ಅಥವಾ ಗ್ರಾಹಕರನ್ನು ತೆರೆಯಬಹುದು.

## ಯಾರು ನೋಡುತ್ತಾರೆ
ಖಾತೆಗಳನ್ನು ನೋಡಲು ಪಾತ್ರ ಅನುಮತಿಸಿರುವ ಶಾಖೆಯ ಸಿಬ್ಬಂದಿ. ಮುಖ್ಯ ಕಚೇರಿ ಎಲ್ಲಾ ಶಾಖೆಗಳನ್ನು **ಲೆಕ್ಕಪತ್ರ** ಪುಟದ **ವಹಿವಾಟುಗಳು** ಟ್ಯಾಬ್‌ನಲ್ಲಿ ನೋಡುತ್ತದೆ.

## ಕಾರ್ಡ್‌ಗಳು
- **ಎಲ್ಲಾ ನಮೂದುಗಳು**, **ಠೇವಣಿಗಳು**, **ಹಿಂಪಡೆಯುವಿಕೆಗಳು**, **ನಿವ್ವಳ** (ಠೇವಣಿಗಳು ಕಳೆ ಹಿಂಪಡೆಯುವಿಕೆಗಳು) ಮತ್ತು **ಹಿಂತಿರುಗಿಸಲಾದವು** ನೀವು ಆರಿಸಿದ ಫಿಲ್ಟರ್‌ಗಳಿಗೆ ಲೆಕ್ಕವಾಗುತ್ತವೆ: **ಅವಧಿ**, **ಮಾರ್ಗ**, **ಖಾತೆ ಪ್ರಕಾರ** ಮತ್ತು ಹುಡುಕಾಟ.
- ಹಿಂತಿರುಗಿಸಲಾದ ತಪ್ಪನ್ನು ಠೇವಣಿ ಮತ್ತು ಹಿಂಪಡೆಯುವಿಕೆಗಳಲ್ಲಿ ಎಣಿಸುವುದಿಲ್ಲ, ಆದ್ದರಿಂದ ಎರಡು ಬಾರಿ ಲೆಕ್ಕವಾಗದು; ಎರಡೂ ನಮೂದುಗಳು **ಹಿಂತಿರುಗಿಸಲಾದವು** ಅಡಿ ಕಾಣುತ್ತವೆ.
- **ಠೇವಣಿಗಳು**, **ಹಿಂಪಡೆಯುವಿಕೆಗಳು** ಅಥವಾ **ಹಿಂತಿರುಗಿಸಲಾದವು** ಒತ್ತಿದರೆ ಅವು ಮಾತ್ರ; **ಎಲ್ಲಾ ನಮೂದುಗಳು** ಒತ್ತಿದರೆ ಎಲ್ಲವೂ ಮತ್ತೆ ಕಾಣುತ್ತವೆ.

## ಫಿಲ್ಟರ್‌ಗಳು
- **ಪ್ರಕಾರ** (ಠೇವಣಿ ಅಥವಾ ಹಿಂಪಡೆಯುವಿಕೆ), **ಮಾರ್ಗ** (ಶಾಖೆ ಕೌಂಟರ್, UPI, NEFT, ವ್ಯವಸ್ಥೆಯ ನಮೂದುಗಳು ಇತ್ಯಾದಿ), **ಖಾತೆ ಪ್ರಕಾರ** ಮತ್ತು **ಅವಧಿ**.
- **ಮುನ್ನೋಟ** ಫಿಲ್ಟರ್ ಮಾಡಿದ ಪಟ್ಟಿಯನ್ನು ಮುದ್ರಿಸಲು ಅಥವಾ ಉಳಿಸಲು PDF ಮಾಡುತ್ತದೆ.

## ಉದಾಹರಣೆ
ಡಿಸೆಂಬರ್ ಕೊನೆಯಲ್ಲಿ ಮೂಡಲಗಿ ಶಾಖಾ ವ್ಯವಸ್ಥಾಪಕರು ಅವಧಿಯನ್ನು ಡಿಸೆಂಬರ್ 1–31 ಮತ್ತು ಮಾರ್ಗವನ್ನು ಶಾಖೆ ಎಂದು ಆರಿಸುತ್ತಾರೆ. ಕೌಂಟರ್‌ನಲ್ಲಿ ₹2,45,000 ಠೇವಣಿ, ₹38,500 ಹಿಂಪಡೆಯುವಿಕೆ, ನಿವ್ವಳ ₹2,06,500, ಮತ್ತು ಪರಿಶೀಲಿಸಲು 3 ಹಿಂತಿರುಗಿಸಲಾದ ನಮೂದುಗಳು ಕಾರ್ಡ್‌ಗಳಲ್ಲಿ ಕಾಣುತ್ತವೆ.`,
      hi: `## यह क्या है
**लेनदेन** आपकी शाखा में दर्ज हर प्रविष्टि दिखाता है, नई पहले; नीचे स्क्रॉल करने पर और आती हैं। किसी पंक्ति पर क्लिक करें तो वह लेनदेन दिखता है, और वहाँ से खाता या ग्राहक खोल सकते हैं।

## कौन देखता है
शाखा के वे कर्मचारी जिनकी भूमिका खाते देखने की अनुमति देती है। मुख्य कार्यालय सभी शाखाएँ **लेखा** पेज के **लेनदेन** टैब में देखता है।

## कार्ड
- **सभी प्रविष्टियाँ**, **जमा**, **निकासी**, **शुद्ध** (जमा घटा निकासी) और **उलटी गई** आपके चुने फ़िल्टर के लिए निकाले जाते हैं: **अवधि**, **माध्यम**, **खाते का प्रकार** और खोज।
- उलटी गई गलती जमा और निकासी में नहीं गिनी जाती, ताकि वह दो बार न गिने; दोनों प्रविष्टियाँ **उलटी गई** में दिखती हैं।
- **जमा**, **निकासी** या **उलटी गई** दबाएँ तो केवल वे प्रविष्टियाँ; **सभी प्रविष्टियाँ** दबाएँ तो सब फिर दिखती हैं।

## फ़िल्टर
- **प्रकार** (जमा या निकासी), **माध्यम** (शाखा काउंटर, UPI, NEFT, सिस्टम प्रविष्टियाँ आदि), **खाते का प्रकार** और **अवधि**।
- **पूर्वावलोकन** छाँटी गई सूची को छापने या सहेजने के लिए PDF बनाता है।

## उदाहरण
दिसंबर के अंत में मूडलगी शाखा प्रबंधक अवधि 1–31 दिसंबर और माध्यम शाखा चुनते हैं। कार्ड काउंटर पर ₹2,45,000 जमा और ₹38,500 निकासी, शुद्ध ₹2,06,500, और जाँचने के लिए 3 उलटी गई प्रविष्टियाँ दिखाते हैं।`,
    },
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
    title: { en: 'Previewing, downloading and printing PDFs', kn: 'PDF ಮುನ್ನೋಟ, ಡೌನ್‌ಲೋಡ್ ಮತ್ತು ಮುದ್ರಣ', hi: 'PDF पूर्वावलोकन, डाउनलोड और प्रिंट' },
    summary: { en: 'Every report and form opens in a preview first; then download it under a clear name or print it.', kn: 'ಪ್ರತಿ ವರದಿ ಮತ್ತು ನಮೂನೆ ಮೊದಲು ಮುನ್ನೋಟದಲ್ಲಿ ತೆರೆಯುತ್ತದೆ; ನಂತರ ಸ್ಪಷ್ಟ ಹೆಸರಿನಲ್ಲಿ ಡೌನ್‌ಲೋಡ್ ಮಾಡಿ ಅಥವಾ ಮುದ್ರಿಸಿ.', hi: 'हर रिपोर्ट और फ़ॉर्म पहले पूर्वावलोकन में खुलता है; फिर साफ़ नाम से डाउनलोड करें या प्रिंट करें।' },
    body: `## What it is
Statements, passbooks, ledger reports, certificates, letters and invoices all open in a preview window first, so you can check them before printing.

## Steps
1. Press **Preview** (or pick the report from the menu). The PDF opens in a window.
2. Read it there; scroll to see more pages.
3. In the top bar of the window:
   - **Download** saves the PDF on the computer, in the Downloads folder.
   - **Print** sends it to the printer.
4. Press **✕** (or Esc) to close the window.

## The file name
The downloaded file is named after what is inside, so you can find it again later:
- what it is (statement, trial balance, passbook…);
- the account number, customer number or branch code;
- the dates it covers.

## Example
Meena at Fort branch (code BR003) previews the trial balance from 1 April to 25 December 2026 and presses **Download**. The file is saved as **trial-balance-BR003-2026-04-01-to-2026-12-25.pdf**. A balance confirmation for account SB001011 is saved as **balance-confirmation-SB001011-as-on-2026-12-25.pdf**.`,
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
    slug: 'branches', category: 'ADMIN', audience: 'BANK', sortOrder: 30, tags: 'branch add onboard deploy activate suspend ifsc micr manager checks reasons',
    title: { en: 'Branches', kn: 'ಶಾಖೆಗಳು', hi: 'शाखाएँ' },
    summary: {
      en: 'See every branch and whether it is live, add a branch with its manager, make it live, and suspend it with a reason.',
      kn: 'ಎಲ್ಲಾ ಶಾಖೆಗಳು ಮತ್ತು ಅವು ಚಾಲನೆಯಲ್ಲಿವೆಯೇ ನೋಡಿ, ವ್ಯವಸ್ಥಾಪಕರೊಂದಿಗೆ ಶಾಖೆ ಸೇರಿಸಿ, ಅದನ್ನು ಸಕ್ರಿಯಗೊಳಿಸಿ ಮತ್ತು ಕಾರಣದೊಂದಿಗೆ ಅಮಾನತುಗೊಳಿಸಿ.',
      hi: 'सभी शाखाएँ और वे चालू हैं या नहीं देखें, प्रबंधक के साथ शाखा जोड़ें, उसे चालू करें, और कारण के साथ निलंबित करें।',
    },
    body: `## What it is
**Branches** in the menu lists every branch of your bank. The cards at the top count **All branches**, **Deployed**, **Suspended** and **Not yet deployed**. Press a card to see only those branches. The **State** filter does the same, and the search box finds a branch by name, code, IFSC or town.

## Who does it
- **Head office** (bank admin, or anyone whose role can add branches) adds branches and makes them live.
- **Branch staff** see only their own branch.

## Adding a branch
1. Press **Onboard Branch**. The window **Onboard a branch** opens.
2. **Identity & Classification**: name, type, opening date, tier, and IFSC or MICR if the branch has them.
3. **Geographic Location**: phone, address and place.
4. **Branch Manager**: the person who will run the branch. They get an email or SMS to set their password.
5. **Operations & Limits**, then **Subscription**: pick the branch's plan and how often it pays.
6. **Review**, then **Finalize Branch**.

When you press **Next**, the window checks your answers straight away. If something is already used, it says so in red under that box and stays on the step:
- a branch name your bank already has (in any spelling of capitals or spaces);
- an IFSC that does not start with your bank's IFSC prefix, or is already given to another branch;
- a MICR code already given to another branch;
- a manager email that someone already uses.

Change the answer and the red text goes away. Nothing is created until **Finalize Branch** succeeds.

## Making it live
A new branch shows **Not yet deployed** until its checklist passes. Open the branch and look at the checklist: your bank's products, its number series, a manager, and the plan deposit. When every item is ticked, press **Activate Branch** (press **Check Readiness** to look again). If the branch has a manager and nothing is owed, it goes live by itself when you finish adding it.

## Suspending a branch
Turn the switch off in the list, or press **Suspend Branch** on its page, and give a reason. New customer, account and loan work stops there; nothing is deleted. Turn it on again to resume. Every change is kept in the branch's history.

## Head office view
Open a branch to see its **Transactions**, **Ledger** and **Investments** tabs, view only. Each tab shows only if your role can view that area.

## Privacy
The platform team sees only your branch names, places and whether they are live. Your customers, accounts and money stay private unless you approve a support access request.

## Example
Kittur Souharda wants a new branch in Mudalgi. The admin presses **Onboard Branch** and types "Kittur Fort Branch" by mistake. The window says the bank already has a branch with that name (BR003), so she changes it to "Kittur Mudalgi Branch". She enters manager Ravi's email. On **Finalize Branch** the branch gets code BR005 and its own number series. The plan deposit is paid, she presses **Activate Branch**, and the card **Deployed** goes up by one.`,
    bodyI18n: {
      kn: `## ಇದು ಏನು
ಮೆನುವಿನ **ಶಾಖೆಗಳು** ನಿಮ್ಮ ಬ್ಯಾಂಕಿನ ಎಲ್ಲಾ ಶಾಖೆಗಳನ್ನು ತೋರಿಸುತ್ತದೆ. ಮೇಲಿನ ಕಾರ್ಡ್‌ಗಳು **ಎಲ್ಲಾ ಶಾಖೆಗಳು**, **ನಿಯೋಜಿಸಲಾಗಿದೆ**, **ಅಮಾನತುಗೊಳಿಸಲಾಗಿದೆ** ಮತ್ತು **ಇನ್ನೂ ನಿಯೋಜಿಸಲಾಗಿಲ್ಲ** ಎಣಿಕೆ ತೋರಿಸುತ್ತವೆ. ಕಾರ್ಡ್ ಒತ್ತಿದರೆ ಆ ಶಾಖೆಗಳು ಮಾತ್ರ ಕಾಣುತ್ತವೆ. **ಸ್ಥಿತಿ** ಫಿಲ್ಟರ್ ಕೂಡ ಅದನ್ನೇ ಮಾಡುತ್ತದೆ; ಹುಡುಕಾಟ ಪೆಟ್ಟಿಗೆ ಹೆಸರು, ಕೋಡ್, IFSC ಅಥವಾ ಊರಿನಿಂದ ಶಾಖೆಯನ್ನು ಹುಡುಕುತ್ತದೆ.

## ಯಾರು ಮಾಡುತ್ತಾರೆ
- **ಮುಖ್ಯ ಕಚೇರಿ** (ಬ್ಯಾಂಕ್ ನಿರ್ವಾಹಕರು, ಅಥವಾ ಶಾಖೆ ಸೇರಿಸುವ ಅನುಮತಿ ಇರುವ ಪಾತ್ರದವರು) ಶಾಖೆಗಳನ್ನು ಸೇರಿಸಿ ಸಕ್ರಿಯಗೊಳಿಸುತ್ತಾರೆ.
- **ಶಾಖಾ ಸಿಬ್ಬಂದಿ** ತಮ್ಮ ಶಾಖೆಯನ್ನು ಮಾತ್ರ ನೋಡುತ್ತಾರೆ.

## ಶಾಖೆ ಸೇರಿಸುವುದು
1. **ಶಾಖೆ ಸೇರಿಸಿ** ಒತ್ತಿರಿ. **ಶಾಖೆ ಸೇರಿಸಿ** ಕಿಟಕಿ ತೆರೆಯುತ್ತದೆ.
2. **ಗುರುತು ಮತ್ತು ವರ್ಗೀಕರಣ**: ಹೆಸರು, ಪ್ರಕಾರ, ಆರಂಭದ ದಿನಾಂಕ, ಶ್ರೇಣಿ, ಮತ್ತು ಇದ್ದರೆ IFSC ಅಥವಾ MICR.
3. **ಭೌಗೋಳಿಕ ಸ್ಥಳ**: ಫೋನ್, ವಿಳಾಸ ಮತ್ತು ಸ್ಥಳ.
4. **ಶಾಖಾ ವ್ಯವಸ್ಥಾಪಕ**: ಶಾಖೆಯನ್ನು ನಡೆಸುವವರು. ಪಾಸ್‌ವರ್ಡ್ ಹೊಂದಿಸಲು ಅವರಿಗೆ ಇಮೇಲ್ ಅಥವಾ SMS ಬರುತ್ತದೆ.
5. **ಕಾರ್ಯಾಚರಣೆಗಳು ಮತ್ತು ಮಿತಿಗಳು**, ನಂತರ **ಚಂದಾದಾರಿಕೆ**: ಶಾಖೆಯ ಯೋಜನೆ ಮತ್ತು ಎಷ್ಟು ಬಾರಿ ಪಾವತಿಸುವುದು ಆರಿಸಿ.
6. **ಪರಿಶೀಲನೆ**, ನಂತರ **ಶಾಖೆಯನ್ನು ಅಂತಿಮಗೊಳಿಸಿ**.

**ಮುಂದೆ** ಒತ್ತಿದಾಗ ಕಿಟಕಿ ತಕ್ಷಣ ಉತ್ತರಗಳನ್ನು ಪರಿಶೀಲಿಸುತ್ತದೆ. ಏನಾದರೂ ಈಗಾಗಲೇ ಬಳಕೆಯಲ್ಲಿದ್ದರೆ ಆ ಪೆಟ್ಟಿಗೆಯ ಕೆಳಗೆ ಕೆಂಪು ಅಕ್ಷರದಲ್ಲಿ ಹೇಳಿ ಅದೇ ಹಂತದಲ್ಲಿ ಉಳಿಯುತ್ತದೆ:
- ನಿಮ್ಮ ಬ್ಯಾಂಕಿನಲ್ಲಿ ಈಗಾಗಲೇ ಇರುವ ಶಾಖೆಯ ಹೆಸರು (ದೊಡ್ಡ ಅಕ್ಷರ ಅಥವಾ ಜಾಗ ಬೇರೆ ಇದ್ದರೂ);
- ನಿಮ್ಮ ಬ್ಯಾಂಕಿನ IFSC ಪೂರ್ವಪ್ರತ್ಯಯದಿಂದ ಆರಂಭವಾಗದ, ಅಥವಾ ಇನ್ನೊಂದು ಶಾಖೆಗೆ ನೀಡಿರುವ IFSC;
- ಇನ್ನೊಂದು ಶಾಖೆಗೆ ನೀಡಿರುವ MICR ಕೋಡ್;
- ಈಗಾಗಲೇ ಯಾರೋ ಬಳಸುತ್ತಿರುವ ವ್ಯವಸ್ಥಾಪಕರ ಇಮೇಲ್.

ಉತ್ತರ ಬದಲಿಸಿದರೆ ಕೆಂಪು ಅಕ್ಷರ ಹೋಗುತ್ತದೆ. **ಶಾಖೆಯನ್ನು ಅಂತಿಮಗೊಳಿಸಿ** ಯಶಸ್ವಿಯಾಗುವವರೆಗೆ ಏನೂ ರಚನೆಯಾಗುವುದಿಲ್ಲ.

## ಸಕ್ರಿಯಗೊಳಿಸುವುದು
ಹೊಸ ಶಾಖೆಯ ಪಟ್ಟಿ ಪೂರ್ಣಗೊಳ್ಳುವವರೆಗೆ ಅದು **ಇನ್ನೂ ನಿಯೋಜಿಸಲಾಗಿಲ್ಲ** ಎಂದು ತೋರಿಸುತ್ತದೆ. ಶಾಖೆ ತೆರೆದು ಪಟ್ಟಿ ನೋಡಿ: ನಿಮ್ಮ ಬ್ಯಾಂಕಿನ ಉತ್ಪನ್ನಗಳು, ಸಂಖ್ಯೆ ಸರಣಿಗಳು, ವ್ಯವಸ್ಥಾಪಕರು ಮತ್ತು ಯೋಜನೆಯ ಠೇವಣಿ. ಎಲ್ಲವೂ ಟಿಕ್ ಆದಾಗ **ಶಾಖೆಯನ್ನು ಸಕ್ರಿಯಗೊಳಿಸಿ** ಒತ್ತಿರಿ (ಮತ್ತೆ ನೋಡಲು **ಸಿದ್ಧತೆ ಪರಿಶೀಲಿಸಿ** ಒತ್ತಿರಿ). ವ್ಯವಸ್ಥಾಪಕರು ಇದ್ದು ಯಾವುದೇ ಬಾಕಿ ಇಲ್ಲದಿದ್ದರೆ, ಸೇರಿಸಿದ ತಕ್ಷಣ ಶಾಖೆ ತಾನಾಗಿಯೇ ಸಕ್ರಿಯವಾಗುತ್ತದೆ.

## ಶಾಖೆ ಅಮಾನತುಗೊಳಿಸುವುದು
ಪಟ್ಟಿಯಲ್ಲಿ ಸ್ವಿಚ್ ಆಫ್ ಮಾಡಿ, ಅಥವಾ ಶಾಖೆಯ ಪುಟದಲ್ಲಿ **ಶಾಖೆಯನ್ನು ಅಮಾನತುಗೊಳಿಸಿ** ಒತ್ತಿ ಕಾರಣ ನೀಡಿ. ಅಲ್ಲಿ ಹೊಸ ಗ್ರಾಹಕ, ಖಾತೆ ಮತ್ತು ಸಾಲದ ಕೆಲಸ ನಿಲ್ಲುತ್ತದೆ; ಏನೂ ಅಳಿಸುವುದಿಲ್ಲ. ಮತ್ತೆ ಆರಂಭಿಸಲು ಸ್ವಿಚ್ ಆನ್ ಮಾಡಿ. ಪ್ರತಿ ಬದಲಾವಣೆ ಶಾಖೆಯ ಇತಿಹಾಸದಲ್ಲಿ ಉಳಿಯುತ್ತದೆ.

## ಮುಖ್ಯ ಕಚೇರಿ ನೋಟ
ಶಾಖೆ ತೆರೆದು ಅದರ **ವಹಿವಾಟುಗಳು**, **ಲೆಡ್ಜರ್** ಮತ್ತು **ಹೂಡಿಕೆಗಳು** ಟ್ಯಾಬ್‌ಗಳನ್ನು ನೋಡಲು ಮಾತ್ರ ನೋಡಿ. ನಿಮ್ಮ ಪಾತ್ರಕ್ಕೆ ಆ ಭಾಗ ನೋಡುವ ಅನುಮತಿ ಇದ್ದರೆ ಮಾತ್ರ ಟ್ಯಾಬ್ ಕಾಣುತ್ತದೆ.

## ಗೌಪ್ಯತೆ
ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ತಂಡಕ್ಕೆ ನಿಮ್ಮ ಶಾಖೆಗಳ ಹೆಸರು, ಸ್ಥಳ ಮತ್ತು ಅವು ಚಾಲನೆಯಲ್ಲಿವೆಯೇ ಎಂಬುದು ಮಾತ್ರ ಕಾಣುತ್ತದೆ. ನೀವು ಬೆಂಬಲ ಪ್ರವೇಶ ವಿನಂತಿಯನ್ನು ಒಪ್ಪದ ಹೊರತು ನಿಮ್ಮ ಗ್ರಾಹಕರು, ಖಾತೆಗಳು ಮತ್ತು ಹಣ ಖಾಸಗಿಯಾಗಿರುತ್ತವೆ.

## ಉದಾಹರಣೆ
ಕಿತ್ತೂರು ಸೌಹಾರ್ದಕ್ಕೆ ಮೂಡಲಗಿಯಲ್ಲಿ ಹೊಸ ಶಾಖೆ ಬೇಕು. ನಿರ್ವಾಹಕರು **ಶಾಖೆ ಸೇರಿಸಿ** ಒತ್ತಿ ತಪ್ಪಾಗಿ "Kittur Fort Branch" ಎಂದು ಬರೆಯುತ್ತಾರೆ. ಆ ಹೆಸರಿನ ಶಾಖೆ (BR003) ಈಗಾಗಲೇ ಇದೆ ಎಂದು ಕಿಟಕಿ ಹೇಳುತ್ತದೆ, ಆದ್ದರಿಂದ ಅವರು "Kittur Mudalgi Branch" ಎಂದು ಬದಲಿಸುತ್ತಾರೆ. ವ್ಯವಸ್ಥಾಪಕ ರವಿಯವರ ಇಮೇಲ್ ಬರೆಯುತ್ತಾರೆ. **ಶಾಖೆಯನ್ನು ಅಂತಿಮಗೊಳಿಸಿ** ಒತ್ತಿದಾಗ ಶಾಖೆಗೆ BR005 ಕೋಡ್ ಮತ್ತು ಸ್ವಂತ ಸಂಖ್ಯೆ ಸರಣಿಗಳು ಸಿಗುತ್ತವೆ. ಯೋಜನೆಯ ಠೇವಣಿ ಪಾವತಿಯಾದ ಮೇಲೆ **ಶಾಖೆಯನ್ನು ಸಕ್ರಿಯಗೊಳಿಸಿ** ಒತ್ತುತ್ತಾರೆ, ಮತ್ತು **ನಿಯೋಜಿಸಲಾಗಿದೆ** ಕಾರ್ಡ್ ಒಂದು ಹೆಚ್ಚುತ್ತದೆ.`,
      hi: `## यह क्या है
मेनू में **शाखाएं** आपके बैंक की सभी शाखाएँ दिखाता है। ऊपर के कार्ड **सभी शाखाएँ**, **चालू**, **निलंबित** और **अभी चालू नहीं** गिनते हैं। कार्ड दबाएँ तो केवल वे शाखाएँ दिखती हैं। **स्थिति** फ़िल्टर भी यही करता है, और खोज बॉक्स नाम, कोड, IFSC या कस्बे से शाखा ढूँढता है।

## कौन करता है
- **मुख्य कार्यालय** (बैंक एडमिन, या जिसकी भूमिका शाखा जोड़ सकती है) शाखाएँ जोड़ता और चालू करता है।
- **शाखा कर्मचारी** केवल अपनी शाखा देखते हैं।

## शाखा जोड़ना
1. **शाखा जोड़ें** दबाएँ। **शाखा जोड़ें** विंडो खुलती है।
2. **पहचान और वर्गीकरण**: नाम, प्रकार, खुलने की तारीख, श्रेणी, और हो तो IFSC या MICR।
3. **भौगोलिक स्थान**: फ़ोन, पता और जगह।
4. **शाखा प्रबंधक**: जो शाखा चलाएँगे। उन्हें पासवर्ड बनाने के लिए ईमेल या SMS मिलता है।
5. **संचालन और सीमाएँ**, फिर **सदस्यता**: शाखा का प्लान और भुगतान कितनी बार हो, चुनें।
6. **समीक्षा**, फिर **शाखा पूरी करें**।

**आगे** दबाते ही विंडो आपके जवाब जाँचती है। कुछ पहले से उपयोग में हो तो उस बॉक्स के नीचे लाल अक्षरों में बताती है और उसी चरण पर रहती है:
- ऐसा शाखा नाम जो आपके बैंक में पहले से है (बड़े-छोटे अक्षर या खाली जगह अलग हो तब भी);
- ऐसा IFSC जो आपके बैंक के IFSC उपसर्ग से शुरू नहीं होता, या किसी दूसरी शाखा को दिया गया है;
- किसी दूसरी शाखा को दिया गया MICR कोड;
- प्रबंधक का ऐसा ईमेल जो कोई पहले से उपयोग करता है।

जवाब बदलें तो लाल अक्षर हट जाते हैं। **शाखा पूरी करें** सफल होने तक कुछ नहीं बनता।

## चालू करना
नई शाखा की सूची पूरी होने तक वह **अभी चालू नहीं** दिखती है। शाखा खोलकर सूची देखें: आपके बैंक के उत्पाद, संख्या श्रृंखलाएँ, प्रबंधक और प्लान की जमा राशि। सब पर सही का निशान हो जाए तो **शाखा सक्रिय करें** दबाएँ (फिर से देखने के लिए **तैयारी जाँचें** दबाएँ)। प्रबंधक हो और कुछ बकाया न हो, तो जोड़ते ही शाखा अपने आप चालू हो जाती है।

## शाखा निलंबित करना
सूची में स्विच बंद करें, या शाखा के पेज पर **शाखा निलंबित करें** दबाकर कारण दें। वहाँ नए ग्राहक, खाते और ऋण का काम रुक जाता है; कुछ हटता नहीं। फिर शुरू करने के लिए स्विच चालू करें। हर बदलाव शाखा के इतिहास में रहता है।

## मुख्य कार्यालय का दृश्य
शाखा खोलकर उसके **लेनदेन**, **लेजर** और **निवेश** टैब केवल देखें। हर टैब तभी दिखता है जब आपकी भूमिका वह हिस्सा देख सकती है।

## गोपनीयता
प्लेटफ़ॉर्म टीम को केवल आपकी शाखाओं के नाम, जगह और वे चालू हैं या नहीं, दिखता है। जब तक आप सहायता पहुँच अनुरोध स्वीकार न करें, आपके ग्राहक, खाते और पैसे निजी रहते हैं।

## उदाहरण
कित्तूर सौहार्द को मूडलगी में नई शाखा चाहिए। एडमिन **शाखा जोड़ें** दबाकर गलती से "Kittur Fort Branch" लिखती हैं। विंडो बताती है कि इस नाम की शाखा (BR003) पहले से है, तो वे इसे "Kittur Mudalgi Branch" कर देती हैं। वे प्रबंधक रवि का ईमेल लिखती हैं। **शाखा पूरी करें** पर शाखा को कोड BR005 और अपनी संख्या श्रृंखलाएँ मिलती हैं। प्लान की जमा राशि चुकाने के बाद वे **शाखा सक्रिय करें** दबाती हैं, और **चालू** कार्ड एक बढ़ जाता है।`,
    },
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
