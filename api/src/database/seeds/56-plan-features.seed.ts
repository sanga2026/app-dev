import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Plans decide features (docs/plans.md):
 *  - the standard plans get their feature lists, frequency prices and order
 *    (only while a plan has no feature list yet, so the platform's own edits
 *    are never overwritten);
 *  - separate branch plans are retired: banks bill at bank level only;
 *  - batch 37 of system messages for the plan-switch answers.
 * Banks already subscribed keep every feature (their copy has no list)
 * until they switch plan or the platform passes the plan's terms on.
 */
const ALL = ['notifications', 'email-notifications', 'sms-notifications', 'whatsapp-notifications', 'chat',
  'custom-fields', 'bank-job-scheduling', 'offline-counter', 'investments'];
const PLANS: Record<string, { features: string[]; sortOrder: number; halfYearOff?: number; annualOff?: number }> = {
  PAYG: { features: ['notifications', 'email-notifications', 'sms-notifications'], sortOrder: 10 },
  BRONZE: { features: ['notifications', 'email-notifications', 'sms-notifications', 'chat'], sortOrder: 20, halfYearOff: 5, annualOff: 10 },
  SILVER: { features: ['notifications', 'email-notifications', 'sms-notifications', 'chat', 'custom-fields', 'offline-counter'], sortOrder: 30, halfYearOff: 5, annualOff: 10 },
  GOLD: { features: ALL.filter((k) => k !== 'investments'), sortOrder: 40, halfYearOff: 5, annualOff: 10 },
  PLATINUM: { features: ALL, sortOrder: 50, halfYearOff: 5, annualOff: 10 },
  ENTERPRISE_CUSTOM: { features: ALL, sortOrder: 60 },
  LEGACY_FIXED: { features: ALL, sortOrder: 90 },
};

const T = (en: string, kn: string, hi: string) => ({ en, kn, hi });
const MESSAGES: { code: string; category: string; texts: Record<string, string> }[] = [
  { code: 'BILLING.PLAN_SWITCH_PLANNED', category: 'BILLING', texts: T('{planName} starts on {date}, when the current period ends.', 'ಪ್ರಸ್ತುತ ಅವಧಿ ಮುಗಿದಾಗ, {date} ರಿಂದ {planName} ಆರಂಭವಾಗುತ್ತದೆ.', 'वर्तमान अवधि समाप्त होने पर {date} से {planName} शुरू होगा।') },
  { code: 'BILLING.PLAN_SWITCH_CANCELLED', category: 'BILLING', texts: T('The planned plan change is cancelled. The current plan carries on.', 'ಯೋಜಿತ ಪ್ಲಾನ್ ಬದಲಾವಣೆ ರದ್ದಾಗಿದೆ. ಈಗಿನ ಪ್ಲಾನ್ ಮುಂದುವರಿಯುತ್ತದೆ.', 'नियोजित प्लान बदलाव रद्द कर दिया गया है। मौजूदा प्लान जारी रहेगा।') },
  { code: 'BILLING.NO_PLANNED_SWITCH', category: 'BILLING', texts: T('There is no planned plan change to cancel.', 'ರದ್ದುಗೊಳಿಸಲು ಯಾವುದೇ ಯೋಜಿತ ಪ್ಲಾನ್ ಬದಲಾವಣೆ ಇಲ್ಲ.', 'रद्द करने के लिए कोई नियोजित प्लान बदलाव नहीं है।') },
  { code: 'BILLING.SWITCH_PERIOD_BILLED', category: 'BILLING', texts: T('This period is already billed in advance, so the new plan starts when it ends. Choose "When this period ends".', 'ಈ ಅವಧಿಗೆ ಈಗಾಗಲೇ ಮುಂಗಡ ಬಿಲ್ ಆಗಿದೆ, ಆದ್ದರಿಂದ ಹೊಸ ಪ್ಲಾನ್ ಅದು ಮುಗಿದಾಗ ಆರಂಭವಾಗುತ್ತದೆ. "ಈ ಅವಧಿ ಮುಗಿದಾಗ" ಆಯ್ಕೆಮಾಡಿ.', 'इस अवधि का बिल पहले ही अग्रिम बन चुका है, इसलिए नया प्लान इसके खत्म होने पर शुरू होगा। "यह अवधि खत्म होने पर" चुनें।') },
  { code: 'BILLING.SAME_PLAN_BRANCH', category: 'BILLING', texts: T('The branch is already on this plan and billing frequency.', 'ಶಾಖೆ ಈಗಾಗಲೇ ಇದೇ ಪ್ಲಾನ್ ಮತ್ತು ಬಿಲ್ಲಿಂಗ್ ಆವರ್ತನದಲ್ಲಿದೆ.', 'शाखा पहले से इसी प्लान और बिलिंग आवृत्ति पर है।') },
  { code: 'BILLING.SAME_PLAN', category: 'BILLING', texts: T('The bank is already on this plan and billing frequency.', 'ಬ್ಯಾಂಕ್ ಈಗಾಗಲೇ ಇದೇ ಪ್ಲಾನ್ ಮತ್ತು ಬಿಲ್ಲಿಂಗ್ ಆವರ್ತನದಲ್ಲಿದೆ.', 'बैंक पहले से इसी प्लान और बिलिंग आवृत्ति पर है।') },
  { code: 'BILLING.CUSTOM_PLAN_PLATFORM_ONLY', category: 'BILLING', texts: T('This plan is arranged with the platform team. Please contact them to move to it.', 'ಈ ಪ್ಲಾನ್ ಅನ್ನು ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ತಂಡದೊಂದಿಗೆ ಒಪ್ಪಂದ ಮಾಡಿಕೊಳ್ಳಲಾಗುತ್ತದೆ. ಇದಕ್ಕೆ ಬದಲಾಗಲು ಅವರನ್ನು ಸಂಪರ್ಕಿಸಿ.', 'यह प्लान प्लेटफ़ॉर्म टीम के साथ तय किया जाता है। इस पर जाने के लिए उनसे संपर्क करें।') },
  { code: 'BILLING.BAD_CYCLE', category: 'BILLING', texts: T('Unknown billing frequency.', 'ತಿಳಿಯದ ಬಿಲ್ಲಿಂಗ್ ಆವರ್ತನ.', 'अज्ञात बिलिंग आवृत्ति।') },
  { code: 'BILLING.BRANCH_PLANS_RETIRED', category: 'BILLING', texts: T("Branches are covered by the bank's plan: it includes a number of branches and prices each extra one. Separate branch plans are no longer offered.", 'ಶಾಖೆಗಳು ಬ್ಯಾಂಕ್‌ನ ಪ್ಲಾನ್‌ನಲ್ಲೇ ಸೇರಿವೆ: ಅದು ಕೆಲವು ಶಾಖೆಗಳನ್ನು ಒಳಗೊಂಡಿದ್ದು ಪ್ರತಿ ಹೆಚ್ಚುವರಿ ಶಾಖೆಗೆ ಬೆಲೆ ನಿಗದಿಪಡಿಸುತ್ತದೆ. ಪ್ರತ್ಯೇಕ ಶಾಖಾ ಪ್ಲಾನ್‌ಗಳು ಇನ್ನು ಲಭ್ಯವಿಲ್ಲ.', 'शाखाएँ बैंक के प्लान में शामिल हैं: उसमें कुछ शाखाएँ शामिल हैं और हर अतिरिक्त शाखा का मूल्य तय है। अलग शाखा प्लान अब उपलब्ध नहीं हैं।') },
  { code: 'BANKS.PLAN_CHANGE_BANK_ADMIN_ONLY', category: 'BANKS', texts: T("Only the bank's own admin or the platform team can change the bank's plan.", 'ಬ್ಯಾಂಕ್‌ನ ಪ್ಲಾನ್ ಅನ್ನು ಬ್ಯಾಂಕ್‌ನ ಸ್ವಂತ ನಿರ್ವಾಹಕರು ಅಥವಾ ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ತಂಡ ಮಾತ್ರ ಬದಲಿಸಬಹುದು.', 'बैंक का प्लान केवल बैंक के अपने एडमिन या प्लेटफ़ॉर्म टीम बदल सकते हैं।') },
  { code: 'PLAN.BRANCH_LIMIT', category: 'PLAN', texts: T('Your plan {plan} allows up to {max} branches. Change plan to open more.', 'ನಿಮ್ಮ {plan} ಪ್ಲಾನ್ ಗರಿಷ್ಠ {max} ಶಾಖೆಗಳನ್ನು ಅನುಮತಿಸುತ್ತದೆ. ಇನ್ನಷ್ಟು ತೆರೆಯಲು ಪ್ಲಾನ್ ಬದಲಿಸಿ.', 'आपका प्लान {plan} अधिकतम {max} शाखाओं की अनुमति देता है। और खोलने के लिए प्लान बदलें।') },
  { code: 'PLAN.BRANCH_CHARGES_CONFIRM', category: 'PLAN', texts: T('This branch is above the {included} included in your plan. It costs ₹{setupFee} once (on your next bill) and ₹{monthly} a month. Please accept the charges to continue.', 'ಈ ಶಾಖೆ ನಿಮ್ಮ ಪ್ಲಾನ್‌ನಲ್ಲಿ ಸೇರಿರುವ {included} ಕ್ಕಿಂತ ಹೆಚ್ಚು. ಇದಕ್ಕೆ ಒಂದು ಬಾರಿ ₹{setupFee} (ಮುಂದಿನ ಬಿಲ್‌ನಲ್ಲಿ) ಮತ್ತು ತಿಂಗಳಿಗೆ ₹{monthly} ಆಗುತ್ತದೆ. ಮುಂದುವರಿಯಲು ಶುಲ್ಕಗಳನ್ನು ಒಪ್ಪಿಕೊಳ್ಳಿ.', 'यह शाखा आपके प्लान में शामिल {included} से अधिक है। इसकी लागत एक बार ₹{setupFee} (अगले बिल में) और ₹{monthly} प्रति माह है। आगे बढ़ने के लिए शुल्क स्वीकार करें।') },
  { code: 'PLAN.USER_LIMIT', category: 'PLAN', texts: T('Your plan {plan} allows up to {max} active users. Switch off a user you no longer need, or change plan.', 'ನಿಮ್ಮ {plan} ಪ್ಲಾನ್ ಗರಿಷ್ಠ {max} ಸಕ್ರಿಯ ಬಳಕೆದಾರರನ್ನು ಅನುಮತಿಸುತ್ತದೆ. ಅಗತ್ಯವಿಲ್ಲದ ಬಳಕೆದಾರರನ್ನು ನಿಷ್ಕ್ರಿಯಗೊಳಿಸಿ ಅಥವಾ ಪ್ಲಾನ್ ಬದಲಿಸಿ.', 'आपका प्लान {plan} अधिकतम {max} सक्रिय उपयोगकर्ताओं की अनुमति देता है। जिस उपयोगकर्ता की ज़रूरत नहीं है उसे बंद करें, या प्लान बदलें।') },
  { code: 'PLAN.BANK_USER_LIMIT', category: 'PLAN', texts: T('Your plan {plan} allows up to {max} head-office users. Switch off one you no longer need, or change plan.', 'ನಿಮ್ಮ {plan} ಪ್ಲಾನ್ ಗರಿಷ್ಠ {max} ಮುಖ್ಯ ಕಚೇರಿ ಬಳಕೆದಾರರನ್ನು ಅನುಮತಿಸುತ್ತದೆ. ಅಗತ್ಯವಿಲ್ಲದವರನ್ನು ನಿಷ್ಕ್ರಿಯಗೊಳಿಸಿ ಅಥವಾ ಪ್ಲಾನ್ ಬದಲಿಸಿ.', 'आपका प्लान {plan} अधिकतम {max} मुख्य कार्यालय उपयोगकर्ताओं की अनुमति देता है। जिसकी ज़रूरत नहीं है उसे बंद करें, या प्लान बदलें।') },
  { code: 'PLAN.BRANCH_USER_LIMIT', category: 'PLAN', texts: T('Your plan {plan} allows up to {max} users in each branch. Switch off one you no longer need in this branch, or change plan.', 'ನಿಮ್ಮ {plan} ಪ್ಲಾನ್ ಪ್ರತಿ ಶಾಖೆಯಲ್ಲಿ ಗರಿಷ್ಠ {max} ಬಳಕೆದಾರರನ್ನು ಅನುಮತಿಸುತ್ತದೆ. ಈ ಶಾಖೆಯಲ್ಲಿ ಅಗತ್ಯವಿಲ್ಲದವರನ್ನು ನಿಷ್ಕ್ರಿಯಗೊಳಿಸಿ ಅಥವಾ ಪ್ಲಾನ್ ಬದಲಿಸಿ.', 'आपका प्लान {plan} हर शाखा में अधिकतम {max} उपयोगकर्ताओं की अनुमति देता है। इस शाखा में जिसकी ज़रूरत नहीं है उसे बंद करें, या प्लान बदलें।') },
  { code: 'BILLING.PAY_BY_REASON', category: 'BILLING', texts: T('Give a reason of at least 5 characters; the bank sees it.', 'ಕನಿಷ್ಠ 5 ಅಕ್ಷರಗಳ ಕಾರಣ ನೀಡಿ; ಬ್ಯಾಂಕ್ ಅದನ್ನು ನೋಡುತ್ತದೆ.', 'कम से कम 5 अक्षरों का कारण दें; बैंक इसे देखेगा।') },
  { code: 'BILLING.PAY_BY_NOTHING', category: 'BILLING', texts: T('Change the payment terms or give a new pay-by date.', 'ಪಾವತಿ ಷರತ್ತುಗಳನ್ನು ಬದಲಿಸಿ ಅಥವಾ ಹೊಸ ಪಾವತಿ ದಿನಾಂಕ ನೀಡಿ.', 'भुगतान शर्तें बदलें या नई भुगतान तिथि दें।') },
  { code: 'BILLING.PAY_BY_PAST', category: 'BILLING', texts: T('The new pay-by date must be after today.', 'ಹೊಸ ಪಾವತಿ ದಿನಾಂಕ ಇಂದಿನ ನಂತರ ಇರಬೇಕು.', 'नई भुगतान तिथि आज के बाद की होनी चाहिए।') },
  { code: 'BILLING.PAY_BY_TOO_FAR', category: 'BILLING', texts: T('Extra time can be at most 180 days. For longer, change the plan or billing frequency.', 'ಹೆಚ್ಚುವರಿ ಸಮಯ ಗರಿಷ್ಠ 180 ದಿನ. ಅದಕ್ಕಿಂತ ಹೆಚ್ಚು ಬೇಕಾದರೆ ಪ್ಲಾನ್ ಅಥವಾ ಬಿಲ್ಲಿಂಗ್ ಆವರ್ತನ ಬದಲಿಸಿ.', 'अतिरिक्त समय अधिकतम 180 दिन हो सकता है। इससे ज़्यादा के लिए प्लान या बिलिंग अवधि बदलें।') },
  { code: 'BILLING.PAY_BY_NOT_LATER', category: 'BILLING', texts: T('The new pay-by date must be later than the date the bank already has.', 'ಹೊಸ ಪಾವತಿ ದಿನಾಂಕ ಬ್ಯಾಂಕ್‌ಗೆ ಈಗಿರುವ ದಿನಾಂಕಕ್ಕಿಂತ ನಂತರ ಇರಬೇಕು.', 'नई भुगतान तिथि बैंक की मौजूदा तिथि से बाद की होनी चाहिए।') },
  { code: 'BILLING.PAY_BY_PLATFORM_ONLY', category: 'BILLING', texts: T('Only the platform team can change when a bank pays.', 'ಬ್ಯಾಂಕ್ ಯಾವಾಗ ಪಾವತಿಸಬೇಕು ಎಂಬುದನ್ನು ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ತಂಡ ಮಾತ್ರ ಬದಲಿಸಬಹುದು.', 'बैंक कब भुगतान करे, यह केवल प्लेटफ़ॉर्म टीम बदल सकती है।') },
  { code: 'BILLING.PAY_BY_SAVED', category: 'BILLING', texts: T('Pay-by date saved. The bank has been told.', 'ಪಾವತಿ ದಿನಾಂಕ ಉಳಿಸಲಾಗಿದೆ. ಬ್ಯಾಂಕ್‌ಗೆ ತಿಳಿಸಲಾಗಿದೆ.', 'भुगतान तिथि सहेजी गई। बैंक को सूचित किया गया।') },
  { code: 'SUBSCRIPTION_PLANS.MAX_BELOW_INCLUDED', category: 'SUBSCRIPTION_PLANS', texts: T('The most allowed cannot be fewer than the number included.', 'ಗರಿಷ್ಠ ಅನುಮತಿ ಸೇರಿರುವ ಸಂಖ್ಯೆಗಿಂತ ಕಡಿಮೆ ಇರಬಾರದು.', 'अधिकतम अनुमति शामिल संख्या से कम नहीं हो सकती।') },
  { code: 'SUBSCRIPTION_PLANS.UPDATED_WITH_TERMS', category: 'SUBSCRIPTION_PLANS', texts: T("Plan '{name}' updated. {count} bank(s) on this plan get the new features and prices when their current period ends.", "'{name}' ಪ್ಲಾನ್ ನವೀಕರಿಸಲಾಗಿದೆ. ಈ ಪ್ಲಾನ್‌ನಲ್ಲಿರುವ {count} ಬ್ಯಾಂಕ್(ಗಳು) ತಮ್ಮ ಪ್ರಸ್ತುತ ಅವಧಿ ಮುಗಿದಾಗ ಹೊಸ ಸೌಲಭ್ಯಗಳು ಮತ್ತು ಬೆಲೆಗಳನ್ನು ಪಡೆಯುತ್ತವೆ.", "'{name}' प्लान अपडेट किया गया। इस प्लान पर {count} बैंक अपनी मौजूदा अवधि खत्म होने पर नई सुविधाएँ और कीमतें पाएँगे।") },
  { code: 'PAYMENTS.ONLINE_OFF', category: 'PAYMENTS', texts: T('Online payment is not switched on. Pay by UPI, bank transfer or cash and the platform team will record it.', 'ಆನ್‌ಲೈನ್ ಪಾವತಿ ಆನ್ ಆಗಿಲ್ಲ. UPI, ಬ್ಯಾಂಕ್ ವರ್ಗಾವಣೆ ಅಥವಾ ನಗದು ಮೂಲಕ ಪಾವತಿಸಿ; ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ತಂಡ ಅದನ್ನು ದಾಖಲಿಸುತ್ತದೆ.', 'ऑनलाइन भुगतान चालू नहीं है। UPI, बैंक ट्रांसफ़र या नकद से भुगतान करें; प्लेटफ़ॉर्म टीम इसे दर्ज करेगी।') },
  { code: 'PAYMENTS.NO_DEPOSIT_DUE', category: 'PAYMENTS', texts: T('The onboarding deposit is already paid.', 'ಆರಂಭಿಕ ಠೇವಣಿ ಈಗಾಗಲೇ ಪಾವತಿಯಾಗಿದೆ.', 'ऑनबोर्डिंग जमा पहले ही चुका दी गई है।') },
  { code: 'PAYMENTS.AMOUNT_TOO_SMALL', category: 'PAYMENTS', texts: T('Enter at least ₹1.', 'ಕನಿಷ್ಠ ₹1 ನಮೂದಿಸಿ.', 'कम से कम ₹1 दर्ज करें।') },
  { code: 'PAYMENTS.AMOUNT_TOO_LARGE', category: 'PAYMENTS', texts: T('You can pay at most ₹{max} now.', 'ಈಗ ಗರಿಷ್ಠ ₹{max} ಪಾವತಿಸಬಹುದು.', 'अभी अधिकतम ₹{max} का भुगतान कर सकते हैं।') },
  { code: 'PAYMENTS.GATEWAY_DOWN', category: 'PAYMENTS', texts: T('The payment service could not be reached. Please try again in a few minutes.', 'ಪಾವತಿ ಸೇವೆಯನ್ನು ತಲುಪಲಾಗಲಿಲ್ಲ. ಕೆಲವು ನಿಮಿಷಗಳ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.', 'भुगतान सेवा से संपर्क नहीं हो सका। कुछ मिनट बाद फिर प्रयास करें।') },
  { code: 'PAYMENTS.ORDER_NOT_FOUND', category: 'PAYMENTS', texts: T('Payment not found.', 'ಪಾವತಿ ಕಂಡುಬಂದಿಲ್ಲ.', 'भुगतान नहीं मिला।') },
  { code: 'PAYMENTS.PAYMENT_NOT_FOUND', category: 'PAYMENTS', texts: T('Payment not found.', 'ಪಾವತಿ ಕಂಡುಬಂದಿಲ್ಲ.', 'भुगतान नहीं मिला।') },
  { code: 'PAYMENTS.BAD_SIGNATURE', category: 'PAYMENTS', texts: T('The payment could not be confirmed. If money left your account, it will be recorded automatically.', 'ಪಾವತಿಯನ್ನು ದೃಢೀಕರಿಸಲಾಗಲಿಲ್ಲ. ನಿಮ್ಮ ಖಾತೆಯಿಂದ ಹಣ ಹೋಗಿದ್ದರೆ ಅದು ತಾನಾಗಿಯೇ ದಾಖಲಾಗುತ್ತದೆ.', 'भुगतान की पुष्टि नहीं हो सकी। यदि आपके खाते से पैसा कटा है, तो वह अपने आप दर्ज हो जाएगा।') },
  { code: 'PAYMENTS.NOT_TEST', category: 'PAYMENTS', texts: T('Only the test gateway can be finished this way.', 'ಪರೀಕ್ಷಾ ಗೇಟ್‌ವೇ ಮಾತ್ರ ಈ ರೀತಿ ಮುಗಿಸಬಹುದು.', 'केवल परीक्षण गेटवे को इस तरह पूरा किया जा सकता है।') },
  { code: 'PAYMENTS.BANK_ADMIN_ONLY', category: 'PAYMENTS', texts: T('Only this bank\'s own users can pay its bills online.', 'ಈ ಬ್ಯಾಂಕ್‌ನ ಸ್ವಂತ ಬಳಕೆದಾರರು ಮಾತ್ರ ಅದರ ಬಿಲ್‌ಗಳನ್ನು ಆನ್‌ಲೈನ್‌ನಲ್ಲಿ ಪಾವತಿಸಬಹುದು.', 'केवल इस बैंक के अपने उपयोगकर्ता ही इसके बिल ऑनलाइन चुका सकते हैं।') },
  { code: 'PAYMENTS.WEBHOOK_EMPTY', category: 'PAYMENTS', texts: T('Empty webhook.', 'ಖಾಲಿ ವೆಬ್‌ಹುಕ್.', 'खाली वेबहुक।') },
  { code: 'PAYMENTS.PLATFORM_ONLY', category: 'PAYMENTS', texts: T('Only the platform team can see every payment.', 'ಎಲ್ಲಾ ಪಾವತಿಗಳನ್ನು ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ತಂಡ ಮಾತ್ರ ನೋಡಬಹುದು.', 'सभी भुगतान केवल प्लेटफ़ॉर्म टीम देख सकती है।') },
  { code: 'PAYMENTS.REFUND_REASON', category: 'PAYMENTS', texts: T('Give a reason of at least 5 characters; the bank sees it.', 'ಕನಿಷ್ಠ 5 ಅಕ್ಷರಗಳ ಕಾರಣ ನೀಡಿ; ಬ್ಯಾಂಕ್ ಅದನ್ನು ನೋಡುತ್ತದೆ.', 'कम से कम 5 अक्षरों का कारण दें; बैंक इसे देखेगा।') },
  { code: 'PAYMENTS.REFUND_AMOUNT', category: 'PAYMENTS', texts: T('Enter an amount to refund.', 'ಹಿಂತಿರುಗಿಸುವ ಮೊತ್ತ ನಮೂದಿಸಿ.', 'वापसी की राशि दर्ज करें।') },
  { code: 'PAYMENTS.NOTHING_TO_REFUND', category: 'PAYMENTS', texts: T('All of this payment has been used to pay bills, so there is nothing to refund on it.', 'ಈ ಪಾವತಿಯೆಲ್ಲವೂ ಬಿಲ್‌ಗಳಿಗೆ ಬಳಕೆಯಾಗಿದೆ, ಹಿಂತಿರುಗಿಸಲು ಏನೂ ಉಳಿದಿಲ್ಲ.', 'यह पूरा भुगतान बिलों में लग चुका है, इसलिए वापस करने को कुछ नहीं है।') },
  { code: 'PAYMENTS.REFUND_TOO_MUCH', category: 'PAYMENTS', texts: T('At most ₹{max} of this payment is unused and can be refunded.', 'ಈ ಪಾವತಿಯ ಗರಿಷ್ಠ ₹{max} ಬಳಕೆಯಾಗಿಲ್ಲ ಮತ್ತು ಹಿಂತಿರುಗಿಸಬಹುದು.', 'इस भुगतान का अधिकतम ₹{max} अप्रयुक्त है और वापस किया जा सकता है।') },
  { code: 'PAYMENTS.REFUND_METHOD', category: 'PAYMENTS', texts: T('Choose how the money was given back (cash, UPI, bank transfer, cheque or other).', 'ಹಣವನ್ನು ಹೇಗೆ ಹಿಂತಿರುಗಿಸಲಾಯಿತು ಆಯ್ಕೆಮಾಡಿ (ನಗದು, UPI, ಬ್ಯಾಂಕ್ ವರ್ಗಾವಣೆ, ಚೆಕ್ ಅಥವಾ ಇತರೆ).', 'चुनें कि पैसा कैसे लौटाया गया (नकद, UPI, बैंक ट्रांसफ़र, चेक या अन्य)।') },
  { code: 'PAYMENTS.REFUND_GATEWAY_OFF', category: 'PAYMENTS', texts: T('This was paid through {gateway}, which is not switched on now. Refund it in the {gateway} dashboard, then record it here as a bank transfer.', 'ಇದನ್ನು {gateway} ಮೂಲಕ ಪಾವತಿಸಲಾಗಿತ್ತು, ಅದು ಈಗ ಆನ್ ಆಗಿಲ್ಲ. {gateway} ಡ್ಯಾಶ್‌ಬೋರ್ಡ್‌ನಲ್ಲಿ ಹಿಂತಿರುಗಿಸಿ, ನಂತರ ಇಲ್ಲಿ ಬ್ಯಾಂಕ್ ವರ್ಗಾವಣೆಯಾಗಿ ದಾಖಲಿಸಿ.', 'यह {gateway} से चुकाया गया था, जो अभी चालू नहीं है। {gateway} डैशबोर्ड में वापसी करें, फिर इसे यहाँ बैंक ट्रांसफ़र के रूप में दर्ज करें।') },
  { code: 'PAYMENTS.REFUND_FAILED', category: 'PAYMENTS', texts: T('The payment service refused the refund; nothing was refunded. Try again, or refund it in the gateway dashboard.', 'ಪಾವತಿ ಸೇವೆ ಹಿಂತಿರುಗಿಸುವಿಕೆಯನ್ನು ನಿರಾಕರಿಸಿತು; ಏನೂ ಹಿಂತಿರುಗಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ ಅಥವಾ ಗೇಟ್‌ವೇ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್‌ನಲ್ಲಿ ಹಿಂತಿರುಗಿಸಿ.', 'भुगतान सेवा ने वापसी अस्वीकार कर दी; कुछ भी वापस नहीं हुआ। फिर प्रयास करें, या गेटवे डैशबोर्ड में वापसी करें।') },
  { code: 'BILLING.BANK_PLANS_RETIRED', category: 'BILLING', texts: T("Each branch has its own plan now. Choose or change a plan on the branch's Billing page.", 'ಈಗ ಪ್ರತಿ ಶಾಖೆಗೆ ತನ್ನದೇ ಪ್ಲಾನ್ ಇದೆ. ಶಾಖೆಯ ಬಿಲ್ಲಿಂಗ್ ಪುಟದಲ್ಲಿ ಪ್ಲಾನ್ ಆರಿಸಿ ಅಥವಾ ಬದಲಿಸಿ.', 'अब हर शाखा का अपना प्लान है। शाखा के बिलिंग पेज पर प्लान चुनें या बदलें।') },
  { code: 'PAYMENTS.OWN_BRANCH_ONLY', category: 'PAYMENTS', texts: T("You can pay only your own branch's bill.", 'ನೀವು ನಿಮ್ಮ ಶಾಖೆಯ ಬಿಲ್ ಮಾತ್ರ ಪಾವತಿಸಬಹುದು.', 'आप केवल अपनी शाखा का बिल चुका सकते हैं।') },
  { code: 'BRANCHES.PLAN_CHANGE_DENIED', category: 'BRANCHES', texts: T("Only this branch's manager, the bank's admins or the platform team can change the branch's plan.", 'ಈ ಶಾಖೆಯ ವ್ಯವಸ್ಥಾಪಕರು, ಬ್ಯಾಂಕ್ ನಿರ್ವಾಹಕರು ಅಥವಾ ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ತಂಡ ಮಾತ್ರ ಶಾಖೆಯ ಪ್ಲಾನ್ ಬದಲಿಸಬಹುದು.', 'केवल इस शाखा के प्रबंधक, बैंक के एडमिन या प्लेटफ़ॉर्म टीम ही शाखा का प्लान बदल सकते हैं।') },
  { code: 'BILLING.RECORD_PAYMENT_PLATFORM_ONLY', category: 'BILLING', texts: T('Only the platform team records money it received. Use Pay bill to pay online.', 'ಸ್ವೀಕರಿಸಿದ ಹಣವನ್ನು ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ತಂಡ ಮಾತ್ರ ದಾಖಲಿಸುತ್ತದೆ. ಆನ್‌ಲೈನ್‌ನಲ್ಲಿ ಪಾವತಿಸಲು ಬಿಲ್ ಪಾವತಿಸಿ ಬಳಸಿ.', 'मिला पैसा केवल प्लेटफ़ॉर्म टीम दर्ज करती है। ऑनलाइन भुगतान के लिए बिल चुकाएँ का उपयोग करें।') },
  { code: 'BRANCHES.STOPPED_UNPAID', category: 'BRANCHES', texts: T("'{name}' is stopped because its bill is unpaid. You can still view, print and pay; saving new work starts again as soon as the payment is recorded.", "'{name}' ಬಿಲ್ ಬಾಕಿ ಇರುವುದರಿಂದ ನಿಲ್ಲಿಸಲಾಗಿದೆ. ನೀವು ನೋಡಬಹುದು, ಮುದ್ರಿಸಬಹುದು ಮತ್ತು ಪಾವತಿಸಬಹುದು; ಪಾವತಿ ದಾಖಲಾದ ತಕ್ಷಣ ಹೊಸ ಕೆಲಸ ಉಳಿಸುವುದು ಮತ್ತೆ ಆರಂಭವಾಗುತ್ತದೆ.", "'{name}' का बिल बकाया होने से इसे रोका गया है। आप देख, प्रिंट और भुगतान कर सकते हैं; भुगतान दर्ज होते ही नया काम सेव होना फिर शुरू हो जाएगा।") },
  { code: 'BRANCHES.BILLING_OVERVIEW_DENIED', category: 'BRANCHES', texts: T("Only the bank's head office or the platform team can see every branch's bills.", 'ಬ್ಯಾಂಕ್‌ನ ಪ್ರಧಾನ ಕಚೇರಿ ಅಥವಾ ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ತಂಡ ಮಾತ್ರ ಎಲ್ಲ ಶಾಖೆಗಳ ಬಿಲ್‌ಗಳನ್ನು ನೋಡಬಹುದು.', 'केवल बैंक का मुख्य कार्यालय या प्लेटफ़ॉर्म टीम ही हर शाखा के बिल देख सकते हैं।') },
  { code: 'PAYMENTS.REFUND_DONE', category: 'PAYMENTS', texts: T('Refund recorded. The bank has been told.', 'ಹಿಂತಿರುಗಿಸುವಿಕೆ ದಾಖಲಾಗಿದೆ. ಬ್ಯಾಂಕ್‌ಗೆ ತಿಳಿಸಲಾಗಿದೆ.', 'वापसी दर्ज की गई। बैंक को सूचित किया गया।') },
  { code: 'DOCUMENTS.BILL_REQUIRED', category: 'DOCUMENTS', texts: T('Choose the bill to print the invoice for.', 'ಇನ್‌ವಾಯ್ಸ್ ಮುದ್ರಿಸಲು ಬಿಲ್ ಆಯ್ಕೆಮಾಡಿ.', 'इनवॉइस प्रिंट करने के लिए बिल चुनें।') },
  { code: 'DOCUMENTS.BILL_NOT_FOUND', category: 'DOCUMENTS', texts: T('Bill not found.', 'ಬಿಲ್ ಕಂಡುಬಂದಿಲ್ಲ.', 'बिल नहीं मिला।') },
  { code: 'DOCUMENTS.INVOICE_HEAD_OFFICE', category: 'DOCUMENTS', texts: T('Only the head office can print the bank\'s invoices.', 'ಬ್ಯಾಂಕ್‌ನ ಇನ್‌ವಾಯ್ಸ್‌ಗಳನ್ನು ಪ್ರಧಾನ ಕಚೇರಿ ಮಾತ್ರ ಮುದ್ರಿಸಬಹುದು.', 'बैंक के इनवॉइस केवल मुख्य कार्यालय प्रिंट कर सकता है।') },
  { code: 'DOCUMENTS.PLATFORM_FORM', category: 'DOCUMENTS', texts: T('This form belongs to the platform. Banks can print it but not copy or change it.', 'ಈ ನಮೂನೆ ಪ್ಲಾಟ್‌ಫಾರ್ಮ್‌ನದು. ಬ್ಯಾಂಕ್‌ಗಳು ಮುದ್ರಿಸಬಹುದು, ಆದರೆ ನಕಲಿಸಲು ಅಥವಾ ಬದಲಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ.', 'यह फ़ॉर्म प्लेटफ़ॉर्म का है। बैंक इसे प्रिंट कर सकते हैं, पर कॉपी या बदल नहीं सकते।') },
];

export async function seedPlanFeatures() {
  let plans = 0;
  for (const [code, cfg] of Object.entries(PLANS)) {
    const [row] = await AppDataSource.query(
      `SELECT id, "basePriceMonthly" FROM subscription_plans WHERE code = $1 AND "features" IS NULL`, [code]);
    if (!row) continue;
    const m = Number(row.basePriceMonthly);
    const price = (months: number, off?: number) => (off && m > 0 ? Math.round(m * months * (100 - off) / 100) : null);
    await AppDataSource.query(
      `UPDATE subscription_plans SET "features" = $2::jsonb, "sortOrder" = $3,
         "priceHalfYearly" = COALESCE("priceHalfYearly", $4), "priceAnnual" = COALESCE("priceAnnual", $5), updated_at = now()
       WHERE id = $1`,
      [row.id, JSON.stringify(cfg.features), cfg.sortOrder, price(6, cfg.halfYearOff), price(12, cfg.annualOff)]);
    plans++;
  }

  // Negotiated plans used to send SMS and WhatsApp for nothing. New banks on
  // them pay the pay-as-you-go message prices unless the platform agrees
  // others. Banks already subscribed keep the terms they signed up with.
  const priced = await AppDataSource.query(
    `UPDATE subscription_plans SET "pricePerSms" = 0.30, "pricePerWhatsapp" = 1.00, updated_at = now()
      WHERE "billingModel" = 'CUSTOM' AND COALESCE("pricePerSms", 0) = 0 AND COALESCE("pricePerWhatsapp", 0) = 0`);

  // One-time fees and branch terms (docs/plans.md), set once: a plan whose
  // fees are still NULL hasn't been set up yet. Starting values for the
  // platform to review. Banks already subscribed keep their own copy.
  const FEES: Record<string, { deposit: number; setup: number; fixed?: { branches: number; users: number; perBranch: number; perUser: number } }> = {
    PAYG: { deposit: 5000, setup: 1000 },
    BRONZE: { deposit: 5000, setup: 2000 },
    SILVER: { deposit: 10000, setup: 2000 },
    GOLD: { deposit: 25000, setup: 2000 },
    PLATINUM: { deposit: 50000, setup: 0 },
    LEGACY_FIXED: { deposit: 5000, setup: 2000, fixed: { branches: 1, users: 10, perBranch: 500, perUser: 100 } },
  };
  let feesSet = 0;
  const unset = await AppDataSource.query(`SELECT id, code FROM subscription_plans WHERE "onboardingFee" IS NULL OR "branchSetupFee" IS NULL`);
  for (const p of unset) {
    const f = FEES[p.code] ?? { deposit: 0, setup: 0 };
    await AppDataSource.query(
      `UPDATE subscription_plans SET "onboardingFee" = COALESCE("onboardingFee", $2), "branchSetupFee" = COALESCE("branchSetupFee", $3), updated_at = now() WHERE id = $1`,
      [p.id, f.deposit, f.setup]);
    if (f.fixed) {
      await AppDataSource.query(
        `UPDATE subscription_plans SET "includedBranches" = $2, "includedUsers" = $3, "overagePricePerBranch" = $4, "overagePricePerUser" = $5 WHERE id = $1`,
        [p.id, f.fixed.branches, f.fixed.users, f.fixed.perBranch, f.fixed.perUser]);
    }
    feesSet++;
  }

  // Users by level, set once (NULL = not set yet): head-office users the
  // price covers, and users each branch gets. Starting values to review;
  // banks already subscribed keep their single pool until terms are applied.
  const USERS: Record<string, { bank: number; perBranch: number }> = {
    PAYG: { bank: 0, perBranch: 0 },
    BRONZE: { bank: 2, perBranch: 4 },
    SILVER: { bank: 10, perBranch: 8 },
    GOLD: { bank: 25, perBranch: 19 },
    PLATINUM: { bank: 9999, perBranch: 9999 },
    ENTERPRISE_CUSTOM: { bank: 999999999, perBranch: 999999999 },
    LEGACY_FIXED: { bank: 3, perBranch: 7 },
  };
  let usersSet = 0;
  for (const [code, u] of Object.entries(USERS)) {
    const res = await AppDataSource.query(
      `UPDATE subscription_plans SET "includedUsers" = $2, "includedUsersPerBranch" = $3, updated_at = now()
        WHERE code = $1 AND "includedUsersPerBranch" IS NULL`, [code, u.bank, u.perBranch]);
    usersSet += Array.isArray(res) ? Number(res[1] ?? 0) : 0;
  }

  // (An earlier step here moved every bank to bank-level billing; plans are
  // per branch again since 2026-12-20, so nothing is moved back.)
  await AppDataSource.query(`SELECT set_config('app.platform_scope','on',false)`);
  const moved = [null, 0];

  const repo = AppDataSource.getRepository(SystemMessageEntity);
  // The platform's own details printed on every invoice. Blank until the
  // platform fills them in under Platform Settings; never overwritten.
  const SELLER: [string, string, string][] = [
    ['PLATFORM_LEGAL_NAME', '', 'Name printed on invoices to banks (who bills)'],
    ['PLATFORM_ADDRESS', '', 'Address printed on invoices to banks'],
    ['PLATFORM_GSTIN', '', 'GSTIN printed on invoices to banks (leave blank if not registered)'],
    ['PLATFORM_EMAIL', '', 'Billing email printed on invoices'],
    ['PLATFORM_PHONE', '', 'Billing phone printed on invoices'],
    ['INVOICE_NOTE', 'Thank you for your business.', 'Note printed at the bottom of every invoice'],
  ];
  for (const [key, value, description] of SELLER) {
    await AppDataSource.query(
      `INSERT INTO global_settings (key, value, type, description) VALUES ($1, $2, 'text', $3) ON CONFLICT (key) DO NOTHING`, [key, value, description]);
  }

  const REWORDED = ['PAYMENTS.BANK_ADMIN_ONLY'];

  // Plans per branch (docs/plans.md). A cloud bank with no bank-level plan
  // bills its branches on their own plans; a bank plan still running ends
  // at its current period end, when the branches carry on with the same
  // plan. Run once: rows already set are left alone.
  const cloudNoPlan = await AppDataSource.query(
    `UPDATE banks b SET "branchBillingMode" = 'BANK_AND_BRANCH', updated_at = now()
      WHERE b.deleted_at IS NULL AND COALESCE(b."hostingModel", 'CLOUD') = 'CLOUD' AND b."branchBillingMode" <> 'BANK_AND_BRANCH'
        AND NOT EXISTS (SELECT 1 FROM bank_subscriptions s WHERE s."bankId" = b.id AND s.deleted_at IS NULL AND s."convertedAt" IS NULL)`);
  const ending = await AppDataSource.query(
    `UPDATE bank_subscriptions s SET "endsAt" = s."nextBillingDate", updated_at = now()
       FROM banks b
      WHERE b.id = s."bankId" AND s.deleted_at IS NULL AND s."endsAt" IS NULL AND s."convertedAt" IS NULL
        AND COALESCE(b."hostingModel", 'CLOUD') = 'CLOUD'`);
  console.log(`  ✓ Branch plans: ${Array.isArray(cloudNoPlan) ? cloudNoPlan[1] ?? 0 : 0} bank(s) set to branch plans, ${Array.isArray(ending) ? ending[1] ?? 0 : 0} bank plan(s) given an end date`);
  let created = 0;
  for (const msg of MESSAGES) {
    const existing = await repo.findOne({ where: { code: msg.code } });
    if (existing) {
      // Placeholders are {name}: fix rows first stored with {{name}}.
      // Reworded messages replace the stored wording too.
      const reworded = REWORDED.includes(msg.code) && (existing.texts as any)?.en !== (msg.texts as any).en;
      if (reworded || JSON.stringify(existing.texts ?? {}).includes('{{')) {
        await repo.update({ id: existing.id }, { texts: msg.texts as any });
        created++;
      }
      continue;
    }
    const r = await repo.createQueryBuilder('m').select('MAX(m.messageNumber)', 'max')
      .where('m.category = :category', { category: msg.category }).getRawOne<{ max: number | null }>();
    await repo.save(repo.create({ ...msg, messageNumber: (r?.max ?? 0) + 1, isSystem: false }));
    created++;
  }
  console.log(`  ✓ Plan features: ${plans} plan(s) set up, ${Array.isArray(priced) ? priced[1] ?? 0 : 0} negotiated plan(s) given message prices, ${Array.isArray(moved) ? moved[1] ?? 0 : 0} bank(s) moved to bank-level billing, ${feesSet} plan(s) given fees, ${usersSet} plan(s) given users by level, ${created} message(s) added`);
}
