import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Twenty-seventh batch — hosting (cloud / office server), lifecycle reasons,
 * platform licences and releases (docs/on-premise.md). Same pattern as 1-26.
 */
const MESSAGES: {
  code: string;
  category: string;
  texts: Record<string, string>;
  description?: string;
}[] = [
  { code: 'LIFECYCLE.REASON_REQUIRED', category: 'LIFECYCLE',
    texts: {
      en: 'Choose a reason for this change.',
      kn: 'ಈ ಬದಲಾವಣೆಗೆ ಒಂದು ಕಾರಣವನ್ನು ಆಯ್ಕೆಮಾಡಿ.',
      hi: 'इस बदलाव का कारण चुनें।',
    } },
  { code: 'LIFECYCLE.NOTE_REQUIRED', category: 'LIFECYCLE',
    texts: {
      en: 'Describe the reason in a few words.',
      kn: 'ಕಾರಣವನ್ನು ಕೆಲವು ಪದಗಳಲ್ಲಿ ಬರೆಯಿರಿ.',
      hi: 'कारण कुछ शब्दों में लिखें।',
    } },
  { code: 'BANKS.PLAN_REQUIRED', category: 'BANKS',
    texts: {
      en: 'Choose a subscription plan for this bank.',
      kn: 'ಈ ಬ್ಯಾಂಕ್‌ಗೆ ಚಂದಾದಾರಿಕೆ ಯೋಜನೆಯನ್ನು ಆಯ್ಕೆಮಾಡಿ.',
      hi: 'इस बैंक के लिए सदस्यता योजना चुनें।',
    } },
  { code: 'BANKS.ON_PREMISE_NOT_DEPLOYABLE', category: 'BANKS',
    texts: {
      en: 'This bank runs on its own office server, so it is deployed there, not on the cloud. Change it to Cloud first if it is moving here.',
      kn: 'ಈ ಬ್ಯಾಂಕ್ ತನ್ನದೇ ಕಚೇರಿ ಸರ್ವರ್‌ನಲ್ಲಿ ನಡೆಯುತ್ತದೆ, ಆದ್ದರಿಂದ ಅದನ್ನು ಅಲ್ಲೇ ನಿಯೋಜಿಸಲಾಗುತ್ತದೆ, ಕ್ಲೌಡ್‌ನಲ್ಲಿ ಅಲ್ಲ. ಇಲ್ಲಿಗೆ ಬರುತ್ತಿದ್ದರೆ ಮೊದಲು ಅದನ್ನು ಕ್ಲೌಡ್‌ಗೆ ಬದಲಾಯಿಸಿ.',
      hi: 'यह बैंक अपने ऑफ़िस सर्वर पर चलता है, इसलिए इसे वहीं डिप्लॉय किया जाता है, क्लाउड पर नहीं। अगर यह यहाँ आ रहा है तो पहले इसे क्लाउड में बदलें।',
    } },
  { code: 'BANKS.HOSTING_UNCHANGED', category: 'BANKS',
    texts: {
      en: '\'{name}\' already runs there.',
      kn: '\'{name}\' ಈಗಾಗಲೇ ಅಲ್ಲೇ ನಡೆಯುತ್ತಿದೆ.',
      hi: '\'{name}\' पहले से वहीं चल रहा है।',
    } },
  { code: 'BANKS.UNDEPLOY_BEFORE_MOVE', category: 'BANKS',
    texts: {
      en: 'Undeploy this bank first (with the reason "Moved to an office server"), then move its data to the office server.',
      kn: 'ಮೊದಲು ಈ ಬ್ಯಾಂಕ್ ಅನ್ನು ನಿಯೋಜನೆಯಿಂದ ತೆಗೆಯಿರಿ (ಕಾರಣ "ಕಚೇರಿ ಸರ್ವರ್‌ಗೆ ಸ್ಥಳಾಂತರ"), ನಂತರ ಅದರ ಡೇಟಾವನ್ನು ಕಚೇರಿ ಸರ್ವರ್‌ಗೆ ಸರಿಸಿ.',
      hi: 'पहले इस बैंक को अनडिप्लॉय करें (कारण "ऑफ़िस सर्वर पर गया"), फिर इसका डेटा ऑफ़िस सर्वर पर ले जाएँ।',
    } },
  { code: 'BANKS.HOSTING_TO_CLOUD', category: 'BANKS',
    texts: {
      en: '\'{name}\' now runs on the cloud. Deploy it when its setup is ready.',
      kn: '\'{name}\' ಈಗ ಕ್ಲೌಡ್‌ನಲ್ಲಿ ನಡೆಯುತ್ತದೆ. ಸಿದ್ಧತೆ ಮುಗಿದಾಗ ಅದನ್ನು ನಿಯೋಜಿಸಿ.',
      hi: '\'{name}\' अब क्लाउड पर चलता है। सेटअप तैयार होने पर इसे डिप्लॉय करें।',
    } },
  { code: 'BANKS.HOSTING_TO_OFFICE', category: 'BANKS',
    texts: {
      en: '\'{name}\' is now recorded as an office-server customer. Issue its licence from the Licences tab.',
      kn: '\'{name}\' ಅನ್ನು ಈಗ ಕಚೇರಿ-ಸರ್ವರ್ ಗ್ರಾಹಕ ಎಂದು ದಾಖಲಿಸಲಾಗಿದೆ. ಪರವಾನಗಿ ಟ್ಯಾಬ್‌ನಿಂದ ಅದರ ಪರವಾನಗಿಯನ್ನು ನೀಡಿ.',
      hi: '\'{name}\' अब ऑफ़िस-सर्वर ग्राहक के रूप में दर्ज है। लाइसेंस टैब से इसका लाइसेंस जारी करें।',
    } },
  { code: 'BANKS.PLATFORM_ONLY_HOSTING', category: 'BANKS',
    texts: {
      en: 'Only platform staff can change where a bank runs.',
      kn: 'ಬ್ಯಾಂಕ್ ಎಲ್ಲಿ ನಡೆಯುತ್ತದೆ ಎಂಬುದನ್ನು ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಸಿಬ್ಬಂದಿ ಮಾತ್ರ ಬದಲಾಯಿಸಬಹುದು.',
      hi: 'बैंक कहाँ चलता है, यह केवल प्लेटफ़ॉर्म स्टाफ़ बदल सकता है।',
    } },
  { code: 'BANKS.RESET_SCREEN_OFFICE_ONLY', category: 'BANKS',
    texts: {
      en: 'On the cloud the new password is always emailed to the admin.',
      kn: 'ಕ್ಲೌಡ್‌ನಲ್ಲಿ ಹೊಸ ಪಾಸ್‌ವರ್ಡ್ ಅನ್ನು ಯಾವಾಗಲೂ ನಿರ್ವಾಹಕರಿಗೆ ಇಮೇಲ್ ಮಾಡಲಾಗುತ್ತದೆ.',
      hi: 'क्लाउड पर नया पासवर्ड हमेशा एडमिन को ईमेल किया जाता है।',
    } },
  { code: 'BANKS.ADMIN_PASSWORD_RESET_SHOWN', category: 'BANKS',
    texts: {
      en: 'A new temporary password was made. Give it to the admin in person or by phone; they must change it when they sign in.',
      kn: 'ಹೊಸ ತಾತ್ಕಾಲಿಕ ಪಾಸ್‌ವರ್ಡ್ ರಚಿಸಲಾಗಿದೆ. ಅದನ್ನು ನಿರ್ವಾಹಕರಿಗೆ ನೇರವಾಗಿ ಅಥವಾ ಫೋನ್ ಮೂಲಕ ತಿಳಿಸಿ; ಸೈನ್ ಇನ್ ಮಾಡಿದಾಗ ಅವರು ಅದನ್ನು ಬದಲಾಯಿಸಬೇಕು.',
      hi: 'नया अस्थायी पासवर्ड बनाया गया। इसे एडमिन को सीधे या फ़ोन पर बताएँ; साइन इन करते समय उन्हें इसे बदलना होगा।',
    } },
  { code: 'BANKS.ADMIN_ON_OFFICE_SERVER', category: 'BANKS',
    texts: {
      en: 'This bank runs on its own office server. Its admin\'s password is reset on that server (System page), not here.',
      kn: 'ಈ ಬ್ಯಾಂಕ್ ತನ್ನದೇ ಕಚೇರಿ ಸರ್ವರ್‌ನಲ್ಲಿ ನಡೆಯುತ್ತದೆ. ಅದರ ನಿರ್ವಾಹಕರ ಪಾಸ್‌ವರ್ಡ್ ಅನ್ನು ಆ ಸರ್ವರ್‌ನಲ್ಲೇ ಮರುಹೊಂದಿಸಲಾಗುತ್ತದೆ, ಇಲ್ಲಿ ಅಲ್ಲ.',
      hi: 'यह बैंक अपने ऑफ़िस सर्वर पर चलता है। इसके एडमिन का पासवर्ड उसी सर्वर पर रीसेट होता है, यहाँ नहीं।',
    } },
  { code: 'BANKS.CROSS_TENANT_SETTING', category: 'BANKS',
    texts: {
      en: 'You can only change this setting for your own institution.',
      kn: 'ನಿಮ್ಮ ಸ್ವಂತ ಸಂಸ್ಥೆಗೆ ಮಾತ್ರ ಈ ಸೆಟ್ಟಿಂಗ್ ಅನ್ನು ಬದಲಾಯಿಸಬಹುದು.',
      hi: 'आप यह सेटिंग केवल अपनी संस्था के लिए बदल सकते हैं।',
    } },
  { code: 'BANKS.HAS_ROLES', category: 'BANKS',
    texts: {
      en: 'Cannot delete \'{name}\': {count} custom role(s) still exist under this institution. Remove them first.',
      kn: '\'{name}\' ಅಳಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ: ಈ ಸಂಸ್ಥೆಯಲ್ಲಿ ಇನ್ನೂ {count} ಕಸ್ಟಮ್ ಪಾತ್ರ(ಗಳು) ಇವೆ. ಮೊದಲು ಅವುಗಳನ್ನು ತೆಗೆಯಿರಿ.',
      hi: '\'{name}\' हटाया नहीं जा सकता: इस संस्था में अभी {count} कस्टम भूमिका(एँ) हैं। पहले उन्हें हटाएँ।',
    } },
  { code: 'BANKS.HAS_ACCOUNT_PRODUCTS', category: 'BANKS',
    texts: {
      en: 'Cannot delete \'{name}\': {count} account product(s) still exist under this institution. Remove them first.',
      kn: '\'{name}\' ಅಳಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ: ಈ ಸಂಸ್ಥೆಯಲ್ಲಿ ಇನ್ನೂ {count} ಖಾತೆ ಉತ್ಪನ್ನ(ಗಳು) ಇವೆ. ಮೊದಲು ಅವುಗಳನ್ನು ತೆಗೆಯಿರಿ.',
      hi: '\'{name}\' हटाया नहीं जा सकता: इस संस्था में अभी {count} खाता उत्पाद हैं। पहले उन्हें हटाएँ।',
    } },
  { code: 'BANKS.TRANSLITERATION_MODE_ONLINE', category: 'BANKS',
    texts: {
      en: 'Branches of \'{name}\' may now choose Google to convert names. At branches that do, names typed on member forms leave your systems.',
      kn: '\'{name}\' ನ ಶಾಖೆಗಳು ಈಗ ಹೆಸರುಗಳನ್ನು ಪರಿವರ್ತಿಸಲು Google ಆಯ್ಕೆ ಮಾಡಬಹುದು. ಹಾಗೆ ಮಾಡುವ ಶಾಖೆಗಳಲ್ಲಿ, ಸದಸ್ಯರ ಫಾರ್ಮ್‌ಗಳಲ್ಲಿ ಟೈಪ್ ಮಾಡಿದ ಹೆಸರುಗಳು ನಿಮ್ಮ ವ್ಯವಸ್ಥೆಯಿಂದ ಹೊರಗೆ ಹೋಗುತ್ತವೆ.',
      hi: '\'{name}\' की शाखाएँ अब नाम बदलने के लिए Google चुन सकती हैं। ऐसा करने वाली शाखाओं में सदस्य फ़ॉर्म पर लिखे नाम आपके सिस्टम से बाहर जाते हैं।',
    } },
  { code: 'BANKS.TRANSLITERATION_MODE_OFFLINE', category: 'BANKS',
    texts: {
      en: 'Every branch of \'{name}\' now converts names entirely within this application. Nothing a member tells you leaves your systems.',
      kn: '\'{name}\' ನ ಪ್ರತಿಯೊಂದು ಶಾಖೆ ಈಗ ಹೆಸರುಗಳನ್ನು ಸಂಪೂರ್ಣವಾಗಿ ಈ ಅಪ್ಲಿಕೇಶನ್‌ನೊಳಗೆ ಪರಿವರ್ತಿಸುತ್ತದೆ. ಸದಸ್ಯರು ತಿಳಿಸುವ ಯಾವುದೂ ನಿಮ್ಮ ವ್ಯವಸ್ಥೆಯಿಂದ ಹೊರಗೆ ಹೋಗುವುದಿಲ್ಲ.',
      hi: '\'{name}\' की हर शाखा अब नाम पूरी तरह इसी ऐप्लिकेशन में बदलती है। सदस्य की दी कोई जानकारी आपके सिस्टम से बाहर नहीं जाती।',
    } },
  { code: 'PLATFORM.ONLY', category: 'PLATFORM',
    texts: {
      en: 'Only the platform team can see this.',
      kn: 'ಇದನ್ನು ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ತಂಡ ಮಾತ್ರ ನೋಡಬಹುದು.',
      hi: 'इसे केवल प्लेटफ़ॉर्म टीम देख सकती है।',
    } },
  { code: 'PLATFORM.BANK_NOT_FOUND', category: 'PLATFORM',
    texts: {
      en: 'Bank not found.',
      kn: 'ಬ್ಯಾಂಕ್ ಕಂಡುಬಂದಿಲ್ಲ.',
      hi: 'बैंक नहीं मिला।',
    } },
  { code: 'PLATFORM.LICENCE_CLOUD_BANK', category: 'PLATFORM',
    texts: {
      en: 'Licences are only for banks on their own office server. This bank runs on the cloud.',
      kn: 'ಪರವಾನಗಿಗಳು ತಮ್ಮದೇ ಕಚೇರಿ ಸರ್ವರ್‌ನಲ್ಲಿರುವ ಬ್ಯಾಂಕ್‌ಗಳಿಗೆ ಮಾತ್ರ. ಈ ಬ್ಯಾಂಕ್ ಕ್ಲೌಡ್‌ನಲ್ಲಿ ನಡೆಯುತ್ತದೆ.',
      hi: 'लाइसेंस केवल अपने ऑफ़िस सर्वर वाले बैंकों के लिए हैं। यह बैंक क्लाउड पर चलता है।',
    } },
  { code: 'PLATFORM.LICENCE_DATES', category: 'PLATFORM',
    texts: {
      en: 'The end date must be today or later, and after the start date.',
      kn: 'ಕೊನೆಯ ದಿನಾಂಕ ಇಂದು ಅಥವಾ ನಂತರದ್ದಾಗಿರಬೇಕು ಮತ್ತು ಆರಂಭದ ದಿನಾಂಕದ ನಂತರ ಇರಬೇಕು.',
      hi: 'अंतिम तिथि आज या उसके बाद की और आरंभ तिथि के बाद की होनी चाहिए।',
    } },
  { code: 'PLATFORM.LICENCE_KEY_MISSING', category: 'PLATFORM',
    texts: {
      en: 'Licence signing is not set up on this server (LICENCE_SIGNING_KEY_FILE). Use deploy/tools/release-keys.mjs instead.',
      kn: 'ಈ ಸರ್ವರ್‌ನಲ್ಲಿ ಪರವಾನಗಿ ಸಹಿ ವ್ಯವಸ್ಥೆ ಹೊಂದಿಸಿಲ್ಲ (LICENCE_SIGNING_KEY_FILE). ಬದಲಿಗೆ deploy/tools/release-keys.mjs ಬಳಸಿ.',
      hi: 'इस सर्वर पर लाइसेंस साइनिंग सेट नहीं है (LICENCE_SIGNING_KEY_FILE)। इसके बजाय deploy/tools/release-keys.mjs इस्तेमाल करें।',
    } },
  { code: 'PLATFORM.LICENCE_NOT_FOUND', category: 'PLATFORM',
    texts: {
      en: 'Licence not found.',
      kn: 'ಪರವಾನಗಿ ಕಂಡುಬಂದಿಲ್ಲ.',
      hi: 'लाइसेंस नहीं मिला।',
    } },
  { code: 'PLATFORM.RELEASE_MISMATCH', category: 'PLATFORM',
    texts: {
      en: 'The file name and the version do not match.',
      kn: 'ಫೈಲ್ ಹೆಸರು ಮತ್ತು ಆವೃತ್ತಿ ಹೊಂದಿಕೆಯಾಗುತ್ತಿಲ್ಲ.',
      hi: 'फ़ाइल का नाम और संस्करण मेल नहीं खाते।',
    } },
  { code: 'PLATFORM.RELEASE_EXISTS', category: 'PLATFORM',
    texts: {
      en: 'Version {version} is already published.',
      kn: 'ಆವೃತ್ತಿ {version} ಈಗಾಗಲೇ ಪ್ರಕಟವಾಗಿದೆ.',
      hi: 'संस्करण {version} पहले से प्रकाशित है।',
    } },
  { code: 'PLATFORM.RELEASE_NOT_FOUND', category: 'PLATFORM',
    texts: {
      en: 'Release not found.',
      kn: 'ಬಿಡುಗಡೆ ಕಂಡುಬಂದಿಲ್ಲ.',
      hi: 'रिलीज़ नहीं मिली।',
    } },
];

export async function seedSystemMessagesBatch27() {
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

  console.log(
    `✅ System messages batch 27 seeded (${created} new, ${MESSAGES.length - created} already present)`,
  );
}
