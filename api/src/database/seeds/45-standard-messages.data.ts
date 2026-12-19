/**
 * Wording of the messages delivered with the platform — every message in
 * English, Kannada and Hindi, by email, SMS and WhatsApp. Banks never change
 * these: they copy one and change the copy (Messages page).
 *
 * SMS text follows India's DLT rules: fixed wording with values only in
 * {{…}} slots, and the bank's name at the end. Register the SMS text with
 * every value replaced by {#var#} (the Messages page shows it ready to copy).
 * WhatsApp falls back to the SMS text when it has no wording of its own.
 */

export interface StandardMessageText {
  subject: string;
  email: string;
  sms: string;
  whatsapp?: string;
}

export type StandardMessages = Record<string, { en: StandardMessageText; kn: StandardMessageText; hi: StandardMessageText }>;

export const STANDARD_MESSAGES: StandardMessages = {
  CUSTOMER_WELCOME: {
    en: {
      subject: 'Welcome to {{bank.name}}',
      email: `Dear {{customer.name}},

Welcome to {{bank.name}}. You are now registered as our customer at the {{branch.name}} branch.

Your customer number (CIF) is **{{customer.cif}}**. Please keep it for your visits to the branch.

For any help, call us on {{branch.phone}}.

Regards,
{{bank.name}}`,
      sms: 'Dear {{customer.name}}, welcome to {{bank.name}}. Your customer number is {{customer.cif}}. For help call {{branch.phone}}.',
      whatsapp: `Dear {{customer.name}}, welcome to *{{bank.name}}* 🙏
Your customer number (CIF) is *{{customer.cif}}* at the {{branch.name}} branch.
For any help, call {{branch.phone}}.`,
    },
    kn: {
      subject: '{{bank.name}} ಗೆ ಸ್ವಾಗತ',
      email: `ಆತ್ಮೀಯ {{customer.name}} ಅವರೇ,

{{bank.name}} ಗೆ ಸ್ವಾಗತ. ನೀವು ಈಗ {{branch.name}} ಶಾಖೆಯಲ್ಲಿ ನಮ್ಮ ಗ್ರಾಹಕರಾಗಿ ನೋಂದಾಯಿಸಲ್ಪಟ್ಟಿದ್ದೀರಿ.

ನಿಮ್ಮ ಗ್ರಾಹಕ ಸಂಖ್ಯೆ (CIF) **{{customer.cif}}**. ಶಾಖೆಗೆ ಬರುವಾಗ ಇದನ್ನು ಜೊತೆಯಲ್ಲಿಡಿ.

ಯಾವುದೇ ಸಹಾಯಕ್ಕೆ {{branch.phone}} ಗೆ ಕರೆ ಮಾಡಿ.

ವಂದನೆಗಳೊಂದಿಗೆ,
{{bank.name}}`,
      sms: 'ಆತ್ಮೀಯ {{customer.name}}, {{bank.name}} ಗೆ ಸ್ವಾಗತ. ನಿಮ್ಮ ಗ್ರಾಹಕ ಸಂಖ್ಯೆ {{customer.cif}}. ಸಹಾಯಕ್ಕೆ {{branch.phone}} ಗೆ ಕರೆ ಮಾಡಿ.',
      whatsapp: `ಆತ್ಮೀಯ {{customer.name}}, *{{bank.name}}* ಗೆ ಸ್ವಾಗತ 🙏
{{branch.name}} ಶಾಖೆಯಲ್ಲಿ ನಿಮ್ಮ ಗ್ರಾಹಕ ಸಂಖ್ಯೆ (CIF) *{{customer.cif}}*.
ಸಹಾಯಕ್ಕೆ {{branch.phone}} ಗೆ ಕರೆ ಮಾಡಿ.`,
    },
    hi: {
      subject: '{{bank.name}} में आपका स्वागत है',
      email: `प्रिय {{customer.name}},

{{bank.name}} में आपका स्वागत है। आप अब {{branch.name}} शाखा में हमारे ग्राहक के रूप में पंजीकृत हैं।

आपकी ग्राहक संख्या (CIF) **{{customer.cif}}** है। शाखा आते समय इसे साथ रखें।

किसी भी सहायता के लिए {{branch.phone}} पर कॉल करें।

सादर,
{{bank.name}}`,
      sms: 'प्रिय {{customer.name}}, {{bank.name}} में स्वागत है। आपकी ग्राहक संख्या {{customer.cif}} है। सहायता हेतु {{branch.phone}} पर कॉल करें।',
      whatsapp: `प्रिय {{customer.name}}, *{{bank.name}}* में आपका स्वागत है 🙏
{{branch.name}} शाखा में आपकी ग्राहक संख्या (CIF) *{{customer.cif}}* है।
सहायता के लिए {{branch.phone}} पर कॉल करें।`,
    },
  },

  ACCOUNT_OPENED: {
    en: {
      subject: 'Your {{account.type}} account is open',
      email: `Dear {{customer.name}},

Your {{account.type}} account **{{account.number}}** has been opened at the {{branch.name}} branch.

Opening balance: Rs {{account.balance}}

Thank you for banking with us.

{{bank.name}}`,
      sms: 'Dear {{customer.name}}, your {{account.type}} account {{account.masked}} is open at {{branch.name}}. Balance Rs {{account.balance}}. -{{bank.name}}',
    },
    kn: {
      subject: 'ನಿಮ್ಮ {{account.type}} ಖಾತೆ ತೆರೆಯಲಾಗಿದೆ',
      email: `ಆತ್ಮೀಯ {{customer.name}} ಅವರೇ,

ನಿಮ್ಮ {{account.type}} ಖಾತೆ **{{account.number}}** ಅನ್ನು {{branch.name}} ಶಾಖೆಯಲ್ಲಿ ತೆರೆಯಲಾಗಿದೆ.

ಆರಂಭಿಕ ಬಾಕಿ: ರೂ {{account.balance}}

ನಮ್ಮೊಂದಿಗೆ ವ್ಯವಹರಿಸುತ್ತಿರುವುದಕ್ಕೆ ಧನ್ಯವಾದಗಳು.

{{bank.name}}`,
      sms: 'ಆತ್ಮೀಯ {{customer.name}}, ನಿಮ್ಮ {{account.type}} ಖಾತೆ {{account.masked}} {{branch.name}} ನಲ್ಲಿ ತೆರೆಯಲಾಗಿದೆ. ಬಾಕಿ ರೂ {{account.balance}}. -{{bank.name}}',
    },
    hi: {
      subject: 'आपका {{account.type}} खाता खुल गया है',
      email: `प्रिय {{customer.name}},

आपका {{account.type}} खाता **{{account.number}}** {{branch.name}} शाखा में खोला गया है।

प्रारंभिक शेष: रु. {{account.balance}}

हमारे साथ बैंकिंग करने के लिए धन्यवाद।

{{bank.name}}`,
      sms: 'प्रिय {{customer.name}}, आपका {{account.type}} खाता {{account.masked}} {{branch.name}} में खुल गया है। शेष रु. {{account.balance}}। -{{bank.name}}',
    },
  },

  ACCOUNT_CLOSED: {
    en: {
      subject: 'Your account {{account.masked}} is closed',
      email: `Dear {{customer.name}},

Your {{account.type}} account {{account.number}} at the {{branch.name}} branch has been closed.

If you did not ask for this, please call the branch at once on {{branch.phone}}.

{{bank.name}}`,
      sms: 'Dear {{customer.name}}, your account {{account.masked}} is closed. Not you? Call {{branch.phone}}. -{{bank.name}}',
    },
    kn: {
      subject: 'ನಿಮ್ಮ ಖಾತೆ {{account.masked}} ಮುಚ್ಚಲಾಗಿದೆ',
      email: `ಆತ್ಮೀಯ {{customer.name}} ಅವರೇ,

{{branch.name}} ಶಾಖೆಯಲ್ಲಿನ ನಿಮ್ಮ {{account.type}} ಖಾತೆ {{account.number}} ಅನ್ನು ಮುಚ್ಚಲಾಗಿದೆ.

ನೀವು ಇದನ್ನು ಕೇಳಿರದಿದ್ದರೆ, ತಕ್ಷಣ ಶಾಖೆಗೆ {{branch.phone}} ಗೆ ಕರೆ ಮಾಡಿ.

{{bank.name}}`,
      sms: 'ಆತ್ಮೀಯ {{customer.name}}, ನಿಮ್ಮ ಖಾತೆ {{account.masked}} ಮುಚ್ಚಲಾಗಿದೆ. ನೀವಲ್ಲವೇ? {{branch.phone}} ಗೆ ಕರೆ ಮಾಡಿ. -{{bank.name}}',
    },
    hi: {
      subject: 'आपका खाता {{account.masked}} बंद हो गया है',
      email: `प्रिय {{customer.name}},

{{branch.name}} शाखा में आपका {{account.type}} खाता {{account.number}} बंद कर दिया गया है।

यदि आपने इसका अनुरोध नहीं किया है, तो तुरंत शाखा को {{branch.phone}} पर कॉल करें।

{{bank.name}}`,
      sms: 'प्रिय {{customer.name}}, आपका खाता {{account.masked}} बंद हो गया है। आप नहीं? {{branch.phone}} पर कॉल करें। -{{bank.name}}',
    },
  },

  AMOUNT_CREDITED: {
    en: {
      subject: 'Rs {{txn.amount}} credited to your account {{account.masked}}',
      email: `Dear {{customer.name}},

Rs **{{txn.amount}}** has been credited to your account {{account.masked}} on {{txn.date}} at {{txn.time}}.

Details: {{txn.narration}}
Reference: {{txn.reference}}
Balance: Rs {{account.balance}}

{{bank.name}}`,
      sms: 'Rs {{txn.amount}} credited to A/c {{account.masked}} on {{txn.date}}. Bal Rs {{account.balance}}. Ref {{txn.reference}}. -{{bank.name}}',
    },
    kn: {
      subject: 'ನಿಮ್ಮ ಖಾತೆ {{account.masked}} ಗೆ ರೂ {{txn.amount}} ಜಮೆ',
      email: `ಆತ್ಮೀಯ {{customer.name}} ಅವರೇ,

{{txn.date}} ರಂದು {{txn.time}} ಕ್ಕೆ ನಿಮ್ಮ ಖಾತೆ {{account.masked}} ಗೆ ರೂ **{{txn.amount}}** ಜಮೆ ಆಗಿದೆ.

ವಿವರ: {{txn.narration}}
ಉಲ್ಲೇಖ: {{txn.reference}}
ಬಾಕಿ: ರೂ {{account.balance}}

{{bank.name}}`,
      sms: 'ಖಾತೆ {{account.masked}} ಗೆ {{txn.date}} ರಂದು ರೂ {{txn.amount}} ಜಮೆ. ಬಾಕಿ ರೂ {{account.balance}}. ಉಲ್ಲೇಖ {{txn.reference}}. -{{bank.name}}',
    },
    hi: {
      subject: 'आपके खाते {{account.masked}} में रु. {{txn.amount}} जमा',
      email: `प्रिय {{customer.name}},

{{txn.date}} को {{txn.time}} बजे आपके खाते {{account.masked}} में रु. **{{txn.amount}}** जमा किए गए।

विवरण: {{txn.narration}}
संदर्भ: {{txn.reference}}
शेष: रु. {{account.balance}}

{{bank.name}}`,
      sms: 'खाता {{account.masked}} में {{txn.date}} को रु. {{txn.amount}} जमा। शेष रु. {{account.balance}}। संदर्भ {{txn.reference}}। -{{bank.name}}',
    },
  },

  AMOUNT_DEBITED: {
    en: {
      subject: 'Rs {{txn.amount}} debited from your account {{account.masked}}',
      email: `Dear {{customer.name}},

Rs **{{txn.amount}}** has been debited from your account {{account.masked}} on {{txn.date}} at {{txn.time}}.

Details: {{txn.narration}}
Reference: {{txn.reference}}
Balance: Rs {{account.balance}}

If this was not you, call the branch at once on {{branch.phone}}.

{{bank.name}}`,
      sms: 'Rs {{txn.amount}} debited from A/c {{account.masked}} on {{txn.date}}. Bal Rs {{account.balance}}. Not you? Call {{branch.phone}}. -{{bank.name}}',
    },
    kn: {
      subject: 'ನಿಮ್ಮ ಖಾತೆ {{account.masked}} ಇಂದ ರೂ {{txn.amount}} ಕಡಿತ',
      email: `ಆತ್ಮೀಯ {{customer.name}} ಅವರೇ,

{{txn.date}} ರಂದು {{txn.time}} ಕ್ಕೆ ನಿಮ್ಮ ಖಾತೆ {{account.masked}} ಇಂದ ರೂ **{{txn.amount}}** ಕಡಿತವಾಗಿದೆ.

ವಿವರ: {{txn.narration}}
ಉಲ್ಲೇಖ: {{txn.reference}}
ಬಾಕಿ: ರೂ {{account.balance}}

ಇದು ನೀವಲ್ಲದಿದ್ದರೆ, ತಕ್ಷಣ ಶಾಖೆಗೆ {{branch.phone}} ಗೆ ಕರೆ ಮಾಡಿ.

{{bank.name}}`,
      sms: 'ಖಾತೆ {{account.masked}} ಇಂದ {{txn.date}} ರಂದು ರೂ {{txn.amount}} ಕಡಿತ. ಬಾಕಿ ರೂ {{account.balance}}. ನೀವಲ್ಲವೇ? {{branch.phone}} ಗೆ ಕರೆ ಮಾಡಿ. -{{bank.name}}',
    },
    hi: {
      subject: 'आपके खाते {{account.masked}} से रु. {{txn.amount}} निकाले गए',
      email: `प्रिय {{customer.name}},

{{txn.date}} को {{txn.time}} बजे आपके खाते {{account.masked}} से रु. **{{txn.amount}}** निकाले गए।

विवरण: {{txn.narration}}
संदर्भ: {{txn.reference}}
शेष: रु. {{account.balance}}

यदि यह आपने नहीं किया, तो तुरंत शाखा को {{branch.phone}} पर कॉल करें।

{{bank.name}}`,
      sms: 'खाता {{account.masked}} से {{txn.date}} को रु. {{txn.amount}} निकाले गए। शेष रु. {{account.balance}}। आप नहीं? {{branch.phone}} पर कॉल करें। -{{bank.name}}',
    },
  },

  PIGMY_COLLECTED: {
    en: {
      subject: 'Pigmy collection of Rs {{txn.amount}} received',
      email: `Dear {{customer.name}},

Your pigmy collection of Rs **{{txn.amount}}** was received on {{txn.date}} and added to your account {{account.masked}}.

Balance: Rs {{account.balance}}

{{bank.name}}`,
      sms: 'Pigmy collection Rs {{txn.amount}} received in A/c {{account.masked}} on {{txn.date}}. Bal Rs {{account.balance}}. -{{bank.name}}',
    },
    kn: {
      subject: 'ರೂ {{txn.amount}} ಪಿಗ್ಮಿ ಸಂಗ್ರಹ ಸ್ವೀಕರಿಸಲಾಗಿದೆ',
      email: `ಆತ್ಮೀಯ {{customer.name}} ಅವರೇ,

ನಿಮ್ಮ ರೂ **{{txn.amount}}** ಪಿಗ್ಮಿ ಸಂಗ್ರಹವನ್ನು {{txn.date}} ರಂದು ಸ್ವೀಕರಿಸಿ ನಿಮ್ಮ ಖಾತೆ {{account.masked}} ಗೆ ಜಮೆ ಮಾಡಲಾಗಿದೆ.

ಬಾಕಿ: ರೂ {{account.balance}}

{{bank.name}}`,
      sms: 'ಪಿಗ್ಮಿ ಸಂಗ್ರಹ ರೂ {{txn.amount}} ಖಾತೆ {{account.masked}} ಗೆ {{txn.date}} ರಂದು ಜಮೆ. ಬಾಕಿ ರೂ {{account.balance}}. -{{bank.name}}',
    },
    hi: {
      subject: 'रु. {{txn.amount}} पिग्मी संग्रह प्राप्त हुआ',
      email: `प्रिय {{customer.name}},

आपका रु. **{{txn.amount}}** का पिग्मी संग्रह {{txn.date}} को प्राप्त हुआ और आपके खाते {{account.masked}} में जमा किया गया।

शेष: रु. {{account.balance}}

{{bank.name}}`,
      sms: 'पिग्मी संग्रह रु. {{txn.amount}} खाता {{account.masked}} में {{txn.date}} को जमा। शेष रु. {{account.balance}}। -{{bank.name}}',
    },
  },

  INTEREST_CREDITED: {
    en: {
      subject: 'Interest of Rs {{interest.amount}} credited',
      email: `Dear {{customer.name}},

Interest of Rs **{{interest.amount}}** for {{interest.period}} has been credited to your account {{account.masked}}.

Balance: Rs {{account.balance}}

{{bank.name}}`,
      sms: 'Interest Rs {{interest.amount}} credited to A/c {{account.masked}} for {{interest.period}}. Bal Rs {{account.balance}}. -{{bank.name}}',
    },
    kn: {
      subject: 'ರೂ {{interest.amount}} ಬಡ್ಡಿ ಜಮೆ',
      email: `ಆತ್ಮೀಯ {{customer.name}} ಅವರೇ,

{{interest.period}} ಅವಧಿಯ ರೂ **{{interest.amount}}** ಬಡ್ಡಿಯನ್ನು ನಿಮ್ಮ ಖಾತೆ {{account.masked}} ಗೆ ಜಮೆ ಮಾಡಲಾಗಿದೆ.

ಬಾಕಿ: ರೂ {{account.balance}}

{{bank.name}}`,
      sms: '{{interest.period}} ಅವಧಿಯ ಬಡ್ಡಿ ರೂ {{interest.amount}} ಖಾತೆ {{account.masked}} ಗೆ ಜಮೆ. ಬಾಕಿ ರೂ {{account.balance}}. -{{bank.name}}',
    },
    hi: {
      subject: 'रु. {{interest.amount}} ब्याज जमा',
      email: `प्रिय {{customer.name}},

{{interest.period}} का रु. **{{interest.amount}}** ब्याज आपके खाते {{account.masked}} में जमा किया गया है।

शेष: रु. {{account.balance}}

{{bank.name}}`,
      sms: '{{interest.period}} का ब्याज रु. {{interest.amount}} खाता {{account.masked}} में जमा। शेष रु. {{account.balance}}। -{{bank.name}}',
    },
  },

  LOAN_DISBURSED: {
    en: {
      subject: 'Your loan {{loan.number}} is disbursed',
      email: `Dear {{customer.name}},

Your loan **{{loan.number}}** of Rs {{loan.amount}} was disbursed on {{txn.date}}.

Instalment: Rs {{loan.emi}}
Next due date: {{loan.dueDate}}

Please pay your instalments on time to avoid penal interest.

{{bank.name}}`,
      sms: 'Loan {{loan.number}} of Rs {{loan.amount}} disbursed on {{txn.date}}. Instalment Rs {{loan.emi}}, due {{loan.dueDate}}. -{{bank.name}}',
    },
    kn: {
      subject: 'ನಿಮ್ಮ ಸಾಲ {{loan.number}} ವಿತರಿಸಲಾಗಿದೆ',
      email: `ಆತ್ಮೀಯ {{customer.name}} ಅವರೇ,

ನಿಮ್ಮ ರೂ {{loan.amount}} ಮೊತ್ತದ ಸಾಲ **{{loan.number}}** ಅನ್ನು {{txn.date}} ರಂದು ವಿತರಿಸಲಾಗಿದೆ.

ಕಂತು: ರೂ {{loan.emi}}
ಮುಂದಿನ ಪಾವತಿ ದಿನಾಂಕ: {{loan.dueDate}}

ದಂಡ ಬಡ್ಡಿ ತಪ್ಪಿಸಲು ಕಂತುಗಳನ್ನು ಸಮಯಕ್ಕೆ ಸರಿಯಾಗಿ ಪಾವತಿಸಿ.

{{bank.name}}`,
      sms: 'ಸಾಲ {{loan.number}} ರೂ {{loan.amount}} {{txn.date}} ರಂದು ವಿತರಿಸಲಾಗಿದೆ. ಕಂತು ರೂ {{loan.emi}}, ಪಾವತಿ {{loan.dueDate}}. -{{bank.name}}',
    },
    hi: {
      subject: 'आपका ऋण {{loan.number}} वितरित हो गया है',
      email: `प्रिय {{customer.name}},

आपका रु. {{loan.amount}} का ऋण **{{loan.number}}** {{txn.date}} को वितरित किया गया।

किस्त: रु. {{loan.emi}}
अगली देय तिथि: {{loan.dueDate}}

दंड ब्याज से बचने के लिए किस्तें समय पर चुकाएँ।

{{bank.name}}`,
      sms: 'ऋण {{loan.number}} रु. {{loan.amount}} {{txn.date}} को वितरित। किस्त रु. {{loan.emi}}, देय {{loan.dueDate}}। -{{bank.name}}',
    },
  },

  LOAN_REPAYMENT: {
    en: {
      subject: 'Repayment of Rs {{txn.amount}} received on loan {{loan.number}}',
      email: `Dear {{customer.name}},

We received Rs **{{txn.amount}}** towards your loan {{loan.number}} on {{txn.date}}.

Amount still outstanding: Rs {{loan.outstanding}}
Reference: {{txn.reference}}

Thank you for paying on time.

{{bank.name}}`,
      sms: 'Rs {{txn.amount}} received on loan {{loan.number}} on {{txn.date}}. Outstanding Rs {{loan.outstanding}}. -{{bank.name}}',
    },
    kn: {
      subject: 'ಸಾಲ {{loan.number}} ಗೆ ರೂ {{txn.amount}} ಮರುಪಾವತಿ ಸ್ವೀಕರಿಸಲಾಗಿದೆ',
      email: `ಆತ್ಮೀಯ {{customer.name}} ಅವರೇ,

ನಿಮ್ಮ ಸಾಲ {{loan.number}} ಗೆ {{txn.date}} ರಂದು ರೂ **{{txn.amount}}** ಸ್ವೀಕರಿಸಲಾಗಿದೆ.

ಉಳಿದ ಬಾಕಿ: ರೂ {{loan.outstanding}}
ಉಲ್ಲೇಖ: {{txn.reference}}

ಸಮಯಕ್ಕೆ ಸರಿಯಾಗಿ ಪಾವತಿಸಿದ್ದಕ್ಕೆ ಧನ್ಯವಾದಗಳು.

{{bank.name}}`,
      sms: 'ಸಾಲ {{loan.number}} ಗೆ {{txn.date}} ರಂದು ರೂ {{txn.amount}} ಸ್ವೀಕರಿಸಲಾಗಿದೆ. ಉಳಿದ ಬಾಕಿ ರೂ {{loan.outstanding}}. -{{bank.name}}',
    },
    hi: {
      subject: 'ऋण {{loan.number}} पर रु. {{txn.amount}} की अदायगी प्राप्त',
      email: `प्रिय {{customer.name}},

आपके ऋण {{loan.number}} के लिए {{txn.date}} को रु. **{{txn.amount}}** प्राप्त हुए।

शेष बकाया: रु. {{loan.outstanding}}
संदर्भ: {{txn.reference}}

समय पर भुगतान के लिए धन्यवाद।

{{bank.name}}`,
      sms: 'ऋण {{loan.number}} पर {{txn.date}} को रु. {{txn.amount}} प्राप्त। शेष बकाया रु. {{loan.outstanding}}। -{{bank.name}}',
    },
  },

  LOAN_OVERDUE: {
    en: {
      subject: 'Payment reminder: loan {{loan.number}} is {{loan.overdueDays}} days overdue',
      email: `Dear {{customer.name}},

This is a reminder that your loan account {{loan.number}} has a payment that is now {{loan.overdueDays}} day(s) past its due date of {{loan.dueDate}}.

Outstanding amount: Rs **{{loan.outstanding}}**
Principal: Rs {{loan.principal}}
Interest: Rs {{loan.interest}}

Please pay at the earliest to avoid further penal interest. If you have already paid, please ignore this message.

{{branch.name}}, {{bank.name}} — {{branch.phone}}`,
      sms: 'Dear {{customer.name}}, your loan {{loan.number}} is {{loan.overdueDays}} days overdue. Amount due Rs {{loan.outstanding}}. Please pay soon. -{{bank.name}}',
      whatsapp: `Dear {{customer.name}},
Your loan *{{loan.number}}* is {{loan.overdueDays}} day(s) overdue (due on {{loan.dueDate}}).
Amount due: *Rs {{loan.outstanding}}*
Please pay at the earliest to avoid penal interest. Already paid? Please ignore this message.
— {{bank.name}}, {{branch.phone}}`,
    },
    kn: {
      subject: 'ಪಾವತಿ ಜ್ಞಾಪನೆ: ಸಾಲ {{loan.number}} {{loan.overdueDays}} ದಿನ ಬಾಕಿ',
      email: `ಆತ್ಮೀಯ {{customer.name}} ಅವರೇ,

ನಿಮ್ಮ ಸಾಲ ಖಾತೆ {{loan.number}} ರ ಪಾವತಿ ದಿನಾಂಕ {{loan.dueDate}} ಕಳೆದು {{loan.overdueDays}} ದಿನಗಳಾಗಿವೆ ಎಂದು ನೆನಪಿಸುತ್ತಿದ್ದೇವೆ.

ಬಾಕಿ ಮೊತ್ತ: ರೂ **{{loan.outstanding}}**
ಅಸಲು: ರೂ {{loan.principal}}
ಬಡ್ಡಿ: ರೂ {{loan.interest}}

ಹೆಚ್ಚಿನ ದಂಡ ಬಡ್ಡಿ ತಪ್ಪಿಸಲು ಆದಷ್ಟು ಬೇಗ ಪಾವತಿಸಿ. ಈಗಾಗಲೇ ಪಾವತಿಸಿದ್ದರೆ, ಈ ಸಂದೇಶವನ್ನು ನಿರ್ಲಕ್ಷಿಸಿ.

{{branch.name}}, {{bank.name}} — {{branch.phone}}`,
      sms: 'ಆತ್ಮೀಯ {{customer.name}}, ನಿಮ್ಮ ಸಾಲ {{loan.number}} {{loan.overdueDays}} ದಿನ ಬಾಕಿಯಾಗಿದೆ. ಪಾವತಿಸಬೇಕಾದ ಮೊತ್ತ ರೂ {{loan.outstanding}}. ಬೇಗ ಪಾವತಿಸಿ. -{{bank.name}}',
      whatsapp: `ಆತ್ಮೀಯ {{customer.name}},
ನಿಮ್ಮ ಸಾಲ *{{loan.number}}* {{loan.overdueDays}} ದಿನ ಬಾಕಿಯಾಗಿದೆ ({{loan.dueDate}} ರಂದು ಪಾವತಿಸಬೇಕಿತ್ತು).
ಪಾವತಿಸಬೇಕಾದ ಮೊತ್ತ: *ರೂ {{loan.outstanding}}*
ದಂಡ ಬಡ್ಡಿ ತಪ್ಪಿಸಲು ಆದಷ್ಟು ಬೇಗ ಪಾವತಿಸಿ. ಈಗಾಗಲೇ ಪಾವತಿಸಿದ್ದರೆ ಈ ಸಂದೇಶವನ್ನು ನಿರ್ಲಕ್ಷಿಸಿ.
— {{bank.name}}, {{branch.phone}}`,
    },
    hi: {
      subject: 'भुगतान अनुस्मारक: ऋण {{loan.number}} {{loan.overdueDays}} दिन से बकाया',
      email: `प्रिय {{customer.name}},

यह याद दिलाने के लिए है कि आपके ऋण खाते {{loan.number}} का भुगतान अपनी देय तिथि {{loan.dueDate}} से {{loan.overdueDays}} दिन पीछे है।

बकाया राशि: रु. **{{loan.outstanding}}**
मूलधन: रु. {{loan.principal}}
ब्याज: रु. {{loan.interest}}

अतिरिक्त दंड ब्याज से बचने के लिए जल्द से जल्द भुगतान करें। यदि आप भुगतान कर चुके हैं, तो इस संदेश को अनदेखा करें।

{{branch.name}}, {{bank.name}} — {{branch.phone}}`,
      sms: 'प्रिय {{customer.name}}, आपका ऋण {{loan.number}} {{loan.overdueDays}} दिन से बकाया है। देय राशि रु. {{loan.outstanding}}। कृपया जल्द भुगतान करें। -{{bank.name}}',
      whatsapp: `प्रिय {{customer.name}},
आपका ऋण *{{loan.number}}* {{loan.overdueDays}} दिन से बकाया है (देय तिथि {{loan.dueDate}})।
देय राशि: *रु. {{loan.outstanding}}*
दंड ब्याज से बचने के लिए जल्द भुगतान करें। भुगतान कर चुके हैं? इस संदेश को अनदेखा करें।
— {{bank.name}}, {{branch.phone}}`,
    },
  },

  DEPOSIT_RENEWED: {
    en: {
      subject: 'Your deposit {{deposit.number}} is renewed',
      email: `Dear {{customer.name}},

Your deposit **{{deposit.number}}** has been renewed automatically.

Amount: Rs {{deposit.amount}}
Interest rate: {{deposit.rate}}
New maturity date: {{deposit.maturityDate}}
Amount at maturity: Rs {{deposit.maturityAmount}}

{{bank.name}}`,
      sms: 'Deposit {{deposit.number}} renewed for Rs {{deposit.amount}} at {{deposit.rate}}. New maturity {{deposit.maturityDate}}. -{{bank.name}}',
    },
    kn: {
      subject: 'ನಿಮ್ಮ ಠೇವಣಿ {{deposit.number}} ನವೀಕರಿಸಲಾಗಿದೆ',
      email: `ಆತ್ಮೀಯ {{customer.name}} ಅವರೇ,

ನಿಮ್ಮ ಠೇವಣಿ **{{deposit.number}}** ಅನ್ನು ಸ್ವಯಂಚಾಲಿತವಾಗಿ ನವೀಕರಿಸಲಾಗಿದೆ.

ಮೊತ್ತ: ರೂ {{deposit.amount}}
ಬಡ್ಡಿ ದರ: {{deposit.rate}}
ಹೊಸ ಮುಕ್ತಾಯ ದಿನಾಂಕ: {{deposit.maturityDate}}
ಮುಕ್ತಾಯದ ಮೊತ್ತ: ರೂ {{deposit.maturityAmount}}

{{bank.name}}`,
      sms: 'ಠೇವಣಿ {{deposit.number}} ರೂ {{deposit.amount}} ಗೆ {{deposit.rate}} ದರದಲ್ಲಿ ನವೀಕರಿಸಲಾಗಿದೆ. ಹೊಸ ಮುಕ್ತಾಯ {{deposit.maturityDate}}. -{{bank.name}}',
    },
    hi: {
      subject: 'आपकी जमा {{deposit.number}} का नवीनीकरण हो गया है',
      email: `प्रिय {{customer.name}},

आपकी जमा **{{deposit.number}}** का अपने आप नवीनीकरण कर दिया गया है।

राशि: रु. {{deposit.amount}}
ब्याज दर: {{deposit.rate}}
नई परिपक्वता तिथि: {{deposit.maturityDate}}
परिपक्वता राशि: रु. {{deposit.maturityAmount}}

{{bank.name}}`,
      sms: 'जमा {{deposit.number}} रु. {{deposit.amount}} पर {{deposit.rate}} दर से नवीनीकृत। नई परिपक्वता {{deposit.maturityDate}}। -{{bank.name}}',
    },
  },

  DEPOSIT_MATURED: {
    en: {
      subject: 'Your deposit {{deposit.number}} has matured',
      email: `Dear {{customer.name}},

Your deposit **{{deposit.number}}** has matured.

Amount at maturity: Rs {{deposit.maturityAmount}}

Please visit the {{branch.name}} branch to collect it or to open a new deposit. Call {{branch.phone}} for help.

{{bank.name}}`,
      sms: 'Deposit {{deposit.number}} has matured. Maturity amount Rs {{deposit.maturityAmount}}. Visit {{branch.name}} branch. -{{bank.name}}',
    },
    kn: {
      subject: 'ನಿಮ್ಮ ಠೇವಣಿ {{deposit.number}} ಮುಕ್ತಾಯಗೊಂಡಿದೆ',
      email: `ಆತ್ಮೀಯ {{customer.name}} ಅವರೇ,

ನಿಮ್ಮ ಠೇವಣಿ **{{deposit.number}}** ಮುಕ್ತಾಯಗೊಂಡಿದೆ.

ಮುಕ್ತಾಯದ ಮೊತ್ತ: ರೂ {{deposit.maturityAmount}}

ಹಣ ಪಡೆಯಲು ಅಥವಾ ಹೊಸ ಠೇವಣಿ ಇಡಲು {{branch.name}} ಶಾಖೆಗೆ ಭೇಟಿ ನೀಡಿ. ಸಹಾಯಕ್ಕೆ {{branch.phone}} ಗೆ ಕರೆ ಮಾಡಿ.

{{bank.name}}`,
      sms: 'ಠೇವಣಿ {{deposit.number}} ಮುಕ್ತಾಯಗೊಂಡಿದೆ. ಮುಕ್ತಾಯದ ಮೊತ್ತ ರೂ {{deposit.maturityAmount}}. {{branch.name}} ಶಾಖೆಗೆ ಭೇಟಿ ನೀಡಿ. -{{bank.name}}',
    },
    hi: {
      subject: 'आपकी जमा {{deposit.number}} परिपक्व हो गई है',
      email: `प्रिय {{customer.name}},

आपकी जमा **{{deposit.number}}** परिपक्व हो गई है।

परिपक्वता राशि: रु. {{deposit.maturityAmount}}

राशि लेने या नई जमा खोलने के लिए {{branch.name}} शाखा में आएँ। सहायता के लिए {{branch.phone}} पर कॉल करें।

{{bank.name}}`,
      sms: 'जमा {{deposit.number}} परिपक्व हो गई है। परिपक्वता राशि रु. {{deposit.maturityAmount}}। {{branch.name}} शाखा में आएँ। -{{bank.name}}',
    },
  },

  STAFF_WELCOME_LINK: {
    en: {
      subject: 'Welcome to {{bank.name}} — set your password',
      email: `Hello {{staff.name}},

Your user account at {{bank.name}} is ready.

Login ID: **{{staff.loginId}}**

[[Set your password]]({{staff.setupLink}})

This link works for 72 hours. If it has expired, ask your administrator to send a new one.`,
      sms: 'Your {{bank.name}} login ID is {{staff.loginId}}. Set your password within 72 hours: {{staff.setupLink}}',
    },
    kn: {
      subject: '{{bank.name}} ಗೆ ಸ್ವಾಗತ — ನಿಮ್ಮ ಪಾಸ್‌ವರ್ಡ್ ಹೊಂದಿಸಿ',
      email: `ನಮಸ್ಕಾರ {{staff.name}},

{{bank.name}} ನಲ್ಲಿ ನಿಮ್ಮ ಬಳಕೆದಾರ ಖಾತೆ ಸಿದ್ಧವಾಗಿದೆ.

ಲಾಗಿನ್ ಐಡಿ: **{{staff.loginId}}**

[[ನಿಮ್ಮ ಪಾಸ್‌ವರ್ಡ್ ಹೊಂದಿಸಿ]]({{staff.setupLink}})

ಈ ಲಿಂಕ್ 72 ಗಂಟೆಗಳವರೆಗೆ ಕೆಲಸ ಮಾಡುತ್ತದೆ. ಅವಧಿ ಮುಗಿದಿದ್ದರೆ, ಹೊಸ ಲಿಂಕ್ ಕಳುಹಿಸಲು ನಿಮ್ಮ ನಿರ್ವಾಹಕರನ್ನು ಕೇಳಿ.`,
      sms: 'ನಿಮ್ಮ {{bank.name}} ಲಾಗಿನ್ ಐಡಿ {{staff.loginId}}. 72 ಗಂಟೆಗಳಲ್ಲಿ ಪಾಸ್‌ವರ್ಡ್ ಹೊಂದಿಸಿ: {{staff.setupLink}}',
    },
    hi: {
      subject: '{{bank.name}} में स्वागत है — अपना पासवर्ड सेट करें',
      email: `नमस्ते {{staff.name}},

{{bank.name}} में आपका उपयोगकर्ता खाता तैयार है।

लॉगिन आईडी: **{{staff.loginId}}**

[[अपना पासवर्ड सेट करें]]({{staff.setupLink}})

यह लिंक 72 घंटे तक काम करता है। समय समाप्त हो गया हो तो अपने व्यवस्थापक से नया लिंक भेजने को कहें।`,
      sms: 'आपकी {{bank.name}} लॉगिन आईडी {{staff.loginId}} है। 72 घंटे में पासवर्ड सेट करें: {{staff.setupLink}}',
    },
  },

  STAFF_WELCOME_PASSWORD: {
    en: {
      subject: 'Welcome to {{bank.name}} — your sign-in details',
      email: `Hello {{staff.name}},

Your user account at {{bank.name}} is ready.

Login ID: **{{staff.loginId}}**

For your safety the password is not written in this email: it was sent to your mobile phone. You will set a new password when you first sign in.

[[Sign in]]({{app.signIn}})`,
      sms: '{{bank.name}}: Login ID {{staff.loginId}}, temporary password {{staff.password}}. Set a new password at first sign-in: {{app.signIn}}',
    },
    kn: {
      subject: '{{bank.name}} ಗೆ ಸ್ವಾಗತ — ನಿಮ್ಮ ಸೈನ್-ಇನ್ ವಿವರಗಳು',
      email: `ನಮಸ್ಕಾರ {{staff.name}},

{{bank.name}} ನಲ್ಲಿ ನಿಮ್ಮ ಬಳಕೆದಾರ ಖಾತೆ ಸಿದ್ಧವಾಗಿದೆ.

ಲಾಗಿನ್ ಐಡಿ: **{{staff.loginId}}**

ನಿಮ್ಮ ಸುರಕ್ಷತೆಗಾಗಿ ಪಾಸ್‌ವರ್ಡ್ ಅನ್ನು ಈ ಇಮೇಲ್‌ನಲ್ಲಿ ಬರೆದಿಲ್ಲ: ಅದನ್ನು ನಿಮ್ಮ ಮೊಬೈಲ್‌ಗೆ ಕಳುಹಿಸಲಾಗಿದೆ. ಮೊದಲ ಬಾರಿ ಸೈನ್ ಇನ್ ಮಾಡುವಾಗ ಹೊಸ ಪಾಸ್‌ವರ್ಡ್ ಹೊಂದಿಸುವಿರಿ.

[[ಸೈನ್ ಇನ್]]({{app.signIn}})`,
      sms: '{{bank.name}}: ಲಾಗಿನ್ ಐಡಿ {{staff.loginId}}, ತಾತ್ಕಾಲಿಕ ಪಾಸ್‌ವರ್ಡ್ {{staff.password}}. ಮೊದಲ ಸೈನ್-ಇನ್‌ನಲ್ಲಿ ಹೊಸ ಪಾಸ್‌ವರ್ಡ್ ಹೊಂದಿಸಿ: {{app.signIn}}',
    },
    hi: {
      subject: '{{bank.name}} में स्वागत है — आपके साइन-इन विवरण',
      email: `नमस्ते {{staff.name}},

{{bank.name}} में आपका उपयोगकर्ता खाता तैयार है।

लॉगिन आईडी: **{{staff.loginId}}**

आपकी सुरक्षा के लिए पासवर्ड इस ईमेल में नहीं लिखा गया है: वह आपके मोबाइल पर भेजा गया है। पहली बार साइन इन करते समय आप नया पासवर्ड सेट करेंगे।

[[साइन इन करें]]({{app.signIn}})`,
      sms: '{{bank.name}}: लॉगिन आईडी {{staff.loginId}}, अस्थायी पासवर्ड {{staff.password}}। पहले साइन-इन पर नया पासवर्ड सेट करें: {{app.signIn}}',
    },
  },

  APPROVAL_REQUESTED: {
    en: {
      subject: 'Waiting for your approval: {{approval.title}}',
      email: `Hello {{staff.name}},

{{approval.requestedBy}} has sent **{{approval.title}}** for your approval.

{{approval.detail}}

[[Open approvals]]({{app.link}})`,
      sms: '{{approval.title}} from {{approval.requestedBy}} is waiting for your approval. -{{bank.name}}',
    },
    kn: {
      subject: 'ನಿಮ್ಮ ಅನುಮೋದನೆಗೆ ಕಾಯುತ್ತಿದೆ: {{approval.title}}',
      email: `ನಮಸ್ಕಾರ {{staff.name}},

{{approval.requestedBy}} ಅವರು **{{approval.title}}** ಅನ್ನು ನಿಮ್ಮ ಅನುಮೋದನೆಗೆ ಕಳುಹಿಸಿದ್ದಾರೆ.

{{approval.detail}}

[[ಅನುಮೋದನೆಗಳನ್ನು ತೆರೆಯಿರಿ]]({{app.link}})`,
      sms: '{{approval.requestedBy}} ಅವರ {{approval.title}} ನಿಮ್ಮ ಅನುಮೋದನೆಗೆ ಕಾಯುತ್ತಿದೆ. -{{bank.name}}',
    },
    hi: {
      subject: 'आपकी स्वीकृति की प्रतीक्षा: {{approval.title}}',
      email: `नमस्ते {{staff.name}},

{{approval.requestedBy}} ने **{{approval.title}}** आपकी स्वीकृति के लिए भेजा है।

{{approval.detail}}

[[स्वीकृतियाँ खोलें]]({{app.link}})`,
      sms: '{{approval.requestedBy}} का {{approval.title}} आपकी स्वीकृति की प्रतीक्षा में है। -{{bank.name}}',
    },
  },

  LOAN_OVERDUE_STAFF: {
    en: {
      subject: 'Loan overdue: {{customer.name}} — {{loan.number}}',
      email: `{{customer.name}}'s loan **{{loan.number}}** is {{loan.overdueDays}} day(s) overdue.

Outstanding: Rs {{loan.outstanding}}

Please follow up with the member.

[[Open the loan]]({{app.link}})`,
      sms: 'Loan {{loan.number}} of {{customer.name}} is {{loan.overdueDays}} days overdue, Rs {{loan.outstanding}}. Please follow up. -{{bank.name}}',
    },
    kn: {
      subject: 'ಸಾಲ ಬಾಕಿ: {{customer.name}} — {{loan.number}}',
      email: `{{customer.name}} ಅವರ ಸಾಲ **{{loan.number}}** {{loan.overdueDays}} ದಿನ ಬಾಕಿಯಾಗಿದೆ.

ಬಾಕಿ ಮೊತ್ತ: ರೂ {{loan.outstanding}}

ದಯವಿಟ್ಟು ಸದಸ್ಯರನ್ನು ಸಂಪರ್ಕಿಸಿ.

[[ಸಾಲವನ್ನು ತೆರೆಯಿರಿ]]({{app.link}})`,
      sms: '{{customer.name}} ಅವರ ಸಾಲ {{loan.number}} {{loan.overdueDays}} ದಿನ ಬಾಕಿ, ರೂ {{loan.outstanding}}. ದಯವಿಟ್ಟು ಸಂಪರ್ಕಿಸಿ. -{{bank.name}}',
    },
    hi: {
      subject: 'ऋण बकाया: {{customer.name}} — {{loan.number}}',
      email: `{{customer.name}} का ऋण **{{loan.number}}** {{loan.overdueDays}} दिन से बकाया है।

बकाया राशि: रु. {{loan.outstanding}}

कृपया सदस्य से संपर्क करें।

[[ऋण खोलें]]({{app.link}})`,
      sms: '{{customer.name}} का ऋण {{loan.number}} {{loan.overdueDays}} दिन से बकाया, रु. {{loan.outstanding}}। कृपया संपर्क करें। -{{bank.name}}',
    },
  },

  BILL_DUE_SOON: {
    en: {
      subject: 'Platform bill due in {{bill.daysLeft}} days',
      email: `Hello,

The {{bill.plan}} subscription of **{{bill.for}}** is due in {{bill.daysLeft}} day(s), on {{bill.dueDate}}.

Amount to pay: Rs {{bill.amount}}

Please arrange payment before the due date.

[[View the bill]]({{app.link}})`,
      sms: '{{bill.for}}: platform bill of Rs {{bill.amount}} is due on {{bill.dueDate}}. Please pay on time.',
    },
    kn: {
      subject: 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಬಿಲ್ {{bill.daysLeft}} ದಿನಗಳಲ್ಲಿ ಪಾವತಿಸಬೇಕು',
      email: `ನಮಸ್ಕಾರ,

**{{bill.for}}** ರ {{bill.plan}} ಚಂದಾದಾರಿಕೆ ಪಾವತಿ {{bill.daysLeft}} ದಿನಗಳಲ್ಲಿ, {{bill.dueDate}} ರಂದು ಮಾಡಬೇಕು.

ಪಾವತಿಸಬೇಕಾದ ಮೊತ್ತ: ರೂ {{bill.amount}}

ದಯವಿಟ್ಟು ಕೊನೆಯ ದಿನಾಂಕದ ಮೊದಲು ಪಾವತಿಸಿ.

[[ಬಿಲ್ ನೋಡಿ]]({{app.link}})`,
      sms: '{{bill.for}}: ರೂ {{bill.amount}} ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಬಿಲ್ {{bill.dueDate}} ರಂದು ಪಾವತಿಸಬೇಕು. ಸಮಯಕ್ಕೆ ಪಾವತಿಸಿ.',
    },
    hi: {
      subject: 'प्लेटफ़ॉर्म बिल {{bill.daysLeft}} दिनों में देय',
      email: `नमस्ते,

**{{bill.for}}** की {{bill.plan}} सदस्यता का भुगतान {{bill.daysLeft}} दिन में, {{bill.dueDate}} को देय है।

देय राशि: रु. {{bill.amount}}

कृपया देय तिथि से पहले भुगतान करें।

[[बिल देखें]]({{app.link}})`,
      sms: '{{bill.for}}: रु. {{bill.amount}} का प्लेटफ़ॉर्म बिल {{bill.dueDate}} को देय है। कृपया समय पर भुगतान करें।',
    },
  },

  BILL_DUE_TODAY: {
    en: {
      subject: 'Platform bill due today',
      email: `Hello,

The {{bill.plan}} subscription payment of **{{bill.for}}** is due today ({{bill.dueDate}}).

Amount outstanding: Rs {{bill.amount}}

Please complete the payment today.

[[View the bill]]({{app.link}})`,
      sms: '{{bill.for}}: platform bill of Rs {{bill.amount}} is due today ({{bill.dueDate}}). Please pay today.',
    },
    kn: {
      subject: 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಬಿಲ್ ಇಂದು ಪಾವತಿಸಬೇಕು',
      email: `ನಮಸ್ಕಾರ,

**{{bill.for}}** ರ {{bill.plan}} ಚಂದಾದಾರಿಕೆ ಪಾವತಿ ಇಂದು ({{bill.dueDate}}) ಮಾಡಬೇಕು.

ಬಾಕಿ ಮೊತ್ತ: ರೂ {{bill.amount}}

ದಯವಿಟ್ಟು ಇಂದೇ ಪಾವತಿಸಿ.

[[ಬಿಲ್ ನೋಡಿ]]({{app.link}})`,
      sms: '{{bill.for}}: ರೂ {{bill.amount}} ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಬಿಲ್ ಇಂದು ({{bill.dueDate}}) ಪಾವತಿಸಬೇಕು. ಇಂದೇ ಪಾವತಿಸಿ.',
    },
    hi: {
      subject: 'प्लेटफ़ॉर्म बिल आज देय है',
      email: `नमस्ते,

**{{bill.for}}** की {{bill.plan}} सदस्यता का भुगतान आज ({{bill.dueDate}}) देय है।

बकाया राशि: रु. {{bill.amount}}

कृपया आज ही भुगतान करें।

[[बिल देखें]]({{app.link}})`,
      sms: '{{bill.for}}: रु. {{bill.amount}} का प्लेटफ़ॉर्म बिल आज ({{bill.dueDate}}) देय है। कृपया आज भुगतान करें।',
    },
  },

  BILL_OVERDUE: {
    en: {
      subject: 'Platform bill overdue',
      email: `Hello,

The {{bill.plan}} subscription payment of **{{bill.for}}** was due on {{bill.dueDate}} and is now overdue.

Amount outstanding: Rs **{{bill.amount}}**

Please pay as soon as possible to avoid the service being suspended.

[[View the bill]]({{app.link}})`,
      sms: '{{bill.for}}: platform bill of Rs {{bill.amount}} was due on {{bill.dueDate}} and is overdue. Pay now to avoid suspension.',
    },
    kn: {
      subject: 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಬಿಲ್ ಬಾಕಿಯಾಗಿದೆ',
      email: `ನಮಸ್ಕಾರ,

**{{bill.for}}** ರ {{bill.plan}} ಚಂದಾದಾರಿಕೆ ಪಾವತಿ {{bill.dueDate}} ರಂದು ಮಾಡಬೇಕಿತ್ತು, ಈಗ ಬಾಕಿಯಾಗಿದೆ.

ಬಾಕಿ ಮೊತ್ತ: ರೂ **{{bill.amount}}**

ಸೇವೆ ಸ್ಥಗಿತಗೊಳ್ಳುವುದನ್ನು ತಪ್ಪಿಸಲು ಆದಷ್ಟು ಬೇಗ ಪಾವತಿಸಿ.

[[ಬಿಲ್ ನೋಡಿ]]({{app.link}})`,
      sms: '{{bill.for}}: ರೂ {{bill.amount}} ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಬಿಲ್ {{bill.dueDate}} ರಿಂದ ಬಾಕಿ. ಸ್ಥಗಿತ ತಪ್ಪಿಸಲು ಈಗಲೇ ಪಾವತಿಸಿ.',
    },
    hi: {
      subject: 'प्लेटफ़ॉर्म बिल बकाया है',
      email: `नमस्ते,

**{{bill.for}}** की {{bill.plan}} सदस्यता का भुगतान {{bill.dueDate}} को देय था और अब बकाया है।

बकाया राशि: रु. **{{bill.amount}}**

सेवा निलंबित होने से बचने के लिए जल्द से जल्द भुगतान करें।

[[बिल देखें]]({{app.link}})`,
      sms: '{{bill.for}}: रु. {{bill.amount}} का प्लेटफ़ॉर्म बिल {{bill.dueDate}} से बकाया है। निलंबन से बचने हेतु अभी भुगतान करें।',
    },
  },

  SERVICE_SUSPENDED: {
    en: {
      subject: 'Service suspended — payment overdue',
      email: `Hello,

**{{bill.for}}** has been suspended because the platform bill is overdue.

Amount outstanding: Rs **{{bill.amount}}**

Pay the amount and contact the platform team to switch the service back on.

[[View the bill]]({{app.link}})`,
      sms: '{{bill.for}} is suspended: platform bill of Rs {{bill.amount}} is overdue. Pay now to restore the service.',
    },
    kn: {
      subject: 'ಸೇವೆ ಸ್ಥಗಿತಗೊಂಡಿದೆ — ಪಾವತಿ ಬಾಕಿ',
      email: `ನಮಸ್ಕಾರ,

ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಬಿಲ್ ಬಾಕಿ ಇರುವುದರಿಂದ **{{bill.for}}** ಸೇವೆಯನ್ನು ಸ್ಥಗಿತಗೊಳಿಸಲಾಗಿದೆ.

ಬಾಕಿ ಮೊತ್ತ: ರೂ **{{bill.amount}}**

ಮೊತ್ತವನ್ನು ಪಾವತಿಸಿ, ಸೇವೆ ಮತ್ತೆ ಆರಂಭಿಸಲು ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ತಂಡವನ್ನು ಸಂಪರ್ಕಿಸಿ.

[[ಬಿಲ್ ನೋಡಿ]]({{app.link}})`,
      sms: '{{bill.for}} ಸ್ಥಗಿತಗೊಂಡಿದೆ: ರೂ {{bill.amount}} ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಬಿಲ್ ಬಾಕಿ. ಸೇವೆ ಮರಳಿ ಪಡೆಯಲು ಈಗ ಪಾವತಿಸಿ.',
    },
    hi: {
      subject: 'सेवा निलंबित — भुगतान बकाया',
      email: `नमस्ते,

प्लेटफ़ॉर्म बिल बकाया होने के कारण **{{bill.for}}** की सेवा निलंबित कर दी गई है।

बकाया राशि: रु. **{{bill.amount}}**

राशि का भुगतान करें और सेवा फिर से शुरू कराने के लिए प्लेटफ़ॉर्म टीम से संपर्क करें।

[[बिल देखें]]({{app.link}})`,
      sms: '{{bill.for}} निलंबित: रु. {{bill.amount}} का प्लेटफ़ॉर्म बिल बकाया है। सेवा बहाल करने हेतु अभी भुगतान करें।',
    },
  },
};
