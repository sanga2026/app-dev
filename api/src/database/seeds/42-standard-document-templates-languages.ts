import { DocumentLayout } from '../../modules/document-templates/document-layout';

/**
 * Kannada and Hindi versions of the standard forms. They are built from the
 * English forms in 42-standard-document-templates.seed.ts by swapping each
 * printed phrase for its translation, so the layout and the values stay the
 * same. A phrase missing here stops the seed with a clear message, so a new
 * English line can't slip into a Kannada form unnoticed.
 *
 * Values ({{...}}) are left as they are. Dates print as "16 Dec 2026" and
 * amounts in words print in English in every language.
 */

type Phrases = Record<string, string>;

export const KN: Phrases = {
  '{{bank.name}} · Passbook {{account.number}} · {{customer.fullName}}': '{{bank.name}} · ಪಾಸ್‌ಬುಕ್ {{account.number}} · {{customer.fullName}}',
  'This is a computer-generated document.': 'ಇದು ಕಂಪ್ಯೂಟರ್‌ನಿಂದ ತಯಾರಾದ ದಾಖಲೆ.',
  '{{branch.name}} · IFSC {{branch.ifsc}}\n{{branch.address}} · {{branch.phone}}': '{{branch.name}} · IFSC {{branch.ifsc}}\n{{branch.address}} · {{branch.phone}}',
  'Passbook': 'ಪಾಸ್‌ಬುಕ್',
  'Account holder': 'ಖಾತೆದಾರರು',
  'Account number': 'ಖಾತೆ ಸಂಖ್ಯೆ',
  'Customer number': 'ಗ್ರಾಹಕ ಸಂಖ್ಯೆ',
  'Account type': 'ಖಾತೆಯ ವಿಧ',
  'Address': 'ವಿಳಾಸ',
  'Opened on': 'ತೆರೆದ ದಿನಾಂಕ',
  'Nominee': 'ನಾಮನಿರ್ದೇಶಿತರು',
  'IFSC': 'IFSC',
  'Date': 'ದಿನಾಂಕ',
  'Particulars': 'ವಿವರ',
  'Withdrawal': 'ಹಿಂಪಡೆತ',
  'Deposit': 'ಜಮೆ',
  'Balance': 'ಬಾಕಿ',
  'Total': 'ಒಟ್ಟು',
  'No entries yet.': 'ಇನ್ನೂ ಯಾವುದೇ ನಮೂದುಗಳಿಲ್ಲ.',
  'Branch Manager': 'ಶಾಖಾ ವ್ಯವಸ್ಥಾಪಕರು',
  '{{bank.name}} · Statement of account {{account.number}} · {{period.label}}': '{{bank.name}} · ಖಾತೆ ವಿವರಣೆ {{account.number}} · {{period.label}}',
  'Statement of Account': 'ಖಾತೆ ವಿವರಣೆ',
  'Period: {{period.label}}': 'ಅವಧಿ: {{period.label}}',
  'Interest rate': 'ಬಡ್ಡಿ ದರ',
  'Opening balance': 'ಆರಂಭಿಕ ಬಾಕಿ',
  'Closing balance': 'ಅಂತಿಮ ಬಾಕಿ',
  'Total deposits': 'ಒಟ್ಟು ಜಮೆ',
  'Total withdrawals': 'ಒಟ್ಟು ಹಿಂಪಡೆತ',
  'Reference': 'ಉಲ್ಲೇಖ',
  'Please check this statement and tell the branch within 15 days if anything is wrong. Otherwise it will be taken as correct.':
    'ದಯವಿಟ್ಟು ಈ ವಿವರಣೆಯನ್ನು ಪರಿಶೀಲಿಸಿ. ಏನಾದರೂ ತಪ್ಪಿದ್ದರೆ 15 ದಿನಗಳೊಳಗೆ ಶಾಖೆಗೆ ತಿಳಿಸಿ. ಇಲ್ಲದಿದ್ದರೆ ಇದನ್ನು ಸರಿಯೆಂದು ಪರಿಗಣಿಸಲಾಗುವುದು.',
  '{{bank.name}} · Loan statement {{account.number}} · {{period.label}}': '{{bank.name}} · ಸಾಲದ ವಿವರಣೆ {{account.number}} · {{period.label}}',
  'Loan Account Statement': 'ಸಾಲ ಖಾತೆ ವಿವರಣೆ',
  'Borrower': 'ಸಾಲಗಾರರು',
  'Loan account': 'ಸಾಲ ಖಾತೆ',
  'Loan number': 'ಸಾಲ ಸಂಖ್ಯೆ',
  'Loan type': 'ಸಾಲದ ವಿಧ',
  'Sanctioned': 'ಮಂಜೂರಾದ ಮೊತ್ತ',
  'Disbursed on': 'ವಿತರಿಸಿದ ದಿನಾಂಕ',
  'Due date': 'ಪಾವತಿ ದಿನಾಂಕ',
  'Principal due': 'ಬಾಕಿ ಅಸಲು',
  'Interest due': 'ಬಾಕಿ ಬಡ್ಡಿ',
  'Total due': 'ಒಟ್ಟು ಬಾಕಿ',
  'Debit': 'ಖರ್ಚು',
  'Credit': 'ಜಮೆ',
  'Interest': 'ಬಡ್ಡಿ',
  'Principal': 'ಅಸಲು',
  'Account Summary': 'ಖಾತೆಗಳ ಸಾರಾಂಶ',
  'Customer': 'ಗ್ರಾಹಕರು',
  'Mobile': 'ಮೊಬೈಲ್',
  'Account': 'ಖಾತೆ',
  'Product': 'ಉತ್ಪನ್ನ',
  'Opened': 'ತೆರೆದದ್ದು',
  'Rate': 'ದರ',
  'Status': 'ಸ್ಥಿತಿ',
  'No accounts.': 'ಯಾವುದೇ ಖಾತೆಗಳಿಲ್ಲ.',
  'Total loans outstanding': 'ಒಟ್ಟು ಬಾಕಿ ಸಾಲ',
  'This is a computer-generated document issued by {{bank.name}}. Printed on {{document.generatedAt}} by {{document.generatedBy}}.':
    'ಇದು {{bank.name}} ನೀಡಿದ ಕಂಪ್ಯೂಟರ್ ದಾಖಲೆ. {{document.generatedAt}} ರಂದು {{document.generatedBy}} ಮುದ್ರಿಸಿದ್ದಾರೆ.',
  'Interest Certificate': 'ಬಡ್ಡಿ ಪ್ರಮಾಣಪತ್ರ',
  'Ref: {{document.reference}}': 'ಉಲ್ಲೇಖ: {{document.reference}}',
  'Date: {{document.date | date}}': 'ದಿನಾಂಕ: {{document.date | date}}',
  'To,\n{{customer.fullName}}\n{{customer.address}}': 'ಗೆ,\n{{customer.fullName}}\n{{customer.address}}',
  'Dear Sir / Madam,': 'ಮಾನ್ಯರೇ,',
  'This is to certify that {{customer.fullName}} (customer number {{customer.number}}) holds {{account.productName}} account number {{account.number}} with our {{branch.name}}.\n\nThe interest credited to this account during the financial year {{period.financialYear}} ({{period.label}}) is {{totals.interestPaid | money}} ({{totals.interestPaid | words}}).':
    '{{customer.fullName}} (ಗ್ರಾಹಕ ಸಂಖ್ಯೆ {{customer.number}}) ಅವರು ನಮ್ಮ {{branch.name}} ನಲ್ಲಿ {{account.productName}} ಖಾತೆ ಸಂಖ್ಯೆ {{account.number}} ಹೊಂದಿದ್ದಾರೆ ಎಂದು ಪ್ರಮಾಣೀಕರಿಸಲಾಗಿದೆ.\n\n{{period.financialYear}} ಆರ್ಥಿಕ ವರ್ಷದಲ್ಲಿ ({{period.label}}) ಈ ಖಾತೆಗೆ ಜಮೆಯಾದ ಬಡ್ಡಿ {{totals.interestPaid | money}} ({{totals.interestPaid | words}}).',
  'Financial year': 'ಆರ್ಥಿಕ ವರ್ಷ',
  'Interest credited': 'ಜಮೆಯಾದ ಬಡ್ಡಿ',
  'PAN': 'PAN',
  'This certificate is issued at the request of the account holder.': 'ಖಾತೆದಾರರ ಕೋರಿಕೆಯ ಮೇರೆಗೆ ಈ ಪ್ರಮಾಣಪತ್ರವನ್ನು ನೀಡಲಾಗಿದೆ.',
  'For {{bank.name}}\nBranch Manager': '{{bank.name}} ಪರವಾಗಿ\nಶಾಖಾ ವ್ಯವಸ್ಥಾಪಕರು',
  'This receipt is not transferable. Please bring it when the deposit is renewed or closed.':
    'ಈ ರಸೀದಿಯನ್ನು ವರ್ಗಾಯಿಸುವಂತಿಲ್ಲ. ಠೇವಣಿ ನವೀಕರಿಸುವಾಗ ಅಥವಾ ಮುಕ್ತಾಯಗೊಳಿಸುವಾಗ ಇದನ್ನು ತನ್ನಿ.',
  'Fixed Deposit Receipt': 'ನಿಶ್ಚಿತ ಠೇವಣಿ ರಸೀದಿ',
  'Receipt no: {{account.number}}': 'ರಸೀದಿ ಸಂಖ್ಯೆ: {{account.number}}',
  'Date: {{account.openedOn | date}}': 'ದಿನಾಂಕ: {{account.openedOn | date}}',
  'Received with thanks from {{customer.fullName}} (customer number {{customer.number}}) the sum of {{account.principal | money}} ({{account.principal | words}}) as a deposit for {{account.tenureMonths}} months at {{account.interestRate | percent}} a year, on the terms below.':
    '{{customer.fullName}} (ಗ್ರಾಹಕ ಸಂಖ್ಯೆ {{customer.number}}) ಅವರಿಂದ {{account.principal | money}} ({{account.principal | words}}) ಮೊತ್ತವನ್ನು {{account.tenureMonths}} ತಿಂಗಳ ಅವಧಿಗೆ ವಾರ್ಷಿಕ {{account.interestRate | percent}} ಬಡ್ಡಿಯಲ್ಲಿ, ಕೆಳಗಿನ ಷರತ್ತುಗಳ ಮೇಲೆ ಠೇವಣಿಯಾಗಿ ಕೃತಜ್ಞತೆಯೊಂದಿಗೆ ಸ್ವೀಕರಿಸಲಾಗಿದೆ.',
  'Depositor': 'ಠೇವಣಿದಾರರು',
  'Deposit number': 'ಠೇವಣಿ ಸಂಖ್ಯೆ',
  'Deposit amount': 'ಠೇವಣಿ ಮೊತ್ತ',
  'Date of deposit': 'ಠೇವಣಿ ದಿನಾಂಕ',
  'Term': 'ಅವಧಿ',
  'Maturity date': 'ಪಕ್ವತೆಯ ದಿನಾಂಕ',
  'Maturity value': 'ಪಕ್ವತೆಯ ಮೊತ್ತ',
  'Relationship': 'ಸಂಬಂಧ',
  'Accountant': 'ಲೆಕ್ಕಿಗರು',
  'Loan Interest Certificate': 'ಸಾಲದ ಬಡ್ಡಿ ಪ್ರಮಾಣಪತ್ರ',
  'This is to certify that {{customer.fullName}} has a {{loan.type}} with our {{branch.name}}, loan account number {{account.number}}.\n\nDuring the financial year {{period.financialYear}} ({{period.label}}) the borrower paid {{totals.interestPaid | money}} as interest and {{totals.principalPaid | money}} towards the principal.':
    '{{customer.fullName}} ಅವರು ನಮ್ಮ {{branch.name}} ನಲ್ಲಿ {{loan.type}} ಹೊಂದಿದ್ದಾರೆ, ಸಾಲ ಖಾತೆ ಸಂಖ್ಯೆ {{account.number}} ಎಂದು ಪ್ರಮಾಣೀಕರಿಸಲಾಗಿದೆ.\n\n{{period.financialYear}} ಆರ್ಥಿಕ ವರ್ಷದಲ್ಲಿ ({{period.label}}) ಸಾಲಗಾರರು ಬಡ್ಡಿಯಾಗಿ {{totals.interestPaid | money}} ಮತ್ತು ಅಸಲಿಗೆ {{totals.principalPaid | money}} ಪಾವತಿಸಿದ್ದಾರೆ.',
  'Interest paid': 'ಪಾವತಿಸಿದ ಬಡ್ಡಿ',
  'Principal paid': 'ಪಾವತಿಸಿದ ಅಸಲು',
  'Outstanding today': 'ಇಂದಿನ ಬಾಕಿ',
  'Balance Confirmation': 'ಬಾಕಿ ದೃಢೀಕರಣ',
  'This is to confirm that the balance in {{account.productName}} account number {{account.number}} held by {{customer.fullName}} with our {{branch.name}} is {{account.balance | money}} ({{account.balance | words}}) {{period.label}}.':
    'ನಮ್ಮ {{branch.name}} ನಲ್ಲಿ {{customer.fullName}} ಅವರ {{account.productName}} ಖಾತೆ ಸಂಖ್ಯೆ {{account.number}} ರ ಬಾಕಿ {{account.balance | money}} ({{account.balance | words}}) {{period.label}} ಎಂದು ದೃಢಪಡಿಸಲಾಗಿದೆ.',
  'This letter is issued at the request of the account holder, without any responsibility on the part of the bank.':
    'ಖಾತೆದಾರರ ಕೋರಿಕೆಯ ಮೇರೆಗೆ, ಬ್ಯಾಂಕಿನ ಯಾವುದೇ ಹೊಣೆಗಾರಿಕೆ ಇಲ್ಲದೆ ಈ ಪತ್ರವನ್ನು ನೀಡಲಾಗಿದೆ.',
  'Dear {{customer.fullName}},': 'ಆತ್ಮೀಯ {{customer.fullName}} ಅವರೇ,',
  'Write your letter here. Use the Fields list to add values such as the customer number {{customer.number}} or today’s date {{document.date | date}}.':
    'ನಿಮ್ಮ ಪತ್ರವನ್ನು ಇಲ್ಲಿ ಬರೆಯಿರಿ. ಗ್ರಾಹಕ ಸಂಖ್ಯೆ {{customer.number}} ಅಥವಾ ಇಂದಿನ ದಿನಾಂಕ {{document.date | date}} ರಂತಹ ಮೌಲ್ಯಗಳನ್ನು ಸೇರಿಸಲು ಮೌಲ್ಯಗಳ ಪಟ್ಟಿಯನ್ನು ಬಳಸಿ.',
  'Thanking you,\nYours faithfully,': 'ಧನ್ಯವಾದಗಳೊಂದಿಗೆ,\nತಮ್ಮ ವಿಶ್ವಾಸಿ,',
};

export const HI: Phrases = {
  '{{bank.name}} · Passbook {{account.number}} · {{customer.fullName}}': '{{bank.name}} · पासबुक {{account.number}} · {{customer.fullName}}',
  'This is a computer-generated document.': 'यह कंप्यूटर से बना दस्तावेज़ है।',
  '{{branch.name}} · IFSC {{branch.ifsc}}\n{{branch.address}} · {{branch.phone}}': '{{branch.name}} · IFSC {{branch.ifsc}}\n{{branch.address}} · {{branch.phone}}',
  'Passbook': 'पासबुक',
  'Account holder': 'खाताधारक',
  'Account number': 'खाता संख्या',
  'Customer number': 'ग्राहक संख्या',
  'Account type': 'खाते का प्रकार',
  'Address': 'पता',
  'Opened on': 'खुलने की तारीख',
  'Nominee': 'नामांकित व्यक्ति',
  'IFSC': 'IFSC',
  'Date': 'तारीख',
  'Particulars': 'विवरण',
  'Withdrawal': 'निकासी',
  'Deposit': 'जमा',
  'Balance': 'शेष',
  'Total': 'कुल',
  'No entries yet.': 'अभी कोई प्रविष्टि नहीं।',
  'Branch Manager': 'शाखा प्रबंधक',
  '{{bank.name}} · Statement of account {{account.number}} · {{period.label}}': '{{bank.name}} · खाता विवरण {{account.number}} · {{period.label}}',
  'Statement of Account': 'खाता विवरण',
  'Period: {{period.label}}': 'अवधि: {{period.label}}',
  'Interest rate': 'ब्याज दर',
  'Opening balance': 'शुरुआती शेष',
  'Closing balance': 'अंतिम शेष',
  'Total deposits': 'कुल जमा',
  'Total withdrawals': 'कुल निकासी',
  'Reference': 'संदर्भ',
  'Please check this statement and tell the branch within 15 days if anything is wrong. Otherwise it will be taken as correct.':
    'कृपया यह विवरण जाँच लें। कुछ गलत हो तो 15 दिन के अंदर शाखा को बताएँ, नहीं तो इसे सही माना जाएगा।',
  '{{bank.name}} · Loan statement {{account.number}} · {{period.label}}': '{{bank.name}} · ऋण विवरण {{account.number}} · {{period.label}}',
  'Loan Account Statement': 'ऋण खाता विवरण',
  'Borrower': 'उधारकर्ता',
  'Loan account': 'ऋण खाता',
  'Loan number': 'ऋण संख्या',
  'Loan type': 'ऋण का प्रकार',
  'Sanctioned': 'स्वीकृत राशि',
  'Disbursed on': 'वितरण की तारीख',
  'Due date': 'देय तारीख',
  'Principal due': 'बकाया मूलधन',
  'Interest due': 'बकाया ब्याज',
  'Total due': 'कुल बकाया',
  'Debit': 'नामे',
  'Credit': 'जमा',
  'Interest': 'ब्याज',
  'Principal': 'मूलधन',
  'Account Summary': 'खातों का सारांश',
  'Customer': 'ग्राहक',
  'Mobile': 'मोबाइल',
  'Account': 'खाता',
  'Product': 'उत्पाद',
  'Opened': 'खुला',
  'Rate': 'दर',
  'Status': 'स्थिति',
  'No accounts.': 'कोई खाता नहीं।',
  'Total loans outstanding': 'कुल बकाया ऋण',
  'This is a computer-generated document issued by {{bank.name}}. Printed on {{document.generatedAt}} by {{document.generatedBy}}.':
    'यह {{bank.name}} द्वारा जारी कंप्यूटर दस्तावेज़ है। {{document.generatedAt}} को {{document.generatedBy}} ने छापा।',
  'Interest Certificate': 'ब्याज प्रमाणपत्र',
  'Ref: {{document.reference}}': 'संदर्भ: {{document.reference}}',
  'Date: {{document.date | date}}': 'तारीख: {{document.date | date}}',
  'To,\n{{customer.fullName}}\n{{customer.address}}': 'सेवा में,\n{{customer.fullName}}\n{{customer.address}}',
  'Dear Sir / Madam,': 'महोदय / महोदया,',
  'This is to certify that {{customer.fullName}} (customer number {{customer.number}}) holds {{account.productName}} account number {{account.number}} with our {{branch.name}}.\n\nThe interest credited to this account during the financial year {{period.financialYear}} ({{period.label}}) is {{totals.interestPaid | money}} ({{totals.interestPaid | words}}).':
    'प्रमाणित किया जाता है कि {{customer.fullName}} (ग्राहक संख्या {{customer.number}}) का हमारी {{branch.name}} में {{account.productName}} खाता संख्या {{account.number}} है।\n\nवित्तीय वर्ष {{period.financialYear}} ({{period.label}}) में इस खाते में जमा ब्याज {{totals.interestPaid | money}} ({{totals.interestPaid | words}}) है।',
  'Financial year': 'वित्तीय वर्ष',
  'Interest credited': 'जमा ब्याज',
  'PAN': 'PAN',
  'This certificate is issued at the request of the account holder.': 'यह प्रमाणपत्र खाताधारक के अनुरोध पर जारी किया गया है।',
  'For {{bank.name}}\nBranch Manager': '{{bank.name}} की ओर से\nशाखा प्रबंधक',
  'This receipt is not transferable. Please bring it when the deposit is renewed or closed.':
    'यह रसीद हस्तांतरणीय नहीं है। जमा का नवीनीकरण करते या बंद करते समय इसे साथ लाएँ।',
  'Fixed Deposit Receipt': 'सावधि जमा रसीद',
  'Receipt no: {{account.number}}': 'रसीद संख्या: {{account.number}}',
  'Date: {{account.openedOn | date}}': 'तारीख: {{account.openedOn | date}}',
  'Received with thanks from {{customer.fullName}} (customer number {{customer.number}}) the sum of {{account.principal | money}} ({{account.principal | words}}) as a deposit for {{account.tenureMonths}} months at {{account.interestRate | percent}} a year, on the terms below.':
    '{{customer.fullName}} (ग्राहक संख्या {{customer.number}}) से {{account.principal | money}} ({{account.principal | words}}) की राशि {{account.tenureMonths}} महीने के लिए {{account.interestRate | percent}} वार्षिक ब्याज पर, नीचे दी गई शर्तों पर, जमा के रूप में धन्यवाद सहित प्राप्त हुई।',
  'Depositor': 'जमाकर्ता',
  'Deposit number': 'जमा संख्या',
  'Deposit amount': 'जमा राशि',
  'Date of deposit': 'जमा की तारीख',
  'Term': 'अवधि',
  'Maturity date': 'परिपक्वता तारीख',
  'Maturity value': 'परिपक्वता मूल्य',
  'Relationship': 'संबंध',
  'Accountant': 'लेखाकार',
  'Loan Interest Certificate': 'ऋण ब्याज प्रमाणपत्र',
  'This is to certify that {{customer.fullName}} has a {{loan.type}} with our {{branch.name}}, loan account number {{account.number}}.\n\nDuring the financial year {{period.financialYear}} ({{period.label}}) the borrower paid {{totals.interestPaid | money}} as interest and {{totals.principalPaid | money}} towards the principal.':
    'प्रमाणित किया जाता है कि {{customer.fullName}} का हमारी {{branch.name}} में {{loan.type}} है, ऋण खाता संख्या {{account.number}}।\n\nवित्तीय वर्ष {{period.financialYear}} ({{period.label}}) में उधारकर्ता ने ब्याज के रूप में {{totals.interestPaid | money}} और मूलधन के रूप में {{totals.principalPaid | money}} चुकाए।',
  'Interest paid': 'चुकाया गया ब्याज',
  'Principal paid': 'चुकाया गया मूलधन',
  'Outstanding today': 'आज का बकाया',
  'Balance Confirmation': 'शेष पुष्टि',
  'This is to confirm that the balance in {{account.productName}} account number {{account.number}} held by {{customer.fullName}} with our {{branch.name}} is {{account.balance | money}} ({{account.balance | words}}) {{period.label}}.':
    'पुष्टि की जाती है कि हमारी {{branch.name}} में {{customer.fullName}} के {{account.productName}} खाता संख्या {{account.number}} का शेष {{account.balance | money}} ({{account.balance | words}}) {{period.label}} है।',
  'This letter is issued at the request of the account holder, without any responsibility on the part of the bank.':
    'यह पत्र खाताधारक के अनुरोध पर, बैंक की किसी ज़िम्मेदारी के बिना, जारी किया गया है।',
  'Dear {{customer.fullName}},': 'प्रिय {{customer.fullName}},',
  'Write your letter here. Use the Fields list to add values such as the customer number {{customer.number}} or today’s date {{document.date | date}}.':
    'अपना पत्र यहाँ लिखें। ग्राहक संख्या {{customer.number}} या आज की तारीख {{document.date | date}} जैसे मान जोड़ने के लिए मानों की सूची का उपयोग करें।',
  'Thanking you,\nYours faithfully,': 'धन्यवाद सहित,\nभवदीय,',
};

/** Language versions: code suffix, name suffix and phrases. */
export const FORM_LANGUAGES = [
  { suffix: '_KN', label: 'ಕನ್ನಡ', phrases: KN, pageNumberText: 'ಪುಟ {page} / {pages}' },
  { suffix: '_HI', label: 'हिंदी', phrases: HI, pageNumberText: 'पृष्ठ {page} / {pages}' },
] as const;

/** Names and descriptions of the language versions, by English code. */
export const STD_NAMES: Record<string, { kn: [string, string]; hi: [string, string] }> = {
  STD_PASSBOOK: { kn: ['ಪಾಸ್‌ಬುಕ್', 'ಖಾತೆ ತೆರೆದ ದಿನದಿಂದ ಪ್ರತಿಯೊಂದು ನಮೂದು ಇರುವ ಪಾಸ್‌ಬುಕ್ ಗಾತ್ರದ ಪುಟಗಳು.'], hi: ['पासबुक', 'खाता खुलने के दिन से हर प्रविष्टि वाले पासबुक आकार के पन्ने।'] },
  STD_ACCOUNT_STATEMENT: { kn: ['ಖಾತೆ ವಿವರಣೆ', 'ಆಯ್ದ ಅವಧಿಯ ಆರಂಭಿಕ ಮತ್ತು ಅಂತಿಮ ಬಾಕಿಯೊಂದಿಗೆ A4 ವಿವರಣೆ.'], hi: ['खाता विवरण', 'चुनी गई अवधि का A4 विवरण, शुरुआती और अंतिम शेष के साथ।'] },
  STD_LOAN_STATEMENT: { kn: ['ಸಾಲದ ವಿವರಣೆ', 'ಪ್ರತಿ ಮರುಪಾವತಿಯನ್ನು ಬಡ್ಡಿ ಮತ್ತು ಅಸಲು ಎಂದು ವಿಂಗಡಿಸಿದ ಸಾಲದ ವಿವರಗಳು.'], hi: ['ऋण विवरण', 'ऋण का ब्योरा, हर भुगतान ब्याज और मूलधन में बँटा हुआ।'] },
  STD_ACCOUNT_SUMMARY: { kn: ['ಖಾತೆಗಳ ಸಾರಾಂಶ', 'ಗ್ರಾಹಕರ ಎಲ್ಲಾ ಖಾತೆಗಳು ಮತ್ತು ಬಾಕಿಗಳು ಒಂದೇ ಪುಟದಲ್ಲಿ.'], hi: ['खातों का सारांश', 'ग्राहक के सभी खाते और शेष एक ही पन्ने पर।'] },
  STD_INTEREST_CERTIFICATE: { kn: ['ಬಡ್ಡಿ ಪ್ರಮಾಣಪತ್ರ', 'ಆರ್ಥಿಕ ವರ್ಷದಲ್ಲಿ ಠೇವಣಿಗೆ ದೊರೆತ ಬಡ್ಡಿ (ಆದಾಯ ತೆರಿಗೆಗಾಗಿ).'], hi: ['ब्याज प्रमाणपत्र', 'वित्तीय वर्ष में जमा पर मिला ब्याज (आयकर के लिए)।'] },
  STD_FD_CERTIFICATE: { kn: ['ನಿಶ್ಚಿತ ಠೇವಣಿ ರಸೀದಿ', 'ಅಕ್ಷರಗಳಲ್ಲಿ ಮೊತ್ತ, ಬಡ್ಡಿ ದರ, ಅವಧಿ ಮತ್ತು ಪಕ್ವತೆ ಮೊತ್ತದೊಂದಿಗೆ ಠೇವಣಿ ರಸೀದಿ.'], hi: ['सावधि जमा रसीद', 'शब्दों में राशि, ब्याज दर, अवधि और परिपक्वता मूल्य के साथ जमा रसीद।'] },
  STD_LOAN_INTEREST_CERTIFICATE: { kn: ['ಸಾಲದ ಬಡ್ಡಿ ಪ್ರಮಾಣಪತ್ರ', 'ಆರ್ಥಿಕ ವರ್ಷದಲ್ಲಿ ಸಾಲಕ್ಕೆ ಪಾವತಿಸಿದ ಬಡ್ಡಿ ಮತ್ತು ಅಸಲು.'], hi: ['ऋण ब्याज प्रमाणपत्र', 'वित्तीय वर्ष में ऋण पर चुकाया गया ब्याज और मूलधन।'] },
  STD_BALANCE_CONFIRMATION: { kn: ['ಬಾಕಿ ದೃಢೀಕರಣ', 'ಒಂದು ದಿನಾಂಕದಂದು ಖಾತೆಯ ಬಾಕಿಯನ್ನು ದೃಢಪಡಿಸುವ ಪತ್ರ.'], hi: ['शेष पुष्टि', 'किसी तारीख को खाते का शेष पक्का करने वाला पत्र।'] },
  STD_CUSTOMER_LETTER: { kn: ['ಗ್ರಾಹಕರಿಗೆ ಪತ್ರ', 'ಬ್ಯಾಂಕಿನ ಲೆಟರ್‌ಹೆಡ್‌ನಲ್ಲಿ ಸರಳ ಪತ್ರ — ನಿಮ್ಮ ಸ್ವಂತ ಪತ್ರಗಳಿಗೆ ಆರಂಭ.'], hi: ['ग्राहक को पत्र', 'बैंक के लेटरहेड पर सादा पत्र — अपने पत्रों की शुरुआत के लिए।'] },
};

/** Keys whose string values are printed text (everything else is layout or a value). */
const TEXT_KEYS = new Set(['text', 'label', 'header', 'left', 'right', 'emptyText', 'repeatHeader', 'footer', 'watermark', 'title']);
const LIST_KEYS = new Set(['items', 'totals']);

/** Only values, numbers or symbols — nothing to translate. */
const nothingToSay = (s: string) => !s.replace(/\{\{[^}]*\}\}/g, '').replace(/[\s·#:,.()\-–—/]/g, '');

export function translateLayout(layout: DocumentLayout, phrases: Record<string, string>, where: string): DocumentLayout {
  const missing: string[] = [];
  const tr = (s: string) => {
    if (nothingToSay(s)) return s;
    const t = phrases[s];
    if (t === undefined) { missing.push(s); return s; }
    return t;
  };
  const walk = (v: any, key: string): any => {
    if (typeof v === 'string') return TEXT_KEYS.has(key) || key === '*' ? tr(v) : v;
    if (Array.isArray(v)) return v.map((x) => walk(x, LIST_KEYS.has(key) ? '*' : key));
    if (v && typeof v === 'object') {
      const out: any = {};
      for (const [k, x] of Object.entries(v)) out[k] = walk(x, k);
      return out;
    }
    return v;
  };
  const result = walk(layout, '');
  if (missing.length) {
    throw new Error(`Standard form ${where}: no translation for ${missing.map((m) => JSON.stringify(m)).join(', ')}`);
  }
  return result;
}
