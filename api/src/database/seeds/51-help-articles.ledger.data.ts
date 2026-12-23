/**
 * Help articles for each General Ledger tab, one per tab, in en/kn/hi.
 * Generated once from the ledger's old in-page "What am I looking at?" text,
 * which now lives here (the ledger page links to these articles).
 */
import type { StdArticle } from './51-help-articles.data';

export const LEDGER_TAB_ARTICLES: StdArticle[] = [
  {
    "slug": "ledger-balance-sheet",
    "category": "LEDGER",
    "sortOrder": 100,
    "tags": "ledger balance sheet balance sheet",
    "title": {
      "en": "Ledger: Balance Sheet",
      "kn": "ಲೆಡ್ಜರ್: ತಾಳೆಪಟ್ಟಿ",
      "hi": "लेजर: तुलन पत्र"
    },
    "summary": {
      "en": "A snapshot of the society on one date.",
      "kn": "ಒಂದು ದಿನಾಂಕದಂದು ಸಂಘದ ಸ್ಥಿತಿ.",
      "hi": "एक तारीख पर संस्था की तस्वीर।"
    },
    "body": "A snapshot of the society on one date. The left column is what it OWES — members’ share capital, their deposits, its own reserves and funds. The right is what it HOLDS — cash, balances at other banks, loans lent to members, investments, fixed assets. The two columns must come to the same figure; that equality is the whole point of double-entry bookkeeping.\n\n**Where the figures come from:** Built from the daily balance rollup, which is re-derived from the journal itself. Balances here accumulate from the very first entry in the books — not just this year.\n\n## What each part means\n- **Liabilities**: What the society owes. Share capital, every kind of deposit, reserves, funds and anything payable. These heads carry a credit balance.\n- **Assets**: What the society holds. Cash in hand, balances with apex and scheduled banks, loans lent to members, investments and fixed assets. These heads carry a debit balance.\n- **Net Profit / Loss**: Not a ledger head anyone can post to — it is this year’s income minus expenditure, taken from the Profit & Loss tab. It appears on the liabilities side because a surplus is owed back to the members. It is printed without a code for exactly that reason.\n- **As on**: The date of the snapshot. Every entry posted up to and including this date is counted; nothing after it is.\n- **In balance**: Liabilities total equals Assets total. If it ever does not, the Reconciliation tab is where to look first.",
    "bodyI18n": {
      "kn": "ಒಂದು ದಿನಾಂಕದಂದು ಸಂಘದ ಸ್ಥಿತಿ. ಎಡಗಡೆ ಸಂಘ ಕೊಡಬೇಕಾದದ್ದು — ಸದಸ್ಯರ ಶೇರ, ಅವರ ಠೇವಣಿಗಳು, ಮೀಸಲು ಮತ್ತು ನಿಧಿಗಳು. ಬಲಗಡೆ ಸಂಘ ಹೊಂದಿರುವುದು — ನಗದು, ಇತರ ಬ್ಯಾಂಕುಗಳಲ್ಲಿನ ಶಿಲ್ಕು, ಸದಸ್ಯರಿಗೆ ನೀಡಿದ ಸಾಲ, ಗುಂತಾಣಿ ಮತ್ತು ಸ್ಥಿರ ಆಸ್ತಿ. ಎರಡೂ ಸಮಾನವಾಗಿರಬೇಕು — ಇದೇ ದ್ವಂದ್ವ ಲೆಕ್ಕದ ಮೂಲ ಉದ್ದೇಶ.\n\n**ಅಂಕಿಗಳು ಎಲ್ಲಿಂದ ಬರುತ್ತವೆ:** ದೈನಂದಿನ ಶಿಲ್ಕು ಸಂಗ್ರಹದಿಂದ ನಿರ್ಮಿಸಲಾಗಿದೆ, ಅದನ್ನು ಜರ್ನಲ್‌ನಿಂದಲೇ ಮರುರೂಪಿಸಲಾಗುತ್ತದೆ. ಇಲ್ಲಿನ ಶಿಲ್ಕು ಪುಸ್ತಕಗಳ ಮೊದಲ ನಮೂದಿನಿಂದ ಸಂಗ್ರಹಗೊಳ್ಳುತ್ತದೆ — ಈ ವರ್ಷದ್ದು ಮಾತ್ರವಲ್ಲ.\n\n## ಪ್ರತಿ ಭಾಗದ ಅರ್ಥ\n- **ಹೊಣೆಗಾರಿಕೆಗಳು**: ಸಂಘ ಕೊಡಬೇಕಾದದ್ದು. ಶೇರ ಬಂಡವಾಳ, ಎಲ್ಲಾ ಠೇವಣಿಗಳು, ಮೀಸಲು ಮತ್ತು ನಿಧಿಗಳು.\n- **ಆಸ್ತಿಗಳು**: ಸಂಘ ಹೊಂದಿರುವುದು. ಕೈಯಲ್ಲಿನ ನಗದು, ಬ್ಯಾಂಕು ಶಿಲ್ಕು, ಸದಸ್ಯರ ಸಾಲ, ಗುಂತಾಣಿ ಮತ್ತು ಸ್ಥಿರ ಆಸ್ತಿ.\n- **ನಿವ್ವಳ ಲಾಭ / ನಷ್ಟ**: ಇದು ಯಾರೂ ನಮೂದು ಮಾಡಬಹುದಾದ ಶೀರ್ಷಿಕೆಯಲ್ಲ — ಈ ವರ್ಷದ ಆದಾಯ ಮೈನಸ್ ಖರ್ಚು. ಹೆಚ್ಚುವರಿ ಸದಸ್ಯರಿಗೆ ಸೇರಬೇಕಾದದ್ದಾಗಿರುವುದರಿಂದ ಹೊಣೆಗಾರಿಕೆಯ ಬದಿಯಲ್ಲಿ ಕಾಣಿಸುತ್ತದೆ.\n- **ದಿನಾಂಕದಂತೆ**: ಸ್ಥಿತಿಯ ದಿನಾಂಕ. ಈ ದಿನಾಂಕದ ವರೆಗಿನ ಎಲ್ಲಾ ನಮೂದುಗಳು ಸೇರಿವೆ.\n- **ಸಮತೋಲನ**: ಹೊಣೆಗಾರಿಕೆಗಳ ಮೊತ್ತ = ಆಸ್ತಿಗಳ ಮೊತ್ತ. ಇಲ್ಲವಾದರೆ ಮೊದಲು ಹೊಂದಾಣಿಕೆ ಟ್ಯಾಬ್ ನೋಡಿ.",
      "hi": "एक तारीख पर संस्था की तस्वीर। बायाँ कॉलम वह है जो संस्था पर बकाया है — सदस्यों की शेयर पूँजी, उनकी जमा, उसकी अपनी आरक्षित निधियाँ और कोष। दायाँ वह है जो उसके पास है — नकद, दूसरे बैंकों में शेष, सदस्यों को दिए ऋण, निवेश, स्थायी संपत्ति। दोनों कॉलम का जोड़ बराबर होना चाहिए; दोहरी प्रविष्टि प्रणाली का यही मूल है।\n\n**आँकड़े कहाँ से आते हैं:** दैनिक शेष सारांश से बनता है, जो खुद जर्नल से फिर से निकाला जाता है। यहाँ के शेष किताबों की पहली प्रविष्टि से जुड़ते आते हैं — केवल इस वर्ष के नहीं।\n\n## हर हिस्से का मतलब\n- **देनदारियाँ**: संस्था पर क्या बकाया है। शेयर पूँजी, हर तरह की जमा, आरक्षित निधियाँ, कोष और जो कुछ देय है। इन शीर्षों में जमा (क्रेडिट) शेष होता है।\n- **परिसंपत्तियाँ**: संस्था के पास क्या है। हाथ में नकद, शीर्ष और अनुसूचित बैंकों में शेष, सदस्यों को दिए ऋण, निवेश और स्थायी संपत्ति। इन शीर्षों में नामे (डेबिट) शेष होता है।\n- **शुद्ध लाभ / हानि**: यह ऐसा खाता शीर्ष नहीं जिसमें कोई प्रविष्टि कर सके — यह इस वर्ष की आय में से व्यय घटाकर है, लाभ और हानि टैब से लिया गया। यह देनदारी की ओर दिखता है क्योंकि अधिशेष सदस्यों को लौटाया जाना है। इसी कारण यह बिना कोड के छपता है।\n- **तारीख तक**: तस्वीर की तारीख। इस तारीख तक (इसे मिलाकर) दर्ज हर प्रविष्टि गिनी जाती है; इसके बाद की नहीं।\n- **संतुलित**: देनदारियों का जोड़ परिसंपत्तियों के जोड़ के बराबर है। अगर कभी न हो, तो सबसे पहले मिलान टैब देखें।"
    }
  },
  {
    "slug": "ledger-profit-loss",
    "category": "LEDGER",
    "sortOrder": 105,
    "tags": "ledger profit & loss profit loss",
    "title": {
      "en": "Ledger: Profit & Loss",
      "kn": "ಲೆಡ್ಜರ್: ಲಾಭ ಹಾನಿ",
      "hi": "लेजर: लाभ और हानि"
    },
    "summary": {
      "en": "What the society earned and what it spent over a stretch of time.",
      "kn": "ಸಂಘ ಏನು ಗಳಿಸಿತು, ಏನು ಖರ್ಚು ಮಾಡಿತು ಎಂಬುದು.",
      "hi": "एक अवधि में संस्था ने क्या कमाया और क्या खर्च किया।"
    },
    "body": "What the society earned and what it spent over a stretch of time. Unlike the balance sheet this does not accumulate forever — it starts fresh on 1 April each year, because income and expenditure are closed out into the reserves at year end.\n\n**Where the figures come from:** The same daily rollup, restricted to income and expenditure heads, from the start of the financial year to the date chosen.\n\n## What each part means\n- **Income**: Interest received on member loans and on investments, fees, and any other income.\n- **Expenditure**: Interest paid on deposits, establishment and administrative costs, provisions and write-offs.\n- **Net Profit**: Income total minus expenditure total. A positive figure is a surplus for the year; a negative one is a loss.\n- **Financial year**: Runs 1 April to 31 March. Choosing a date in, say, November shows 1 April to that November date.",
    "bodyI18n": {
      "kn": "ಸಂಘ ಏನು ಗಳಿಸಿತು, ಏನು ಖರ್ಚು ಮಾಡಿತು ಎಂಬುದು. ತಾಳೆಪಟ್ಟಿಯಂತೆ ಇದು ಶಾಶ್ವತವಾಗಿ ಸಂಗ್ರಹಗೊಳ್ಳುವುದಿಲ್ಲ — ಪ್ರತಿ ಏಪ್ರಿಲ್ 1 ರಂದು ಹೊಸದಾಗಿ ಪ್ರಾರಂಭವಾಗುತ್ತದೆ.\n\n**ಅಂಕಿಗಳು ಎಲ್ಲಿಂದ ಬರುತ್ತವೆ:** ಅದೇ ದೈನಂದಿನ ಸಂಗ್ರಹ, ಆದಾಯ ಮತ್ತು ಖರ್ಚಿನ ಶೀರ್ಷಿಕೆಗಳಿಗೆ ಸೀಮಿತ, ಆರ್ಥಿಕ ವರ್ಷದ ಆರಂಭದಿಂದ ಆಯ್ಕೆ ಮಾಡಿದ ದಿನಾಂಕದವರೆಗೆ.\n\n## ಪ್ರತಿ ಭಾಗದ ಅರ್ಥ\n- **ಆದಾಯ**: ಸಾಲ ಮತ್ತು ಗುಂತಾಣಿಗಳ ಮೇಲಿನ ಬಡ್ಡಿ, ಶುಲ್ಕ ಮತ್ತು ಇತರೆ ಆದಾಯ.\n- **ಖರ್ಚು**: ಠೇವಣಿಗಳ ಮೇಲೆ ಕೊಟ್ಟ ಬಡ್ಡಿ, ಸಂಸ್ಥೆಯ ಖರ್ಚುಗಳು, ಮೀಸಲು ಮತ್ತು ಮನ್ನಾ.\n- **ನಿವ್ವಳ ಲಾಭ**: ಆದಾಯ ಮೊತ್ತ ಮೈನಸ್ ಖರ್ಚಿನ ಮೊತ್ತ. ಧನಾತ್ಮಕವಾದರೆ ಲಾಭ, ರಣಾತ್ಮಕವಾದರೆ ನಷ್ಟ.\n- **ಆರ್ಥಿಕ ವರ್ಷ**: ಏಪ್ರಿಲ್ 1 ರಿಂದ ಮಾರ್ಚ್ 31 ರವರೆಗೆ.",
      "hi": "एक अवधि में संस्था ने क्या कमाया और क्या खर्च किया। तुलन पत्र की तरह यह हमेशा नहीं जुड़ता — हर साल 1 अप्रैल से नए सिरे से शुरू होता है, क्योंकि वर्ष के अंत में आय और व्यय आरक्षित निधियों में बंद कर दिए जाते हैं।\n\n**आँकड़े कहाँ से आते हैं:** वही दैनिक सारांश, केवल आय और व्यय शीर्षों तक, वित्तीय वर्ष की शुरुआत से चुनी गई तारीख तक।\n\n## हर हिस्से का मतलब\n- **आय**: सदस्य ऋणों और निवेशों पर मिला ब्याज, शुल्क, और कोई अन्य आय।\n- **व्यय**: जमा पर दिया ब्याज, स्थापना और प्रशासनिक खर्च, प्रावधान और बट्टे खाते।\n- **शुद्ध लाभ**: आय का जोड़ घटा व्यय का जोड़। धनात्मक आँकड़ा वर्ष का अधिशेष है; ऋणात्मक हानि है।\n- **वित्तीय वर्ष**: 1 अप्रैल से 31 मार्च तक। जैसे नवंबर की कोई तारीख चुनने पर 1 अप्रैल से उस तारीख तक दिखता है।"
    }
  },
  {
    "slug": "ledger-trial-balance",
    "category": "LEDGER",
    "sortOrder": 110,
    "tags": "ledger trial balance trial balance",
    "title": {
      "en": "Ledger: Trial Balance",
      "kn": "ಲೆಡ್ಜರ್: ತಾತ್ಕಾಲಿಕ ತಾಳೆ",
      "hi": "लेजर: तलपट"
    },
    "summary": {
      "en": "Every ledger head that moved, with its total debits and its total credits side by side.",
      "kn": "ಚಲನೆಯಾದ ಪ್ರತಿ ಶೀರ್ಷಿಕೆ, ಅದರ ಒಟ್ಟು ಡೆಬಿಟ್ ಮತ್ತು ಕ್ರೆಡಿಟ್ ಜೆೊತೆ.",
      "hi": "हर खाता शीर्ष जिसमें आवाजाही हुई, उसके कुल नामे और कुल जमा साथ-साथ।"
    },
    "body": "Every ledger head that moved, with its total debits and its total credits side by side. The two grand totals must be equal — this is the arithmetic proof that every entry had two matching sides.\n\n**Where the figures come from:** Read from the journal lines themselves rather than from the rollup, for the current financial year up to the date chosen.\n\n## What each part means\n- **Debit and Credit**: The two sides of every entry. Money always comes from somewhere (credit) and goes somewhere (debit), so both columns must fill equally.\n- **Grand totals**: These must match to the paisa. If they do not, an entry somewhere is unbalanced, and the books cannot be trusted until it is found.\n- **Why it differs from the Balance Sheet**: Deliberately, not by fault: the trial balance covers THIS financial year, while the balance sheet accumulates from the first day the books were opened.",
    "bodyI18n": {
      "kn": "ಚಲನೆಯಾದ ಪ್ರತಿ ಶೀರ್ಷಿಕೆ, ಅದರ ಒಟ್ಟು ಡೆಬಿಟ್ ಮತ್ತು ಕ್ರೆಡಿಟ್ ಜೆೊತೆ. ಎರಡೂ ಮೊತ್ತಗಳು ಸಮವಾಗಿರಬೇಕು.\n\n**ಅಂಕಿಗಳು ಎಲ್ಲಿಂದ ಬರುತ್ತವೆ:** ಸಂಗ್ರಹದಿಂದಲ್ಲ, ಜರ್ನಲ್ ಸಾಲುಗಳಿಂದಲೇ ನೇರವಾಗಿ — ಬಳಸುವ ಆರ್ಥಿಕ ವರ್ಷಕ್ಕೆ.\n\n## ಪ್ರತಿ ಭಾಗದ ಅರ್ಥ\n- **ಡೆಬಿಟ್ ಮತ್ತು ಕ್ರೆಡಿಟ್**: ಪ್ರತಿ ನಮೂದಿನ ರಡು ಬದಿಗಳು. ಹಣ ಎಲ್ಲಿಂದಲೋ ಬಂದು ಎಲ್ಲಿಗೄ ಹೋಗಬೇಕು.\n- **ಮೊತ್ತಗಳು**: ಪೈಸೆಯವರೆಗೆ ಹೊಂದಬೇಕು. ಇಲ್ಲವಾದರೆ ಎಲ್ಲಿಗೋ ಒಂದು ನಮೂದು ಅಸಮತೊಲಿತವಾಗಿದೆ.\n- **ತಾಳೆಪಟ್ಟಿಗಿಂತ ಏಕೆ ಭಿನ್ನ**: ಉದ್ದೇಶಪೂರ್ವಕವಾಗಿ: ತಾತ್ಕಾಲಿಕ ತಾಳೆ ಈ ಆರ್ಥಿಕ ವರ್ಷದ್ದು, ತಾಳೆಪಟ್ಟಿ ಪುಸ್ತಕಗಳ ಮೊದಲಿನಿಂದ.",
      "hi": "हर खाता शीर्ष जिसमें आवाजाही हुई, उसके कुल नामे और कुल जमा साथ-साथ। दोनों कुल जोड़ बराबर होने चाहिए — यह गणित का प्रमाण है कि हर प्रविष्टि के दो बराबर पक्ष थे।\n\n**आँकड़े कहाँ से आते हैं:** सारांश से नहीं, सीधे जर्नल पंक्तियों से पढ़ा जाता है, चालू वित्तीय वर्ष में चुनी गई तारीख तक।\n\n## हर हिस्से का मतलब\n- **नामे और जमा**: हर प्रविष्टि के दो पक्ष। पैसा हमेशा कहीं से आता है (जमा) और कहीं जाता है (नामे), इसलिए दोनों कॉलम बराबर भरने चाहिए।\n- **कुल जोड़**: ये पैसे-पैसे तक बराबर होने चाहिए। न हों तो कहीं कोई प्रविष्टि असंतुलित है, और उसे ढूँढने तक किताबों पर भरोसा नहीं किया जा सकता।\n- **यह तुलन पत्र से अलग क्यों है**: जानबूझकर, गलती से नहीं: तलपट इस वित्तीय वर्ष का है, जबकि तुलन पत्र किताबें खुलने के पहले दिन से जुड़ता आता है।"
    }
  },
  {
    "slug": "ledger-day-book",
    "category": "LEDGER",
    "sortOrder": 115,
    "tags": "ledger day book day book",
    "title": {
      "en": "Ledger: Day Book",
      "kn": "ಲೆಡ್ಜರ್: ದಿನಚರಿ",
      "hi": "लेजर: रोज़नामचा"
    },
    "summary": {
      "en": "Everything passed on one day, laid out the way the society’s old register does it: each line names the head OPPOSITE the cash.",
      "kn": "ಒಂದು ದಿನದ ಎಲ್ಲಾ ನಮೂದುಗಳು, ಸಂಘದ ಹಳೆಯ ರಿಜಿಸ್ಟರ್‌ನಂತೆಯೇ: ಪ್ರತಿ ಸಾಲು ನಗದಿನ ಎದುರಿನ ಶೀರ್ಷಿಕೆಯನ್ನು ಹೆಸರಿಸುತ್ತದೆ.",
      "hi": "एक दिन में हुआ सब कुछ, संस्था के पुराने रजिस्टर की तरह: हर पंक्ति नकद के सामने वाले शीर्ष का नाम बताती है।"
    },
    "body": "Everything passed on one day, laid out the way the society’s old register does it: each line names the head OPPOSITE the cash. So money taken at the counter shows as a credit on the head it was received for, and money paid out shows as a debit.\n\n**Where the figures come from:** The journal entries dated that day, at the branch selected above.\n\n## What each part means\n- **Receipt**: Money the society received. Shown as a credit on the head named on that line.\n- **Payment**: Money the society paid out. Shown as a debit on the head named.\n- **C (contra)**: Marks an entry that never passed through the cash drawer — money moved between the society’s own accounts. These are totalled separately so the cash figures stay true.\n- **The cash panel**: Opening + receipts − payments = closing, and that closing figure must equal the cash head’s own balance in the ledger. It is a daily proof of the drawer.\n- **Ledg. Code and A/c No.**: The ledger head’s number, and — where the line concerns one member — that member’s account number. Head-level lines have no account number.",
    "bodyI18n": {
      "kn": "ಒಂದು ದಿನದ ಎಲ್ಲಾ ನಮೂದುಗಳು, ಸಂಘದ ಹಳೆಯ ರಿಜಿಸ್ಟರ್‌ನಂತೆಯೇ: ಪ್ರತಿ ಸಾಲು ನಗದಿನ ಎದುರಿನ ಶೀರ್ಷಿಕೆಯನ್ನು ಹೆಸರಿಸುತ್ತದೆ.\n\n**ಅಂಕಿಗಳು ಎಲ್ಲಿಂದ ಬರುತ್ತವೆ:** ಆ ದಿನಾಂಕದ ಜರ್ನಲ್ ನಮೂದುಗಳು, ಮೇಲೆ ಆಯ್ಕೆ ಮಾಡಿದ ಶಾಖೆಯಲ್ಲಿ.\n\n## ಪ್ರತಿ ಭಾಗದ ಅರ್ಥ\n- **ಜಮಾ**: ಸಂಘ ಸ್ವೀಕರಿಸಿದ ಹಣ. ಹೆಸರಿಸಿದ ಶೀರ್ಷಿಕೆಯ ಮೇಲೆ ಕ್ರೆಡಿಟ್ ಆಗಿ ಕಾಣಿಸುತ್ತದೆ.\n- **ಪಾವತಿ**: ಸಂಘ ಪಾವತಿಸಿದ ಹಣ. ಹೆಸರಿಸಿದ ಶೀರ್ಷಿಕೆಯ ಮೇಲೆ ಡೆಬಿಟ್.\n- **C (ಹೊಂದಾಣಿಕೆ)**: ನಗದು ಪೆಟ್ಟಿಗೆಯ ಮೂಲಕ ಹೋಗದ ನಮೂದು — ಸಂಘದ ಸ್ವಂತ ಖಾತೆಗಳ ನಡುವಿನ ವರ್ಗಾವಣೆ. ನಗದಿನ ಲೆಕ್ಕ ಸರಿಯಾಗಿರಲು ವಿವರವಾಗಿ ಲೆಕ್ಕ ಮಾಡಲಾಗುತ್ತದೆ.\n- **ನಗದಿನ ವಿಭಾಗ**: ಆರಂಭ + ಜಮಾ − ಪಾವತಿ = ಅಂತ್ಯ. ಈ ಅಂತ್ಯ ಶಿಲ್ಕು ನಗದು ಶೀರ್ಷಿಕೆಯ ಶಿಲ್ಕಿಗೆ ಸಮವಾಗಿರಬೇಕು.\n- **ಶೀರ್ಷಿಕೆ ಸಂಕೇತ ಮತ್ತು ಖಾತೆ ಸಂ.**: ಶೀರ್ಷಿಕೆಯ ಸಂಖ್ಯೆ, ಮತ್ತು ಸಾಲು ಒಬ್ಬ ಸದಸ್ಯರದ್ದಾದರೆ ಆ ಖಾತೆ ಸಂಖ್ಯೆ.",
      "hi": "एक दिन में हुआ सब कुछ, संस्था के पुराने रजिस्टर की तरह: हर पंक्ति नकद के सामने वाले शीर्ष का नाम बताती है। इसलिए काउंटर पर लिया पैसा उस शीर्ष पर जमा दिखता है जिसके लिए लिया गया, और दिया गया पैसा नामे दिखता है।\n\n**आँकड़े कहाँ से आते हैं:** उस दिन की जर्नल प्रविष्टियाँ, ऊपर चुनी गई शाखा में।\n\n## हर हिस्से का मतलब\n- **प्राप्ति**: संस्था को मिला पैसा। उस पंक्ति के शीर्ष पर जमा के रूप में दिखता है।\n- **भुगतान**: संस्था ने जो पैसा दिया। उस शीर्ष पर नामे के रूप में दिखता है।\n- **C (कॉन्ट्रा)**: ऐसी प्रविष्टि जो कभी नकद दराज़ से नहीं गुज़री — संस्था के अपने खातों के बीच चला पैसा। इनका जोड़ अलग रखा जाता है ताकि नकद के आँकड़े सही रहें।\n- **नकद पैनल**: शुरुआती + प्राप्ति − भुगतान = अंतिम, और वह अंतिम आँकड़ा बहीखाते में नकद शीर्ष के अपने शेष के बराबर होना चाहिए। यह दराज़ का रोज़ का प्रमाण है।\n- **खाता कोड और खाता संख्या**: खाता शीर्ष की संख्या, और — जहाँ पंक्ति किसी एक सदस्य की हो — उस सदस्य की खाता संख्या। शीर्ष-स्तर की पंक्तियों में खाता संख्या नहीं होती।"
    }
  },
  {
    "slug": "ledger-cash-bank",
    "category": "LEDGER",
    "sortOrder": 120,
    "tags": "ledger cash & bank cash bank",
    "title": {
      "en": "Ledger: Cash & Bank",
      "kn": "ಲೆಡ್ಜರ್: ನಗದು ಮತ್ತು ಬ್ಯಾಂಕ್",
      "hi": "लेजर: नकद और बैंक"
    },
    "summary": {
      "en": "Where the society's own money physically sits: the notes in the drawer, and the balances it holds with the apex or district central bank.",
      "kn": "ಸಂಘದ ಸ್ವಂತ ಹಣ ಎಲ್ಲಿದೆ ಎಂಬುದು: ಪೆಟ್ಟಿಯಲ್ಲಿನ ನಗದು, ಮತ್ತು ಅಪೆಕ್ಸ್ ಅಥವಾ ಜಿಲ್ಲಾ ಕೇಂದ್ರ ಬ್ಯಾಂಕಿನಲ್ಲಿನ ಶಿಲ್ಕು.",
      "hi": "संस्था का अपना पैसा असल में कहाँ है: दराज़ के नोट, और शीर्ष या ज़िला केंद्रीय बैंक में रखे शेष।"
    },
    "body": "Where the society's own money physically sits: the notes in the drawer, and the balances it holds with the apex or district central bank. Moving money between the two is a contra voucher — nothing is earned and no member is involved, which is why the day book counts it apart from money taken over the counter.\n\n**Where the figures come from:** The journal itself: Cash in Hand and every bank head, at the branch selected above.\n\n## What each part means\n- **Cash in hand**: What the drawer should hold right now. Every counter receipt in cash adds to it and every cash payment takes from it, so it is the figure a branch counts against at close of day.\n- **At the bank**: The society's balance with each institution it banks with. Money reaches it when cash is deposited, when a member pays in by NEFT/RTGS/UPI, or when an investment matures back into the account.\n- **Bank the cash**: Cash leaves the drawer for the bank. Posts Dr the bank head, Cr Cash in Hand. Refused if the drawer does not hold it — cash cannot go below nothing.\n- **Draw cash**: Cash comes back from the bank for the counter. Posts Dr Cash in Hand, Cr the bank head. Refused if the bank head does not hold it: an overdrawn bank balance is a borrowing, and belongs under its own head on the other side of the balance sheet.\n- **Challan / slip number**: The bank's own reference for the deposit or withdrawal. It is what somebody matches against the bank statement later, so it is worth entering.",
    "bodyI18n": {
      "kn": "ಸಂಘದ ಸ್ವಂತ ಹಣ ಎಲ್ಲಿದೆ ಎಂಬುದು: ಪೆಟ್ಟಿಯಲ್ಲಿನ ನಗದು, ಮತ್ತು ಅಪೆಕ್ಸ್ ಅಥವಾ ಜಿಲ್ಲಾ ಕೇಂದ್ರ ಬ್ಯಾಂಕಿನಲ್ಲಿನ ಶಿಲ್ಕು. ಈ ಎರಡರ ನಡುವೆ ಹಣ ವರ್ಗಾವಣೆ ಮಾಡಿದರೆ ಅದು ಕಾಂಟ್ರಾ ವಿವರಣೆ.\n\n**ಅಂಕಿಗಳು ಎಲ್ಲಿಂದ ಬರುತ್ತವೆ:** ಲೆಕ್ಕಪತ್ರವೇ: ನಗದು ಶಿಲ್ಕು ಮತ್ತು ಎಲ್ಲಾ ಬ್ಯಾಂಕ್ ಶೀರ್ಷಿಕೆಗಳು.\n\n## ಪ್ರತಿ ಭಾಗದ ಅರ್ಥ\n- **ನಗದು ಶಿಲ್ಕು**: ಸದ್ಯ ಪೆಟ್ಟಿಯಲ್ಲಿ ಇರಬೇಕಾದ ಮೊತ್ತ. ದಿನದ ಕೊನೆಯಲ್ಲಿ ಶಾಖೆ ಎಣಿಸುವ ಸಂಖ್ಯೆ ಇದೇ.\n- **ಬ್ಯಾಂಕಿನಲ್ಲಿ**: ಸಂಘವು ವ್ಯವಹರಿಸುವ ಪ್ರತಿ ಸಂಸ್ಥೆಯಲ್ಲಿನ ಶಿಲ್ಕು. ನಗದು ಜಮಾ ಮಾಡಿದಾಗ ಅಥವಾ ಸದಸ್ಯರು NEFT/RTGS/UPI ಮೂಲಕ ಪಾವತಿಸಿದಾಗ ಇಲ್ಲಿ ಹಣ ಸೇರುತ್ತದೆ.\n- **ನಗದನ್ನು ಬ್ಯಾಂಕಿಗೆ ಜಮಾ ಮಾಡಿ**: ನಗದು ಪೆಟ್ಟಿಯಿಂದ ಬ್ಯಾಂಕಿಗೆ ಹೋಗುತ್ತದೆ. ಪೆಟ್ಟಿಯಲ್ಲಿ ಇಲ್ಲದಿದ್ದರೆ ನಿರಾಕರಿಸಲಾಗುತ್ತದೆ.\n- **ನಗದು ತೆಗೆದುಕೊಳ್ಳಿ**: ಬ್ಯಾಂಕಿನಿಂದ ನಗದು ಪೆಟ್ಟಿಗೆ ಬರುತ್ತದೆ. ಬ್ಯಾಂಕ್ ಶಿಲ್ಕಿಗಿಂತ ಹೆಚ್ಚಿದ್ದರೆ ನಿರಾಕರಿಸಲಾಗುತ್ತದೆ.\n- **ಚಲಾನ್ / ರಸೀದಿ ಸಂಖ್ಯೆ**: ಬ್ಯಾಂಕಿನ ಸ್ವಂತ ಉಲ್ಲೇಖ. ನಂತರ ಬ್ಯಾಂಕ್ ಸ್ಟೇಟ್‌ಮೆಂಟ್‌ಗೆ ಹೊಂದಿಸಲು ಇದೇ ಬಳಸಲಾಗುತ್ತದೆ.",
      "hi": "संस्था का अपना पैसा असल में कहाँ है: दराज़ के नोट, और शीर्ष या ज़िला केंद्रीय बैंक में रखे शेष। दोनों के बीच पैसा ले जाना कॉन्ट्रा वाउचर है — कुछ कमाया नहीं जाता और कोई सदस्य शामिल नहीं, इसलिए रोज़नामचा इसे काउंटर पर लिए पैसे से अलग गिनता है।\n\n**आँकड़े कहाँ से आते हैं:** खुद जर्नल: हाथ में नकद और हर बैंक शीर्ष, ऊपर चुनी गई शाखा में।\n\n## हर हिस्से का मतलब\n- **हाथ में नकद**: अभी दराज़ में कितना होना चाहिए। काउंटर पर हर नकद प्राप्ति इसे बढ़ाती है और हर नकद भुगतान घटाता है, इसलिए दिन के अंत में शाखा इसी आँकड़े से गिनती मिलाती है।\n- **बैंक में**: हर उस संस्था में संस्था का शेष जहाँ उसका खाता है। पैसा तब पहुँचता है जब नकद जमा होता है, जब कोई सदस्य NEFT/RTGS/UPI से भुगतान करता है, या जब कोई निवेश परिपक्व होकर खाते में आता है।\n- **नकद बैंक में जमा करें**: नकद दराज़ से बैंक जाता है। बैंक शीर्ष नामे, हाथ में नकद जमा दर्ज होता है। दराज़ में उतना न हो तो मना किया जाता है — नकद शून्य से नीचे नहीं जा सकता।\n- **नकद निकालें**: काउंटर के लिए नकद बैंक से वापस आता है। हाथ में नकद नामे, बैंक शीर्ष जमा दर्ज होता है। बैंक शीर्ष में उतना न हो तो मना किया जाता है: बैंक का ओवरड्रॉ शेष उधार है, और तुलन पत्र की दूसरी ओर अपने शीर्ष में आता है।\n- **चालान / पर्ची संख्या**: जमा या निकासी का बैंक का अपना संदर्भ। बाद में बैंक विवरण से मिलाने में यही काम आता है, इसलिए इसे भरना उपयोगी है।"
    }
  },
  {
    "slug": "ledger-schedules",
    "category": "LEDGER",
    "sortOrder": 125,
    "tags": "ledger schedules schedules",
    "title": {
      "en": "Ledger: Schedules",
      "kn": "ಲೆಡ್ಜರ್: ಅನುಸೂಚಿಗಳು",
      "hi": "लेजर: अनुसूचियाँ"
    },
    "summary": {
      "en": "The detail sitting behind a single line of the balance sheet.",
      "kn": "ತಾಳೆಪಟ್ಟಿಯ ಒಂದು ಸಾಲಿನ ಹಿಂದಿನ ವಿವರ.",
      "hi": "तुलन पत्र की एक पंक्ति के पीछे का ब्योरा।"
    },
    "body": "The detail sitting behind a single line of the balance sheet. Five views of the same evidence, depending on the question being asked.\n\n**Where the figures come from:** The same postings as every other tab, grouped differently. Nothing here is a separate set of figures.\n\n## What each part means\n- **Summary**: Every head with its balance — the quickest way to find which head a figure lives on.\n- **Schedule**: The member accounts sitting under one control head, which is what proves that head’s balance.\n- **Ledger Details**: One head’s own statement: opening balance, every movement in order, closing balance. This is the view to use when asked \"where did this figure come from\".\n- **Subsidiary Day Book**: One head’s movements on one day, rather than the whole society’s.\n- **By institution**: Everything held with, or owed to, one other bank or society — the balance, the deposit placed, the shares held and the interest, gathered in one place.\n- **Natural side (DR / CR)**: Each head is shown in its natural direction: assets and expenditure are debit-natured, liabilities and income are credit-natured. So a positive number always means \"more of whatever this head is\", never a minus sign to decode.",
    "bodyI18n": {
      "kn": "ತಾಳೆಪಟ್ಟಿಯ ಒಂದು ಸಾಲಿನ ಹಿಂದಿನ ವಿವರ. ಒಂದೇ ಸಾಕ್ಷ್ಯದ ಐದು ನೋಟಗಳು.\n\n**ಅಂಕಿಗಳು ಎಲ್ಲಿಂದ ಬರುತ್ತವೆ:** ಇತರ ಟ್ಯಾಬ್‌ಗಳಂತೆಯೇ ಅದೇ ನಮೂದುಗಳು, ಬೇರೆ ರೀತಿಯಲ್ಲಿ ಗುಂಪು ಮಾಡಲಾಗಿದೆ.\n\n## ಪ್ರತಿ ಭಾಗದ ಅರ್ಥ\n- **ಸಾರಾಂಶ**: ಪ್ರತಿ ಶೀರ್ಷಿಕೆ ಮತ್ತು ಅದರ ಶಿಲ್ಕು.\n- **ಅನುಸೂಚಿ**: ಒಂದು ನಿಯಂತ್ರಣ ಶೀರ್ಷಿಕೆಯ ಕೆಳಗಿನ ಸದಸ್ಯರ ಖಾತೆಗಳು.\n- **ಶೀರ್ಷಿಕೆ ವಿವರ**: ಒಂದು ಶೀರ್ಷಿಕೆಯ ಸ್ವಂತ ವಿವರಣಪತ್ರ: ಆರಂಭ, ಪ್ರತಿ ಚಲನೆ, ಅಂತ್ಯ ಶಿಲ್ಕು.\n- **ಉಪ-ದಿನಚರಿ**: ಒಂದು ಶೀರ್ಷಿಕೆಯ ಒಂದು ದಿನದ ಚಲನೆಗಳು.\n- **ಸಂಸ್ಥೆಯ ಪ್ರಕಾರ**: ಒಂದು ಬ್ಯಾಂಕು ಅಥವಾ ಸಂಘದೊಂದಿಗಿನ ಸಂಪೂರ್ಣ ಸ್ಥಿತಿ ಒಂದೇ ಕಡೆ.\n- **ಸ್ವಾಭಾವಿಕ ಬದಿ (DR / CR)**: ಪ್ರತಿ ಶೀರ್ಷಿಕೆ ಅದರ ಸ್ವಾಭಾವಿಕ ದಿಕ್ಕಿನಲ್ಲಿ ತೋರಿಸಲಾಗುತ್ತದೆ, ಅದರಿಂದ ಧನಾತ್ಮಕ ಸಂಖ್ಯೆ ಯಾವಾಗಲೂ \"ಹೆಚ್ಚು\" ಎಂದೇ ಅರ್ಥ.",
      "hi": "तुलन पत्र की एक पंक्ति के पीछे का ब्योरा। एक ही सबूत के पाँच रूप, सवाल के अनुसार।\n\n**आँकड़े कहाँ से आते हैं:** वही प्रविष्टियाँ जो बाकी हर टैब में हैं, अलग तरह से समूहबद्ध। यहाँ आँकड़ों का कोई अलग सेट नहीं है।\n\n## हर हिस्से का मतलब\n- **सारांश**: हर शीर्ष उसके शेष के साथ — कोई आँकड़ा किस शीर्ष पर है, यह जानने का सबसे तेज़ तरीका।\n- **अनुसूची**: एक नियंत्रण शीर्ष के नीचे के सदस्य खाते, जो उस शीर्ष का शेष साबित करते हैं।\n- **बहीखाता विवरण**: एक शीर्ष का अपना विवरण: शुरुआती शेष, क्रम से हर आवाजाही, अंतिम शेष। जब पूछा जाए \"यह आँकड़ा कहाँ से आया\", तो यही देखें।\n- **सहायक रोज़नामचा**: एक दिन में एक शीर्ष की आवाजाही, पूरी संस्था की नहीं।\n- **संस्था के अनुसार**: किसी एक दूसरे बैंक या संस्था के पास रखा या उसे देय सब कुछ — शेष, रखी जमा, धारित शेयर और ब्याज, एक जगह।\n- **स्वाभाविक पक्ष (नामे / जमा)**: हर शीर्ष अपनी स्वाभाविक दिशा में दिखाया जाता है: परिसंपत्तियाँ और व्यय नामे स्वभाव के, देनदारियाँ और आय जमा स्वभाव के। इसलिए धनात्मक संख्या का मतलब हमेशा \"इस शीर्ष का और अधिक\" होता है, कोई ऋण चिह्न समझना नहीं पड़ता।"
    }
  },
  {
    "slug": "ledger-chart",
    "category": "LEDGER",
    "sortOrder": 130,
    "tags": "ledger chart of accounts chart",
    "title": {
      "en": "Ledger: Chart of Accounts",
      "kn": "ಲೆಡ್ಜರ್: ಖಾತೆಗಳ ಪಟ್ಟಿ",
      "hi": "लेजर: खातों का चार्ट"
    },
    "summary": {
      "en": "The list of ledger heads themselves — the society’s own chart of accounts.",
      "kn": "ಶೀರ್ಷಿಕೆಗಳ ಪಟ್ಟಿ — ಸಂಘದ ಸ್ವಂತ ಖಾತೆಗಳ ಪಟ್ಟಿ.",
      "hi": "खुद खाता शीर्षों की सूची — संस्था का अपना खातों का चार्ट।"
    },
    "body": "The list of ledger heads themselves — the society’s own chart of accounts. Every figure anywhere else in this screen sits on one of these heads.\n\n**Where the figures come from:** Adopted from the platform’s shared catalogue, plus whatever the society has added for itself.\n\n## What each part means\n- **Code**: The head’s number. It is printed on the day book and read aloud by staff, so once a head has been posted to, its number is fixed.\n- **Heading**: The balance-sheet grouping a head sits under — Deposits, Loans and Advance, and so on. The heading decides where the head prints.\n- **Kind**: Standard is an ordinary head. Control means its balance must equal the member accounts beneath it. Cash is the drawer itself. Suspense is where an entry goes when its head cannot be worked out — so nothing is ever silently dropped.\n- **Numbers 1–199 and 200 upwards**: Numbers up to 199 belong to the shared catalogue and arrive identically at every society. The society numbers its own heads from 200 upwards.",
    "bodyI18n": {
      "kn": "ಶೀರ್ಷಿಕೆಗಳ ಪಟ್ಟಿ — ಸಂಘದ ಸ್ವಂತ ಖಾತೆಗಳ ಪಟ್ಟಿ. ಈ ಪರದೆಯ ಪ್ರತಿ ಸಂಖ್ಯೆಯೂ ಇವುಗಳಲ್ಲಿ ಒಂದರ ಮೇಲೆ ಕೂರುತ್ತದೆ.\n\n**ಅಂಕಿಗಳು ಎಲ್ಲಿಂದ ಬರುತ್ತವೆ:** ವೇದಿಕೆಯ ಹಂಚಿಕೆಯ ಕ್ಯಾಟಲಾಗಿನಿಂದ ಅಳವಡಿಸಿಕೊಂಡಿದುದು, ಜೊತೆಗೆ ಸಂಘ ತಾನೇ ಸೇರಿಸಿದವು.\n\n## ಪ್ರತಿ ಭಾಗದ ಅರ್ಥ\n- **ಸಂಕೇತ**: ಶೀರ್ಷಿಕೆಯ ಸಂಖ್ಯೆ. ದಿನಚರಿಯಲ್ಲಿ ಮುದ್ರಣವಾಗುವುದರಿಂದ, ಒಮ್ಮೆ ನಮೂದು ಆದ ಮೇಲೆ ಬದಲಾಗುವುದಿಲ್ಲ.\n- **ಶೀರ್ಷಿಕೆ ಗುಂಪು**: ತಾಳೆಪಟ್ಟಿಯಲ್ಲಿ ಶೀರ್ಷಿಕೆ ಎಲ್ಲಿ ಮುದ್ರಣವಾಗಬೇಕು ಎಂಬುದನ್ನು ಇದು ನಿರ್ಧರಿಸುತ್ತದೆ.\n- **ಪ್ರಕಾರ**: ಸಾಮಾನ್ಯ — ಸಾಧಾರಣ ಶೀರ್ಷಿಕೆ. ನಿಯಂತ್ರಣ — ಅದರ ಶಿಲ್ಕು ಕೆಳಗಿನ ಸದಸ್ಯರ ಖಾತೆಗಳಿಗೆ ಸಮವಾಗಬೇಕು. ನಗದು — ಪೆಟ್ಟಿಗೆಯೇ. ತಾತ್ಕಾಲಿಕ — ಶೀರ್ಷಿಕೆ ತಿಳಿಯದಿದ್ದಾಗ ನಮೂದು ಹೋಗುವ ಜಾಗ, ಅಷ್ಟೇ ಅಲ್ಲದೆ ಯಾವುದೂ ಮೈಸುವುದಿಲ್ಲ.\n- **ಸಂಖ್ಯೆ 1–199 ಮತ್ತು 200 ರಿಂದ ಮುಂದೆ**: 199 ರವರೆಗಿನ ಸಂಖ್ಯೆಗಳು ಹಂಚಿಕೆಯ ಕ್ಯಾಟಲಾಗಿನವು, ಪ್ರತಿ ಸಂಘಕ್ಕೂ ಒಂದೇ ರೀತಿ. ಸಂಘ ತನ್ನ ಶೀರ್ಷಿಕೆಗಳನ್ನು 200 ರಿಂದ ಸಂಖ್ಯೆ ಮಾಡುತ್ತದೆ.",
      "hi": "खुद खाता शीर्षों की सूची — संस्था का अपना खातों का चार्ट। इस स्क्रीन पर कहीं भी हर आँकड़ा इन्हीं में से किसी शीर्ष पर होता है।\n\n**आँकड़े कहाँ से आते हैं:** प्लेटफ़ॉर्म की साझा सूची से अपनाया गया, साथ में जो संस्था ने अपने लिए जोड़ा।\n\n## हर हिस्से का मतलब\n- **कोड**: शीर्ष की संख्या। यह रोज़नामचे पर छपती है और कर्मचारी इसे बोलते हैं, इसलिए किसी शीर्ष में प्रविष्टि होने के बाद उसकी संख्या स्थिर हो जाती है।\n- **शीर्षक**: तुलन पत्र का वह समूह जिसके नीचे शीर्ष है — जमा, ऋण और अग्रिम, आदि। शीर्षक तय करता है कि शीर्ष कहाँ छपेगा।\n- **प्रकार**: सामान्य साधारण शीर्ष है। नियंत्रण का मतलब है कि उसका शेष नीचे के सदस्य खातों के बराबर होना चाहिए। नकद खुद दराज़ है। उचंत वह जगह है जहाँ प्रविष्टि तब जाती है जब उसका शीर्ष तय न हो सके — ताकि कुछ भी चुपचाप छूट न जाए।\n- **संख्याएँ 1–199 और 200 से आगे**: 199 तक की संख्याएँ साझा सूची की हैं और हर संस्था को एक जैसी मिलती हैं। संस्था अपने शीर्ष 200 से आगे गिनती है।"
    }
  },
  {
    "slug": "ledger-reconciliation",
    "category": "LEDGER",
    "sortOrder": 135,
    "tags": "ledger reconciliation reconciliation",
    "title": {
      "en": "Ledger: Reconciliation",
      "kn": "ಲೆಡ್ಜರ್: ಹೊಂದಾಣಿಕೆ",
      "hi": "लेजर: मिलान"
    },
    "summary": {
      "en": "The check that catches money going astray.",
      "kn": "ಹಣ ತಪ್ಪಿ ಹೊರಟುವುದನ್ನು ಹಿಡಿಯುವ ಪರಿಶೀಲನೆ.",
      "hi": "वह जाँच जो भटकते पैसे को पकड़ती है।"
    },
    "body": "The check that catches money going astray. For every control head it sets the ledger’s balance against the sum of the member accounts beneath it. They should be the same figure, arrived at two completely different ways.\n\n**Where the figures come from:** Ledger balance = the sum of (credit − debit) on that head’s journal lines. Member balance = the sum of the current balances on member accounts of that type. Loans are sign-flipped, being assets.\n\n## What each part means\n- **Ledger balance**: What the general ledger says the head holds, built up from the postings.\n- **Member balance**: What the member accounts themselves add up to, read from the accounts rather than the ledger.\n- **Difference**: Ledger balance minus member balance. It should be nil. Anything else is real money sitting somewhere it should not be.\n- **Unmapped account types**: An account type with no control head at all. It is not reconciled — it cannot be — and its postings land in Suspense meanwhile. Listed here so that \"no breaks\" never reads as assurance about a product line nobody is checking.",
    "bodyI18n": {
      "kn": "ಹಣ ತಪ್ಪಿ ಹೊರಟುವುದನ್ನು ಹಿಡಿಯುವ ಪರಿಶೀಲನೆ. ಪ್ರತಿ ನಿಯಂತ್ರಣ ಶೀರ್ಷಿಕೆಯ ಲೆಕ್ಕದ ಶಿಲ್ಕನ್ನು ಅದರ ಕೆಳಗಿನ ಸದಸ್ಯರ ಖಾತೆಗಳ ಮೊತ್ತದೊಂದಿಗೆ ಹೋಲಿಸುತ್ತದೆ.\n\n**ಅಂಕಿಗಳು ಎಲ್ಲಿಂದ ಬರುತ್ತವೆ:** ಲೆಕ್ಕದ ಶಿಲ್ಕು = ಆ ಶೀರ್ಷಿಕೆಯ ಸಾಲುಗಳ (ಕ್ರೆಡಿಟ್ − ಡೆಬಿಟ್) ಮೊತ್ತ. ಸದಸ್ಯರ ಶಿಲ್ಕು = ಆ ಪ್ರಕಾರದ ಖಾತೆಗಳ ಪ್ರಸ್ತುತ ಶಿಲ್ಕುಗಳ ಮೊತ್ತ.\n\n## ಪ್ರತಿ ಭಾಗದ ಅರ್ಥ\n- **ಲೆಕ್ಕದ ಶಿಲ್ಕು**: ನಮೂದುಗಳಿಂದ ನಿರ್ಮಿತವಾದ, ಸಾಮಾನ್ಯ ಲೆಕ್ಕಪುಸ್ತಕ ಹೇಳುವ ಶಿಲ್ಕು.\n- **ಸದಸ್ಯರ ಶಿಲ್ಕು**: ಸದಸ್ಯರ ಖಾತೆಗಳಿಂದಲೇ ನೇರವಾಗಿ ಸಂಗ್ರಹಿಸಿದ ಮೊತ್ತ.\n- **ವ್ಯತ್ಯಾಸ**: ಲೆಕ್ಕದ ಶಿಲ್ಕು ಮೈನಸ್ ಸದಸ್ಯರ ಶಿಲ್ಕು. ಶೂನ್ಯವಾಗಿರಬೇಕು. ಅಷ್ಟಿಲ್ಲದಿದ್ದರೆ ನಿಜವಾದ ಹಣ ಇರಬಾರದಲ್ಲಿ ಇದೆ.\n- **ನಿಯಂತ್ರಣವಿಲ್ಲದ ಪ್ರಕಾರಗಳು**: ಯಾವುದೇ ನಿಯಂತ್ರಣ ಶೀರ್ಷಿಕೆ ಇಲ್ಲದ ಖಾತೆ ಪ್ರಕಾರ. ಅದನ್ನು ಹೋಲಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ, ಮತ್ತು ಅದರ ನಮೂದುಗಳು ತಾತ್ಕಾಲಿಕ ಖಾತೆಗೆ ಹೋಗುತ್ತವೆ. \"ವ್ಯತ್ಯಾಸವಿಲ್ಲ\" ಎಂಬುದು ತಪ್ಪು ಭರವಸೆ ಕೊಡದಂತೆ ಇಲ್ಲಿ ತೋರಿಸಲಾಗಿದೆ.",
      "hi": "वह जाँच जो भटकते पैसे को पकड़ती है। हर नियंत्रण शीर्ष के लिए यह बहीखाते के शेष को उसके नीचे के सदस्य खातों के जोड़ से मिलाती है। दोनों अलग-अलग तरीकों से निकले एक ही आँकड़े होने चाहिए।\n\n**आँकड़े कहाँ से आते हैं:** बहीखाता शेष = उस शीर्ष की जर्नल पंक्तियों पर (जमा − नामे) का जोड़। सदस्य शेष = उस प्रकार के सदस्य खातों के चालू शेष का जोड़। ऋण परिसंपत्ति होने से उनका चिह्न उलटा जाता है।\n\n## हर हिस्से का मतलब\n- **बहीखाता शेष**: सामान्य बहीखाता के अनुसार शीर्ष में क्या है, प्रविष्टियों से बना।\n- **सदस्य शेष**: सदस्य खातों का अपना जोड़, बहीखाते से नहीं बल्कि खातों से पढ़ा गया।\n- **अंतर**: बहीखाता शेष घटा सदस्य शेष। यह शून्य होना चाहिए। कुछ और है तो असली पैसा कहीं ऐसी जगह है जहाँ उसे नहीं होना चाहिए।\n- **बिना शीर्ष वाले खाता प्रकार**: ऐसा खाता प्रकार जिसका कोई नियंत्रण शीर्ष नहीं। इसका मिलान नहीं होता — हो ही नहीं सकता — और इसकी प्रविष्टियाँ तब तक उचंत में जाती हैं। यहाँ इसलिए दिखाया गया है ताकि \"कोई अंतर नहीं\" को ऐसी उत्पाद श्रेणी के बारे में भरोसा न समझा जाए जिसे कोई जाँच ही नहीं रहा।"
    }
  },
  {
    "slug": "ledger-vouchers",
    "category": "LEDGER",
    "sortOrder": 140,
    "tags": "ledger approvals vouchers",
    "title": {
      "en": "Ledger: Approvals",
      "kn": "ಲೆಡ್ಜರ್: ಅನುಮೋದನೆಗಳು",
      "hi": "लेजर: अनुमोदन"
    },
    "summary": {
      "en": "The things on this screen that are waiting on a person.",
      "kn": "ಈ ಪರದೆಯಲ್ಲಿ ವ್ಯಕ್ತಿಯ ನಿರ್ಧಾರಕ್ಕಾಗಿ ಕಾಯುತ್ತಿರುವವು.",
      "hi": "इस स्क्रीन पर वे चीज़ें जो किसी व्यक्ति की प्रतीक्षा में हैं।"
    },
    "body": "The things on this screen that are waiting on a person. Hand-entered vouchers needing a second pair of eyes, and branches asking the bank for a new ledger head.\n\n**Where the figures come from:** Nothing here has touched the books yet. A voucher becomes a journal entry only when somebody approves it.\n\n## What each part means\n- **Voucher request**: An entry somebody keyed by hand — rent, salaries, an apex-bank movement — held until a second person passes it. Nobody can approve their own.\n- **Head request**: A branch asking for a ledger head it needs. The branch describes what and why; the bank decides and assigns the number, because numbering is bank-wide policy.\n- **Waiting on**: Who the item is with. A branch routes its vouchers to the people named in its own approval table.",
    "bodyI18n": {
      "kn": "ಈ ಪರದೆಯಲ್ಲಿ ವ್ಯಕ್ತಿಯ ನಿರ್ಧಾರಕ್ಕಾಗಿ ಕಾಯುತ್ತಿರುವವು. ಕೈಯಿಂದ ನಮೂದಿಸಿದ ವೌಚರ್‌ಗಳು ಮತ್ತು ಶಾಖೆಗಳ ಶೀರ್ಷಿಕೆ ಕೋರಿಕೆಗಳು.\n\n**ಅಂಕಿಗಳು ಎಲ್ಲಿಂದ ಬರುತ್ತವೆ:** ಇಲ್ಲಿನ ಯಾವುದೂ ಇನ್ನೂ ಪುಸ್ತಕಕ್ಕೆ ಸೇರಿಲ್ಲ. ಯಾರಾದರೂ ಒಪ್ಪಿದಾಗ ಮಾತ್ರ ವೌಚರ್ ಜರ್ನಲ್ ನಮೂದಾಗುತ್ತದೆ.\n\n## ಪ್ರತಿ ಭಾಗದ ಅರ್ಥ\n- **ವೌಚರ್ ಕೋರಿಕೆ**: ಕೈಯಿಂದ ನಮೂದಿಸಿದ ನಮೂದು — ಬಾಡಿಗೆ, ಸಂಬಳ, ಅಪೆಕ್ಸ್ ಬ್ಯಾಂಕು ವ್ಯವಹಾರ. ಯಾರೂ ತಮ್ಮದೇ ವೌಚರ್ ಅನುಮೋದಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ.\n- **ಶೀರ್ಷಿಕೆ ಕೋರಿಕೆ**: ಶಾಖೆ ತನಗೆ ಬೇಕಾದ ಶೀರ್ಷಿಕೆಯನ್ನು ಕೇಳುವುದು. ಸಂಖ್ಯೆಯನ್ನು ಬ್ಯಾಂಕ್ ನಿಗದಿಪಡಿಸುತ್ತದೆ.\n- **ಯಾರ ಬಳಿ**: ಈ ಅಂಶ ಯಾರ ಬಳಿ ಕಾಯುತ್ತಿದೆ ಎಂಬುದು.",
      "hi": "इस स्क्रीन पर वे चीज़ें जो किसी व्यक्ति की प्रतीक्षा में हैं। हाथ से भरे वाउचर जिन्हें दूसरे व्यक्ति की जाँच चाहिए, और शाखाएँ जो बैंक से नया खाता शीर्ष माँग रही हैं।\n\n**आँकड़े कहाँ से आते हैं:** यहाँ की किसी चीज़ ने अभी किताबों को नहीं छुआ। वाउचर तभी जर्नल प्रविष्टि बनता है जब कोई उसका अनुमोदन करे।\n\n## हर हिस्से का मतलब\n- **वाउचर अनुरोध**: किसी ने हाथ से भरी प्रविष्टि — किराया, वेतन, शीर्ष बैंक की आवाजाही — जो दूसरे व्यक्ति के पास करने तक रुकी रहती है। कोई अपना खुद का अनुमोदन नहीं कर सकता।\n- **शीर्ष अनुरोध**: कोई शाखा अपने लिए ज़रूरी खाता शीर्ष माँग रही है। शाखा बताती है क्या और क्यों; बैंक तय करता है और संख्या देता है, क्योंकि संख्या देना पूरे बैंक की नीति है।\n- **किसके पास**: यह किसके पास है। शाखा अपने वाउचर अपनी अनुमोदन सारणी में दिए लोगों को भेजती है।"
    }
  },
  {
    "slug": "ledger-periods",
    "category": "LEDGER",
    "sortOrder": 145,
    "tags": "ledger closing periods",
    "title": {
      "en": "Ledger: Closing",
      "kn": "ಲೆಡ್ಜರ್: ಮುಕ್ತಾಯ",
      "hi": "लेजर: समापन"
    },
    "summary": {
      "en": "Locking the books.",
      "kn": "ಪುಸ್ತಕಗಳನ್ನು ಬೀಗುವುದು.",
      "hi": "किताबें बंद करना।"
    },
    "body": "Locking the books. Closing a day, a month or a year declares it final: after that, nothing can be posted on or before that date without deliberately reopening it — on the record.\n\n**Where the figures come from:** A close writes a lock at its end date. Every posting path in the app checks that lock before it writes anything.\n\n## What each part means\n- **Closing a period**: Says \"these books are final up to here\". A period can only be closed once it has actually ended.\n- **What the lock does**: Refuses any entry dated on or before the closed date — from the counter, from a voucher, and from the automatic jobs alike. A correction is posted into the OPEN period instead, with its value date recorded, which is what an auditor expects to see.\n- **Year end**: Closing a YEAR also works out the net profit and posts the appropriation entry that carries it into the reserves.\n- **Reopening**: Possible, and deliberately conspicuous: it is recorded with a reason and shown as reopened thereafter.",
    "bodyI18n": {
      "kn": "ಪುಸ್ತಕಗಳನ್ನು ಬೀಗುವುದು. ದಿನ, ತಿಂಗಳು ಅಥವಾ ವರ್ಷವನ್ನು ಮುಚ್ಚಿದರೆ, ಆ ದಿನಾಂಕದ ವರೆಗೆ ಯಾವುದೇ ನಮೂದು ಸೇರಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ.\n\n**ಅಂಕಿಗಳು ಎಲ್ಲಿಂದ ಬರುತ್ತವೆ:** ಮುಚ್ಚುವಿಕೆ ಅದರ ಅಂತ್ಯ ದಿನಾಂಕದಲ್ಲಿ ಬೀಗ ಬರೆಯುತ್ತದೆ. ಪ್ರತಿ ನಮೂದು ಮಾರ್ಗವೂ ಅದನ್ನು ಪರಿಶೀಲಿಸುತ್ತದೆ.\n\n## ಪ್ರತಿ ಭಾಗದ ಅರ್ಥ\n- **ಅವಧಿ ಮುಚ್ಚುವುದು**: \"ಈ ಪುಸ್ತಕಗಳು ಇಲ್ಲಿವರೆಗೆ ಅಂತಿಮ\" ಎಂದು ಹೇಳುವುದು. ಅವಧಿ ಮುಗಿದ ನಂತರವೇ ಮುಚ್ಚಲು ಸಾಧ್ಯ.\n- **ಬೀಗ ಏನು ಮಾಡುತ್ತದೆ**: ಮುಚ್ಚಿದ ದಿನಾಂಕದ ಅಥವಾ ಅದಕ್ಕಿಂತ ಮೊದಲಿನ ಯಾವುದೇ ನಮೂದನ್ನು ನಿರಾಕರಿಸುತ್ತದೆ. ತಿದ್ದುಪಡಿಯನ್ನು ತೆರೆದಿರುವ ಅವಧಿಯಲ್ಲಿ ಹಾಕಲಾಗುತ್ತದೆ.\n- **ವರ್ಷಾಂತ್ಯ**: ವರ್ಷವನ್ನು ಮುಚ್ಚಿದರೆ ನಿವ್ವಳ ಲಾಭವನ್ನು ಲೆಕ್ಕ ಮಾಡಿ ಮೀಸಲಿಗೆ ವರ್ಗಾಯಿಸುವ ನಮೂದು ಹಾಕುತ್ತದೆ.\n- **ಮರುತೆರೆಯುವುದು**: ಸಾಧ್ಯ, ಮತ್ತು ಉದ್ದೇಶಪೂರ್ವಕವಾಗಿ ಎದ್ದು ಕಾಣುವಂತೆ: ಕಾರಣದೊಂದಿಗೆ ದಾಖಲಾಗಿ, ನಂತರ \"ಮರುತೆರೆದಿದೆ\" ಎಂದು ತೋರಿಸುತ್ತದೆ.",
      "hi": "किताबें बंद करना। किसी दिन, महीने या वर्ष को बंद करना उसे अंतिम घोषित करता है: उसके बाद उस तारीख या उससे पहले जानबूझकर फिर से खोले बिना कुछ दर्ज नहीं हो सकता — और वह भी रिकॉर्ड पर।\n\n**आँकड़े कहाँ से आते हैं:** समापन अपनी अंतिम तारीख पर ताला लगाता है। ऐप में प्रविष्टि का हर रास्ता कुछ भी लिखने से पहले वह ताला जाँचता है।\n\n## हर हिस्से का मतलब\n- **अवधि बंद करना**: बताता है \"ये किताबें यहाँ तक अंतिम हैं\"। अवधि तभी बंद की जा सकती है जब वह सच में खत्म हो चुकी हो।\n- **ताला क्या करता है**: बंद तारीख या उससे पहले की कोई भी प्रविष्टि मना करता है — काउंटर से, वाउचर से, और स्वचालित कामों से भी। सुधार खुली अवधि में उसकी मूल्य तारीख के साथ दर्ज होता है, जो लेखा परीक्षक देखना चाहते हैं।\n- **वर्ष का अंत**: वर्ष बंद करना शुद्ध लाभ भी निकालता है और विनियोग प्रविष्टि दर्ज करता है जो उसे आरक्षित निधियों में ले जाती है।\n- **फिर से खोलना**: संभव है, और जानबूझकर साफ़ दिखता है: कारण के साथ दर्ज होता है और उसके बाद \"फिर से खोला गया\" दिखता है।"
    }
  }
];
