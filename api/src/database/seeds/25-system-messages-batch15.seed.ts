import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Fifteenth batch — BankDeployment.assertBranchStaffed(), the new
 * operation-layer check that a branch currently has at least one active
 * staff member (separate from its permanent activatedAt/isActive state —
 * see that method's own doc comment). Same idempotent seed pattern as
 * batches 1-14.
 */
const MESSAGES: {
  code: string;
  category: string;
  texts: Record<string, string>;
  description?: string;
}[] = [
  { code: 'BRANCHES.NO_ACTIVE_STAFF', category: 'BRANCHES',
    description: 'Customer/account/loan creation at a branch that is deployed and active but currently has zero active staff assigned — activatedAt is permanent so this cannot be caught by assertBranchOperational() alone.',
    texts: { en: "'{name}' currently has no active staff assigned. Assign at least one active staff member to this branch before banking activity can begin there.", kn: "'{name}' ಪ್ರಸ್ತುತ ಯಾವುದೇ ಸಕ್ರಿಯ ಸಿಬ್ಬಂದಿಯನ್ನು ಹೊಂದಿಲ್ಲ. ಅಲ್ಲಿ ಬ್ಯಾಂಕಿಂಗ್ ಚಟುವಟಿಕೆ ಪ್ರಾರಂಭವಾಗುವ ಮೊದಲು ಈ ಶಾಖೆಗೆ ಕನಿಷ್ಠ ಒಬ್ಬ ಸಕ್ರಿಯ ಸಿಬ್ಬಂದಿಯನ್ನು ನಿಯೋಜಿಸಿ." } },
];

export async function seedSystemMessagesBatch15() {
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
    `✅ System messages batch 15 seeded (${created} new, ${MESSAGES.length - created} already present)`,
  );
}
