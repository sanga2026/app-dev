import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Sixteenth batch — compensating-rollback failure messages for
 * BanksService.onboardTenant() and BranchesService.create(): a failure in
 * a LATER onboarding step (first admin / branch manager provisioning) now
 * hard-deletes the just-created bank/branch instead of leaving a silent
 * orphan behind, and reports it with these dedicated messages. Same
 * idempotent seed pattern as batches 1-15.
 */
const MESSAGES: {
  code: string;
  category: string;
  texts: Record<string, string>;
  description?: string;
}[] = [
  { code: 'BANKS.PROVISION_ROLLED_BACK', category: 'BANKS',
    description: 'onboardTenant() rolled back a bank whose subscription and/or first-admin provisioning step failed after the bank row itself was already persisted — no orphan left behind. Distinct from the pre-existing generic BANKS.PROVISION_FAILED so a caller can tell "we cleaned up after ourselves" apart from "an unexpected error, state unknown."',
    texts: { en: 'Failed to fully provision this institution — no partial record was left behind.', kn: 'ಈ ಸಂಸ್ಥೆಯನ್ನು ಸಂಪೂರ್ಣವಾಗಿ ಒದಗಿಸಲು ವಿಫಲವಾಗಿದೆ — ಯಾವುದೇ ಭಾಗಶಃ ದಾಖಲೆಯನ್ನು ಬಿಡಲಾಗಿಲ್ಲ.' } },
  { code: 'BRANCHES.MANAGER_PROVISION_FAILED', category: 'BRANCHES',
    description: 'BranchesService.create() rolled back a branch (and its subscription, if BANK_AND_BRANCH billing had already assigned one) whose manager-account creation failed after the branch row itself was already persisted — no orphan left behind, mirrors BANKS.PROVISION_FAILED at the branch tier.',
    texts: { en: 'Failed to fully onboard this branch — no partial record was left behind.', kn: 'ಈ ಶಾಖೆಯನ್ನು ಸಂಪೂರ್ಣವಾಗಿ ಆನ್‌ಬೋರ್ಡ್ ಮಾಡಲು ವಿಫಲವಾಗಿದೆ — ಯಾವುದೇ ಭಾಗಶಃ ದಾಖಲೆಯನ್ನು ಬಿಡಲಾಗಿಲ್ಲ.' } },
];

export async function seedSystemMessagesBatch16() {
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
    `✅ System messages batch 16 seeded (${created} new, ${MESSAGES.length - created} already present)`,
  );
}
