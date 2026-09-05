import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Twenty-second batch — account-to-account transfers (AccountsService.transfer()
 * and lookupTransferBeneficiary()). Same idempotent seed pattern as batches 1-21.
 */
const MESSAGES: {
  code: string;
  category: string;
  texts: Record<string, string>;
  description?: string;
}[] = [
  { code: 'ACCOUNTS.TRANSFER_COMPLETED', category: 'ACCOUNTS',
    description: 'transfer(): both legs committed — source debited, beneficiary credited.',
    texts: { en: '₹{amount} transferred from {from} to {to}.', kn: '₹{amount} ಅನ್ನು {from} ಇಂದ {to} ಗೆ ವರ್ಗಾಯಿಸಲಾಗಿದೆ.' } },
  { code: 'ACCOUNTS.TRANSFER_ACCOUNT_NUMBER_REQUIRED', category: 'ACCOUNTS',
    description: 'lookupTransferBeneficiary(): called with an empty account number.',
    texts: { en: 'Enter the beneficiary account number.', kn: 'ಫಲಾನುಭವಿ ಖಾತೆ ಸಂಖ್ಯೆಯನ್ನು ನಮೂದಿಸಿ.' } },
  { code: 'ACCOUNTS.TRANSFER_BENEFICIARY_NOT_FOUND', category: 'ACCOUNTS',
    description: 'No account with that number exists in this bank. Transfers never leave the bank.',
    texts: { en: "No account '{accountNumber}' exists in this bank.", kn: "ಈ ಬ್ಯಾಂಕಿನಲ್ಲಿ '{accountNumber}' ಖಾತೆ ಇಲ್ಲ." } },
  { code: 'ACCOUNTS.TRANSFER_SAME_ACCOUNT', category: 'ACCOUNTS',
    description: 'transfer(): source and beneficiary are the same account.',
    texts: { en: 'The beneficiary account is the same as the source account — pick a different account.', kn: 'ಫಲಾನುಭವಿ ಖಾತೆಯು ಮೂಲ ಖಾತೆಯೇ ಆಗಿದೆ — ಬೇರೆ ಖಾತೆಯನ್ನು ಆಯ್ಕೆಮಾಡಿ.' } },
  { code: 'ACCOUNTS.TRANSFER_TO_LOAN_ACCOUNT', category: 'ACCOUNTS',
    description: 'transfer(): a loan account cannot take a plain credit — repayments split principal/interest and must go through their own path.',
    texts: { en: 'A loan account cannot receive a transfer — use Record Repayment or Settle Loan instead.', kn: 'ಸಾಲದ ಖಾತೆಗೆ ವರ್ಗಾವಣೆ ಸ್ವೀಕರಿಸಲಾಗದು — ಬದಲಿಗೆ ಮರುಪಾವತಿ ದಾಖಲಿಸಿ ಅಥವಾ ಸಾಲ ಇತ್ಯರ್ಥಗೊಳಿಸಿ ಬಳಸಿ.' } },
  { code: 'ACCOUNTS.TRANSFER_BENEFICIARY_INACTIVE', category: 'ACCOUNTS',
    description: 'transfer(): beneficiary account is not ACTIVE (frozen, dormant, closed).',
    texts: { en: 'The beneficiary account is {status} and cannot receive money.', kn: 'ಫಲಾನುಭವಿ ಖಾತೆ {status} ಆಗಿದ್ದು ಹಣ ಸ್ವೀಕರಿಸಲಾಗದು.' } },
  { code: 'ACCOUNTS.TRANSFER_BENEFICIARY_CHANGED', category: 'ACCOUNTS',
    description: 'transfer(): the holder name confirmed on screen no longer matches the account — it changed between lookup and submit.',
    texts: { en: 'The beneficiary account details changed while you were entering this transfer — check the account and try again.', kn: 'ಈ ವರ್ಗಾವಣೆಯನ್ನು ನಮೂದಿಸುತ್ತಿರುವಾಗ ಫಲಾನುಭವಿ ಖಾತೆಯ ವಿವರಗಳು ಬದಲಾಗಿವೆ — ಖಾತೆಯನ್ನು ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.' } },
  { code: 'ACCOUNTS.TRANSFER_AMOUNT_INVALID', category: 'ACCOUNTS',
    description: 'transfer(): amount was zero or negative.',
    texts: { en: 'Enter a transfer amount greater than zero.', kn: 'ಶೂನ್ಯಕ್ಕಿಂತ ಹೆಚ್ಚಿನ ವರ್ಗಾವಣೆ ಮೊತ್ತವನ್ನು ನಮೂದಿಸಿ.' } },
];

export async function seedSystemMessagesBatch22() {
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
    `✅ System messages batch 22 seeded (${created} new, ${MESSAGES.length - created} already present)`,
  );
}
