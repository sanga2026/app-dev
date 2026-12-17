import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/** Thirtieth batch — Forms & Reports (document templates and printing). Same pattern as 1-29. */
const T = (en: string, kn: string, hi: string) => ({ en, kn, hi });
const MESSAGES: { code: string; category: string; texts: Record<string, string> }[] = [
  { code: "DOCUMENTS.BANK_NOT_FOUND", category: 'DOCUMENTS', texts: T("Bank not found.", "ಬ್ಯಾಂಕ್ ಕಂಡುಬಂದಿಲ್ಲ.", "बैंक नहीं मिला।") },
  { code: "DOCUMENTS.ACCOUNT_REQUIRED", category: 'DOCUMENTS', texts: T("Choose the account to print this for.", "ಇದನ್ನು ಮುದ್ರಿಸಲು ಖಾತೆಯನ್ನು ಆಯ್ಕೆಮಾಡಿ.", "जिस खाते के लिए छापना है, उसे चुनें।") },
  { code: "DOCUMENTS.ACCOUNT_NOT_FOUND", category: 'DOCUMENTS', texts: T("Account not found.", "ಖಾತೆ ಕಂಡುಬಂದಿಲ್ಲ.", "खाता नहीं मिला।") },
  { code: "DOCUMENTS.WRONG_ACCOUNT_TYPE", category: 'DOCUMENTS', texts: T("A {document} cannot be printed for this kind of account.", "ಈ ರೀತಿಯ ಖಾತೆಗೆ {document} ಮುದ್ರಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ.", "इस तरह के खाते के लिए {document} नहीं छापा जा सकता।") },
  { code: "DOCUMENTS.CUSTOMER_REQUIRED", category: 'DOCUMENTS', texts: T("Choose the customer to print this for.", "ಇದನ್ನು ಮುದ್ರಿಸಲು ಗ್ರಾಹಕರನ್ನು ಆಯ್ಕೆಮಾಡಿ.", "जिस ग्राहक के लिए छापना है, उसे चुनें।") },
  { code: "DOCUMENTS.CUSTOMER_NOT_FOUND", category: 'DOCUMENTS', texts: T("Customer not found.", "ಗ್ರಾಹಕರು ಕಂಡುಬಂದಿಲ್ಲ.", "ग्राहक नहीं मिला।") },
  { code: "DOCUMENTS.NO_BANK", category: 'DOCUMENTS', texts: T("Only bank or platform staff can make forms.", "ಬ್ಯಾಂಕ್ ಅಥವಾ ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಸಿಬ್ಬಂದಿ ಮಾತ್ರ ನಮೂನೆಗಳನ್ನು ರಚಿಸಬಹುದು.", "केवल बैंक या प्लेटफ़ॉर्म के कर्मचारी फ़ॉर्म बना सकते हैं।") },
  { code: "DOCUMENTS.DEFAULT_CANNOT_BE_OFF", category: 'DOCUMENTS', texts: T("Make another standard form the default before switching this one off.", "ಇದನ್ನು ನಿಲ್ಲಿಸುವ ಮೊದಲು ಬೇರೊಂದು ಪ್ರಮಾಣಿತ ನಮೂನೆಯನ್ನು ಡೀಫಾಲ್ಟ್ ಮಾಡಿ.", "इसे बंद करने से पहले किसी और मानक फ़ॉर्म को डिफ़ॉल्ट बनाएँ।") },
  { code: "DOCUMENTS.DEFAULT_CANNOT_DELETE", category: 'DOCUMENTS', texts: T("This is the standard form for its type. Make another one the default first.", "ಇದು ಈ ಪ್ರಕಾರದ ಪ್ರಮಾಣಿತ ನಮೂನೆ. ಮೊದಲು ಬೇರೊಂದನ್ನು ಡೀಫಾಲ್ಟ್ ಮಾಡಿ.", "यह इस प्रकार का मानक फ़ॉर्म है। पहले किसी और को डिफ़ॉल्ट बनाएँ।") },
  { code: "DOCUMENTS.DELIVERED_CANNOT_DELETE", category: 'DOCUMENTS', texts: T("Forms delivered with the platform cannot be deleted. Switch it off instead.", "ಪ್ಲಾಟ್‌ಫಾರ್ಮ್‌ನೊಂದಿಗೆ ಬಂದ ನಮೂನೆಗಳನ್ನು ಅಳಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ. ಬದಲಿಗೆ ಅದನ್ನು ನಿಲ್ಲಿಸಿ.", "प्लेटफ़ॉर्म के साथ आए फ़ॉर्म हटाए नहीं जा सकते। इसके बजाय उसे बंद करें।") },
  { code: "DOCUMENTS.IN_USE", category: 'DOCUMENTS', texts: T("This form is chosen for printing. Choose another form for that page first.", "ಈ ನಮೂನೆಯನ್ನು ಮುದ್ರಣಕ್ಕೆ ಆಯ್ಕೆ ಮಾಡಲಾಗಿದೆ. ಮೊದಲು ಆ ಪುಟಕ್ಕೆ ಬೇರೆ ನಮೂನೆ ಆಯ್ಕೆಮಾಡಿ.", "यह फ़ॉर्म छपाई के लिए चुना गया है। पहले उस पेज के लिए दूसरा फ़ॉर्म चुनें।") },
  { code: "DOCUMENTS.TEMPLATE_REQUIRED", category: 'DOCUMENTS', texts: T("Choose the standard form to use.", "ಬಳಸಬೇಕಾದ ಪ್ರಮಾಣಿತ ನಮೂನೆಯನ್ನು ಆಯ್ಕೆಮಾಡಿ.", "इस्तेमाल करने के लिए मानक फ़ॉर्म चुनें।") },
  { code: "DOCUMENTS.TYPE_MISMATCH", category: 'DOCUMENTS', texts: T("That form is for a different kind of document.", "ಆ ನಮೂನೆ ಬೇರೆ ರೀತಿಯ ದಾಖಲೆಗೆ.", "वह फ़ॉर्म किसी दूसरे तरह के दस्तावेज़ के लिए है।") },
  { code: "DOCUMENTS.INACTIVE", category: 'DOCUMENTS', texts: T("Switch this form on before choosing it.", "ಆಯ್ಕೆ ಮಾಡುವ ಮೊದಲು ಈ ನಮೂನೆಯನ್ನು ಚಾಲೂ ಮಾಡಿ.", "चुनने से पहले इस फ़ॉर्म को चालू करें।") },
  { code: "DOCUMENTS.TEMPLATE_NOT_FOUND", category: 'DOCUMENTS', texts: T("Form not found.", "ನಮೂನೆ ಕಂಡುಬಂದಿಲ್ಲ.", "फ़ॉर्म नहीं मिला।") },
  { code: "DOCUMENTS.NO_FORM", category: 'DOCUMENTS', texts: T("No form is set up for this document yet.", "ಈ ದಾಖಲೆಗೆ ಇನ್ನೂ ನಮೂನೆ ಹೊಂದಿಸಿಲ್ಲ.", "इस दस्तावेज़ के लिए अभी कोई फ़ॉर्म तय नहीं है।") },
  { code: "DOCUMENTS.BANK_FORM_READ_ONLY", category: 'DOCUMENTS', texts: T("A bank's own forms can only be changed by that bank.", "ಬ್ಯಾಂಕಿನ ಸ್ವಂತ ನಮೂನೆಗಳನ್ನು ಆ ಬ್ಯಾಂಕ್ ಮಾತ್ರ ಬದಲಿಸಬಹುದು.", "बैंक के अपने फ़ॉर्म केवल वही बैंक बदल सकता है।") },
  { code: "DOCUMENTS.STANDARD_READ_ONLY", category: 'DOCUMENTS', texts: T("Standard forms cannot be changed. Make a copy and change the copy.", "ಪ್ರಮಾಣಿತ ನಮೂನೆಗಳನ್ನು ಬದಲಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ. ಪ್ರತಿ ಮಾಡಿ ಅದನ್ನು ಬದಲಿಸಿ.", "मानक फ़ॉर्म बदले नहीं जा सकते। उसकी कॉपी बनाकर कॉपी बदलें।") },
  { code: "DOCUMENTS.UNKNOWN_TYPE", category: 'DOCUMENTS', texts: T("Unknown document.", "ಗೊತ್ತಿಲ್ಲದ ದಾಖಲೆ.", "अज्ञात दस्तावेज़।") },
];

export async function seedSystemMessagesBatch30() {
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
  console.log(`✅ System messages batch 30 seeded (${created} new, ${MESSAGES.length - created} already present)`);
}
