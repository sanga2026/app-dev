import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Twenty-sixth batch — on-premise installations: licence file, updates,
 * System page (docs/on-premise.md). Same idempotent seed pattern as 1-25.
 */
const MESSAGES: {
  code: string;
  category: string;
  texts: Record<string, string>;
  description?: string;
}[] = [
  { code: 'LICENCE.UNREADABLE', category: 'LICENCE',
    texts: {
      en: 'This is not a Banking OS licence file.',
      kn: 'ಇದು ಬ್ಯಾಂಕಿಂಗ್ ಓಎಸ್ ಪರವಾನಗಿ ಫೈಲ್ ಅಲ್ಲ.',
      hi: 'यह बैंकिंग ओएस लाइसेंस फ़ाइल नहीं है।',
    } },
  { code: 'LICENCE.NOT_GENUINE', category: 'LICENCE',
    texts: {
      en: 'This licence file was not issued by your provider, or it has been changed.',
      kn: 'ಈ ಪರವಾನಗಿ ಫೈಲ್ ನಿಮ್ಮ ಸೇವಾದಾರರು ನೀಡಿದ್ದಲ್ಲ, ಅಥವಾ ಅದನ್ನು ಬದಲಾಯಿಸಲಾಗಿದೆ.',
      hi: 'यह लाइसेंस फ़ाइल आपके प्रदाता ने जारी नहीं की है, या इसे बदला गया है।',
    } },
  { code: 'LICENCE.ALREADY_ENDED', category: 'LICENCE',
    texts: {
      en: 'This licence ended on {date}. Ask your provider for a current one.',
      kn: 'ಈ ಪರವಾನಗಿ {date} ರಂದು ಮುಗಿದಿದೆ. ಹೊಸದನ್ನು ನಿಮ್ಮ ಸೇವಾದಾರರಿಂದ ಕೇಳಿ.',
      hi: 'यह लाइसेंस {date} को समाप्त हो गया। अपने प्रदाता से नया लाइसेंस माँगें।',
    } },
  { code: 'LICENCE.OTHER_BANK', category: 'LICENCE',
    texts: {
      en: 'This licence was issued for a different bank.',
      kn: 'ಈ ಪರವಾನಗಿಯನ್ನು ಬೇರೆ ಬ್ಯಾಂಕ್‌ಗೆ ನೀಡಲಾಗಿದೆ.',
      hi: 'यह लाइसेंस किसी दूसरे बैंक के लिए जारी किया गया है।',
    } },
  { code: 'LICENCE.TRIAL_ENDED', category: 'LICENCE',
    texts: {
      en: 'The trial period of this installation has ended. You can still view and print everything. To save new work, ask your provider for a licence file and upload it under System → Licence.',
      kn: 'ಈ ಸ್ಥಾಪನೆಯ ಪ್ರಾಯೋಗಿಕ ಅವಧಿ ಮುಗಿದಿದೆ. ಎಲ್ಲವನ್ನೂ ನೋಡಬಹುದು ಮತ್ತು ಮುದ್ರಿಸಬಹುದು. ಹೊಸ ಕೆಲಸ ಉಳಿಸಲು ನಿಮ್ಮ ಸೇವಾದಾರರಿಂದ ಪರವಾನಗಿ ಫೈಲ್ ಪಡೆದು ವ್ಯವಸ್ಥೆ → ಪರವಾನಗಿ ಯಲ್ಲಿ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ.',
      hi: 'इस इंस्टॉलेशन की परीक्षण अवधि समाप्त हो गई है। आप सब कुछ देख और प्रिंट कर सकते हैं। नया काम सहेजने के लिए अपने प्रदाता से लाइसेंस फ़ाइल लेकर सिस्टम → लाइसेंस में अपलोड करें।',
    } },
  { code: 'LICENCE.ENDED', category: 'LICENCE',
    texts: {
      en: 'The licence for this installation ended on {date}. You can still view and print everything. To save new work, ask your provider for a new licence file and upload it under System → Licence.',
      kn: 'ಈ ಸ್ಥಾಪನೆಯ ಪರವಾನಗಿ {date} ರಂದು ಮುಗಿದಿದೆ. ಎಲ್ಲವನ್ನೂ ನೋಡಬಹುದು ಮತ್ತು ಮುದ್ರಿಸಬಹುದು. ಹೊಸ ಕೆಲಸ ಉಳಿಸಲು ನಿಮ್ಮ ಸೇವಾದಾರರಿಂದ ಹೊಸ ಪರವಾನಗಿ ಫೈಲ್ ಪಡೆದು ವ್ಯವಸ್ಥೆ → ಪರವಾನಗಿ ಯಲ್ಲಿ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ.',
      hi: 'इस इंस्टॉलेशन का लाइसेंस {date} को समाप्त हो गया। आप सब कुछ देख और प्रिंट कर सकते हैं। नया काम सहेजने के लिए अपने प्रदाता से नई लाइसेंस फ़ाइल लेकर सिस्टम → लाइसेंस में अपलोड करें।',
    } },
  { code: 'LICENCE.BRANCH_LIMIT', category: 'LICENCE',
    texts: {
      en: 'The licence allows {max} branch(es), and all of them are in use. Ask your provider for a licence with more branches.',
      kn: 'ಪರವಾನಗಿ {max} ಶಾಖೆಗಳಿಗೆ ಅನುಮತಿಸುತ್ತದೆ, ಎಲ್ಲವೂ ಬಳಕೆಯಲ್ಲಿವೆ. ಹೆಚ್ಚು ಶಾಖೆಗಳ ಪರವಾನಗಿಯನ್ನು ನಿಮ್ಮ ಸೇವಾದಾರರಿಂದ ಕೇಳಿ.',
      hi: 'लाइसेंस {max} शाखाओं की अनुमति देता है और सभी उपयोग में हैं। अधिक शाखाओं वाला लाइसेंस अपने प्रदाता से माँगें।',
    } },
  { code: 'LICENCE.CLOUD', category: 'LICENCE',
    texts: {
      en: 'Licence files are only used on an on-premise installation.',
      kn: 'ಪರವಾನಗಿ ಫೈಲ್‌ಗಳನ್ನು ಸ್ವಂತ ಸರ್ವರ್ ಸ್ಥಾಪನೆಯಲ್ಲಿ ಮಾತ್ರ ಬಳಸಲಾಗುತ್ತದೆ.',
      hi: 'लाइसेंस फ़ाइलें केवल अपने सर्वर वाले इंस्टॉलेशन पर उपयोग होती हैं।',
    } },
  { code: 'UPDATES.NO_FEED', category: 'UPDATES',
    texts: {
      en: 'Online update checks are not set up on this installation. Upload the update file instead.',
      kn: 'ಈ ಸ್ಥಾಪನೆಯಲ್ಲಿ ಆನ್‌ಲೈನ್ ನವೀಕರಣ ಪರಿಶೀಲನೆ ಹೊಂದಿಸಿಲ್ಲ. ಬದಲಿಗೆ ನವೀಕರಣ ಫೈಲ್ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ.',
      hi: 'इस इंस्टॉलेशन पर ऑनलाइन अपडेट जाँच सेट नहीं है। इसके बजाय अपडेट फ़ाइल अपलोड करें।',
    } },
  { code: 'UPDATES.CHECK_FAILED', category: 'UPDATES',
    texts: {
      en: 'Could not reach the update server. Check the internet connection, or upload the update file instead.',
      kn: 'ನವೀಕರಣ ಸರ್ವರ್ ತಲುಪಲಾಗಲಿಲ್ಲ. ಇಂಟರ್ನೆಟ್ ಸಂಪರ್ಕ ಪರಿಶೀಲಿಸಿ, ಅಥವಾ ನವೀಕರಣ ಫೈಲ್ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ.',
      hi: 'अपडेट सर्वर तक नहीं पहुँच सके। इंटरनेट कनेक्शन जाँचें, या अपडेट फ़ाइल अपलोड करें।',
    } },
  { code: 'UPDATES.NOTHING_TO_DOWNLOAD', category: 'UPDATES',
    texts: {
      en: 'There is no newer version to download. Check for updates first.',
      kn: 'ಡೌನ್‌ಲೋಡ್ ಮಾಡಲು ಹೊಸ ಆವೃತ್ತಿ ಇಲ್ಲ. ಮೊದಲು ನವೀಕರಣಗಳನ್ನು ಪರಿಶೀಲಿಸಿ.',
      hi: 'डाउनलोड करने के लिए कोई नया संस्करण नहीं है। पहले अपडेट जाँचें।',
    } },
  { code: 'UPDATES.DOWNLOAD_FAILED', category: 'UPDATES',
    texts: {
      en: 'The download did not finish. Try again when the connection is steadier.',
      kn: 'ಡೌನ್‌ಲೋಡ್ ಪೂರ್ಣಗೊಳ್ಳಲಿಲ್ಲ. ಸಂಪರ್ಕ ಸ್ಥಿರವಾದಾಗ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
      hi: 'डाउनलोड पूरा नहीं हुआ। कनेक्शन स्थिर होने पर फिर कोशिश करें।',
    } },
  { code: 'UPDATES.BAD_FILE_NAME', category: 'UPDATES',
    texts: {
      en: 'Choose the update file named like banking-os-1.2.0.tar.gz, exactly as your provider sent it.',
      kn: 'banking-os-1.2.0.tar.gz ರೀತಿಯ ಹೆಸರಿನ ನವೀಕರಣ ಫೈಲ್ ಅನ್ನು, ಸೇವಾದಾರರು ಕಳುಹಿಸಿದಂತೆಯೇ ಆಯ್ಕೆಮಾಡಿ.',
      hi: 'banking-os-1.2.0.tar.gz जैसे नाम वाली अपडेट फ़ाइल चुनें, ठीक वैसी जैसी प्रदाता ने भेजी।',
    } },
  { code: 'UPDATES.NO_SIGNATURE', category: 'UPDATES',
    texts: {
      en: 'The signature file (.sig) that came with the update is needed too.',
      kn: 'ನವೀಕರಣದ ಜೊತೆ ಬಂದ ಸಹಿ ಫೈಲ್ (.sig) ಕೂಡ ಬೇಕು.',
      hi: 'अपडेट के साथ आई हस्ताक्षर फ़ाइल (.sig) भी चाहिए।',
    } },
  { code: 'UPDATES.NOT_FOUND', category: 'UPDATES',
    texts: {
      en: 'That update file is not on this server.',
      kn: 'ಆ ನವೀಕರಣ ಫೈಲ್ ಈ ಸರ್ವರ್‌ನಲ್ಲಿ ಇಲ್ಲ.',
      hi: 'वह अपडेट फ़ाइल इस सर्वर पर नहीं है।',
    } },
  { code: 'UPDATES.NOT_GENUINE', category: 'UPDATES',
    texts: {
      en: 'This update file was not issued by your provider, or it was damaged on the way. Ask for it again.',
      kn: 'ಈ ನವೀಕರಣ ಫೈಲ್ ನಿಮ್ಮ ಸೇವಾದಾರರು ನೀಡಿದ್ದಲ್ಲ, ಅಥವಾ ದಾರಿಯಲ್ಲಿ ಹಾಳಾಗಿದೆ. ಮತ್ತೆ ಕೇಳಿ.',
      hi: 'यह अपडेट फ़ाइल आपके प्रदाता ने जारी नहीं की, या रास्ते में खराब हो गई। फिर से माँगें।',
    } },
  { code: 'UPDATES.NOT_NEWER', category: 'UPDATES',
    texts: {
      en: 'Version {version} is not newer than the one running ({current}).',
      kn: 'ಆವೃತ್ತಿ {version} ಈಗ ಚಲಿಸುತ್ತಿರುವ ({current}) ಗಿಂತ ಹೊಸದಲ್ಲ.',
      hi: 'संस्करण {version} चल रहे संस्करण ({current}) से नया नहीं है।',
    } },
  { code: 'UPDATES.BUSY', category: 'UPDATES',
    texts: {
      en: 'An update or backup is already running. Wait for it to finish.',
      kn: 'ಒಂದು ನವೀಕರಣ ಅಥವಾ ಬ್ಯಾಕಪ್ ಈಗಾಗಲೇ ನಡೆಯುತ್ತಿದೆ. ಮುಗಿಯುವವರೆಗೆ ಕಾಯಿರಿ.',
      hi: 'एक अपडेट या बैकअप पहले से चल रहा है। उसके पूरा होने तक प्रतीक्षा करें।',
    } },
  { code: 'UPDATES.CLOUD', category: 'UPDATES',
    texts: {
      en: 'This is a cloud installation; updates are installed by the platform team.',
      kn: 'ಇದು ಕ್ಲೌಡ್ ಸ್ಥಾಪನೆ; ನವೀಕರಣಗಳನ್ನು ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ತಂಡ ಸ್ಥಾಪಿಸುತ್ತದೆ.',
      hi: 'यह क्लाउड इंस्टॉलेशन है; अपडेट प्लेटफ़ॉर्म टीम इंस्टॉल करती है।',
    } },
  { code: 'UPDATES.NO_PACKAGE', category: 'UPDATES',
    texts: {
      en: 'Choose the update file (banking-os-….tar.gz) to upload.',
      kn: 'ಅಪ್‌ಲೋಡ್ ಮಾಡಲು ನವೀಕರಣ ಫೈಲ್ (banking-os-….tar.gz) ಆಯ್ಕೆಮಾಡಿ.',
      hi: 'अपलोड करने के लिए अपडेट फ़ाइल (banking-os-….tar.gz) चुनें।',
    } },
  { code: 'DEPLOYMENT.CLOUD_PLATFORM_ONLY', category: 'DEPLOYMENT',
    texts: {
      en: 'On a cloud installation this is managed by the platform team.',
      kn: 'ಕ್ಲೌಡ್ ಸ್ಥಾಪನೆಯಲ್ಲಿ ಇದನ್ನು ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ತಂಡ ನಿರ್ವಹಿಸುತ್ತದೆ.',
      hi: 'क्लाउड इंस्टॉलेशन पर इसे प्लेटफ़ॉर्म टीम संभालती है।',
    } },
];

export async function seedSystemMessagesBatch26() {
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
    `✅ System messages batch 26 seeded (${created} new, ${MESSAGES.length - created} already present)`,
  );
}
