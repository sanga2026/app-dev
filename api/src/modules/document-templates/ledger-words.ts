/**
 * Words the system itself puts into ledger PDF rows (sides, statuses, kinds),
 * in each form language. Head and group names come from the chart's own
 * names; everything else a bank writes on its form is its own text.
 */
export type LedgerLang = 'en' | 'kn' | 'hi';
type W = Record<LedgerLang, string>;
const t = (en: string, kn: string, hi: string): W => ({ en, kn, hi });

export const LEDGER_WORDS: Record<string, W> = {
  ALL_BRANCHES: t('All branches', 'ಎಲ್ಲಾ ಶಾಖೆಗಳು', 'सभी शाखाएँ'),
  SIDE_LIABILITY: t('Liabilities', 'ಜವಾಬ್ದಾರಿಗಳು', 'देनदारियाँ'),
  SIDE_ASSET: t('Assets', 'ಆಸ್ತಿಗಳು', 'परिसंपत्तियाँ'),
  SIDE_INCOME: t('Income', 'ಆದಾಯ', 'आय'),
  SIDE_EXPENDITURE: t('Expenditure', 'ವೆಚ್ಚ', 'व्यय'),
  NET_PROFIT: t('Net Profit', 'ನಿವ್ವಳ ಲಾಭ', 'शुद्ध लाभ'),
  NET_LOSS: t('Net Loss', 'ನಿವ್ವಳ ನಷ್ಟ', 'शुद्ध हानि'),
  CASH: t('Cash', 'ನಗದು', 'नकद'),
  BANKS: t('Banks', 'ಬ್ಯಾಂಕುಗಳು', 'बैंक'),
  INACTIVE: t('Inactive', 'ನಿಷ್ಕ್ರಿಯ', 'निष्क्रिय'),
  CONTROL_HEAD: t('Control head', 'ನಿಯಂತ್ರಣ ಶೀರ್ಷಿಕೆ', 'नियंत्रण शीर्ष'),
  ADJ_ADD: t('Add', 'ಸೇರಿಸು', 'जोड़ें'),
  ADJ_CHANGE: t('Change', 'ಬದಲಿಸು', 'बदलें'),
  ADJ_REMOVE: t('Remove', 'ತೆಗೆ', 'हटाएँ'),
  ADJ_ST_PENDING: t('Waiting', 'ಕಾಯುತ್ತಿದೆ', 'प्रतीक्षा में'),
  ADJ_ST_APPROVED: t('Posted', 'ನಮೂದಾಗಿದೆ', 'दर्ज'),
  ADJ_ST_REJECTED: t('Sent back', 'ಹಿಂದಿರುಗಿಸಲಾಗಿದೆ', 'वापस भेजा'),
  ADJ_ST_CANCELLED: t('Withdrawn', 'ಹಿಂಪಡೆಯಲಾಗಿದೆ', 'वापस लिया'),
  V_ST_PENDING: t('Waiting for approval', 'ಅನುಮೋದನೆಗೆ ಕಾಯುತ್ತಿದೆ', 'अनुमोदन की प्रतीक्षा'),
  V_ST_APPROVED: t('Approved', 'ಅನುಮೋದಿಸಲಾಗಿದೆ', 'अनुमोदित'),
  V_ST_REJECTED: t('Rejected', 'ತಿರಸ್ಕರಿಸಲಾಗಿದೆ', 'अस्वीकृत'),
  V_ST_CANCELLED: t('Withdrawn', 'ಹಿಂಪಡೆಯಲಾಗಿದೆ', 'वापस लिया'),
  V_ST_DIRECT: t('Posted directly', 'ನೇರವಾಗಿ ನಮೂದಾಗಿದೆ', 'सीधे दर्ज'),
  REVERSED: t('Reversed', 'ಹಿಂತಿರುಗಿಸಲಾಗಿದೆ', 'उलटा गया'),
  V_ST_ALL: t('All', 'ಎಲ್ಲವೂ', 'सभी'),
  VT_RECEIPT: t('Receipt', 'ಸ್ವೀಕೃತಿ', 'प्राप्ति'),
  VT_PAYMENT: t('Payment', 'ಪಾವತಿ', 'भुगतान'),
  VT_JOURNAL: t('Journal', 'ಜರ್ನಲ್', 'जर्नल'),
  VT_CONTRA: t('Contra', 'ಕಾಂಟ್ರಾ', 'कॉन्ट्रा'),
  AGREES: t('Agrees', 'ತಾಳೆಯಾಗಿದೆ', 'मेल खाता है'),
  DOES_NOT_AGREE: t('Does not agree', 'ತಾಳೆಯಾಗಿಲ್ಲ', 'मेल नहीं खाता'),
  NOT_CHECKED: t('Not checked', 'ಪರಿಶೀಲಿಸಿಲ್ಲ', 'जाँचा नहीं'),
  NO_CONTROL_HEAD: t('No control head', 'ನಿಯಂತ್ರಣ ಶೀರ್ಷಿಕೆ ಇಲ್ಲ', 'नियंत्रण शीर्ष नहीं'),
  PERIOD_DAY: t('Day', 'ದಿನ', 'दिन'),
  PERIOD_MONTH: t('Month', 'ತಿಂಗಳು', 'माह'),
  PERIOD_YEAR: t('Year', 'ವರ್ಷ', 'वर्ष'),
  CLOSED: t('Closed', 'ಮುಚ್ಚಲಾಗಿದೆ', 'बंद'),
  REOPENED: t('Reopened', 'ಮತ್ತೆ ತೆರೆಯಲಾಗಿದೆ', 'फिर खोला'),
};
