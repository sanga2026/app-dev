import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Twenty-third batch — the one-live-loan-per-product guard in
 * MakerCheckerService.createRequest(). Same idempotent seed pattern as
 * batches 1-22.
 */
const MESSAGES: {
  code: string;
  category: string;
  texts: Record<string, string>;
  description?: string;
}[] = [
  { code: 'LOANS.DUPLICATE_ACTIVE_LOAN_ON_PRODUCT', category: 'LOANS',
    description: 'createRequest(): the customer already has a DISBURSED loan on this product — real money still outstanding.',
    texts: {
      en: 'This customer already has an active loan on {productName} ({loanNumber}). Settle or close that loan before opening another one on the same product.',
      kn: 'ಈ ಗ್ರಾಹಕರಿಗೆ {productName} ಮೇಲೆ ಈಗಾಗಲೇ ಸಕ್ರಿಯ ಸಾಲವಿದೆ ({loanNumber}). ಅದೇ ಉತ್ಪನ್ನದ ಮೇಲೆ ಇನ್ನೊಂದು ಸಾಲ ತೆರೆಯುವ ಮೊದಲು ಆ ಸಾಲವನ್ನು ಇತ್ಯರ್ಥಗೊಳಿಸಿ ಅಥವಾ ಮುಚ್ಚಿ.',
    } },
  { code: 'LOANS.DUPLICATE_PENDING_LOAN_ON_PRODUCT', category: 'LOANS',
    description: 'createRequest(): an application on this product is already PENDING or APPROVED for this customer — still working through maker-checker.',
    texts: {
      en: 'A loan application on {productName} ({loanNumber}) is already in progress for this customer. Complete or reject it before starting another on the same product.',
      kn: 'ಈ ಗ್ರಾಹಕರಿಗೆ {productName} ಮೇಲೆ ಸಾಲದ ಅರ್ಜಿ ({loanNumber}) ಈಗಾಗಲೇ ಪ್ರಗತಿಯಲ್ಲಿದೆ. ಅದೇ ಉತ್ಪನ್ನದ ಮೇಲೆ ಇನ್ನೊಂದು ಪ್ರಾರಂಭಿಸುವ ಮೊದಲು ಅದನ್ನು ಪೂರ್ಣಗೊಳಿಸಿ ಅಥವಾ ತಿರಸ್ಕರಿಸಿ.',
    } },
];

export async function seedSystemMessagesBatch23() {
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
    `✅ System messages batch 23 seeded (${created} new, ${MESSAGES.length - created} already present)`,
  );
}
