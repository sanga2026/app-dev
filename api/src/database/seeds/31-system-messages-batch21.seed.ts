import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Twenty-first batch — KYC resubmission (CustomersService.resubmitKyc()):
 * putting a REJECTED customer back into the review queue once the maker has
 * corrected whatever the approver objected to. Same idempotent seed pattern
 * as batches 1-20.
 */
const MESSAGES: {
  code: string;
  category: string;
  texts: Record<string, string>;
  description?: string;
}[] = [
  { code: 'CUSTOMERS.KYC_RESUBMITTED', category: 'CUSTOMERS',
    description: 'resubmitKyc(): the corrected customer went back to PENDING and the branch KYC approvers were notified.',
    texts: { en: 'Customer {customerNumber} has been sent back for KYC verification.', kn: 'ಗ್ರಾಹಕ {customerNumber} ಅವರನ್ನು KYC ಪರಿಶೀಲನೆಗಾಗಿ ಮತ್ತೆ ಕಳುಹಿಸಲಾಗಿದೆ.' } },
  { code: 'CUSTOMERS.KYC_RESUBMITTED_AUTO_VERIFIED', category: 'CUSTOMERS',
    description: 'resubmitKyc(): this branch has no active KYC approver configured, so the resubmission verified straight away — same rule create() applies.',
    texts: { en: 'Customer {customerNumber} was resubmitted and KYC auto-verified (no approver configured for this branch).', kn: 'ಗ್ರಾಹಕ {customerNumber} ಮರುಸಲ್ಲಿಸಲಾಗಿ KYC ಸ್ವಯಂಚಾಲಿತವಾಗಿ ಪರಿಶೀಲಿಸಲಾಗಿದೆ (ಈ ಶಾಖೆಗೆ ಅನುಮೋದಕರನ್ನು ಕಾನ್ಫಿಗರ್ ಮಾಡಿಲ್ಲ).' } },
  { code: 'CUSTOMERS.KYC_NOT_REJECTED', category: 'CUSTOMERS',
    description: 'resubmitKyc(): only a REJECTED record has anything to resubmit — a PENDING one is already queued and a VERIFIED one needs no review.',
    texts: { en: 'Only a rejected customer can be resubmitted for KYC — this one is {kycStatus}.', kn: 'ತಿರಸ್ಕೃತಗೊಂಡ ಗ್ರಾಹಕರನ್ನು ಮಾತ್ರ KYC ಗಾಗಿ ಮರುಸಲ್ಲಿಸಬಹುದು — ಈ ದಾಖಲೆ {kycStatus} ಆಗಿದೆ.' } },
  { code: 'CUSTOMERS.KYC_RESUBMIT_BLACKLISTED', category: 'CUSTOMERS',
    description: 'resubmitKyc(): blacklisting outranks the data correction that prompted the resubmission, and an approver seeing a routine KYC task has no reason to go re-check that flag.',
    texts: { en: 'This customer is blacklisted — KYC cannot be resubmitted until that flag is lifted.', kn: 'ಈ ಗ್ರಾಹಕರು ಕಪ್ಪುಪಟ್ಟಿಯಲ್ಲಿದ್ದಾರೆ — ಆ ಗುರುತು ತೆಗೆದುಹಾಕುವವರೆಗೂ KYC ಮರುಸಲ್ಲಿಸಲಾಗದು.' } },
  { code: 'CUSTOMERS.KYC_RESUBMIT_FAILED', category: 'CUSTOMERS',
    description: 'resubmitKyc(): unexpected failure.',
    texts: { en: 'Failed to resubmit customer KYC.', kn: 'ಗ್ರಾಹಕರ KYC ಮರುಸಲ್ಲಿಸಲು ವಿಫಲವಾಗಿದೆ.' } },
];

export async function seedSystemMessagesBatch21() {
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
    `✅ System messages batch 21 seeded (${created} new, ${MESSAGES.length - created} already present)`,
  );
}
