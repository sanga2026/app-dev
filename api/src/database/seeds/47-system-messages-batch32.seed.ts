import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/** Thirty-second batch — Ledger: financial years and year-end adjustments. Same pattern as 1-31. */
const T = (en: string, kn: string, hi: string) => ({ en, kn, hi });
const C = 'LEDGER';
const MESSAGES: { code: string; category: string; texts: Record<string, string> }[] = [
  { code: 'LEDGER.FY_INVALID', category: C, texts: T('That is not a financial year (expected e.g. 2025-26).', 'ಅದು ಆರ್ಥಿಕ ವರ್ಷವಲ್ಲ (ಉದಾ. 2025-26).', 'यह वित्तीय वर्ष नहीं है (जैसे 2025-26)।') },
  { code: 'LEDGER.FY_NOT_IN_BOOKS', category: C, texts: T("FY {fy} is not one of these books' years.", 'ಆರ್ಥಿಕ ವರ್ಷ {fy} ಈ ಪುಸ್ತಕಗಳ ವರ್ಷಗಳಲ್ಲಿ ಇಲ್ಲ.', 'वित्तीय वर्ष {fy} इन खातों के वर्षों में नहीं है।') },
  { code: 'LEDGER.FY_CLOSED', category: C, texts: T('FY {fy} has been closed. A closed year cannot be adjusted; it can only be viewed.', 'ಆರ್ಥಿಕ ವರ್ಷ {fy} ಮುಚ್ಚಲಾಗಿದೆ. ಮುಚ್ಚಿದ ವರ್ಷವನ್ನು ಹೊಂದಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ; ನೋಡಲು ಮಾತ್ರ ಸಾಧ್ಯ.', 'वित्तीय वर्ष {fy} बंद हो चुका है। बंद वर्ष में समायोजन नहीं हो सकता; केवल देखा जा सकता है।') },
  { code: 'LEDGER.PERIOD_CLOSED', category: C, texts: T('The books are closed to {lockedUpTo}. Nothing dated {entryDate} can be posted.', 'ಪುಸ್ತಕಗಳನ್ನು {lockedUpTo} ವರೆಗೆ ಮುಚ್ಚಲಾಗಿದೆ. {entryDate} ದಿನಾಂಕದ ಯಾವುದನ್ನೂ ದಾಖಲಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ.', 'खाते {lockedUpTo} तक बंद हैं। {entryDate} की तारीख का कुछ भी दर्ज नहीं हो सकता।') },
  { code: 'LEDGER.ENTRY_IN_FUTURE', category: C, texts: T('A voucher cannot be dated {entryDate}, which is in the future.', 'ವೋಚರ್‌ಗೆ ಭವಿಷ್ಯದ ದಿನಾಂಕ {entryDate} ನೀಡಲು ಸಾಧ್ಯವಿಲ್ಲ.', 'वाउचर की तारीख {entryDate} नहीं हो सकती, यह भविष्य की है।') },
  { code: 'LEDGER.ENTRY_BEFORE_OPENING', category: C, texts: T('These books open on {openedOn}. Nothing can be dated {entryDate}.', 'ಈ ಪುಸ್ತಕಗಳು {openedOn} ರಂದು ಆರಂಭವಾಗುತ್ತವೆ. {entryDate} ದಿನಾಂಕ ನೀಡಲು ಸಾಧ್ಯವಿಲ್ಲ.', 'ये खाते {openedOn} को खुलते हैं। {entryDate} की तारीख नहीं दी जा सकती।') },
  { code: 'LEDGER.NOT_SET_UP', category: C, texts: T('This bank has no chart of accounts yet.', 'ಈ ಬ್ಯಾಂಕಿಗೆ ಇನ್ನೂ ಖಾತೆಗಳ ಪಟ್ಟಿ ಇಲ್ಲ.', 'इस बैंक का अभी खातों का चार्ट नहीं है।') },
  { code: 'LEDGER.VOUCHER_TOO_FEW_LINES', category: C, texts: T('A voucher needs at least two lines — something given and something received.', 'ವೋಚರ್‌ಗೆ ಕನಿಷ್ಠ ಎರಡು ಸಾಲುಗಳು ಬೇಕು — ಕೊಟ್ಟದ್ದು ಮತ್ತು ಪಡೆದದ್ದು.', 'वाउचर में कम से कम दो पंक्तियाँ चाहिए — दिया गया और पाया गया।') },
  { code: 'LEDGER.VOUCHER_TOO_MANY_LINES', category: C, texts: T('A voucher can have at most 200 lines.', 'ವೋಚರ್‌ನಲ್ಲಿ ಗರಿಷ್ಠ 200 ಸಾಲುಗಳು ಇರಬಹುದು.', 'वाउचर में अधिकतम 200 पंक्तियाँ हो सकती हैं।') },
  { code: 'LEDGER.AMOUNT_INVALID', category: C, texts: T('Every amount must be a positive number in rupees and paise (at most two decimals).', 'ಪ್ರತಿ ಮೊತ್ತವು ರೂಪಾಯಿ ಮತ್ತು ಪೈಸೆಯಲ್ಲಿ ಧನಾತ್ಮಕ ಸಂಖ್ಯೆಯಾಗಿರಬೇಕು (ಗರಿಷ್ಠ ಎರಡು ದಶಮಾಂಶ).', 'हर राशि रुपये और पैसे में धनात्मक संख्या होनी चाहिए (अधिकतम दो दशमलव)।') },
  { code: 'LEDGER.LINE_BOTH_SIDES', category: C, texts: T('A line is either a debit or a credit, not both.', 'ಒಂದು ಸಾಲು ಡೆಬಿಟ್ ಅಥವಾ ಕ್ರೆಡಿಟ್, ಎರಡೂ ಅಲ್ಲ.', 'एक पंक्ति या तो नामे है या जमा, दोनों नहीं।') },
  { code: 'LEDGER.VOUCHER_UNBALANCED', category: C, texts: T('This voucher is out of balance. Debits and credits must be equal to the paisa.', 'ಈ ವೋಚರ್ ಸಮತೋಲನದಲ್ಲಿಲ್ಲ. ಡೆಬಿಟ್ ಮತ್ತು ಕ್ರೆಡಿಟ್ ಪೈಸೆಯವರೆಗೆ ಸಮವಾಗಿರಬೇಕು.', 'यह वाउचर संतुलित नहीं है। नामे और जमा पैसे तक बराबर होने चाहिए।') },
  { code: 'LEDGER.VOUCHER_ZERO', category: C, texts: T('A voucher must move a non-zero amount.', 'ವೋಚರ್ ಶೂನ್ಯವಲ್ಲದ ಮೊತ್ತವನ್ನು ಹೊಂದಿರಬೇಕು.', 'वाउचर में शून्य से अधिक राशि होनी चाहिए।') },
  { code: 'LEDGER.VOUCHER_HEAD_UNAVAILABLE', category: C, texts: T('One of the ledger heads on this voucher no longer exists or has been deactivated.', 'ಈ ವೋಚರ್‌ನ ಒಂದು ಲೆಡ್ಜರ್ ಶೀರ್ಷಿಕೆ ಈಗ ಇಲ್ಲ ಅಥವಾ ನಿಷ್ಕ್ರಿಯಗೊಂಡಿದೆ.', 'इस वाउचर का एक खाता शीर्ष अब मौजूद नहीं है या निष्क्रिय है।') },
  { code: 'LEDGER.VOUCHER_ON_CONTROL_HEAD', category: C, texts: T('{heads} is a control head: its balance is the total of the member accounts beneath it, so it cannot be posted to by hand.', '{heads} ನಿಯಂತ್ರಣ ಶೀರ್ಷಿಕೆ: ಅದರ ಬಾಕಿ ಸದಸ್ಯರ ಖಾತೆಗಳ ಒಟ್ಟು, ಆದ್ದರಿಂದ ಕೈಯಾರೆ ದಾಖಲಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ.', '{heads} नियंत्रण शीर्ष है: इसकी शेष राशि सदस्य खातों का योग है, इसलिए हाथ से दर्ज नहीं हो सकता।') },
  { code: 'LEDGER.ADJUSTMENT_NOT_FOUND', category: C, texts: T('That adjustment was not found.', 'ಆ ಹೊಂದಾಣಿಕೆ ಕಂಡುಬಂದಿಲ್ಲ.', 'वह समायोजन नहीं मिला।') },
  { code: 'LEDGER.ADJUSTMENT_ENTRY_REQUIRED', category: C, texts: T('Choose the entry to change or remove.', 'ಬದಲಿಸಲು ಅಥವಾ ತೆಗೆಯಲು ನಮೂದನ್ನು ಆಯ್ಕೆಮಾಡಿ.', 'बदलने या हटाने के लिए प्रविष्टि चुनें।') },
  { code: 'LEDGER.ADJUSTMENT_ENTRY_NOT_FOUND', category: C, texts: T("No entry {ref} was found in this branch's books.", 'ಈ ಶಾಖೆಯ ಪುಸ್ತಕಗಳಲ್ಲಿ {ref} ನಮೂದು ಕಂಡುಬಂದಿಲ್ಲ.', 'इस शाखा के खातों में प्रविष्टि {ref} नहीं मिली।') },
  { code: 'LEDGER.ADJUSTMENT_ACTION_INVALID', category: C, texts: T('Choose add, change or remove.', 'ಸೇರಿಸು, ಬದಲಿಸು ಅಥವಾ ತೆಗೆ ಆಯ್ಕೆಮಾಡಿ.', 'जोड़ें, बदलें या हटाएँ चुनें।') },
  { code: 'LEDGER.ADJUSTMENT_REASON_REQUIRED', category: C, texts: T('Say why this adjustment is needed (at least a few words). The auditor reads it.', 'ಈ ಹೊಂದಾಣಿಕೆ ಏಕೆ ಬೇಕು ಎಂದು ತಿಳಿಸಿ (ಕೆಲವು ಪದಗಳಾದರೂ). ಲೆಕ್ಕಪರಿಶೋಧಕರು ಇದನ್ನು ಓದುತ್ತಾರೆ.', 'बताएँ कि यह समायोजन क्यों ज़रूरी है (कुछ शब्द)। लेखा परीक्षक इसे पढ़ते हैं।') },
  { code: 'LEDGER.ADJUSTMENT_ENTRY_OTHER_YEAR', category: C, texts: T('That entry is dated {entryDate}, outside FY {fy}.', 'ಆ ನಮೂದಿನ ದಿನಾಂಕ {entryDate}, ಆರ್ಥಿಕ ವರ್ಷ {fy} ಹೊರಗಿದೆ.', 'उस प्रविष्टि की तारीख {entryDate} है, जो वित्तीय वर्ष {fy} से बाहर है।') },
  { code: 'LEDGER.ADJUSTMENT_DATE_OTHER_YEAR', category: C, texts: T('The voucher date {entryDate} is outside FY {fy}.', 'ವೋಚರ್ ದಿನಾಂಕ {entryDate} ಆರ್ಥಿಕ ವರ್ಷ {fy} ಹೊರಗಿದೆ.', 'वाउचर की तारीख {entryDate} वित्तीय वर्ष {fy} से बाहर है।') },
  { code: 'LEDGER.ADJUSTMENT_NO_CHANGE', category: C, texts: T('The corrected voucher is the same as the original. Change at least one amount, head or the date.', 'ಸರಿಪಡಿಸಿದ ವೋಚರ್ ಮೂಲದಂತೆಯೇ ಇದೆ. ಕನಿಷ್ಠ ಒಂದು ಮೊತ್ತ, ಶೀರ್ಷಿಕೆ ಅಥವಾ ದಿನಾಂಕ ಬದಲಿಸಿ.', 'सुधारा गया वाउचर मूल जैसा ही है। कम से कम एक राशि, शीर्ष या तारीख बदलें।') },
  { code: 'LEDGER.ADJUSTMENT_REJECT_REASON_REQUIRED', category: C, texts: T('Say why you are sending it back, so it can be fixed.', 'ಸರಿಪಡಿಸಲು ಸಾಧ್ಯವಾಗುವಂತೆ ಏಕೆ ಹಿಂದಿರುಗಿಸುತ್ತಿದ್ದೀರಿ ಎಂದು ತಿಳಿಸಿ.', 'बताएँ कि आप इसे क्यों लौटा रहे हैं, ताकि इसे ठीक किया जा सके।') },
  { code: 'LEDGER.ADJUSTMENT_NOT_YOURS', category: C, texts: T('Only the person who raised an adjustment can withdraw it.', 'ಹೊಂದಾಣಿಕೆ ಸಲ್ಲಿಸಿದವರು ಮಾತ್ರ ಅದನ್ನು ಹಿಂಪಡೆಯಬಹುದು.', 'समायोजन केवल उसे दर्ज करने वाला ही वापस ले सकता है।') },
  { code: 'LEDGER.ADJUSTMENT_ALREADY_DECIDED', category: C, texts: T('That adjustment has already been decided.', 'ಆ ಹೊಂದಾಣಿಕೆಯ ಬಗ್ಗೆ ಈಗಾಗಲೇ ನಿರ್ಧರಿಸಲಾಗಿದೆ.', 'उस समायोजन पर पहले ही निर्णय हो चुका है।') },
  { code: 'LEDGER.ADJUSTMENT_SELF_APPROVAL', category: C, texts: T('You raised this adjustment, so somebody else has to decide it.', 'ಈ ಹೊಂದಾಣಿಕೆಯನ್ನು ನೀವೇ ಸಲ್ಲಿಸಿದ್ದೀರಿ, ಆದ್ದರಿಂದ ಬೇರೊಬ್ಬರು ನಿರ್ಧರಿಸಬೇಕು.', 'यह समायोजन आपने दर्ज किया है, इसलिए निर्णय कोई और करेगा।') },
  { code: 'LEDGER.ADJUSTMENT_NOT_APPROVER', category: C, texts: T('You are not an adjustment approver for this branch.', 'ನೀವು ಈ ಶಾಖೆಯ ಹೊಂದಾಣಿಕೆ ಅನುಮೋದಕರಲ್ಲ.', 'आप इस शाखा के समायोजन अनुमोदक नहीं हैं।') },
  { code: 'LEDGER.ADJUSTMENT_NO_APPROVER', category: C, texts: T('Nobody can approve adjustments for this branch yet. Ask the bank admin to name an approver.', 'ಈ ಶಾಖೆಯ ಹೊಂದಾಣಿಕೆಗಳನ್ನು ಅನುಮೋದಿಸಲು ಇನ್ನೂ ಯಾರೂ ಇಲ್ಲ. ಅನುಮೋದಕರನ್ನು ಹೆಸರಿಸಲು ಬ್ಯಾಂಕ್ ನಿರ್ವಾಹಕರನ್ನು ಕೇಳಿ.', 'इस शाखा के समायोजन को अभी कोई अनुमोदित नहीं कर सकता। बैंक व्यवस्थापक से अनुमोदक नामित करने को कहें।') },
  { code: 'LEDGER.ADJUSTMENT_APPROVER_NOT_ELIGIBLE', category: C, texts: T('That person cannot be named: they must be active, at this branch or the bank, and their role must allow approving adjustments.', 'ಆ ವ್ಯಕ್ತಿಯನ್ನು ಹೆಸರಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ: ಅವರು ಸಕ್ರಿಯರಾಗಿರಬೇಕು, ಈ ಶಾಖೆ ಅಥವಾ ಬ್ಯಾಂಕಿನಲ್ಲಿರಬೇಕು ಮತ್ತು ಅವರ ಪಾತ್ರ ಹೊಂದಾಣಿಕೆ ಅನುಮೋದನೆಗೆ ಅನುಮತಿಸಬೇಕು.', 'उस व्यक्ति को नामित नहीं किया जा सकता: वह सक्रिय हो, इस शाखा या बैंक में हो, और उसकी भूमिका समायोजन अनुमोदन की अनुमति दे।') },
  { code: 'LEDGER.ADJUSTMENT_APPROVER_NOT_FOUND', category: C, texts: T('That approver was not found.', 'ಆ ಅನುಮೋದಕರು ಕಂಡುಬಂದಿಲ್ಲ.', 'वह अनुमोदक नहीं मिला।') },
  { code: 'LEDGER.ADJUSTMENT_BRANCH_ONLY', category: C, texts: T("Adjustments are made by a branch, in that branch's own books. Sign in as the branch manager.", 'ಹೊಂದಾಣಿಕೆಗಳನ್ನು ಶಾಖೆಯೇ ತನ್ನ ಪುಸ್ತಕಗಳಲ್ಲಿ ಮಾಡುತ್ತದೆ. ಶಾಖಾ ವ್ಯವಸ್ಥಾಪಕರಾಗಿ ಸೈನ್ ಇನ್ ಮಾಡಿ.', 'समायोजन शाखा अपने ही खातों में करती है। शाखा प्रबंधक के रूप में साइन इन करें।') },
  { code: 'LEDGER.ADJUSTMENT_APPROVER_OWN_ROW', category: C, texts: T('You cannot add yourself or change your own approval limit. The bank admin does that.', 'ನಿಮ್ಮನ್ನು ನೀವೇ ಸೇರಿಸಲು ಅಥವಾ ನಿಮ್ಮ ಅನುಮೋದನೆ ಮಿತಿಯನ್ನು ಬದಲಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ. ಅದನ್ನು ಬ್ಯಾಂಕ್ ನಿರ್ವಾಹಕರು ಮಾಡುತ್ತಾರೆ.', 'आप स्वयं को नहीं जोड़ सकते और न अपनी स्वीकृति सीमा बदल सकते हैं। यह बैंक व्यवस्थापक करते हैं।') },
  { code: 'LEDGER.ADJUSTMENT_APPROVERS_BANK_ONLY', category: C, texts: T('The bank admin names who approves adjustments.', 'ಹೊಂದಾಣಿಕೆಗಳನ್ನು ಯಾರು ಅನುಮೋದಿಸಬೇಕು ಎಂದು ಬ್ಯಾಂಕ್ ನಿರ್ವಾಹಕರು ಹೆಸರಿಸುತ್ತಾರೆ.', 'समायोजन कौन अनुमोदित करेगा, यह बैंक व्यवस्थापक तय करते हैं।') },
  { code: 'LEDGER.ADJUST_ALREADY_REVERSED', category: C, texts: T('This entry has already been reversed, so there is nothing left to change.', 'ಈ ನಮೂದನ್ನು ಈಗಾಗಲೇ ಹಿಮ್ಮುಖಗೊಳಿಸಲಾಗಿದೆ, ಬದಲಿಸಲು ಏನೂ ಉಳಿದಿಲ್ಲ.', 'यह प्रविष्टि पहले ही उलटी जा चुकी है, बदलने को कुछ नहीं बचा।') },
  { code: 'LEDGER.ADJUST_IS_REVERSAL', category: C, texts: T('This entry is itself a reversal. Change the original entry instead.', 'ಈ ನಮೂದೇ ಒಂದು ಹಿಮ್ಮುಖ ನಮೂದು. ಬದಲಿಗೆ ಮೂಲ ನಮೂದನ್ನು ಬದಲಿಸಿ.', 'यह प्रविष्टि स्वयं एक उलट प्रविष्टि है। इसके बजाय मूल प्रविष्टि बदलें।') },
  { code: 'LEDGER.ADJUST_IS_OPENING', category: C, texts: T('Opening balances are not changed by an adjustment. Use Open the Books instead.', 'ಆರಂಭಿಕ ಬಾಕಿಗಳನ್ನು ಹೊಂದಾಣಿಕೆಯಿಂದ ಬದಲಿಸಲಾಗುವುದಿಲ್ಲ. ಬದಲಿಗೆ ಪುಸ್ತಕ ಆರಂಭಿಸಿ ಬಳಸಿ.', 'प्रारंभिक शेष समायोजन से नहीं बदलते। इसके बजाय खाते खोलें का उपयोग करें।') },
  { code: 'LEDGER.ADJUST_MEMBER_TXN', category: C, texts: T("This entry came from a member's account transaction. Correct it on that member's account so the member's balance and the books stay equal.", 'ಈ ನಮೂದು ಸದಸ್ಯರ ಖಾತೆ ವ್ಯವಹಾರದಿಂದ ಬಂದಿದೆ. ಸದಸ್ಯರ ಬಾಕಿ ಮತ್ತು ಪುಸ್ತಕಗಳು ಸಮವಾಗಿರಲು ಅದನ್ನು ಆ ಸದಸ್ಯರ ಖಾತೆಯಲ್ಲೇ ಸರಿಪಡಿಸಿ.', 'यह प्रविष्टि किसी सदस्य के खाते के लेन-देन से आई है। उसे उसी सदस्य के खाते में सुधारें ताकि सदस्य की शेष राशि और खाते बराबर रहें।') },
  { code: 'LEDGER.ADJUST_CONTROL_HEAD', category: C, texts: T("This entry moves a control head that must always equal the member accounts beneath it. Correct it on the member's own account instead.", 'ಈ ನಮೂದು ಸದಸ್ಯರ ಖಾತೆಗಳಿಗೆ ಸಮವಾಗಿರಬೇಕಾದ ನಿಯಂತ್ರಣ ಶೀರ್ಷಿಕೆಯನ್ನು ಬದಲಿಸುತ್ತದೆ. ಬದಲಿಗೆ ಸದಸ್ಯರ ಖಾತೆಯಲ್ಲೇ ಸರಿಪಡಿಸಿ.', 'यह प्रविष्टि ऐसे नियंत्रण शीर्ष को बदलती है जो सदस्य खातों के बराबर रहना चाहिए। इसके बजाय सदस्य के खाते में सुधारें।') },
  { code: 'DOCUMENTS.HEAD_REQUIRED', category: C, texts: T('Choose the ledger head to print its schedule.', 'ಅನುಸೂಚಿ ಮುದ್ರಿಸಲು ಲೆಡ್ಜರ್ ಶೀರ್ಷಿಕೆಯನ್ನು ಆಯ್ಕೆಮಾಡಿ.', 'अनुसूची छापने के लिए खाता शीर्ष चुनें।') },
  { code: 'DOCUMENTS.NO_RECONCILE_RIGHT', category: C, texts: T('Your role cannot see the reconciliation.', 'ನಿಮ್ಮ ಪಾತ್ರಕ್ಕೆ ತಾಳೆ ಪರಿಶೀಲನೆ ನೋಡಲು ಅನುಮತಿ ಇಲ್ಲ.', 'आपकी भूमिका मिलान नहीं देख सकती।') },
  { code: 'LEDGER.ADJUST_YEAR_CLOSED', category: C, texts: T('This voucher is in FY {fy}, which has been closed. A closed year can only be viewed.', 'ಈ ವೋಚರ್ ಆ.ವ. {fy} ರಲ್ಲಿದೆ, ಅದನ್ನು ಮುಚ್ಚಲಾಗಿದೆ. ಮುಚ್ಚಿದ ವರ್ಷವನ್ನು ನೋಡಲು ಮಾತ್ರ ಸಾಧ್ಯ.', 'यह वाउचर वि.व. {fy} में है, जो बंद हो चुका है। बंद वर्ष को केवल देखा जा सकता है।') },
  { code: 'LEDGER.ADJUST_PENDING_EXISTS', category: C, texts: T('An adjustment for this entry is already waiting for approval.', 'ಈ ನಮೂದಿನ ಹೊಂದಾಣಿಕೆ ಈಗಾಗಲೇ ಅನುಮೋದನೆಗೆ ಕಾಯುತ್ತಿದೆ.', 'इस प्रविष्टि का एक समायोजन पहले से अनुमोदन की प्रतीक्षा में है।') },
];

export async function seedSystemMessagesBatch32() {
  const repo = AppDataSource.getRepository(SystemMessageEntity);
  let created = 0;
  for (const m of MESSAGES) {
    const exists = await repo.findOne({ where: { code: m.code } });
    if (!exists) {
      const row = await repo
        .createQueryBuilder('m')
        .select('MAX(m.messageNumber)', 'max')
        .where('m.category = :category', { category: m.category })
        .getRawOne<{ max: number | null }>();
      await repo.save(repo.create({ ...m, messageNumber: (row?.max ?? 0) + 1, isSystem: false }));
      created++;
    }
  }
  console.log(`✅ System messages batch 32 seeded (${created} new, ${MESSAGES.length - created} already present)`);
}
