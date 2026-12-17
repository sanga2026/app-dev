import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/** Thirty-first batch — Messages (email / SMS / WhatsApp templates). Same pattern as 1-30. */
const T = (en: string, kn: string, hi: string) => ({ en, kn, hi });
const MESSAGES: { code: string; category: string; texts: Record<string, string> }[] = [
  { code: 'MESSAGES.NO_BANK', category: 'MESSAGES', texts: T('Only bank or platform staff can manage messages.', 'ಬ್ಯಾಂಕ್ ಅಥವಾ ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಸಿಬ್ಬಂದಿ ಮಾತ್ರ ಸಂದೇಶಗಳನ್ನು ನಿರ್ವಹಿಸಬಹುದು.', 'केवल बैंक या प्लेटफ़ॉर्म के कर्मचारी संदेश संभाल सकते हैं।') },
  { code: 'MESSAGES.TEMPLATE_NOT_FOUND', category: 'MESSAGES', texts: T('Message template not found.', 'ಸಂದೇಶದ ಮಾದರಿ ಕಂಡುಬಂದಿಲ್ಲ.', 'संदेश का टेम्पलेट नहीं मिला।') },
  { code: 'MESSAGES.BODY_REQUIRED', category: 'MESSAGES', texts: T('Write the message text.', 'ಸಂದೇಶದ ಪಠ್ಯವನ್ನು ಬರೆಯಿರಿ.', 'संदेश का पाठ लिखें।') },
  { code: 'MESSAGES.BODY_TOO_LONG', category: 'MESSAGES', texts: T('This message is too long (at most {max} characters).', 'ಈ ಸಂದೇಶ ತುಂಬಾ ಉದ್ದವಾಗಿದೆ (ಗರಿಷ್ಠ {max} ಅಕ್ಷರಗಳು).', 'यह संदेश बहुत लंबा है (अधिकतम {max} अक्षर)।') },
  { code: 'MESSAGES.SUBJECT_REQUIRED', category: 'MESSAGES', texts: T('Write the email subject.', 'ಇಮೇಲ್ ವಿಷಯವನ್ನು ಬರೆಯಿರಿ.', 'ईमेल का विषय लिखें।') },
  { code: 'MESSAGES.UNKNOWN_VALUE', category: 'MESSAGES', texts: T('This message cannot use {value}. Pick values from the list.', 'ಈ ಸಂದೇಶದಲ್ಲಿ {value} ಬಳಸಲು ಸಾಧ್ಯವಿಲ್ಲ. ಪಟ್ಟಿಯಿಂದ ಮೌಲ್ಯಗಳನ್ನು ಆಯ್ಕೆಮಾಡಿ.', 'इस संदेश में {value} का उपयोग नहीं हो सकता। सूची से मान चुनें।') },
  { code: 'MESSAGES.NO_PASSWORD_IN_EMAIL', category: 'MESSAGES', texts: T('The temporary password can only be sent by SMS or WhatsApp, never by email.', 'ತಾತ್ಕಾಲಿಕ ಪಾಸ್‌ವರ್ಡ್ ಅನ್ನು SMS ಅಥವಾ WhatsApp ಮೂಲಕ ಮಾತ್ರ ಕಳುಹಿಸಬಹುದು, ಇಮೇಲ್ ಮೂಲಕ ಎಂದಿಗೂ ಇಲ್ಲ.', 'अस्थायी पासवर्ड केवल SMS या WhatsApp से भेजा जा सकता है, ईमेल से कभी नहीं।') },
  { code: 'MESSAGES.DELIVERED_READ_ONLY', category: 'MESSAGES', texts: T('Messages delivered with the platform cannot be changed. Copy it and change the copy.', 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್‌ನೊಂದಿಗೆ ಬಂದ ಸಂದೇಶಗಳನ್ನು ಬದಲಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ. ಪ್ರತಿ ಮಾಡಿ ಅದನ್ನು ಬದಲಿಸಿ.', 'प्लेटफ़ॉर्म के साथ आए संदेश बदले नहीं जा सकते। उसकी कॉपी बनाकर कॉपी बदलें।') },
  { code: 'MESSAGES.NOT_YOURS', category: 'MESSAGES', texts: T('Only the bank that made this message can change it.', 'ಈ ಸಂದೇಶವನ್ನು ರಚಿಸಿದ ಬ್ಯಾಂಕ್ ಮಾತ್ರ ಇದನ್ನು ಬದಲಿಸಬಹುದು.', 'यह संदेश केवल वही बैंक बदल सकता है जिसने इसे बनाया।') },
  { code: 'MESSAGES.DEFAULT_CANNOT_BE_OFF', category: 'MESSAGES', texts: T('Choose another message to send by default before switching this one off.', 'ಇದನ್ನು ನಿಲ್ಲಿಸುವ ಮೊದಲು ಡೀಫಾಲ್ಟ್ ಆಗಿ ಕಳುಹಿಸಲು ಬೇರೊಂದು ಸಂದೇಶ ಆಯ್ಕೆಮಾಡಿ.', 'इसे बंद करने से पहले डिफ़ॉल्ट रूप से भेजने के लिए कोई दूसरा संदेश चुनें।') },
  { code: 'MESSAGES.IN_USE', category: 'MESSAGES', texts: T('This message is chosen for sending. Choose another one first.', 'ಈ ಸಂದೇಶವನ್ನು ಕಳುಹಿಸಲು ಆಯ್ಕೆ ಮಾಡಲಾಗಿದೆ. ಮೊದಲು ಬೇರೊಂದನ್ನು ಆಯ್ಕೆಮಾಡಿ.', 'यह संदेश भेजने के लिए चुना गया है। पहले कोई दूसरा चुनें।') },
  { code: 'MESSAGES.DELIVERED_CANNOT_DELETE', category: 'MESSAGES', texts: T('Messages delivered with the platform cannot be deleted. Switch it off instead.', 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್‌ನೊಂದಿಗೆ ಬಂದ ಸಂದೇಶಗಳನ್ನು ಅಳಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ. ಬದಲಿಗೆ ಅದನ್ನು ನಿಲ್ಲಿಸಿ.', 'प्लेटफ़ॉर्म के साथ आए संदेश हटाए नहीं जा सकते। इसके बजाय उसे बंद करें।') },
  { code: 'MESSAGES.DEFAULT_CANNOT_DELETE', category: 'MESSAGES', texts: T('This message is sent by default. Choose another one first.', 'ಈ ಸಂದೇಶ ಡೀಫಾಲ್ಟ್ ಆಗಿ ಕಳುಹಿಸಲಾಗುತ್ತದೆ. ಮೊದಲು ಬೇರೊಂದನ್ನು ಆಯ್ಕೆಮಾಡಿ.', 'यह संदेश डिफ़ॉल्ट रूप से भेजा जाता है। पहले कोई दूसरा चुनें।') },
  { code: 'MESSAGES.INACTIVE', category: 'MESSAGES', texts: T('Switch this message on before choosing it.', 'ಆಯ್ಕೆ ಮಾಡುವ ಮೊದಲು ಈ ಸಂದೇಶವನ್ನು ಚಾಲೂ ಮಾಡಿ.', 'चुनने से पहले इस संदेश को चालू करें।') },
  { code: 'MESSAGES.TEMPLATE_REQUIRED', category: 'MESSAGES', texts: T('Choose the message to send.', 'ಕಳುಹಿಸಬೇಕಾದ ಸಂದೇಶವನ್ನು ಆಯ್ಕೆಮಾಡಿ.', 'भेजने के लिए संदेश चुनें।') },
  { code: 'MESSAGES.TYPE_MISMATCH', category: 'MESSAGES', texts: T('That template is for a different message or channel.', 'ಆ ಮಾದರಿ ಬೇರೆ ಸಂದೇಶ ಅಥವಾ ಮಾಧ್ಯಮಕ್ಕೆ.', 'वह टेम्पलेट किसी दूसरे संदेश या माध्यम के लिए है।') },
  { code: 'MESSAGES.LANGUAGE_MISMATCH', category: 'MESSAGES', texts: T('That template is in a different language.', 'ಆ ಮಾದರಿ ಬೇರೆ ಭಾಷೆಯಲ್ಲಿದೆ.', 'वह टेम्पलेट किसी दूसरी भाषा में है।') },
  { code: 'MESSAGES.REQUIRED', category: 'MESSAGES', texts: T('Sign-in messages cannot be switched off: without them a new user cannot sign in.', 'ಸೈನ್-ಇನ್ ಸಂದೇಶಗಳನ್ನು ನಿಲ್ಲಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ: ಅವುಗಳಿಲ್ಲದೆ ಹೊಸ ಬಳಕೆದಾರರು ಸೈನ್ ಇನ್ ಮಾಡಲು ಸಾಧ್ಯವಿಲ್ಲ.', 'साइन-इन संदेश बंद नहीं किए जा सकते: इनके बिना नया उपयोगकर्ता साइन इन नहीं कर सकता।') },
  { code: 'MESSAGES.PLATFORM_ONLY', category: 'MESSAGES', texts: T('Messages from the platform can only be switched off by the platform.', 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್‌ನ ಸಂದೇಶಗಳನ್ನು ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಮಾತ್ರ ನಿಲ್ಲಿಸಬಹುದು.', 'प्लेटफ़ॉर्म के संदेश केवल प्लेटफ़ॉर्म ही बंद कर सकता है।') },
  { code: 'MESSAGES.BANK_ONLY', category: 'MESSAGES', texts: T('Only a bank sets how its own messages look.', 'ಬ್ಯಾಂಕ್ ಮಾತ್ರ ತನ್ನ ಸಂದೇಶಗಳ ರೂಪವನ್ನು ಹೊಂದಿಸುತ್ತದೆ.', 'केवल बैंक ही तय करता है कि उसके संदेश कैसे दिखें।') },
  { code: 'MESSAGES.TEST_NO_EMAIL', category: 'MESSAGES', texts: T('Your user has no email address to send the test to.', 'ಪರೀಕ್ಷಾ ಸಂದೇಶ ಕಳುಹಿಸಲು ನಿಮ್ಮ ಬಳಕೆದಾರರಿಗೆ ಇಮೇಲ್ ವಿಳಾಸವಿಲ್ಲ.', 'परीक्षण भेजने के लिए आपके उपयोगकर्ता का कोई ईमेल पता नहीं है।') },
  { code: 'MESSAGES.TEST_NO_PHONE', category: 'MESSAGES', texts: T('Your user has no mobile number to send the test to.', 'ಪರೀಕ್ಷಾ ಸಂದೇಶ ಕಳುಹಿಸಲು ನಿಮ್ಮ ಬಳಕೆದಾರರಿಗೆ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯಿಲ್ಲ.', 'परीक्षण भेजने के लिए आपके उपयोगकर्ता का कोई मोबाइल नंबर नहीं है।') },
  { code: 'MESSAGES.EMAIL_NOT_SET_UP', category: 'MESSAGES', texts: T('Email sending is not set up on this server yet.', 'ಈ ಸರ್ವರ್‌ನಲ್ಲಿ ಇಮೇಲ್ ಕಳುಹಿಸುವಿಕೆ ಇನ್ನೂ ಹೊಂದಿಸಿಲ್ಲ.', 'इस सर्वर पर ईमेल भेजना अभी सेट नहीं है।') },
  { code: 'MESSAGES.SMS_NOT_SET_UP', category: 'MESSAGES', texts: T('SMS sending is not set up on this server yet.', 'ಈ ಸರ್ವರ್‌ನಲ್ಲಿ SMS ಕಳುಹಿಸುವಿಕೆ ಇನ್ನೂ ಹೊಂದಿಸಿಲ್ಲ.', 'इस सर्वर पर SMS भेजना अभी सेट नहीं है।') },
  { code: 'MESSAGES.WHATSAPP_NOT_SET_UP', category: 'MESSAGES', texts: T('WhatsApp sending is not set up on this server yet.', 'ಈ ಸರ್ವರ್‌ನಲ್ಲಿ WhatsApp ಕಳುಹಿಸುವಿಕೆ ಇನ್ನೂ ಹೊಂದಿಸಿಲ್ಲ.', 'इस सर्वर पर WhatsApp भेजना अभी सेट नहीं है।') },
  { code: 'MESSAGES.NO_PROVIDER_ID', category: 'MESSAGES', texts: T('Enter the approved template id from your SMS/WhatsApp provider first.', 'ಮೊದಲು ನಿಮ್ಮ SMS/WhatsApp ಸೇವಾದಾರರಿಂದ ಅನುಮೋದಿತ ಮಾದರಿ ಐಡಿ ನಮೂದಿಸಿ.', 'पहले अपने SMS/WhatsApp प्रदाता से स्वीकृत टेम्पलेट आईडी दर्ज करें।') },
  { code: 'MESSAGES.TEST_FAILED', category: 'MESSAGES', texts: T('The test message was not accepted by the provider. Check the server log.', 'ಪರೀಕ್ಷಾ ಸಂದೇಶವನ್ನು ಸೇವಾದಾರರು ಸ್ವೀಕರಿಸಲಿಲ್ಲ. ಸರ್ವರ್ ಲಾಗ್ ಪರಿಶೀಲಿಸಿ.', 'प्रदाता ने परीक्षण संदेश स्वीकार नहीं किया। सर्वर लॉग देखें।') },
];

export async function seedSystemMessagesBatch31() {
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
  console.log(`✅ System messages batch 31 seeded (${created} new, ${MESSAGES.length - created} already present)`);
}
